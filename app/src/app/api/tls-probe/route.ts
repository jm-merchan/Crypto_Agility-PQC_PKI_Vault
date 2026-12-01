import tls from "node:tls";
import { config } from "@/lib/vault";
import { listIssuers, type Issuer } from "@/lib/pki";
import { parseDer } from "@/lib/der";
import { tlsState } from "@/lib/tls";
import { record } from "@/lib/trace";
import { bad, ok, route } from "@/lib/http";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Probe = {
  store: "classic" | "pqc" | "both"; trust: string[]; authorized: boolean; error: string | null;
  protocol: string | null; cipher: string | null;
  leaf: { publicKeyAlgorithm: string; signatureAlgorithm: string; issuer: string; serial: string } | null;
  chainSent: string[];
};

/** Un handshake TLS real contra el puerto HTTPS de la aplicación, con el almacén de confianza indicado. */
function handshake(store: Probe["store"], roots: Issuer[]): Promise<Probe> {
  const trust = roots.map((r) => r.cert?.subject ?? r.name);
  const t0 = performance.now();
  return new Promise((resolve) => {
    const done = (p: Omit<Probe, "store" | "trust">) => {
      record({
        kind: "tls", identity: "consumer", method: "TLS", path: `127.0.0.1:${config.tlsPort} · SNI ${config.pkiCn}`,
        requestBody: { trust_store: trust }, status: p.authorized ? "válido" : p.error ?? "no válido", ok: p.authorized,
        responseBody: { protocol: p.protocol, cipher: p.cipher, leaf: p.leaf, chain_sent: p.chainSent }, ms: Math.round(performance.now() - t0),
      });
      resolve({ store, trust, ...p });
    };
    if (!roots.length) return done({ authorized: false, error: "no hay ninguna raíz de este tipo en el mount", protocol: null, cipher: null, leaf: null, chainSent: [] });
    // rejectUnauthorized: false para que una validación fallida sea un dato y no una excepción.
    const socket = tls.connect({ host: "127.0.0.1", port: config.tlsPort, servername: config.pkiCn, ca: roots.map((r) => r.pem), rejectUnauthorized: false, timeout: 5000 }, () => {
      const chain: ReturnType<typeof parseDer>[] = [];
      try {
        let x = socket.getPeerX509Certificate();
        const seen = new Set<string>();
        while (x && !seen.has(x.fingerprint256) && chain.length < 8) {
          seen.add(x.fingerprint256);
          chain.push(parseDer(x.raw));
          x = x.issuerCertificate;
        }
      } catch { /* el handshake vale aunque no se pueda leer la cadena */ }
      const leaf = chain[0];
      done({
        authorized: socket.authorized,
        error: socket.authorized ? null : String(socket.authorizationError ?? "no autorizado"),
        protocol: socket.getProtocol(), cipher: socket.getCipher()?.name ?? null,
        leaf: leaf ? { publicKeyAlgorithm: leaf.publicKeyAlgorithm, signatureAlgorithm: leaf.signatureAlgorithm, issuer: leaf.issuer, serial: leaf.serial } : null,
        chainSent: chain.map((c) => `${c.subject} ← ${c.issuer} (${c.signatureAlgorithm})`),
      });
      socket.end();
    });
    socket.on("timeout", () => socket.destroy(new Error("tiempo de espera agotado")));
    socket.on("error", (err) => done({ authorized: false, error: (err as NodeJS.ErrnoException).code ?? err.message, protocol: null, cipher: null, leaf: null, chainSent: [] }));
  });
}

export const POST = () => route(async () => {
  if (!tlsState().enabled) return bad(`el listener TLS no está activo: ${tlsState().error ?? "sin certificado"}`, 503);
  const issuers = await listIssuers();
  // Raíces = CA autofirmadas. El certificado cruzado no es una raíz: lo envía el servidor en la cadena.
  const roots = issuers.filter((i) => i.cert?.selfSigned);
  const classic = roots.filter((i) => i.cert?.publicKeyFamily === "classical");
  const pqc = roots.filter((i) => i.cert?.publicKeyFamily === "pqc");
  const probes = [await handshake("classic", classic), await handshake("pqc", pqc), await handshake("both", [...classic, ...pqc])];
  return ok({ probes, at: new Date().toISOString() });
});
