import { config, operator } from "@/lib/vault";
import { PKI_PRESETS } from "@/lib/presets";
import { bad, body, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Cambia qué CA firma y con qué tipo de clave se emiten los certificados del rol.
// Quien pide el certificado (VSO) sigue llamando a la misma ruta.
export const POST = (req: Request) => route(async () => {
  const { preset } = await body<{ preset: string }>(req);
  const found = PKI_PRESETS.find((p) => p.id === preset);
  if (!found) return bad(`preset no admitido: ${preset}`);
  const path = `${config.pkiMount}/roles/${config.pkiRole}`;
  await operator.write(path, found.body);
  const { data } = await operator.read(path);
  return ok({
    preset: found.id,
    role: { keyType: data.key_type, keyBits: data.key_bits, parameterSet: data.parameter_set ?? null, issuerRef: data.issuer_ref, ttl: data.ttl, maxTtl: data.max_ttl },
  });
});
