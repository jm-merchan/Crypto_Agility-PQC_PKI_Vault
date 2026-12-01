import { config, vault } from "@/lib/vault";
import { versionInfo } from "@/lib/transit";
import { familyOf, parseVaultPrefix } from "@/lib/algos";
import { store } from "@/lib/store";
import { bad, body, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => route(async () => {
  const { id } = await body<{ id: string }>(req);
  const entry = store.enc.find((e) => e.id === id);
  if (!entry) return bad("registro no encontrado", 404);
  // Rewrap: Vault descifra con la versión antigua y cifra con la última, sin devolver el plaintext.
  const { data } = await vault.write(`${config.transitMount}/rewrap/${config.encKey}`, { ciphertext: entry.ciphertext });
  const version = data.key_version ?? parseVaultPrefix(data.ciphertext).version;
  const info = await versionInfo(config.encKey, version);
  const from = { version: entry.version, algorithm: entry.algorithm };
  if (version !== entry.version) {
    entry.rewraps.push({ at: new Date().toISOString(), fromVersion: entry.version, fromAlgorithm: entry.algorithm, toVersion: version, toAlgorithm: info.label });
  }
  entry.ciphertext = data.ciphertext;
  entry.version = version;
  entry.algorithm = info.label;
  entry.family = familyOf(info.type);
  return ok({ entry, from });
});
