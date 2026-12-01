import { b64, config, messageOf, statusOf, vault } from "@/lib/vault";
import { store } from "@/lib/store";
import { bad, body, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => route(async () => {
  const { id, tamper } = await body<{ id: string; tamper: boolean }>(req);
  const entry = store.sign.find((e) => e.id === id);
  if (!entry) return bad("registro no encontrado", 404);
  // "Manipular" verifica la misma firma contra un mensaje distinto: tiene que fallar.
  const message = tamper ? `${entry.message} (manipulado)` : entry.message;
  const base = { id, tampered: Boolean(tamper), version: entry.version, algorithm: entry.algorithm };
  try {
    const { data } = await vault.write(`${config.transitMount}/verify/${config.signKey}`, { input: b64(message), signature: entry.signature });
    return ok({ ...base, valid: Boolean(data.valid) });
  } catch (err) {
    // Algunos algoritmos responden 400 en vez de valid=false cuando la firma no encaja.
    if (statusOf(err) === 400) return ok({ ...base, valid: false, detail: messageOf(err) });
    throw err;
  }
});
