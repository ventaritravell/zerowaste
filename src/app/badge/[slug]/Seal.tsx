/** A round inspection-style seal, like the hygiene certificate taped inside a restaurant window. */
export function Seal({ certified, rateLabel }: { certified: boolean; rateLabel: string }) {
  const ring = certified ? "#2f7d4f" : "#8a9696";
  const ringText = certified ? "ZERO-WASTE CERTIFIED · VERIFIED FROM BIN DATA ·" : "NOT YET CERTIFIED · VERIFIED FROM BIN DATA ·";
  return (
    <svg viewBox="0 0 240 240" className="h-56 w-56 -rotate-6 drop-shadow-sm" role="img" aria-label={certified ? "Certified seal" : "Not yet certified"}>
      <defs>
        <path id="seal-ring" d="M120,120 m-92,0 a92,92 0 1,1 184,0 a92,92 0 1,1 -184,0" />
      </defs>
      <circle cx="120" cy="120" r="116" fill={certified ? "#dcefe2" : "#eef1f2"} stroke={ring} strokeWidth="3" />
      <circle cx="120" cy="120" r="76" fill="#fffdf7" stroke={ring} strokeWidth="2" strokeDasharray={certified ? "0" : "4 4"} />
      <text fontFamily="var(--font-plex-mono), monospace" fontSize="13" fontWeight="600" fill={ring}>
        <textPath href="#seal-ring" startOffset="0" textLength="572" lengthAdjust="spacing">
          {ringText}
        </textPath>
      </text>
      <text x="120" y="112" textAnchor="middle" fontFamily="var(--font-barlow), sans-serif" fontWeight="800" fontSize="44" fill={certified ? "#2f7d4f" : "#1c2426"}>
        {rateLabel}
      </text>
      <text x="120" y="136" textAnchor="middle" fontFamily="var(--font-public), sans-serif" fontSize="11" fill="#52605f">
        wasted, last 7 days
      </text>
      {certified && (
        <path d="M104 150 l10 10 l22 -22" fill="none" stroke="#2f7d4f" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      )}
    </svg>
  );
}
