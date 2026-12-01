"use client";

import { useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { Dict } from "@/lib/i18n";
import type { Step } from "@/lib/trace";
import { ICONS, type IconName } from "@/lib/icons";

/** Una acción del usuario: la petición del navegador y las llamadas a Vault que provocó. */
export type Action = {
  id: string; at: string; label: string; kind: "transit" | "algorithm" | "pki-role" | "probe";
  request: { method: string; path: string; body: unknown };
  status: number; ms: number; response: unknown; trace: Step[];
  change: string; error: string | null;
  /** Lo que la acción desencadena después y se observa en vivo (cambio de rol de PKI → certificado nuevo → handshake). */
  followup?: {
    startedAt: number; baselineSerial: string | null; preset: string; doneAt?: number; timedOut?: boolean;
    /** Lo que servía la aplicación antes del cambio, para enseñar el antes y el después. */
    baseline?: { publicKeyAlgorithm: string; signatureAlgorithm: string; issuer: string } | null;
    cert?: { subject: string; issuer: string; publicKeyAlgorithm: string; signatureAlgorithm: string; serial: string };
    probes?: { store: string; authorized: boolean }[];
  };
};

const json = (v: unknown) => JSON.stringify(v, null, 2);
const clock = (iso: string) => iso.slice(11, 19);
/** Claves del cuerpo para rotular la flecha; a partir de tres se resume, el detalle está en "Petición". */
const keysOf = (body: unknown) => {
  if (!body || typeof body !== "object") return "";
  const k = Object.keys(body);
  return k.length ? ` {${k.slice(0, 3).join(", ")}${k.length > 3 ? ", …" : ""}}` : "";
};
const quote = (s: string) => (/[\s"'{}[\]…<>]/.test(s) ? `'${s.replace(/'/g, "'\\''")}'` : s);

/** La misma llamada, como la escribirías con la CLI de Vault. */
function cli(step: Step): string | null {
  if (step.kind !== "vault") return null;
  const path = step.path.replace(/^\/v1\//, "");
  if (step.method === "GET") return `vault read ${path}`;
  if (step.method === "LIST") return `vault list ${path}`;
  const args = Object.entries((step.requestBody ?? {}) as Record<string, unknown>).map(([k, v]) =>
    k === "jwt" ? "jwt=@/var/run/secrets/kubernetes.io/serviceaccount/token" : `${k}=${quote(typeof v === "object" ? JSON.stringify(v) : String(v))}`);
  return `vault write ${path}${args.length ? ` ${args.join(" ")}` : " -f"}`;
}

/** La llamada que resume la acción: el primer POST a Vault que no es el login, o el primer handshake. */
function primaryIndex(trace: Step[]): number {
  const post = trace.findIndex((s) => s.kind === "vault" && s.method === "POST" && !s.path.endsWith("/login"));
  if (post >= 0) return post;
  const tls = trace.findIndex((s) => s.kind === "tls");
  return tls >= 0 ? tls : trace.length - 1;
}

type Item =
  | { t: "node"; icon: IconName; name: string; sub?: string; dim?: boolean }
  /** rev: quien llama está a la derecha, así que la petición viaja hacia la izquierda. */
  | { t: "edge"; down: string; up?: string; hot?: boolean; dim?: boolean; rev?: boolean };

/** Actores y flechas del diagrama, en el orden en que ocurre la llamada. Dependen del tipo de acción. */
function buildFlow(a: Action, t: Dict): Item[] {
  const p = t.panel;
  const main = a.trace[primaryIndex(a.trace)] ?? null;
  const login = a.trace.find((s) => s.kind === "vault" && s.path.endsWith("/login"));
  const who = (s: Step) => `${p.identityLabel}: ${p.identity[s.identity]}`;
  const items: Item[] = [
    { t: "node", icon: "browser", name: p.browser },
    { t: "edge", down: `${a.request.method} ${a.request.path}${keysOf(a.request.body)}`, up: `${a.status} · ${a.ms} ms` },
    { t: "node", icon: "nextjs", name: p.app, sub: p.appSub },
  ];

  if (a.kind === "probe") {
    const reads = a.trace.filter((s) => s.kind === "vault");
    const shakes = a.trace.filter((s) => s.kind === "tls");
    if (reads.length) {
      items.push(
        { t: "edge", down: `LIST + GET /v1/pki/issuer… (${reads.length} ${p.calls})`, up: p.trustReads },
        { t: "node", icon: "vault", name: p.vault },
      );
    }
    items.push(
      { t: "node", icon: "client", name: p.consumerNode, sub: p.consumerSub },
      { t: "edge", hot: true, down: `${p.handshake} · ${shakes[0]?.path ?? ""}`, up: `${p.handshakeBack} · ${shakes.filter((s) => s.ok).length}/${shakes.length} ✓` },
      { t: "node", icon: "nextjs", name: p.tlsNode, sub: p.tlsSub },
    );
    return items;
  }

  if (login) items.push({ t: "edge", down: `${login.method} ${login.path} {role, jwt}`, up: `${login.status} · ${who(login)}` });
  if (main && main.kind === "vault") {
    items.push({ t: "edge", hot: true, down: `${main.method} ${main.path}${keysOf(main.requestBody)}`, up: `${main.status} · ${main.ms} ms · ${who(main)}` });
  } else if (!login) {
    items.push({ t: "edge", down: p.noVault });
  }
  items.push({ t: "node", icon: "vault", name: p.vault });
  if (login) {
    items.push(
      { t: "edge", dim: true, down: p.tokenReview, up: p.mechanism },
      { t: "node", icon: "kubernetes", name: p.k8sApi, dim: true },
    );
  }

  return items;
}

/** Segunda página: lo que el cambio de rol desencadena después. VSO renueva → la aplicación recarga → el consumidor valida. */
function buildLane(f: NonNullable<Action["followup"]>, t: Dict): Item[] {
  const p = t.panel;
  const done = !!f.doneAt;
  const dim = !done;
  const res = f.probes;
  return [
    // VSO está en el centro: pide el certificado a Vault y es él quien lo escribe en el Secret. Vault no toca Kubernetes.
    { t: "node", icon: "vault", name: p.vault, dim },
    { t: "edge", dim, rev: true, down: p.vsoIssue, up: p.vsoBack },
    { t: "node", icon: "vault", name: p.vso, sub: p.vsoSub, dim },
    { t: "edge", dim, down: p.toSecret },
    { t: "node", icon: "kubernetes", name: p.k8s, sub: p.secretNode, dim },
    { t: "edge", dim, down: p.toApp, hot: done },
    // La aplicación de prueba: qué tipo de certificado sirve ahora.
    { t: "node", icon: "nextjs", name: p.app, dim, sub: f.cert ? `${p.pubKey} ${f.cert.publicKeyAlgorithm}` : p.reload },
    { t: "edge", dim, rev: true, down: p.handshake, up: !done ? undefined : res ? `${res.filter((r) => r.authorized).length}/${res.length} ✓` : p.probing },
    { t: "node", icon: "client", name: p.consumerNode, sub: p.consumerSub, dim },
  ];
}

/** Distancia de cada borde del panel al borde de la ventana, en px. null = tamaño por defecto (CSS). */
type Box = { top: number; right: number; bottom: number; left: number };
type Edge = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";
const EDGES: Edge[] = ["n", "s", "e", "w", "nw", "ne", "sw", "se"];
const BOX_KEY = "trace-box";
const MIN_W = 340, MIN_H = 220;

/** Campo de Transit que viaja en base64 (plaintext al cifrar y descifrar, input al firmar y verificar) y su valor decodificado si es texto legible. */
function base64Field(body: unknown): { field: string; decoded: string | null } | null {
  if (!body || typeof body !== "object") return null;
  const o = body as Record<string, unknown>;
  const src = (o.data && typeof o.data === "object" ? o.data : o) as Record<string, unknown>;
  const field = ["plaintext", "input"].find((k) => typeof src[k] === "string");
  if (!field) return null;
  let decoded: string | null = null;
  try {
    const bytes = Uint8Array.from(atob(src[field] as string), (c) => c.charCodeAt(0));
    decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch { /* recortado en la traza o no es texto: se avisa sin decodificar */ }
  return { field, decoded };
}

function B64Note({ body, t }: { body: unknown; t: Dict }) {
  const f = base64Field(body);
  if (!f) return null;
  return (
    <p className="mono note">
      <b>{f.field}</b> {t.panel.b64}{f.decoded != null && <> {t.panel.b64Decoded} <b>{f.decoded}</b></>}
    </p>
  );
}

function Icon({ name }: { name: IconName }) {
  return <svg className="ico" viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fillRule="evenodd" d={ICONS[name]} /></svg>;
}

function Flow({ items, lane }: { items: Item[]; lane?: boolean }) {
  return (
    <ol className={`flow mono${lane ? " lane" : ""}`}>
      {items.map((it, i) => (
        <li key={i} className={`f-${it.t}${it.dim ? " dim" : ""}${it.t === "edge" && it.hot ? " hot" : ""}${it.t === "edge" && it.rev ? " rev" : ""}`} style={{ animationDelay: `${i * 130}ms` }}>
          {it.t === "node" && (<><Icon name={it.icon} /><span className="name">{it.name}</span>{it.sub && <small>{it.sub}</small>}</>)}
          {it.t === "edge" && (<><span className="go">{it.down}</span><i className="wire" aria-hidden="true" />{it.up && <span className="back">{it.up}</span>}</>)}
        </li>
      ))}
    </ol>
  );
}

/** Segunda página del panel: la espera, el recorrido de VSO y el resultado (qué certificado sirve la aplicación y quién lo valida). */
function Lane({ f, t, now, id }: { f: NonNullable<Action["followup"]>; t: Dict; now: number; id: string }) {
  const p = t.panel;
  const done = !!f.doneAt;
  const secs = Math.max(0, Math.round(((f.doneAt ?? now) - f.startedAt) / 1000));
  const title = f.timedOut ? p.timedOut : done ? `${p.arrived} ${secs} s` : `${p.waiting} · ${secs} s`;
  return (
    <>
      <p className={`mono lane-head${!done && !f.timedOut ? " waiting" : ""}`}><b>{title}</b></p>
      <p className="mono note">{done ? p.arrivedNote : p.waitNote}</p>
      <div className="trace-cols outcome">
        <section>
          <p className="label">{p.servedTitle}</p>
          {f.baseline && (
            <p className={`mono line${done ? " dim" : ""}`}>{done ? p.before : p.still}: {p.pubKey} <b>{f.baseline.publicKeyAlgorithm}</b> · {p.sigAlg} <b>{f.baseline.signatureAlgorithm}</b> · {p.issuer} {f.baseline.issuer}</p>
          )}
          {f.cert && (
            <>
              <p className="mono line now">{p.nowL}: {p.pubKey} <b>{f.cert.publicKeyAlgorithm}</b> · {p.sigAlg} <b>{f.cert.signatureAlgorithm}</b> · {p.issuer} <b>{f.cert.issuer}</b></p>
              <p className="mono line dim">{f.cert.subject} · {p.serial} {f.cert.serial.slice(0, 23)}…</p>
            </>
          )}
        </section>
        <section>
          <p className="label">{p.consumerTitle}</p>
          {!done ? <p className="mono line dim">{p.consumerPending}</p> : !f.probes ? <p className="mono line dim">{p.probing}</p> : (
            <ul className="stores mono">
              {f.probes.map((r) => (
                <li key={r.store} className={r.authorized ? "" : "ko"}>{r.authorized ? "✓" : "✗"} {p.stores[r.store] ?? r.store}: {r.authorized ? p.validates : p.rejects}</li>
              ))}
            </ul>
          )}
        </section>
      </div>
      {/* Se vuelve a montar al llegar el certificado: el tramo se dibuja de nuevo, ya iluminado. */}
      <Flow lane items={buildLane(f, t)} key={`${id}-${f.doneAt ?? "wait"}-${f.probes ? "p" : ""}`} />
    </>
  );
}

export default function TracePanel({ t, now, actions, selectedId, onSelect, open, setOpen }: {
  t: Dict; now: number; actions: Action[]; selectedId: string | null; onSelect: (id: string) => void; open: boolean; setOpen: (v: boolean) => void;
}) {
  const action = actions.find((a) => a.id === selectedId) ?? actions[0] ?? null;
  const [stepIdx, setStepIdx] = useState(0);
  useEffect(() => { setStepIdx(action ? Math.max(0, primaryIndex(action.trace)) : 0); }, [action?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // Dos páginas cuando la acción tiene continuación (cambio de rol de PKI): la petición, y el certificado nuevo.
  // Al llegar el certificado se pasa sola a la segunda, salvo que ya hayas elegido página a mano.
  const [page, setPage] = useState<"req" | "next">("req");
  const follow = action && !action.error ? action.followup ?? null : null;
  const settled = !!follow && (!!follow.doneAt || !!follow.timedOut);
  const track = useRef<{ id: string | null; settled: boolean; picked: boolean }>({ id: null, settled: false, picked: false });
  useEffect(() => {
    const k = track.current;
    const id = action?.id ?? null;
    if (k.id !== id) { track.current = { id, settled, picked: false }; setPage("req"); return; }
    if (settled && !k.settled) { k.settled = true; if (!k.picked) setPage("next"); }
  }, [action?.id, settled]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (p: "req" | "next") => { track.current.picked = true; setPage(p); };

  // Tamaño y posición elegidos a mano: se arrastra cualquier borde o esquina y se recuerda.
  const ref = useRef<HTMLElement>(null);
  const [box, setBox] = useState<Box | null>(null);
  useEffect(() => { try { const v = localStorage.getItem(BOX_KEY); if (v) setBox(JSON.parse(v)); } catch { /* sin almacenamiento */ } }, []);
  const save = (b: Box | null) => {
    setBox(b);
    try { if (b) localStorage.setItem(BOX_KEY, JSON.stringify(b)); else localStorage.removeItem(BOX_KEY); } catch { /* sin almacenamiento */ }
  };
  const startResize = (edge: Edge) => (e: RPointerEvent<HTMLElement>) => {
    const el = ref.current; if (!el) return;
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const from: Box = { top: r.top, left: r.left, right: innerWidth - r.right, bottom: innerHeight - r.bottom };
    const x0 = e.clientX, y0 = e.clientY;
    let last = from;
    const move = (ev: PointerEvent) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      const b = { ...from };
      if (edge.includes("n")) b.top = Math.min(Math.max(0, from.top + dy), innerHeight - from.bottom - MIN_H);
      if (edge.includes("s")) b.bottom = Math.min(Math.max(0, from.bottom - dy), innerHeight - from.top - MIN_H);
      if (edge.includes("w")) b.left = Math.min(Math.max(0, from.left + dx), innerWidth - from.right - MIN_W);
      if (edge.includes("e")) b.right = Math.min(Math.max(0, from.right - dx), innerWidth - from.left - MIN_W);
      last = b; setBox(b);
    };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); save(last); };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
  const maximized = !!box && box.top <= 8 && box.left <= 8 && box.right <= 8 && box.bottom <= 8;

  // La página y el botón de volver arriba dejan hueco según lo que ocupe el panel.
  const empty = !action;
  useEffect(() => {
    const root = document.documentElement;
    const el = ref.current;
    if (!open || !el) { root.style.setProperty("--trace-h", "4rem"); return; }
    const measure = () => root.style.setProperty("--trace-h", `${Math.round(innerHeight - el.getBoundingClientRect().top)}px`);
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    addEventListener("resize", measure);
    return () => { ro.disconnect(); removeEventListener("resize", measure); };
  }, [open, box, empty]);

  if (!open) {
    return (
      <button type="button" className="trace-tab scheme-invert ui" onClick={() => setOpen(true)} aria-label={t.panel.open}>
        <span className="mono">{t.panel.title}</span>
        {action && <span className="mono dim">{t.panel.last}: {action.label}</span>}
      </button>
    );
  }

  const step = action?.trace[stepIdx] ?? null;
  const command = step ? cli(step) : null;

  return (
    <aside ref={ref} className={`trace scheme-invert${box && !empty ? " sized" : ""}`} aria-label={t.panel.title}
      style={box && !empty ? { top: box.top, right: box.right, bottom: box.bottom, left: box.left } : undefined}>
      {!empty && EDGES.map((e) => <i key={e} className={`grip grip-${e}`} title={t.panel.resize} aria-hidden="true" onPointerDown={startResize(e)} />)}
      <header>
        <p className="label">{t.panel.title}</p>
        <span className="trace-tools">
          {!empty && (maximized || box
            ? <button type="button" className="btn btn-sm" onClick={() => save(null)}>{t.panel.restore}</button>
            : null)}
          {!empty && !maximized && <button type="button" className="btn btn-sm" onClick={() => save({ top: 8, right: 8, bottom: 8, left: 8 })}>{t.panel.maximize}</button>}
          <button type="button" className="btn btn-sm" onClick={() => setOpen(false)}>{t.panel.close}</button>
        </span>
      </header>

      <div className="trace-body" aria-live="polite">
        {!action ? <p className="empty">{t.panel.empty}</p> : (
          <>
            <p className="mono trace-head"><b>{action.label}</b> · {clock(action.at)}</p>

            {follow && (() => {
              const secs = Math.max(0, Math.round(((follow.doneAt ?? now) - follow.startedAt) / 1000));
              const state = follow.timedOut ? "ko" : follow.doneAt ? "ok" : "wait";
              return (
                <div className="pages mono" role="tablist" aria-label={t.panel.pages}>
                  <button type="button" role="tab" aria-selected={page === "req"} onClick={() => pick("req")}>1 · {t.panel.pageReq}</button>
                  <button type="button" role="tab" aria-selected={page === "next"} className={`st-${state}`} onClick={() => pick("next")}>
                    2 · {t.panel.pageNext}
                    <small>{state === "ko" ? t.panel.tabTimedOut : state === "ok" ? `✓ ${t.panel.tabDone} ${secs} s` : `${t.panel.tabWaiting} ${secs} s`}</small>
                  </button>
                </div>
              );
            })()}

            {follow && page === "next" ? <Lane f={follow} t={t} now={now} id={action.id} /> : (
              <>
            {/* a. Flujo: quién llama a quién y qué viaja */}
            <p className="label">{t.panel.flow}</p>
            {/* Se monta de nuevo en cada acción (key): los pasos aparecen en el orden de la llamada. */}
            <Flow items={buildFlow(action, t)} key={action.id} />

            <div className="trace-cols">
            {action.trace.length > 1 && (
              <section>
                <p className="label">{t.panel.steps}</p>
                <ol className="steps mono">
                  {action.trace.map((s, i) => (
                    <li key={i}>
                      <button type="button" aria-pressed={i === stepIdx} onClick={() => setStepIdx(i)}>
                        <span className={`who who-${s.identity}`}>{t.panel.identity[s.identity]}</span>
                        <span className="what">{s.method} {s.path}</span>
                        <span className={s.ok ? "" : "ko"}>{s.status}</span>
                      </button>
                    </li>
                  ))}
                </ol>
              </section>
            )}

            {step && (
              <>
                {/* b. Petición */}
                <section>
                <p className="label">{t.panel.request}</p>
                <p className="mono line"><b>{step.method}</b> {step.path} · {t.panel.identityLabel}: {t.panel.identity[step.identity]}</p>
                {step.requestBody != null && <pre className="mono">{json(step.requestBody)}</pre>}
                <B64Note body={step.requestBody} t={t} />
                {command && <><p className="mono dim line">{t.panel.cli}</p><pre className="mono cli">{command}</pre></>}

                </section>

                {/* c. Respuesta */}
                <section>
                <p className="label">{t.panel.response}</p>
                <p className="mono line"><b className={step.ok ? "" : "ko"}>{step.status}</b> · {step.ms} ms</p>
                {step.responseBody != null && <pre className="mono">{json(step.responseBody)}</pre>}
                <B64Note body={step.responseBody} t={t} />
                </section>
              </>
            )}
            </div>

              </>
            )}

            {actions.length > 1 && (
              <>
                <p className="label">{t.panel.history}</p>
                <ul className="past row mono">
                  {actions.map((a) => (
                    <li key={a.id}>
                      <button type="button" aria-pressed={a.id === action.id} onClick={() => onSelect(a.id)}>
                        {clock(a.at)} · {a.label}{a.error ? " · ✗" : ""}
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
