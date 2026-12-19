/** Line icons for the sidebar and tab bar (24px grid, 1.8 stroke). */
const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };

export function NavIcon({ name, className = "size-5" }: { name: "today" | "bin" | "orders" | "deliveries" | "help" | "badge"; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      {name === "today" && (
        <g {...P}>
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9v11h14V9" />
          <path d="M10 20v-6h4v6" />
        </g>
      )}
      {name === "bin" && (
        <g {...P}>
          <path d="M4 7h16" />
          <path d="M6 7l1 13h10l1-13" />
          <path d="M9 7V4h6v3" />
          <circle cx="12" cy="13.5" r="2.5" />
        </g>
      )}
      {name === "orders" && (
        <g {...P}>
          <path d="M6 3h9l3 3v15H6z" />
          <path d="M9 10h6M9 14h6M9 18h3" />
        </g>
      )}
      {name === "deliveries" && (
        <g {...P}>
          <path d="M2 6h11v10H2zM13 10h4l3 3v3h-7" />
          <circle cx="6" cy="18" r="2" />
          <circle cx="17" cy="18" r="2" />
        </g>
      )}
      {name === "help" && (
        <g {...P}>
          <circle cx="12" cy="12" r="9" />
          <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14" />
          <path d="M12 17.5v.01" />
        </g>
      )}
      {name === "badge" && (
        <g {...P}>
          <circle cx="12" cy="9" r="6" />
          <path d="M8.5 14 7 21l5-2.5 5 2.5-1.5-7" />
        </g>
      )}
    </svg>
  );
}
