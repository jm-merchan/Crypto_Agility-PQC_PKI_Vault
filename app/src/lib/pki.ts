import { config, vault } from "./vault";
import { parseCert, type ParsedCert } from "./der";

export type Issuer = { id: string; name: string; isDefault: boolean; usage: string[]; keyId: string | null; cert: ParsedCert | null; pem: string };

/** CA del mount, con su certificado leído. */
export async function listIssuers(): Promise<Issuer[]> {
  const mount = config.pkiMount;
  const list = await vault.list(`${mount}/issuers`);
  const ids: string[] = list.data.keys ?? [];
  const info = list.data.key_info ?? {};
  const issuers = await Promise.all(ids.map(async (id): Promise<Issuer> => {
    const { data } = await vault.read(`${mount}/issuer/${id}`);
    let cert = null;
    try { cert = parseCert(data.certificate); } catch { /* se enseña sin detalle */ }
    return {
      id,
      name: (data.issuer_name || info[id]?.issuer_name || id.slice(0, 8)) as string,
      isDefault: Boolean(info[id]?.is_default),
      usage: String(data.usage ?? "").split(",").filter(Boolean),
      keyId: data.key_id ?? null,
      cert,
      pem: String(data.certificate ?? ""),
    };
  }));
  return issuers.sort((a, b) => (a.cert?.notBefore ?? "").localeCompare(b.cert?.notBefore ?? ""));
}
