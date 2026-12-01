import { b64, config, vault } from "@/lib/vault";
import { versionInfo } from "@/lib/transit";
import { familyOf, parseVaultPrefix } from "@/lib/algos";
import { nextId, push, store, type SignEntry } from "@/lib/store";
import { bad, body, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => route(async () => {
  const { message } = await body<{ message: string }>(req);
  if (!message) return bad("message vacío");
  const { data } = await vault.write(`${config.transitMount}/sign/${config.signKey}`, { input: b64(message) });
  const { version, bytes } = parseVaultPrefix(data.signature);
  const v = data.key_version ?? version;
  const info = await versionInfo(config.signKey, v);
  const entry: SignEntry = {
    id: nextId(), createdAt: new Date().toISOString(), message, signature: data.signature,
    version: v, algorithm: info.label, family: familyOf(info.type), bytes,
  };
  push(store.sign, entry, 50);
  return ok({ entry });
});
