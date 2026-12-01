"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Logo from "./Logo";
import TracePanel, { type Action } from "./TracePanel";
import ToTop from "./ToTop";
import CertArchitecture from "./CertArchitecture";
import TransitArchitecture from "./TransitArchitecture";
import { dict, LANGS, SOURCE_URL, type Dict, type Lang } from "@/lib/i18n";
import { toneOf, type Family } from "@/lib/algos";
import type { ParsedCert } from "@/lib/der";
import { ENC_PRESETS, PKI_PRESETS, SIGN_PRESETS, type Preset } from "@/lib/presets";
import type { EncEntry, SignEntry } from "@/lib/store";
import type { KeyState } from "@/lib/transit";
import type { Step } from "@/lib/trace";

type Part<T> = { data: T | null; error: string | null };
type Issuer = { id: string; name: string; isDefault: boolean; usage: string[]; keyId: string | null; cert: ParsedCert | null };
type ServedCert = ParsedCert & { id: string; loadedAt: string };
type PkiRole = { keyType: string; keyBits: number; parameterSet: string | null; issuerRef: string; ttl: number; maxTtl: number };
type Probe = {
  store: string; trust: string[]; authorized: boolean; error: string | null; protocol: string | null; cipher: string | null;
  leaf: { publicKeyAlgorithm: string; signatureAlgorithm: string; issuer: string; serial: string } | null; chainSent: string[];
};
type State = {
  now: string;
  vault: { addr: string; reachable: boolean };
  config: { transitMount: string; encKey: string; signKey: string; k8sRole: string; k8sOperatorRole: string; k8sMount: string };
  auth: Part<{
    method: string; logins: number; mount: string; role: string; serviceAccount: string | null; namespace: string | null;
    displayName: string | null; policies: string[]; ttl: number; expireTime: string | null;
  }>;
  enc: Part<KeyState>;
  sign: Part<KeyState>;
  pki: Part<{ mount: string; roleName: string; commonName: string; role: PkiRole | null; issuers: Issuer[] }>;
  tls: Part<{ enabled: boolean; port: number; dir: string; serverName: string; current: ServedCert | null; chain: ParsedCert[]; history: ServedCert[] }>;
  ledger: { enc: EncEntry[]; sign: SignEntry[] };
};

const HISTORY = 10;

const short = (s: string, n = 72) => (s.length > n ? `${s.slice(0, n)}…` : s);
const day = (iso: string) => iso.slice(0, 10);
const clock = (iso: string) => iso.slice(11, 19);

/** Recorta cadenas largas (ciphertexts, firmas) para enseñar la respuesta en el panel. */
function trim(v: unknown): unknown {
  if (typeof v === "string") return v.length > 96 ? `${v.slice(0, 44)}…[${v.length}]…${v.slice(-16)}` : v;
  if (Array.isArray(v)) return v.slice(0, 6).map(trim);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, trim(x)]));
  return v;
}

function Chip({ family, algorithm, children }: { family: Family; algorithm?: string; children: React.ReactNode }) {
  return <span className="chip"><span className={`dot t-${toneOf(family, algorithm)}`} aria-hidden="true" />{children}</span>;
}

