import { b64, config, vault } from "@/lib/vault";
import { versionInfo } from "@/lib/transit";
import { familyOf } from "@/lib/algos";
import { nextId, push, store, type EncEntry } from "@/lib/store";
import { bad, body, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => route(async () => {
  const { plaintext } = await body<{ plaintext: string }>(req);
  if (!plaintext) return bad("plaintext vacío");
  // La aplicación solo conoce el nombre de la clave. El algoritmo lo decide Vault.
  const { data } = await vault.write(`${config.transitMount}/encrypt/${config.encKey}`, { plaintext: b64(plaintext) });
  const info = await versionInfo(config.encKey, data.key_version);
  const entry: EncEntry = {
    id: nextId(), createdAt: new Date().toISOString(), ciphertext: data.ciphertext,
    version: data.key_version, algorithm: info.label, family: familyOf(info.type), rewraps: [],
  };
  push(store.enc, entry, 50);
  return ok({ entry });
});
