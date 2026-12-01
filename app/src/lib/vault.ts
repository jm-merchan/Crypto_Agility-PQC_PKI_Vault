// Cliente de Vault para el servidor. Autentica con Kubernetes auth usando el token
// de la service account del pod; el token de Vault se guarda en memoria y se renueva
// con un login nuevo antes de caducar (o cuando Vault responde 403).
//
// Hay dos identidades, con el mismo JWT pero roles de Vault distintos:
//   app       usa las claves (cifrar, firmar, leer metadatos)
//   operator  cambia el algoritmo de una clave o el rol de PKI
// Cambiar el algoritmo es otro permiso que usar la clave; la demo lo enseña así.
import fs from "node:fs";
import nodeVault from "node-vault";
import { record, type Identity } from "./trace";

const SA_TOKEN_PATH = "/var/run/secrets/kubernetes.io/serviceaccount/token";

export const config = {
  addr: process.env.VAULT_ADDR ?? "https://vault.vault-ca.svc:8200",
  k8sMount: process.env.VAULT_K8S_MOUNT ?? "kubernetes",
  k8sRole: process.env.VAULT_K8S_ROLE ?? "crypto-agility-app",
  k8sOperatorRole: process.env.VAULT_K8S_OPERATOR_ROLE ?? "crypto-agility-operator",
  transitMount: process.env.TRANSIT_MOUNT ?? "transit",
  encKey: process.env.TRANSIT_ENC_KEY ?? "app-data",
  signKey: process.env.TRANSIT_SIGN_KEY ?? "app-sign",
  pkiMount: process.env.PKI_MOUNT ?? "pki",
  pkiRole: process.env.PKI_ROLE ?? "app",
  pkiCn: process.env.PKI_CN ?? "app.demo.internal",
  tlsDir: process.env.TLS_DIR ?? "/tls",
  tlsPort: Number(process.env.TLS_PORT ?? 3443),
  httpPort: Number(process.env.PORT ?? 3000),
};

type Who = Exclude<Identity, "consumer">;
export type AuthMethod = "kubernetes" | "token (dev)";
type Session = { client: nodeVault.client; method: AuthMethod; expiresAt: number | null; logins: number };

const g = globalThis as unknown as {
  __vaultSessions?: Partial<Record<Who, Session>>;
  __vaultLogins?: Partial<Record<Who, Promise<Session>>>;
  __vaultLoginCount?: Partial<Record<Who, number>>;
};
const sessions = (g.__vaultSessions ??= {});
const pending = (g.__vaultLogins ??= {});
const counts = (g.__vaultLoginCount ??= {});
const relogged: Partial<Record<Who, number>> = {};

const roleOf = (who: Who) => (who === "operator" ? config.k8sOperatorRole : config.k8sRole);

function newClient(token?: string) {
  return nodeVault({ apiVersion: "v1", endpoint: config.addr, token });
}

export function statusOf(err: unknown): number | undefined {
  return (err as { response?: { statusCode?: number } })?.response?.statusCode;
}

export function messageOf(err: unknown): string {
  const e = err as { message?: string; code?: string; cause?: { code?: string; message?: string } };
  const code = e?.code ?? e?.cause?.code;
  return [e?.message ?? String(err), code && !e?.message?.includes(code) ? `(${code})` : ""].filter(Boolean).join(" ");
}

/** Ejecuta una llamada REST y la apunta en la traza de la petición en curso. */
async function traced<T>(who: Who, method: string, path: string, requestBody: unknown, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now();
  try {
    const res = await fn();
    record({ kind: "vault", identity: who, method, path: `/v1/${path}`, requestBody, status: res === undefined ? 204 : 200, ok: true, responseBody: res ?? null, ms: Math.round(performance.now() - t0) });
    return res;
  } catch (err) {
    record({ kind: "vault", identity: who, method, path: `/v1/${path}`, requestBody, status: statusOf(err) ?? "sin conexión", ok: false, responseBody: { errors: [messageOf(err)] }, ms: Math.round(performance.now() - t0) });
    throw err;
  }
}

async function login(who: Who): Promise<Session> {
  const logins = (counts[who] = (counts[who] ?? 0) + 1);
  if (fs.existsSync(SA_TOKEN_PATH)) {
    // Se relee en cada login: kubelet rota el token proyectado.
    const jwt = fs.readFileSync(SA_TOKEN_PATH, "utf8").trim();
    const path = `auth/${config.k8sMount}/login`;
    const body = { role: roleOf(who), jwt };
    const res = await traced(who, "POST", path, body, () => newClient().write(path, body));
    const auth = res.auth;
    return {
      client: newClient(auth.client_token),
      method: "kubernetes",
      expiresAt: auth.lease_duration ? Date.now() + auth.lease_duration * 1000 : null,
      logins,
    };
  }
  if (process.env.VAULT_TOKEN) {
    return { client: newClient(process.env.VAULT_TOKEN), method: "token (dev)", expiresAt: null, logins };
  }
  throw new Error(`No hay token de service account en ${SA_TOKEN_PATH} ni VAULT_TOKEN para desarrollo local`);
}

async function session(who: Who, force = false): Promise<Session> {
  const s = sessions[who];
  const fresh = s && (s.expiresAt === null || s.expiresAt - Date.now() > 30_000);
  if (s && fresh && !force) return s;
  // Un solo login a la vez por identidad aunque lleguen varias peticiones.
  pending[who] ??= login(who).finally(() => { pending[who] = undefined; });
  sessions[who] = await pending[who];
  return sessions[who]!;
}

async function call<T>(who: Who, method: string, path: string, body: unknown, fn: (c: nodeVault.client) => Promise<T>): Promise<T> {
  const s = await session(who);
  try {
    return await traced(who, method, path, body, () => fn(s.client));
  } catch (err) {
    // 403: puede que el token haya caducado o se haya revocado; con Kubernetes auth basta con otro login.
    // También puede ser un "permission denied" de la política: por eso no se reintenta más de una vez por minuto.
    if (statusOf(err) === 403 && s.method === "kubernetes" && Date.now() - (relogged[who] ?? 0) > 60_000) {
      relogged[who] = Date.now();
      const again = await session(who, true);
      return traced(who, method, path, body, () => fn(again.client));
    }
    throw err;
  }
}

function api(who: Who) {
  return {
    read: (path: string) => call(who, "GET", path, null, (c) => c.read(path)),
    write: (path: string, data: Record<string, unknown>) => call(who, "POST", path, data, (c) => c.write(path, data)),
    list: (path: string) => call(who, "LIST", path, null, (c) => c.list(path)),
    async authInfo() {
      const s = await session(who);
      return { method: s.method, logins: s.logins };
    },
  };
}

/** Identidad de la aplicación: usa las claves. */
export const vault = api("app");
/** Identidad de operador: solo para cambiar algoritmo o rol de PKI. */
export const operator = api("operator");

export const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
export const unb64 = (s: string) => Buffer.from(s, "base64").toString("utf8");
