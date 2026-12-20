/** Metro wordmark tile: the blue "METRO" word on its yellow, as people know it from the store sign. */
export function MetroMark({ className = "size-10" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={className}>
      <rect width="40" height="40" rx="10" fill="#FFE500" />
      <text x="20" y="24" textAnchor="middle" fontFamily="Arial Black, Arial, sans-serif" fontWeight="900" fontSize="10" letterSpacing="-0.3" fill="#002D72">
        METRO
      </text>
    </svg>
  );
}
