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

  // La aplicación va suelta, sin zona, y con varios lenguajes: da igual dónde se ejecute y en qué esté escrita.
  const groups: Group[] = [
    { x: 520, y: 24, w: 400, h: 346, name: "Vault", icon: "vault", sticker: "yellow" },
  ];
  // Las versiones de la clave viven en el secrets engine Transit, apiladas: la anterior arriba y la vigente debajo.
  const boxes: Box[] = [{ x: 532, y: 78, w: 376, h: 280, name: "Transit" }];
  const nodes: Node[] = [
    { x: 64, y: 114, w: 232, h: 232, tone: "surface", icon: ["nextjs", "go", "rust", "python"], name: a.app, sub: [`transit/${op}/${name}`, a.appSub] },
    { x: 544, y: 114, w: 352, h: 96, name: `${vb} · ${before?.label ?? "…"}`, sub: [`${a.key} ${name}`, changed ? a.verBefore : a.verNow] },
    { x: 544, y: 250, w: 352, h: 96, name: after ? `${va} · ${after.label}` : `${va} · ?`, sub: [`${a.key} ${name}`, after ? a.verNow : a.verNext], step: 2 },
    // El operador va debajo de Vault: su flecha sube hasta la versión nueva.
    { x: 626, y: 446, w: 188, h: 64, tone: "surface", name: a.operator, sub: [a.operatorSub] },
  ];
  const edges: Edge[] = [
    // 1 · Estado inicial: la llamada devuelve un resultado de la versión anterior.
    { points: [[296, 146], [544, 146]], label: [enc ? a.encrypt : a.sign, `vault:${vb}:…`], at: [432, 112], anchor: "middle", n: 1, nAt: [334, 146] },
    // 2 · El cambio: el operador crea la versión nueva. Es el elemento naranja.
    { points: [[720, 446], [720, 346]], accent: true, label: [`keys/${name}/algorithm`, after ? `type=${after.type}` : "type=…"], at: [744, 394], n: 2, nAt: [720, 412] },
    // 3 · Estado final: la misma llamada, ahora con la versión nueva.
    { points: [[296, 298], [544, 298]], reply: !changed, label: [a.same, `vault:${va}:…`], at: [432, 264], anchor: "middle", n: 3, nAt: [334, 298] },
    // 4 · Lo anterior sigue valiendo.
    { points: [[544, 186], [296, 186]], reply: true, label: [enc ? a.stillDec : a.stillVer], at: [432, 208], anchor: "middle", n: 4, nAt: [334, 186] },
  ];

  return (
    <figure className="arch">
      <Architecture replay={a.replay} title={enc ? a.tTitleEnc : a.tTitleSign} height={534} groups={groups} boxes={boxes} nodes={nodes} edges={edges} />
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
