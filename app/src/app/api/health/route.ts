export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Liveness: no llama a Vault.
export function GET() { return Response.json({ ok: true }); }
