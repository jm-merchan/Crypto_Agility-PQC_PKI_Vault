import { NextResponse } from "next/server";
import { config, messageOf, vault } from "@/lib/vault";
import { keyState } from "@/lib/transit";
import { listIssuers } from "@/lib/pki";
import { tlsState } from "@/lib/tls";
import { store } from "@/lib/store";
import { withTrace } from "@/lib/trace";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function part<T>(fn: () => Promise<T>): Promise<{ data: T | null; error: string | null }> {
  try { return { data: await fn(), error: null }; } catch (err) { return { data: null, error: messageOf(err) }; }
}

async function authState() {
  const { data } = await vault.read("auth/token/lookup-self");
  const info = await vault.authInfo();
  return {
    method: info.method,
    logins: info.logins,
    mount: config.k8sMount,
    role: data.meta?.role ?? config.k8sRole,
    serviceAccount: data.meta?.service_account_name ?? null,
    namespace: data.meta?.service_account_namespace ?? null,
    displayName: data.display_name ?? null,
    policies: (data.policies ?? []) as string[],
    ttl: data.ttl as number,
    expireTime: (data.expire_time ?? null) as string | null,
    tokenType: data.type ?? null,
  };
}

async function pkiState() {
  const mount = config.pkiMount;
  const issuers = (await listIssuers()).map(({ pem: _pem, ...rest }) => rest);
  const role = await part(async () => (await vault.read(`${mount}/roles/${config.pkiRole}`)).data);
  return {
    mount,
    roleName: config.pkiRole,
    commonName: config.pkiCn,
    role: role.data ? {
      keyType: role.data.key_type as string,
      keyBits: role.data.key_bits as number,
      parameterSet: (role.data.parameter_set ?? null) as string | null,
      issuerRef: role.data.issuer_ref as string,
      ttl: role.data.ttl as number,
      maxTtl: role.data.max_ttl as number,
    } : null,
    issuers,
  };
}

// El sondeo cada 5 s no devuelve traza salvo que se pida con ?trace=1: sería ruido en el panel.
export async function GET(req: Request) {
  const { result, trace } = await withTrace(async () => {
    const [auth, enc, sign, pki] = await Promise.all([
      part(authState),
      part(() => keyState(config.encKey)),
      part(() => keyState(config.signKey)),
      part(pkiState),
    ]);
    const t = tlsState();
    const { error: tlsError, ...tlsData } = t;
    return {
      now: new Date().toISOString(),
      vault: { addr: config.addr, reachable: !auth.error || !enc.error || !sign.error || !pki.error },
      config: {
        transitMount: config.transitMount, encKey: config.encKey, signKey: config.signKey,
        k8sRole: config.k8sRole, k8sOperatorRole: config.k8sOperatorRole, k8sMount: config.k8sMount,
      },
      auth, enc, sign, pki,
      tls: { data: tlsData, error: tlsError },
      ledger: { enc: store.enc, sign: store.sign },
    };
  });
  const wantTrace = new URL(req.url).searchParams.get("trace") === "1";
  return NextResponse.json(wantTrace ? { ...result, trace } : result);
}
