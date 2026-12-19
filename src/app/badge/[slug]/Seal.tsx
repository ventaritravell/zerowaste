/**
 * The badge as an enamel pin: a silver rim, a dark green face with sun rays, a bunch of
 * leaves growing up out of a ribbon that carries the live waste rate. Greyed out until earned.
 */
const SHIELD =
  "M28 38 Q28 22 44 22 L84 22 Q100 6 120 6 Q140 6 156 22 L196 22 Q212 22 212 38 L212 190 Q212 232 168 252 L130 268 Q120 272 110 268 L72 252 Q28 232 28 190 Z";
const at = (s: number) => `translate(120 136) scale(${s}) translate(-120 -136)`;

// fan of sun rays behind the leaves, from the leaves' base
const RAYS = Array.from({ length: 13 }, (_, i) => {
  const a = (-150 + i * 10) * (Math.PI / 180);
  const b = (-150 + i * 10 + 5) * (Math.PI / 180);
  const r = 260;
  const ox = 120;
  const oy = 200;
  const p = (n: number) => n.toFixed(1);
  return `M${ox} ${oy} L${p(ox + r * Math.cos(a))} ${p(oy + r * Math.sin(a))} L${p(ox + r * Math.cos(b))} ${p(oy + r * Math.sin(b))} Z`;
});

const LEAF = "M120 214 C98 186 100 146 120 118 C140 146 142 186 120 214 Z";

function Sparkle({ x, y, s, fill }: { x: number; y: number; s: number; fill: string }) {
  return <path d={`M${x} ${y - s} Q${x} ${y} ${x + s} ${y} Q${x} ${y} ${x} ${y + s} Q${x} ${y} ${x - s} ${y} Q${x} ${y} ${x} ${y - s} Z`} fill={fill} />;
}

export function Seal({ certified, rateLabel, className = "" }: { certified: boolean; rateLabel: string; className?: string }) {
  const c = certified
    ? { face: ["#1d4a12", "#0c2209"], ray: "#c5e81e", rayOp: 0.16, leaves: ["#e2f59b", "#c5e81e", "#9ccc14", "#6f9e10"], vein: "#133311", ribbon: "#c5e81e", ribbonDark: "#8fb515", text: "#133311", glow: "#c5e81e", accent: "#c5e81e", star: "#e2f59b" }
    : { face: ["#3a423a", "#1f241f"], ray: "#ffffff", rayOp: 0.07, leaves: ["#dfe4de", "#c3cac2", "#a3aca2", "#848e83"], vein: "#2a302a", ribbon: "#dfe4de", ribbonDark: "#a3aca2", text: "#1f241f", glow: "#ffffff", accent: "#c3cac2", star: "#c3cac2" };
  return (
    <svg viewBox="0 0 240 280" className={className} role="img" aria-label={certified ? `Zero-Waste Certified badge, ${rateLabel} wasted` : `Badge not earned yet, ${rateLabel} wasted`}>
      <defs>
        <linearGradient id="rim" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.3" stopColor="#a9b2a8" />
          <stop offset="0.55" stopColor="#eef2ec" />
          <stop offset="0.8" stopColor="#7d867c" />
          <stop offset="1" stopColor="#d5dbd3" />
        </linearGradient>
        <linearGradient id="face" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.face[0]} />
          <stop offset="1" stopColor={c.face[1]} />
        </linearGradient>
        <linearGradient id="shine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#fff" stopOpacity="0" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
        <clipPath id="faceClip">
          <path d={SHIELD} transform={at(0.9)} />
        </clipPath>
        <clipPath id="pinClip">
          <path d={SHIELD} />
        </clipPath>
      </defs>

      {/* silver rim, with a darker lip underneath so it reads as a raised pin */}
      <path d={SHIELD} transform="translate(0 5)" fill="#000" opacity="0.35" />
      <path d={SHIELD} fill="url(#rim)" />
      <path d={SHIELD} transform={at(0.9)} fill="url(#face)" />

      <g clipPath="url(#faceClip)">
        <g fill={c.ray} opacity={c.rayOp}>
          {RAYS.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
        <circle cx="120" cy="200" r="70" fill={c.glow} opacity="0.12" />
      </g>
      {/* inner hairline, like the raised metal line on an enamel pin */}
      <path d={SHIELD} transform={at(0.84)} fill="none" stroke="url(#rim)" strokeWidth="1.6" />

      <text x="120" y="54" textAnchor="middle" fontFamily="var(--font-inter-tight), sans-serif" fontSize="17" fontWeight="600" letterSpacing="3" fill="#eef2ec">
        ZERO-WASTE
      </text>
      <text x="120" y="71" textAnchor="middle" fontFamily="var(--font-inter-tight), sans-serif" fontSize="9" fontWeight="500" letterSpacing="3.5" fill={c.accent}>
        {certified ? "CERTIFIED KITCHEN" : "IN PROGRESS"}
      </text>
      <Sparkle x={62} y={100} s={7} fill={c.star} />
      <Sparkle x={178} y={100} s={7} fill={c.star} />

      {/* the bunch of leaves: outer pair, middle pair, then the tall one in front */}
      <g stroke={c.vein} strokeWidth="1.4" strokeLinejoin="round">
        <path d={LEAF} transform="rotate(-62 120 214) translate(0 40) scale(1 0.8)" fill={c.leaves[3]} />
        <path d={LEAF} transform="rotate(62 120 214) translate(0 40) scale(1 0.8)" fill={c.leaves[3]} />
        <path d={LEAF} transform="rotate(-32 120 214) translate(0 16) scale(1 0.93)" fill={c.leaves[2]} />
        <path d={LEAF} transform="rotate(32 120 214) translate(0 16) scale(1 0.93)" fill={c.leaves[2]} />
        <path d={LEAF} fill={c.leaves[1]} />
        <path d="M120 122 C106 146 106 180 118 210 L120 212 Z" fill={c.leaves[0]} stroke="none" opacity="0.75" />
        <path d="M120 210 L120 128" fill="none" strokeOpacity="0.55" />
      </g>

      {/* ribbon with the live number */}
      <path d="M30 214 L54 214 L54 246 L30 246 L40 230 Z" fill={c.ribbonDark} />
      <path d="M210 214 L186 214 L186 246 L210 246 L200 230 Z" fill={c.ribbonDark} />
      <rect x="48" y="206" width="144" height="36" rx="4" fill={c.ribbon} stroke={c.vein} strokeWidth="1.4" />
      <text x="120" y="231" textAnchor="middle" fontFamily="var(--font-inter-tight), sans-serif" fontSize="22" fontWeight="700" fill={c.text}>
        {rateLabel}{" "}
        <tspan fontSize="9" fontWeight="500" letterSpacing="1.5">
          WASTED
        </tspan>
      </text>

      {/* a gleam that slides across the metal now and then */}
      <g clipPath="url(#pinClip)">
        <rect className="badge-shine" x="-120" y="-20" width="70" height="320" fill="url(#shine)" transform="rotate(18 120 140)" />
      </g>
    </svg>
  );
}
