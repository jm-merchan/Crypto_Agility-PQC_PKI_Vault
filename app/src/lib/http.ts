import { NextResponse } from "next/server";
import { messageOf, statusOf } from "./vault";
import { withTrace } from "./trace";

export type Reply = { body: Record<string, unknown>; status: number };

export const ok = (body: Record<string, unknown>): Reply => ({ body, status: 200 });
export const bad = (error: string, status = 400): Reply => ({ body: { error }, status });

/** Devuelve el error de Vault tal cual al navegador, con su código. */
export function fail(err: unknown): Reply {
  const status = statusOf(err);
  return { body: { error: messageOf(err), vaultStatus: status ?? null }, status: status && status >= 400 ? status : 502 };
}

/** Ejecuta la ruta y añade `trace`: las llamadas REST a Vault que ha hecho esta petición. */
export async function route(fn: () => Promise<Reply>): Promise<NextResponse> {
  const { result, trace } = await withTrace(async () => {
    try { return await fn(); } catch (err) { return fail(err); }
  });
  return NextResponse.json({ ...result.body, trace }, { status: result.status });
}

export async function body<T>(req: Request): Promise<Partial<T>> {
  try { return (await req.json()) as Partial<T>; } catch { return {}; }
}
