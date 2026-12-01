// Punto de entrada HTTPS de la aplicación. El certificado lo entrega Vault Secrets Operator
// en un Secret montado en TLS_DIR; es de vida corta y VSO lo sustituye cada 30 s más o menos.
// Aquí se sirve y se recarga en caliente, sin reiniciar el proceso.
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import tls from "node:tls";
import { config } from "./vault";
import { parseCert, type ParsedCert } from "./der";

export type ServedCert = ParsedCert & { id: string; loadedAt: string };
type TlsState = {
  started: boolean; server: https.Server | null; listening: boolean; hash: string | null;
  current: ServedCert | null; chain: ParsedCert[]; history: ServedCert[]; error: string | null; seq: number;
};

const g = globalThis as unknown as { __tls?: TlsState };
const state: TlsState = (g.__tls ??= {
  started: false, server: null, listening: false, hash: null, current: null, chain: [], history: [], error: null, seq: 0,
});

const PEM = /-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g;
const HISTORY_CAP = 12;

function readFile(name: string): string | null {
  try { return fs.readFileSync(path.join(config.tlsDir, name), "utf8"); } catch { return null; }
}

/** Saca los bloques PEM de un fichero, venga como PEM seguido o como array JSON con \n escapados. */
function pems(text: string | null): string[] {
  if (!text) return [];
  return (text.replace(/\\n/g, "\n").match(PEM) ?? []).map((b) => `${b.trim()}\n`);
}

type Material = { key: string; leaf: string; chain: string[] };

function readMaterial(): Material | null {
  const key = readFile("tls.key");
  const crt = pems(readFile("tls.crt"));
  if (!key || !crt.length) return null;
  const leaf = crt[0];
  const seen = new Set([leaf]);
  const chain: string[] = [];
  // Intermedias de tls.crt, ca_chain e issuing_ca, sin repetir. Incluye el certificado cruzado
  // de la CA poscuántica: con él, un cliente que solo confía en la raíz clásica valida la cadena.
  for (const pem of [...crt.slice(1), ...pems(readFile("ca_chain")), ...pems(readFile("issuing_ca"))]) {
    if (seen.has(pem)) continue;
    seen.add(pem);
    chain.push(pem);
  }
  return { key, leaf, chain };
}

function proxy(req: http.IncomingMessage, res: http.ServerResponse) {
  const up = http.request(
    { host: "127.0.0.1", port: config.httpPort, method: req.method, path: req.url, headers: { ...req.headers, "x-forwarded-proto": "https" } },
    (r) => { res.writeHead(r.statusCode ?? 502, r.headers); r.pipe(res); },
  );
  up.on("error", (err) => {
    if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain" });
    res.end(`proxy: ${err.message}`);
  });
  req.pipe(up);
}

function reload() {
  let material: Material | null;
  try { material = readMaterial(); } catch (err) { state.error = String(err); return; }
  if (!material) {
    if (!state.current) state.error = `sin certificado en ${config.tlsDir} (tls.crt / tls.key)`;
    return;
  }
  const hash = crypto.createHash("sha256").update(material.key).update(material.leaf).update(material.chain.join("")).digest("hex");
  if (hash === state.hash) { state.error = null; return; }
  try {
    // Las raíces autofirmadas no se envían: el cliente ya las tiene o no confía en ellas.
    const parsedChain = material.chain.map((pem) => ({ pem, cert: parseCert(pem) }));
    const sent = parsedChain.filter((c) => !c.cert.selfSigned);
    const options = { key: material.key, cert: [material.leaf, ...sent.map((c) => c.pem)].join("") };
    // Si el Secret está a medio escribir (clave y certificado de dos emisiones distintas), esto falla
    // y se conserva el contexto anterior hasta el siguiente intento.
    tls.createSecureContext(options);
    if (!state.server) {
      const server = https.createServer(options, proxy);
      server.on("error", (err) => { state.error = `https: ${err.message}`; state.listening = false; });
      server.on("tlsClientError", () => { /* un cliente que no valida la cadena no es un fallo del servidor */ });
      server.listen(config.tlsPort, () => { state.listening = true; });
      state.server = server;
    } else {
      state.server.setSecureContext(options);
    }
    const leaf = parseCert(material.leaf);
    state.hash = hash;
    state.error = null;
    state.chain = sent.map((c) => c.cert);
    if (state.current?.serial !== leaf.serial) {
      const served: ServedCert = { ...leaf, id: `tls-${++state.seq}`, loadedAt: new Date().toISOString() };
      state.current = served;
      state.history.unshift(served);
      if (state.history.length > HISTORY_CAP) state.history.length = HISTORY_CAP;
    }
  } catch (err) {
    state.error = `certificado no cargado: ${err instanceof Error ? err.message : String(err)}`;
  }
}

export function startTls() {
  if (state.started) return;
  state.started = true;
  reload();
  // Los Secret montados se cambian con un enlace simbólico: se relee el contenido, no se usa fs.watch.
  setInterval(reload, 3000).unref();
}

export function tlsState() {
  return {
    enabled: state.listening, port: config.tlsPort, dir: config.tlsDir, serverName: config.pkiCn,
    current: state.current, chain: state.chain, history: state.history, error: state.error,
  };
}
