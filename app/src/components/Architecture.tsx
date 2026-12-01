"use client";

import { useEffect, useRef, useState } from "react";
import { ICONS, NONZERO, type IconName } from "@/lib/icons";

// Lienzo de los diagramas de arquitectura, portado del sitio (site/src/components/diagrams/Architecture.astro):
// pocos nodos con icono, nombre y una o dos líneas; zonas que los agrupan; flechas rotuladas con lo que viaja.
// Sin bordes: las cajas se delimitan alternando los tonos bg y surface. Ancho fijo de 960 y,
// como mucho, un elemento naranja (`accent` en una flecha).

export interface Group {
  x: number; y: number; w: number; h: number;
  name: string; icon?: IconName;
  /** Color de pegatina del producto y si su texto va en claro. */
  sticker: "yellow" | "blue" | "purple" | "teal" | "green"; light?: boolean;
}
/** Caja dentro de una zona que agrupa varios nodos bajo un rótulo (un secrets engine de Vault: Transit, PKI). */
export interface Box { x: number; y: number; w: number; h: number; name: string }
export interface Node {
  x: number; y: number; w: number; h: number;
  /** Icono centrado sobre el nombre. Con varios, una fila de iconos (una aplicación en cualquier lenguaje). */
  icon?: IconName | IconName[]; name: string;
  /** Una o dos líneas cortas en mono. */
  sub?: string[];
  /** `surface` cuando el nodo va fuera de una zona, sobre el fondo de la página. */
  tone?: "surface";
  /** Paso en el que aparece: el nodo sale cuando termina de dibujarse la flecha con ese dígito. Sin él, está desde el principio. */
  step?: number;
}
export interface Edge {
  /** Tramos horizontales y verticales; la punta va en el último punto. */
  points: [number, number][];
  label?: string[]; at?: [number, number]; anchor?: "start" | "middle" | "end";
  accent?: boolean;
  /** Curva en vez de codos: los dos puntos de control de una Bézier entre el primer y el último punto. El segundo debe quedar en la vertical u horizontal del destino. */
  curve?: [[number, number], [number, number]];
  /** Respuesta: línea discontinua y apagada. */
  reply?: boolean;
  /** Dígito de paso sobre la flecha (coincide con la lista de debajo) y dónde va; por defecto, a mitad del primer tramo. */
  n?: number; nAt?: [number, number];
}

/** Segundos entre un paso y el siguiente al dibujar el diagrama. */
const STEP = 0.9;

const W = 960, HEAD = 11;

