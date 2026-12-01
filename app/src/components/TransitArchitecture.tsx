import type { Dict } from "@/lib/i18n";
import type { KeyState } from "@/lib/transit";
import Architecture, { type Box, type Edge, type Group, type Node } from "./Architecture";

/**
 * Arquitectura de cifrado o firma: la aplicación llama siempre a la misma clave; el operador crea
 * una versión nueva con otro algoritmo; la misma llamada pasa a usar esa versión y lo anterior sigue valiendo.
 * Los dígitos de las flechas son: 1 estado inicial, 2 el cambio, 3 estado final, 4 lo antiguo sigue funcionando.
 * La caja de la versión nueva aparece con la flecha 2, que es la que la crea.
 * Las dos versiones que se pintan son las reales: la anterior a la vigente y la vigente.
 */
export default function TransitArchitecture({ t, kind, k }: { t: Dict; kind: "enc" | "sign"; k?: KeyState | null }) {
  const a = t.arch;
  const enc = kind === "enc";
  const name = k?.name ?? (enc ? "app-data" : "app-sign");
  const op = enc ? "encrypt" : "sign";
  const versions = k?.versions ?? [];
  const latest = versions[versions.length - 1];
  // Con una sola versión todavía no ha habido cambio: la "siguiente" es un hueco por rellenar.
  const changed = versions.length > 1;
  const before = changed ? versions[versions.length - 2] : latest;
  const after = changed ? latest : null;
  const vb = before ? `v${before.version}` : "v1", va = after ? `v${after.version}` : `v${(before?.version ?? 1) + 1}`;

  const groups: Group[] = [
    { x: 40, y: 150, w: 260, h: 270, name: "Kubernetes", icon: "kubernetes", sticker: "blue", light: true },
    { x: 460, y: 150, w: 460, h: 270, name: "Vault", icon: "vault", sticker: "yellow" },
  ];
  // Las versiones de la clave viven en el secrets engine Transit.
  const boxes: Box[] = [{ x: 472, y: 210, w: 436, h: 152, name: "Transit" }];
  const nodes: Node[] = [
    { x: 708, y: 16, w: 188, h: 64, name: a.operator, sub: [a.operatorSub], tone: "surface" },
    { x: 64, y: 240, w: 212, h: 110, icon: "nextjs", name: a.app, sub: [`transit/${op}/${name}`, a.appSub] },
    { x: 484, y: 240, w: 200, h: 110, name: `${vb} · ${before?.label ?? "…"}`, sub: [`${a.key} ${name}`, changed ? a.verBefore : a.verNow] },
    { x: 708, y: 240, w: 188, h: 110, name: after ? `${va} · ${after.label}` : `${va} · ?`, sub: [`${a.key} ${name}`, after ? a.verNow : a.verNext], step: 2 },
  ];
  const edges: Edge[] = [
    // 1 · Estado inicial: la llamada devuelve un resultado de la versión anterior.
    { points: [[276, 268], [484, 268]], label: [enc ? a.encrypt : a.sign, `vault:${vb}:…`], at: [404, 240], anchor: "middle", n: 1, nAt: [318, 268] },
    // 2 · El cambio: el operador crea la versión nueva. Es el elemento naranja.
    { points: [[802, 80], [802, 240]], accent: true, label: [`keys/${name}/algorithm`, after ? `type=${after.type}` : "type=…"], at: [780, 108], anchor: "end", n: 2, nAt: [802, 112] },
    // 3 · Estado final: la misma llamada, ahora con la versión nueva.
    { points: [[170, 350], [170, 392], [802, 392], [802, 350]], reply: !changed, label: [a.same, `vault:${va}:…`], at: [404, 412], anchor: "middle", n: 3, nAt: [318, 392] },
    // 4 · Lo anterior sigue valiendo.
    { points: [[484, 318], [276, 318]], reply: true, label: [enc ? a.stillDec : a.stillVer], at: [404, 338], anchor: "middle", n: 4, nAt: [318, 318] },
  ];

  return (
    <figure className="arch">
      <Architecture replay={a.replay} title={enc ? a.tTitleEnc : a.tTitleSign} height={450} groups={groups} boxes={boxes} nodes={nodes} edges={edges} />
      <figcaption>
        <ol>
          <li><b>{a.initial}</b> {enc ? a.t1Enc : a.t1Sign} <span className="mono">{vb} · {before?.label ?? "…"}</span>.</li>
          <li><b>{a.change}</b> {changed ? a.t2 : a.t2Pending}</li>
          <li><b>{a.final}</b> {enc ? a.t3Enc : a.t3Sign} <span className="mono">{va}{after ? ` · ${after.label}` : ""}</span>.</li>
          <li>{enc ? a.t4Enc : a.t4Sign}</li>
        </ol>
      </figcaption>
    </figure>
  );
}
