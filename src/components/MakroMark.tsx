/** Makro / Metro wordmark tile: the black "makro" word on its yellow, as people know it from the store sign. */
export function MakroMark({ className = "size-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={className}>
      <rect width="40" height="40" rx="10" fill="#FFE500" />
      <text x="20" y="24.5" textAnchor="middle" fontFamily="Arial Black, Arial, sans-serif" fontWeight="900" fontStyle="italic" fontSize="11" letterSpacing="-0.4" fill="#111">
        makro
      </text>
    </svg>
  );
}
