import { config, unb64, vault } from "@/lib/vault";
import { store } from "@/lib/store";
import { bad, body, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => route(async () => {
  const { id } = await body<{ id: string }>(req);
  const entry = store.enc.find((e) => e.id === id);
  if (!entry) return bad("registro no encontrado", 404);
  // Vault elige versión y algoritmo a partir del prefijo vault:vN: del ciphertext.
  const { data } = await vault.write(`${config.transitMount}/decrypt/${config.encKey}`, { ciphertext: entry.ciphertext });
  return ok({ id, plaintext: unb64(data.plaintext), version: entry.version, algorithm: entry.algorithm });
});
