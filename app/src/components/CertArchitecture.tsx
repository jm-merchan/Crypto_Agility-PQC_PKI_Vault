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

  const groups: Group[] = [
    { x: 40, y: 150, w: 880, h: 200, name: "Vault", icon: "vault", sticker: "yellow" },
    { x: 40, y: 430, w: 880, h: 176, name: "Kubernetes", icon: "kubernetes", sticker: "blue", light: true },
  ];
  // Tres columnas de 210 con huecos de 101: caben los rótulos de las flechas horizontales.
  // El rol y las dos CA viven en el secrets engine PKI.
  const boxes: Box[] = [{ x: 52, y: 206, w: 856, h: 132, name: "PKI" }];
  const nodes: Node[] = [
    { x: 64, y: 16, w: 210, h: 64, name: a.operator, sub: [a.operatorSub], tone: "surface" },
    { x: 64, y: 236, w: 210, h: 90, name: a.role, sub: ["pki/issue/app", issuerRef ? `${issuerRef} · ${keyType ?? "?"}` : a.roleSub] },
    { x: 375, y: 236, w: 210, h: 90, name: a.classic, sub: ["EC P-256", classicOn ? a.inUse : a.idle] },
    { x: 686, y: 236, w: 210, h: 90, name: a.pqc, sub: ["ML-DSA-65", pqcOn ? a.inUse : a.idle], step: 3 }, // aparece con la flecha 3, la que llega a ella
    { x: 64, y: 492, w: 210, h: 90, icon: "vault", name: "Vault Secrets Operator", sub: [a.vsoSub] },
    { x: 375, y: 492, w: 210, h: 90, icon: "kubernetes", name: "Secret", sub: ["tls.crt · tls.key"] },
    { x: 686, y: 492, w: 210, h: 90, icon: "nextjs", name: a.app, sub: [served ? `${a.serves} ${served}` : "HTTPS :3443"] },
    { x: 686, y: 656, w: 210, h: 84, icon: "client", name: a.client, sub: [a.clientSub], tone: "surface" },
  ];
  const edges: Edge[] = [
    // 1 · Estado inicial: el rol firma con la CA clásica. La CA que no se usa ahora va en discontinuo.
    { points: [[274, 281], [375, 281]], reply: !classicOn && !!issuerRef, n: 1 },
    // 2 · El cambio: el operador reconfigura el rol. Es el elemento naranja.
    { points: [[230, 80], [230, 236]], accent: true, label: [a.eChange, "issuer_ref · key_type"], at: [258, 108], n: 2, nAt: [230, 112] },
    // 3 · Estado final: el mismo rol firma con la CA poscuántica.
    // Va en curva por encima de la CA clásica: salta de una CA a la otra, no es un cable más.
    { points: [[274, 260], [791, 236]], curve: [[340, 182], [791, 142]], reply: !pqcOn, n: 3, nAt: [557, 184] },
    // 4-6 · Lo que pasa después sin que nadie más intervenga.
    { points: [[215, 492], [215, 326]], label: ["POST pki/issue/app", a.eEvery], at: [196, 372], anchor: "end", n: 4, nAt: [215, 410] },
    { points: [[250, 326], [250, 492]], reply: true, label: [a.eCert, a.eTtl], at: [262, 372] },
    { points: [[274, 537], [375, 537]], label: [a.eWrites], at: [324, 518], anchor: "middle", n: 5 },
    { points: [[585, 537], [686, 537]], label: [a.eMounts], at: [635, 524], anchor: "middle" },
    { points: [[791, 656], [791, 582]], label: [a.eTls], at: [811, 634], n: 6, nAt: [791, 630] },
  ];

  return (
    <figure className="arch">
      <Architecture replay={a.replay} title={a.title} height={756} groups={groups} boxes={boxes} nodes={nodes} edges={edges} />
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
