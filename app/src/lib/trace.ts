// Traza de las llamadas a la API REST de Vault que hace una petición del navegador.
// Cada ruta la devuelve en `trace` para que el panel flotante enseñe qué viajó de verdad.
import { AsyncLocalStorage } from "node:async_hooks";

export type Identity = "app" | "operator" | "consumer";
export type Step = {
  kind: "vault" | "tls";
  identity: Identity;
  method: string;            // GET | POST | LIST | TLS
  path: string;              // /v1/transit/encrypt/app-data
  requestBody: unknown;
  status: number | string;   // código HTTP, o resultado del handshake TLS
  ok: boolean;
  responseBody: unknown;
  ms: number;
};

const g = globalThis as unknown as { __traceAls?: AsyncLocalStorage<Step[]> };
const als = (g.__traceAls ??= new AsyncLocalStorage<Step[]>());

export async function withTrace<T>(fn: () => Promise<T>): Promise<{ result: T; trace: Step[] }> {
  const steps: Step[] = [];
  const result = await als.run(steps, fn);
  return { result, trace: steps };
}

export function record(step: Step) {
  als.getStore()?.push({ ...step, requestBody: redact(step.requestBody), responseBody: redact(step.responseBody) });
}

// Nunca salen del servidor: tokens de Vault, el JWT de la service account y claves privadas.
const SECRET_KEYS = new Set(["client_token", "token", "jwt", "private_key", "accessor", "entity_id", "wrapping_token"]);
const REDACTED = "<redactado>";
const MAX_STRING = 96;
const MAX_ITEMS = 6;

function shorten(s: string): string {
  if (s.length <= MAX_STRING) return s;
  return `${s.slice(0, 44)}…[${s.length} caracteres]…${s.slice(-16)}`;
}

export function redact(value: unknown, key = "", depth = 0): unknown {
  if (SECRET_KEYS.has(key)) return value == null || value === "" ? value : REDACTED;
  // Un token de Vault no sale nunca, venga en el campo que venga (lookup-self lo devuelve en "id").
  if (typeof value === "string") return /^(hvs|hvb|hvr)\.[\w-]{8,}/.test(value) ? REDACTED : shorten(value);
  if (value === null || typeof value !== "object") return value;
  if (depth > 6) return "…";
  if (Array.isArray(value)) {
    const head = value.slice(0, MAX_ITEMS).map((v) => redact(v, "", depth + 1));
    return value.length > MAX_ITEMS ? [...head, `…[${value.length - MAX_ITEMS} más]`] : head;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) out[k] = redact(v, k, depth + 1);
  return out;
}
