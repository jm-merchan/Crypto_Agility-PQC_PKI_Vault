import type { Dict } from "@/lib/i18n";
import Architecture, { type Box, type Edge, type Group, type Node } from "./Architecture";

/**
 * Arquitectura del ejemplo de certificados: quién decide el algoritmo (el rol de PKI), quién pide el
 * certificado (VSO), dónde acaba (un Secret que monta la aplicación) y quién lo valida (un cliente TLS).
 * Los datos vivos (CA y tipo de clave del rol, algoritmo servido ahora) se pintan dentro de los nodos.
 */
export default function CertArchitecture({ t, issuerRef, keyType, served }: { t: Dict; issuerRef?: string; keyType?: string; served?: string }) {
  const a = t.arch;
  const classicOn = issuerRef === "classic", pqcOn = issuerRef === "pqc";

  // Misma estructura que los diagramas de Transit, de izquierda a derecha: quien consume a la izquierda (Kubernetes),
  // Vault a la derecha con las dos CA apiladas dentro de PKI, y el operador debajo de Vault.
  const groups: Group[] = [
    { x: 24, y: 24, w: 300, h: 490, name: "Kubernetes", icon: "kubernetes", sticker: "blue", light: true },
    { x: 520, y: 24, w: 416, h: 346, name: "Vault", icon: "vault", sticker: "yellow" },
  ];
  // El rol y las dos CA viven en el secrets engine PKI.
  const boxes: Box[] = [{ x: 532, y: 78, w: 392, h: 280, name: "PKI" }];
  const nodes: Node[] = [
    { x: 48, y: 114, w: 252, h: 96, icon: "vault", name: "Vault Secrets Operator", sub: [a.vsoSub] },
    { x: 48, y: 266, w: 252, h: 84, icon: "kubernetes", name: "Secret", sub: ["tls.crt · tls.key"] },
    { x: 48, y: 406, w: 252, h: 84, icon: "nextjs", name: a.app, sub: [served ? `${a.serves} ${served}` : "HTTPS :3443"] },
    { x: 48, y: 578, w: 252, h: 64, name: a.client, sub: [a.clientSub], tone: "surface" },
    { x: 544, y: 114, w: 156, h: 232, name: a.role, sub: ["pki/issue/app", issuerRef ? `${issuerRef} · ${keyType ?? "?"}` : a.roleSub] },
    { x: 748, y: 114, w: 164, h: 96, name: a.classic, sub: ["EC P-256", classicOn ? a.inUse : a.idle] },
    { x: 748, y: 250, w: 164, h: 96, name: a.pqc, sub: ["ML-DSA-65", pqcOn ? a.inUse : a.idle], step: 3 }, // aparece con la flecha 3, la que llega a ella
    { x: 532, y: 446, w: 188, h: 64, name: a.operator, sub: [a.operatorSub], tone: "surface" },
  ];
  const edges: Edge[] = [
    // 1 · Estado inicial: el rol firma con la CA root clásica. La CA que no se usa ahora va en discontinuo.
    { points: [[700, 162], [748, 162]], reply: !classicOn && !!issuerRef, n: 1, nAt: [720, 162] },
    // 2 · El cambio: el operador reconfigura el rol. Es el elemento naranja.
    { points: [[626, 446], [626, 346]], accent: true, label: [a.eChange, "issuer_ref · key_type"], at: [650, 394], n: 2, nAt: [626, 412] },
    // 3 · Estado final: el mismo rol firma con la CA root poscuántica.
    { points: [[700, 298], [748, 298]], reply: !pqcOn, n: 3, nAt: [720, 298] },
    // 4-6 · Lo que pasa después sin que nadie más intervenga.
    { points: [[300, 146], [544, 146]], label: ["POST pki/issue/app", a.eEvery], at: [432, 112], anchor: "middle", n: 4, nAt: [338, 146] },
    { points: [[544, 186], [300, 186]], reply: true, label: [a.eCert, a.eTtl], at: [432, 208], anchor: "middle" },
    { points: [[174, 210], [174, 266]], label: [a.eWrites], at: [196, 240], n: 5, nAt: [174, 232] },
    { points: [[174, 350], [174, 406]], label: [a.eMounts], at: [196, 380] },
    { points: [[174, 578], [174, 490]], label: [a.eTls], at: [196, 550], n: 6, nAt: [174, 546] },
  ];

  return (
    <figure className="arch">
      <Architecture replay={a.replay} title={a.title} height={666} groups={groups} boxes={boxes} nodes={nodes} edges={edges} />
      <figcaption>
        <ol>
          <li><b>{a.initial}</b> {a.s1}</li>
          <li><b>{a.change}</b> {a.s2}</li>
          <li><b>{a.final}</b> {a.s3}</li>
          <li>{a.s4}</li>
          <li>{a.s5}</li>
          <li>{a.s6}</li>
        </ol>
      </figcaption>
    </figure>
  );
}