export default function Architecture({ title, height, groups, boxes = [], nodes, edges, replay }: { title: string; height: number; groups: Group[]; boxes?: Box[]; nodes: Node[]; edges: Edge[]; replay: string }) {
  // Las flechas se dibujan paso a paso, en el orden de sus dígitos, cuando el diagrama entra en pantalla.
  // Una flecha sin dígito sale con el paso de la anterior. `run` cambia para repetir la animación.
  const ref = useRef<HTMLDivElement>(null);
  const [play, setPlay] = useState(false);
  const [run, setRun] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setPlay(true); return; }
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { setPlay(true); io.disconnect(); } }, { threshold: 0.35 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  let step = 0;
  const steps = edges.map((e) => (step = e.n ?? step));
  const first = Math.min(...steps.filter((n) => n > 0), 1);

  return (
    <div className={`diagram anim${play ? " play" : ""}`} ref={ref}>
      <button type="button" className="btn btn-sm btn-accent dg-replay" onClick={() => { setPlay(true); setRun((r) => r + 1); }}>{replay}</button>
      <svg viewBox={`0 0 ${W} ${height}`} role="img" aria-label={title}>
        {groups.map((g, i) => {
          const sw = g.name.length * 8.6 + 28 + (g.icon ? 20 : 0);
          const ink = g.light ? "dg-sticker-ink is-light" : "dg-sticker-ink";
          return (
            <g key={i}>
              <rect className="dg-zone" x={g.x} y={g.y} width={g.w} height={g.h} rx={22} />
              <g transform={`rotate(-2 ${g.x + 22 + sw / 2} ${g.y + 32})`}>
                <rect x={g.x + 22} y={g.y + 18} width={sw} height={28} rx={14} fill={`var(--color-sticker-${g.sticker})`} />
                {g.icon && <svg x={g.x + 33} y={g.y + 25} width={14} height={14} viewBox="0 0 24 24"><path d={ICONS[g.icon]} fillRule="evenodd" className={ink} /></svg>}
                <text className={`dg-sticker ${ink}`} x={g.x + 22 + (g.icon ? 31 : 14)} y={g.y + 37}>{g.name}</text>
              </g>
            </g>
          );
        })}

        {boxes.map((b, i) => (
          <g key={i}>
            <rect className="dg-inner" x={b.x} y={b.y} width={b.w} height={b.h} rx={18} />
            <text className="dg-mono dg-2 dg-cap" x={b.x + 16} y={b.y + 19}>{b.name.toUpperCase()}</text>
          </g>
        ))}

        {edges.map((e, i) => {
          const [x2, y2] = e.points[e.points.length - 1];
          const [x1, y1] = e.curve ? e.curve[1] : e.points[e.points.length - 2];
          const dx = Math.sign(x2 - x1), dy = Math.sign(y2 - y1);
          const bx = x2 - dx * HEAD, by = y2 - dy * HEAD;
          const head = dy !== 0 ? `${x2},${y2} ${bx - 5.5},${by} ${bx + 5.5},${by}` : `${x2},${y2} ${bx},${by - 5.5} ${bx},${by + 5.5}`;
          const line = [...e.points.slice(0, -1), [bx, by]].map((p) => p.join(",")).join(" ");
          return (
            <g key={`${run}-${i}`} className="dg-edge" style={{ animationDelay: `${Math.max(0, steps[i] - first) * STEP}s` }}>
              {e.curve
                ? <path className={`dg-arrow${e.accent ? " is-accent" : ""}${e.reply ? " is-reply" : " is-draw"}`} pathLength={e.reply ? undefined : 1}
                    d={`M${e.points[0].join(",")} C${e.curve[0].join(",")} ${e.curve[1].join(",")} ${bx},${by}`} style={{ animationDelay: `${Math.max(0, steps[i] - first) * STEP}s` }} />
                : <polyline className={`dg-arrow${e.accent ? " is-accent" : ""}${e.reply ? " is-reply" : " is-draw"}`} points={line} pathLength={e.reply ? undefined : 1}
                    style={{ animationDelay: `${Math.max(0, steps[i] - first) * STEP}s` }} />}
              <polygon className={e.accent ? "dg-accent" : e.reply ? "dg-head is-reply" : "dg-head"} points={head} />
              {e.label && e.at && e.label.map((l, j) => (
                <text key={j} className={`dg-mono${j > 0 ? " dg-2" : ""}`} x={e.at![0]} y={e.at![1] + j * 16} textAnchor={e.anchor ?? "start"}>{l}</text>
              ))}
              {e.n != null && (() => {
                const [nx, ny] = e.nAt ?? [(e.points[0][0] + e.points[1][0]) / 2, (e.points[0][1] + e.points[1][1]) / 2];
                return (
                  <g>
                    <circle className={e.accent ? "dg-accent" : "dg-num"} cx={nx} cy={ny} r={11} />
                    <text className={e.accent ? "dg-num-ink is-accent" : "dg-num-ink"} x={nx} y={ny + 4.5} textAnchor="middle">{e.n}</text>
                  </g>
                );
              })()}
            </g>
          );
        })}

        {nodes.map((n, i) => {
          const sub = n.sub ?? [];
          // Bloque icono + nombre + líneas, centrado en vertical dentro del nodo.
          const icons = n.icon ? [n.icon].flat() : [];
          const block = (icons.length ? 34 : 0) + 16 + sub.length * 17;
          const top = n.y + (n.h - block) / 2;
          const cx = n.x + n.w / 2;
          return (
            <g key={n.step != null ? `${run}-${i}` : i} className={n.step != null ? "dg-edge" : undefined}
              style={n.step != null ? { animationDelay: `${Math.max(0, n.step - first) * STEP + 0.55}s` } : undefined}>
              <rect className={n.tone === "surface" ? "dg-zone" : "dg-box"} x={n.x} y={n.y} width={n.w} height={n.h} rx={14} />
              {icons.map((ic, j) => (
                <svg key={ic} x={cx - (icons.length * 38 - 12) / 2 + j * 38} y={top} width={26} height={26} viewBox="0 0 24 24">
                  <path className="dg-icon" fillRule={NONZERO.has(ic) ? "nonzero" : "evenodd"} d={ICONS[ic]} />
                </svg>
              ))}
              <text className="dg-ui" x={cx} y={top + (icons.length ? 34 : 0) + 13} textAnchor="middle">{n.name}</text>
              {sub.map((l, j) => <text key={j} className="dg-mono dg-2" x={cx} y={top + (icons.length ? 34 : 0) + 34 + j * 17} textAnchor="middle">{l}</text>)}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
