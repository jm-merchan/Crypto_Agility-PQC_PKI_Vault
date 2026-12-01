"use client";

import { useEffect, useRef, useState } from "react";

/** Volver arriba: aparece tras media pantalla de scroll y su anillo se llena con el progreso de la página (como en merchan.info). */
export default function ToTop({ label }: { label: string }) {
  const ring = useRef<SVGCircleElement>(null);
  const [on, setOn] = useState(false);

  useEffect(() => {
    let queued = false;
    const update = () => {
      queued = false;
      const max = document.documentElement.scrollHeight - window.innerHeight;
      const p = max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0;
      if (ring.current) ring.current.style.strokeDashoffset = String(100 - p * 100);
      setOn(window.scrollY > window.innerHeight / 2);
    };
    const queue = () => { if (!queued) { queued = true; requestAnimationFrame(update); } };
    addEventListener("scroll", queue, { passive: true });
    addEventListener("resize", queue);
    update();
    return () => { removeEventListener("scroll", queue); removeEventListener("resize", queue); };
  }, []);

  return (
    <button className={`totop${on ? " on" : ""}`} type="button" aria-label={label} title={label} onClick={() => window.scrollTo({ top: 0 })}>
      <svg viewBox="0 0 44 44" aria-hidden="true">
        <circle className="track" cx="22" cy="22" r="21" />
        <circle className="ring" ref={ring} cx="22" cy="22" r="21" pathLength={100} />
        <path className="arrow" d="M22 29V15m-6 6 6-6 6 6" />
      </svg>
    </button>
  );
}
