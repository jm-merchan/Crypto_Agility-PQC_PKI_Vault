import { config, operator } from "@/lib/vault";
import { forgetVersions, keyState } from "@/lib/transit";
import { ENC_PRESETS, SIGN_PRESETS } from "@/lib/presets";
import { bad, body, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Crea una versión nueva de la clave con otro algoritmo (Vault Enterprise 2.2).
// Lo hace la identidad de operador: la de la aplicación no tiene permiso sobre este endpoint.
export const POST = (req: Request) => route(async () => {
  const { key, preset } = await body<{ key: "enc" | "sign"; preset: string }>(req);
  if (key !== "enc" && key !== "sign") return bad("key debe ser enc o sign");
  const found = (key === "enc" ? ENC_PRESETS : SIGN_PRESETS).find((p) => p.id === preset);
  if (!found) return bad(`algoritmo no admitido para esta clave: ${preset}`);
  const name = key === "enc" ? config.encKey : config.signKey;
  const before = await keyState(name);
  await operator.write(`${config.transitMount}/keys/${name}/algorithm`, found.body);
  forgetVersions(name);
  const state = await keyState(name);
  return ok({
    key, preset: found.id, state,
    previous: { version: before.latestVersion, algorithm: before.latestLabel },
    current: { version: state.latestVersion, algorithm: state.latestLabel },
  });
});
