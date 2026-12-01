// Siglas del logotipo (> jmm). Trazos de brand/logo/logo.json; la "j" va en naranja.
const initials = {
  viewBox: "-0.82 -2.52 19.65 9.35",
  stroke: 0.85,
  jose: "M3.6 6h2v-6M5.6 -1.7h0",
  merchan: "M0 .3l2 1.7l-2 1.7M6.8 4v-4M6.8 1.4a1.25 1.25 0 0 1 2.5 0v2.6M9.3 1.4a1.25 1.25 0 0 1 2.5 0v2.6M13 4v-4M13 1.4a1.25 1.25 0 0 1 2.5 0v2.6M15.5 1.4a1.25 1.25 0 0 1 2.5 0v2.6",
};

export default function Logo() {
  return (
    <svg className="logo" viewBox={initials.viewBox} xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <g fill="none" strokeWidth={initials.stroke} strokeLinecap="round" strokeLinejoin="round">
        <path stroke="currentColor" d={initials.merchan} />
        <path className="jose" d={initials.jose} />
      </g>
    </svg>
  );
}