/** Versiones de una clave de Transit, con el algoritmo de cada una. */
function Timeline({ k, t, flash, zone }: { k: KeyState; t: Dict; flash: string | null; zone: string }) {
  return (
    <>
      <p className="mono keyline">
        {t.common.key} <b>{k.name}</b> · {t.common.created} <b>{k.originalType}</b> · {t.common.latest} <b>v{k.latestVersion} {k.latestLabel}</b>
      </p>
      <ol className="timeline" aria-label={t.common.versions}>
        {k.versions.map((v, i) => {
          const prev = k.versions[i - 1];
          const changed = prev && prev.label !== v.label;
          const latest = v.version === k.latestVersion;
          return (
            <li key={v.version}>
              {prev && (
                <span className={`arrow${changed ? " changed" : ""}`}>
                  <span aria-hidden="true">→</span>
                  <small>{changed ? t.common.changed : t.common.rotated}</small>
                </span>
              )}
              <div className={`ver${latest ? " latest" : ""}${flash === `ver-${zone}-${v.version}` ? " flash" : ""}`}>
                <p className="mono">v{v.version}{latest ? ` · ${t.common.latest}` : ""}</p>
                <span className={`sticker s-${toneOf(v.family, v.type)}`}>{v.label}</span>
                <p className="mono">{t.family[v.family]}{v.detail ? ` · ${v.detail}` : ""}</p>
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}

/** Selector de algoritmo. La llamada la hace la identidad de operador. */
function Switcher({ t, presets, current, busy, onApply, labels, hint, path, operatorRole }: {
  t: Dict; presets: Preset[]; current: string | null; busy: boolean; onApply: (id: string) => void;
  labels?: Record<string, string>; hint: string; path: string; operatorRole: string;
}) {
  const [pick, setPick] = useState<string | null>(null);
  const chosen = pick ?? presets.find((p) => p.id !== current)?.id ?? presets[0].id;
  return (
    <div className="switcher">
      <p className="label">{t.switcher.title}</p>
      <div className="options" role="group" aria-label={t.switcher.title}>
        {presets.map((p) => (
          <button key={p.id} type="button" className="option mono" aria-pressed={p.id === chosen} onClick={() => setPick(p.id)}>
            <span className={`dot t-${toneOf(p.family, p.id)}`} aria-hidden="true" />
            {labels?.[p.id] ?? p.label}
            {p.id === current ? <small> · {t.switcher.current}</small> : null}
          </button>
        ))}
        <button type="button" className="btn btn-sm" disabled={busy} onClick={() => onApply(chosen)}>{t.switcher.apply}</button>
      </div>
      <p className="mono hint">{hint} {t.switcher.who} ({operatorRole}): POST {path}</p>
    </div>
  );
}

function CertDetails({ c, t }: { c: ParsedCert; t: Dict }) {
  return (
    <dl className="kv mono">
      <dt>{t.pki.subject}</dt><dd>{c.subject}</dd>
      <dt>{t.pki.issuer}</dt><dd>{c.issuer}</dd>
      <dt>{t.pki.keyAlg}</dt><dd>{c.publicKeyAlgorithm} · {c.publicKeyBytes} {t.common.bytes}</dd>
      <dt>{t.pki.sigAlg}</dt><dd>{c.signatureAlgorithm} · {c.signatureBytes} {t.common.bytes}</dd>
      <dt>{t.pki.validity}</dt><dd>{c.notBefore} → {c.notAfter}</dd>
      <dt>{t.pki.size}</dt><dd>{c.derBytes} {t.common.bytes}</dd>
      <dt>{t.pki.serial}</dt><dd>{short(c.serial, 47)}</dd>
    </dl>
  );
}

function currentPkiPreset(role: PkiRole | null | undefined): string | null {
  if (!role) return null;
  const pqcIssuer = role.issuerRef === "pqc";
  if (!pqcIssuer) return role.keyType === "ec" ? "classic" : null;
  return role.keyType === "ml-dsa" ? "pqc" : role.keyType === "ec" ? "pqc-chain" : null;
}

function currentSignPreset(k: KeyState | null | undefined): string | null {
  if (!k) return null;
  return SIGN_PRESETS.find((p) => p.id === k.latestLabel || p.label === k.latestLabel || (p.id === "hybrid" && k.latestType === "hybrid"))?.id ?? null;
}

export default function Dashboard() {
  const [lang, setLang] = useState<Lang>("es");
  const [state, setState] = useState<State | null>(null);
  const [down, setDown] = useState<string | null>(null);
  const [tick, setTick] = useState(0);
  const [plaintext, setPlaintext] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, { text: string; bad?: boolean }>>({});
  const [actions, setActions] = useState<Action[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(true);
  const [flash, setFlash] = useState<string | null>(null);
  const [probes, setProbes] = useState<Probe[] | null>(null);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const t = dict[lang];

  useEffect(() => {
    try {
      const saved = localStorage.getItem("lang");
      if (saved === "es" || saved === "en") setLang(saved);
      if (localStorage.getItem("tracePanel") === "closed") setPanelOpen(false);
    } catch {}
    try {
      const past = JSON.parse(sessionStorage.getItem("traceHistory") ?? "[]");
      if (Array.isArray(past) && past.length) { setActions(past); setSelected(past[0].id); }
    } catch {}
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);
  useEffect(() => { try { sessionStorage.setItem("traceHistory", JSON.stringify(actions)); } catch {} }, [actions]);

  const chooseLang = (l: Lang) => {
    setLang(l);
    try { localStorage.setItem("lang", l); } catch {}
  };
  const openPanel = (v: boolean) => {
    setPanelOpen(v);
    try { localStorage.setItem("tracePanel", v ? "open" : "closed"); } catch {}
  };

  const toggleTheme = () => {
    const root = document.documentElement;
    const now = root.dataset.theme ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    const next = now === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("theme", next); } catch {}
  };

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      setState(await res.json());
      setDown(null);
    } catch (err) {
      setDown(err instanceof Error ? err.message : String(err));
    }
  }, []);

  // El estado también puede cambiar desde fuera (el notebook, VSO renovando): se consulta cada 5 s.
  useEffect(() => {
    refresh();
    const poll = setInterval(refresh, 5000);
    const sec = setInterval(() => setTick((n) => n + 1), 1000);
    return () => { clearInterval(poll); clearInterval(sec); };
  }, [refresh]);

  const highlight = (key: string | null) => {
    if (flashTimer.current) clearTimeout(flashTimer.current);
    setFlash(key);
    if (key) flashTimer.current = setTimeout(() => setFlash(null), 3200);
  };

  /**
   * Ejecuta una acción contra la API de la aplicación, guarda la traza de las llamadas a Vault
   * para el panel y resalta lo que ha cambiado en la página.
   */
  async function act<T>(o: {
    zone: string; busy: string; label: string; path: string; body?: Record<string, unknown>; kind: Action["kind"];
    done: (json: T) => { change: string; hl?: string | null };
    /** Seguimiento en vivo de lo que la acción desencadena después (el cambio de rol de PKI). */
    follow?: () => Action["followup"];
  }) {
    setBusy(o.busy);
    setErrors((e) => ({ ...e, [o.zone]: "" }));
    const t0 = performance.now();
    let status = 0;
    let json: Record<string, unknown> = {};
    let error: string | null = null;
    let outcome: { change: string; hl?: string | null } = { change: "" };
    try {
      const res = await fetch(o.path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(o.body ?? {}) });
      status = res.status;
      json = await res.json().catch(() => ({}));
      if (!res.ok) error = String(json.error ?? `HTTP ${res.status}`);
      else outcome = o.done(json as T);
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }
    const { trace, ...rest } = json as { trace?: Step[] } & Record<string, unknown>;
    const action: Action = {
      id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at: new Date().toISOString(), label: o.label, kind: o.kind,
      request: { method: "POST", path: o.path, body: o.body ?? {} }, status, ms: Math.round(performance.now() - t0),
      response: trim(rest), trace: trace ?? [], change: outcome.change, error,
      followup: !error && o.follow ? o.follow() : undefined,
    };
    setActions((a) => [action, ...a].slice(0, HISTORY));
    setSelected(action.id);
    setPanelOpen(true); // cada clic que llega a Vault abre el panel con su flujo
    if (error) setErrors((e) => ({ ...e, [o.zone]: error! }));
    setBusy(null);
    await refresh();
    highlight(error ? null : outcome.hl ?? null);
  }
  const setResult = (id: string, text: string, bad = false) => setResults((r) => ({ ...r, [id]: { text, bad } }));

  const encrypt = () => act<{ entry: EncEntry }>({
    kind: "transit", zone: "enc", busy: "encrypt", label: t.actions.encrypt, path: "/api/encrypt", body: { plaintext: plaintext || t.enc.sample },
    done: (r) => { setPlaintext(""); return { change: t.change.encrypted(r.entry.version, r.entry.algorithm), hl: `enc-${r.entry.id}` }; },
  });
  const decrypt = (e: EncEntry) => act<{ plaintext: string }>({
    kind: "transit", zone: "enc", busy: `d-${e.id}`, label: t.actions.decrypt, path: "/api/decrypt", body: { id: e.id },
    done: (r) => { setResult(e.id, `${t.enc.plaintext}: ${r.plaintext}`); return { change: t.change.decrypted(e.version, e.algorithm), hl: `enc-${e.id}` }; },
  });
  const rewrap = (e: EncEntry) => act<{ entry: EncEntry }>({
    kind: "transit", zone: "enc", busy: `r-${e.id}`, label: t.actions.rewrap, path: "/api/rewrap", body: { id: e.id },
    done: (r) => {
      const same = r.entry.version === e.version;
      setResult(e.id, same ? `${t.enc.rewrapped}: ${t.enc.upToDate} (v${e.version})` : `${t.enc.rewrapped}: v${e.version} ${e.algorithm} → v${r.entry.version} ${r.entry.algorithm}`);
      return { change: same ? t.change.rewrapSame(e.version) : t.change.rewrapped(e.version, e.algorithm, r.entry.version, r.entry.algorithm), hl: `enc-${e.id}` };
    },
  });
  const sign = () => act<{ entry: SignEntry }>({
    kind: "transit", zone: "sign", busy: "sign", label: t.actions.sign, path: "/api/sign", body: { message: message || t.sign.sample },
    done: (r) => { setMessage(""); return { change: t.change.signed(r.entry.version, r.entry.algorithm, r.entry.bytes), hl: `sign-${r.entry.id}` }; },
  });
  const verify = (e: SignEntry, tamper: boolean) => act<{ valid: boolean }>({
    kind: "transit", zone: "sign", busy: `${tamper ? "t" : "v"}-${e.id}`, label: tamper ? t.actions.tamper : t.actions.verify, path: "/api/verify", body: { id: e.id, tamper },
    done: (r) => {
      setResult(e.id, `${tamper ? `${t.sign.tampered}: ` : ""}${r.valid ? `✓ ${t.sign.valid}` : `✗ ${t.sign.invalid}`} (v${e.version} ${e.algorithm})`, !r.valid);
      return { change: t.change.verified(r.valid, e.version, e.algorithm), hl: `sign-${e.id}` };
    },
  });
  type AlgoReply = { previous: { version: number; algorithm: string }; current: { version: number; algorithm: string } };
  const changeAlgorithm = (key: "enc" | "sign", preset: string) => act<AlgoReply>({
    kind: "algorithm", zone: `${key}-op`, busy: `algo-${key}`, label: `${t.actions.algorithm} → ${preset}`, path: "/api/algorithm", body: { key, preset },
    done: (r) => ({ change: t.change.algorithm(r.current.version, r.current.algorithm, r.previous.version, r.previous.algorithm), hl: `ver-${key}-${r.current.version}` }),
  });
  const changePkiRole = (preset: string) => act<{ preset: string }>({
    kind: "pki-role", zone: "pki-op", busy: "pki-role", label: `${t.actions.pkiRole} → ${preset}`, path: "/api/pki-role", body: { preset },
    done: (r) => ({ change: t.change.pkiRole(t.pki.presets[r.preset] ?? r.preset), hl: "pki-role" }),
    follow: () => {
      const c = state?.tls.data?.current ?? null;
      return {
        startedAt: Date.now(), baselineSerial: c?.serial ?? null, preset,
        baseline: c ? { publicKeyAlgorithm: c.publicKeyAlgorithm, signatureAlgorithm: c.signatureAlgorithm, issuer: c.issuer } : null,
      };
    },
  });

  // Tras cambiar el rol de PKI: se espera a que la aplicación sirva un certificado nuevo que encaje con el rol,
  // y entonces se lanza el handshake del consumidor. Todo queda en la acción, para verlo en el panel.
  const pending = actions.find((a) => a.followup && !a.followup.doneAt && !a.followup.timedOut) ?? null;
  const servedNow = state?.tls.data?.current ?? null;
  useEffect(() => {
    if (!pending?.followup) return;
    const f = pending.followup;
    const update = (patch: Partial<NonNullable<Action["followup"]>>) =>
      setActions((all) => all.map((a) => (a.id === pending.id && a.followup ? { ...a, followup: { ...a.followup, ...patch } } : a)));
    if (Date.now() - f.startedAt > 5 * 60_000) { update({ timedOut: true }); return; }
    const c = servedNow;
    const fits = !!c && c.serial !== f.baselineSerial && (
      f.preset === "classic" ? c.signatureFamily === "classical" && c.publicKeyFamily === "classical"
      : f.preset === "pqc-chain" ? c.signatureFamily === "pqc" && c.publicKeyFamily === "classical"
      : c.publicKeyFamily === "pqc");
    if (!fits || !c) return;
    update({ doneAt: Date.now(), cert: { subject: c.subject, issuer: c.issuer, publicKeyAlgorithm: c.publicKeyAlgorithm, signatureAlgorithm: c.signatureAlgorithm, serial: c.serial } });
    fetch("/api/tls-probe", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" })
      .then((r) => r.json())
      .then((j: { probes?: Probe[] }) => { if (j.probes) { setProbes(j.probes); update({ probes: j.probes.map((p) => ({ store: p.store, authorized: p.authorized })) }); } })
      .catch(() => update({ probes: [] }));
  }, [pending?.id, servedNow?.serial, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  // Mientras se espera, el estado se consulta cada 2 s en vez de cada 5.
  useEffect(() => {
    if (!pending) return;
    const fast = setInterval(refresh, 2000);
    return () => clearInterval(fast);
  }, [pending?.id, refresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const probe = () => act<{ probes: Probe[] }>({
    kind: "probe", zone: "probe", busy: "probe", label: t.actions.probe, path: "/api/tls-probe",
    done: (r) => { setProbes(r.probes); return { change: t.change.probe(r.probes.filter((p) => p.authorized).length), hl: "probe" }; },
  });

  const auth = state?.auth.data;
  void tick; // fuerza el repintado de la cuenta atrás
  const remaining = auth?.expireTime ? Math.max(0, Math.round((new Date(auth.expireTime).getTime() - Date.now()) / 1000)) : null;
  const maxSig = Math.max(1, ...(state?.ledger.sign ?? []).map((s) => s.bytes));
  const reachable = state?.vault.reachable && !down;
  const operatorRole = state?.config.k8sOperatorRole ?? "crypto-agility-operator";
  const transit = state?.config.transitMount ?? "transit";
  const pki = state?.pki.data;
  const tls = state?.tls.data;
  const hl = (key: string) => (flash === key ? " flash" : "");

  return (
    <>
      <header className="header">
        <nav className="pill scheme-invert ui" aria-label="Principal">
          <a href="#top" className="home" aria-label={t.nav.home}><Logo /></a>
          <a className="sec" href="#cifrado">{t.nav.enc}</a>
          <a className="sec" href="#firma">{t.nav.sign}</a>
          <a className="sec" href="#certificados">{t.nav.pki}</a>
          <span className="langs" role="group" aria-label={t.nav.lang}>
            {LANGS.map((l) => (
              <button key={l} type="button" aria-pressed={l === lang} onClick={() => chooseLang(l)}>{l.toUpperCase()}</button>
            ))}
          </span>
          <button type="button" className="theme" aria-label={t.nav.theme} title={t.nav.theme} onClick={toggleTheme}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeWidth="2" /><path fill="currentColor" d="M12 3a9 9 0 0 1 0 18z" /></svg>
          </button>
        </nav>
      </header>

      <main id="top">
        <section className="wrap hero">
          <p className="label">{t.hero.label}</p>
          <h1 className="display">{t.hero.title}</h1>
          <p className="intro">{t.hero.intro}</p>
          <p className="mono context"><a href={SOURCE_URL} target="_blank" rel="noopener noreferrer">{t.hero.context}</a></p>

          {/* Estado de la conexión: una tira compacta; el resto, en "detalles". */}
          <div className="card status mono" aria-live="polite">
            <p className="line">
              <span className={`dot ${state ? (reachable ? "ok" : "ko") : ""}`} aria-hidden="true" />
              {!state && !down ? t.status.loading : reachable ? t.status.ok : t.status.ko}
              {down ? ` · ${down}` : ""}
              {state ? ` · ${state.vault.addr.replace(/^https?:\/\//, "")}` : ""}
            </p>
            {auth && (
              <p className="line dim">
                {t.status.role} {auth.role} · {t.status.ttl} {remaining === null ? t.status.noExpiry : remaining === 0 ? t.status.renewing : `${remaining} s`}
              </p>
            )}
            {auth && (
              <details>
                <summary>{t.status.details}</summary>
                <p className="line dim">{t.status.auth}: {auth.method}{auth.method === "kubernetes" ? ` · auth/${auth.mount}/login · ${t.status.logins}: ${auth.logins}` : ""}</p>
                <p className="line dim">{t.status.sa}: {auth.serviceAccount ? `${auth.namespace}/${auth.serviceAccount}` : auth.displayName ?? "—"}</p>
                <p className="line dim">{t.status.policies}: {auth.policies.join(", ")}</p>
                <p className="line dim">{t.status.operator}: {operatorRole}</p>
              </details>
            )}
            {state?.auth.error && <p className="error">{t.common.error}: {state.auth.error}</p>}
          </div>
        </section>

        {/* ---------- 01 Cifrado ---------- */}
        <section id="cifrado" className="wrap section">
          <p className="label">{t.enc.num} · encrypt / decrypt / rewrap</p>
          <h2 className="display">{t.enc.title}</h2>
          <p className="lead">{t.enc.lead}</p>

          <TransitArchitecture t={t} kind="enc" k={state?.enc.data} />

          <div className="card panel">
            <p className="label">{t.common.versions}</p>
            {state?.enc.data ? <Timeline k={state.enc.data} t={t} flash={flash} zone="enc" /> : <p className="empty mono">{state?.enc.error ?? t.status.loading}</p>}
            <Switcher t={t} presets={ENC_PRESETS} current={state?.enc.data?.latestLabel ?? null} busy={busy === "algo-enc"}
              onApply={(id) => changeAlgorithm("enc", id)} hint={t.switcher.transitHint} operatorRole={operatorRole}
              path={`${transit}/keys/${state?.config.encKey ?? "app-data"}/algorithm`} />
            {errors["enc-op"] && <p className="error mono">{t.common.error}: {errors["enc-op"]}</p>}
          </div>

          <div className="card panel">
            <form className="form" onSubmit={(e) => { e.preventDefault(); encrypt(); }}>
              <input value={plaintext} onChange={(e) => setPlaintext(e.target.value)} placeholder={`${t.enc.placeholder} (${t.enc.sample})`} aria-label={t.enc.placeholder} />
              <button className="btn btn-accent" type="submit" disabled={busy === "encrypt"}>{t.enc.action}</button>
            </form>
            {errors.enc && <p className="error mono">{t.common.error}: {errors.enc}</p>}
          </div>

          <div className="card panel">
            <p className="label">{t.common.ledger}</p>
            {!state?.ledger.enc.length ? <p className="empty">{t.enc.empty}</p> : (
              <ul className="ledger">
                {state.ledger.enc.map((e) => (
                  <li key={e.id} className={hl(`enc-${e.id}`).trim()}>
                    <div className="rowhead">
                      <Chip family={e.family} algorithm={e.algorithm}>v{e.version} · {e.algorithm}</Chip>
                      <span className="mono">{clock(e.createdAt)}</span>
                      {e.rewraps.map((r, i) => <span key={i} className="mono">rewrap v{r.fromVersion} {r.fromAlgorithm} → v{r.toVersion}</span>)}
                      <span className="actions">
                        <button className="btn btn-sm" type="button" disabled={busy === `d-${e.id}`} onClick={() => decrypt(e)}>{t.enc.decrypt}</button>
                        <button className="btn btn-sm" type="button" disabled={busy === `r-${e.id}`} onClick={() => rewrap(e)}>{t.enc.rewrap}</button>
                      </span>
                    </div>
                    <p className="mono blob">{short(e.ciphertext, 96)}</p>
                    {results[e.id] && <p className={`mono result${results[e.id].bad ? " bad" : ""}`}>{results[e.id].text}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* ---------- 02 Firma ---------- */}
        <section id="firma" className="wrap section">
          <p className="label">{t.sign.num} · sign and verify</p>
          <h2 className="display">{t.sign.title}</h2>
          <p className="lead">{t.sign.lead}</p>

          <TransitArchitecture t={t} kind="sign" k={state?.sign.data} />

          <div className="card panel">
            <p className="label">{t.common.versions}</p>
            {state?.sign.data ? <Timeline k={state.sign.data} t={t} flash={flash} zone="sign" /> : <p className="empty mono">{state?.sign.error ?? t.status.loading}</p>}
            <Switcher t={t} presets={SIGN_PRESETS} current={currentSignPreset(state?.sign.data)} busy={busy === "algo-sign"}
              onApply={(id) => changeAlgorithm("sign", id)} hint={t.switcher.transitHint} operatorRole={operatorRole}
              path={`${transit}/keys/${state?.config.signKey ?? "app-sign"}/algorithm`} />
            {errors["sign-op"] && <p className="error mono">{t.common.error}: {errors["sign-op"]}</p>}
          </div>

          <div className="card panel">
            <form className="form" onSubmit={(e) => { e.preventDefault(); sign(); }}>
              <input value={message} onChange={(e) => setMessage(e.target.value)} placeholder={`${t.sign.placeholder} (${t.sign.sample})`} aria-label={t.sign.placeholder} />
              <button className="btn btn-accent" type="submit" disabled={busy === "sign"}>{t.sign.action}</button>
            </form>
            {errors.sign && <p className="error mono">{t.common.error}: {errors.sign}</p>}
          </div>

          <div className="card panel">
            <p className="label">{t.common.ledger}</p>
            {!state?.ledger.sign.length ? <p className="empty">{t.sign.empty}</p> : (
              <ul className="ledger">
                {state.ledger.sign.map((e) => (
                  <li key={e.id} className={hl(`sign-${e.id}`).trim()}>
                    <div className="rowhead">
                      <Chip family={e.family} algorithm={e.algorithm}>v{e.version} · {e.algorithm}</Chip>
                      <span className="mono">{clock(e.createdAt)} · {t.sign.message}: {short(e.message, 40)}</span>
                      <span className="actions">
                        <button className="btn btn-sm" type="button" disabled={busy === `v-${e.id}`} onClick={() => verify(e, false)}>{t.sign.verify}</button>
                        <button className="btn btn-sm" type="button" disabled={busy === `t-${e.id}`} onClick={() => verify(e, true)}>{t.sign.tamper}</button>
                      </span>
                    </div>
                    <p className="mono blob">{short(e.signature, 96)}</p>
                    <div className="bar" role="img" aria-label={`${t.sign.size}: ${e.bytes} ${t.common.bytes}`}>
                      <span style={{ width: `${Math.max(1.5, (e.bytes / maxSig) * 100)}%` }} />
                    </div>
                    <p className="mono blob">{t.sign.size}: {e.bytes.toLocaleString(lang)} {t.common.bytes}</p>
                    {results[e.id] && <p className={`mono result${results[e.id].bad ? " bad" : ""}`}>{results[e.id].text}</p>}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* ---------- 03 Certificados ---------- */}
        <section id="certificados" className="wrap section">
          <p className="label">{t.pki.num} · pki/issue/{pki?.roleName ?? "app"} · vault secrets operator · tls</p>
          <h2 className="display">{t.pki.title}</h2>
          <p className="lead">{t.pki.lead}</p>

          <CertArchitecture t={t} issuerRef={pki?.role?.issuerRef} keyType={pki?.role ? (pki.role.parameterSet || pki.role.keyType) : undefined} served={tls?.current?.publicKeyAlgorithm} />

          <div className="card panel">
            <p className="label">{t.pki.issuers}</p>
            {state?.pki.error && <p className="error mono">{t.common.error}: {state.pki.error}</p>}
            {pki && !pki.issuers.length && <p className="empty">{t.pki.noIssuers}</p>}
            <div className="issuers">
              {pki?.issuers.map((i) => {
                const retired = !i.usage.includes("issuing-certificates");
                return (
                  <div key={i.id} className={`issuer${retired ? " retired" : ""}`}>
                    <h3 className="ui">{i.name}</h3>
                    {i.cert && <span><span className={`sticker s-${toneOf(i.cert.publicKeyFamily)}`}>{i.cert.publicKeyAlgorithm}</span></span>}
                    {i.cert && <p className="mono">{i.cert.subject} · {i.cert.selfSigned ? t.pki.selfSigned : `${t.pki.signedBy} ${i.cert.issuer} (${i.cert.signatureAlgorithm})`}</p>}
                    {i.cert && <p className="mono">{t.pki.validUntil} {day(i.cert.notAfter)} · {i.cert.derBytes} {t.common.bytes}</p>}
                    <p className="mono">{t.pki.usage}: {retired ? t.pki.retired : i.usage.join(", ")}{i.isDefault ? ` · ${t.pki.default}` : ""}</p>
                  </div>
                );
              })}
            </div>
          </div>

          <div className={`card panel${hl("pki-role")}`}>
            <p className="label">{t.pki.role}</p>
            {pki?.role && (
              <p className="mono keyline">
                {pki.mount}/issue/<b>{pki.roleName}</b> · {t.pki.keyType} <b>{pki.role.keyType}{pki.role.keyType === "ml-dsa" && pki.role.parameterSet ? ` (${pki.role.parameterSet})` : pki.role.keyBits ? ` ${pki.role.keyBits}` : ""}</b> · {t.pki.issuerRef} <b>{pki.role.issuerRef}</b> · cn <b>{pki.commonName}</b> · ttl <b>{pki.role.ttl} s</b>
              </p>
            )}
            <Switcher t={t} presets={PKI_PRESETS} current={currentPkiPreset(pki?.role)} busy={busy === "pki-role"} labels={t.pki.presets}
              onApply={changePkiRole} hint={t.pki.roleHint} operatorRole={operatorRole} path={`${pki?.mount ?? "pki"}/roles/${pki?.roleName ?? "app"}`} />
            {errors["pki-op"] && <p className="error mono">{t.common.error}: {errors["pki-op"]}</p>}
          </div>

          <div className="card panel">
            <p className="label">{t.pki.served} :{tls?.port ?? 3443} · {t.pki.servedBy}</p>
            {state?.tls.error && <p className="error mono">{t.common.error}: {state.tls.error}</p>}
            {!tls?.current ? <p className="empty">{t.pki.noTls}</p> : (
              <>
                <div className="rowhead certhead">
                  <Chip family={tls.current.publicKeyFamily}>{t.pki.keyAlg}: {tls.current.publicKeyAlgorithm}</Chip>
                  <Chip family={tls.current.signatureFamily}>{t.pki.sigAlg}: {tls.current.signatureAlgorithm}</Chip>
                  <span className="mono">{t.pki.loaded} {clock(tls.current.loadedAt)}</span>
                </div>
                <CertDetails c={tls.current} t={t} />
                <p className="mono blob">{t.pki.chain}: {[tls.current.subject, ...tls.chain.map((x) => `${x.subject} (${x.publicKeyAlgorithm}, ${t.pki.signedBy} ${x.issuer})`)].join(" ← ")}</p>
              </>
            )}
          </div>

          <div className="card panel">
            <p className="label">{t.pki.history}</p>
            {!tls?.history.length ? <p className="empty">{t.pki.noTls}</p> : (
              <ul className="ledger compact">
                {tls.history.map((c, i) => (
                  <li key={c.id}>
                    <div className="rowhead">
                      <Chip family={c.publicKeyFamily}>{t.pki.keyAlg}: {c.publicKeyAlgorithm}</Chip>
                      <Chip family={c.signatureFamily}>{t.pki.sigAlg}: {c.signatureAlgorithm}</Chip>
                      <span className="mono">{clock(c.loadedAt)} · {c.issuer} · {c.derBytes} {t.common.bytes} · {short(c.serial, 17)}{i === 0 ? ` · ${t.common.latest}` : ""}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className={`card panel${hl("probe")}`}>
            <p className="label">{t.pki.consumer}</p>
            <p className="hintp">{t.pki.consumerHint}</p>
            <button className="btn btn-accent" type="button" disabled={busy === "probe"} onClick={probe}>{t.pki.probe}</button>
            {errors.probe && <p className="error mono">{t.common.error}: {errors.probe}</p>}
            {!probes ? <p className="empty probe-empty">{t.pki.noProbe}</p> : (
              <ul className="ledger compact probes">
                {probes.map((p) => (
                  <li key={p.store}>
                    <div className="rowhead">
                      <span className="ui">{t.pki.stores[p.store] ?? p.store}</span>
                      <span className={`mono result${p.authorized ? "" : " bad"}`}>{p.authorized ? `✓ ${t.pki.okChain}` : `✗ ${t.pki.koChain}${p.error ? `: ${p.error}` : ""}`}</span>
                    </div>
                    <p className="mono blob">
                      {p.protocol ?? "—"}{p.cipher ? ` · ${p.cipher}` : ""}{p.leaf ? ` · ${t.pki.keyAlg} ${p.leaf.publicKeyAlgorithm} · ${t.pki.sigAlg} ${p.leaf.signatureAlgorithm}` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>


      <ToTop label={t.panel.toTop} />
      <TracePanel now={Date.now()} t={t} actions={actions} selectedId={selected} onSelect={setSelected} open={panelOpen} setOpen={openPanel} />
    </>
  );
}
