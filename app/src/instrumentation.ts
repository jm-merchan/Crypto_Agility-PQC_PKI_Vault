// Se ejecuta una vez al arrancar el servidor de Next: levanta el listener HTTPS.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { startTls } = await import("./lib/tls");
  startTls();
}
