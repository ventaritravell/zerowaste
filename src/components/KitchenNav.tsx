import Link from "next/link";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/bin", label: "Bin camera" },
  { href: "/orders", label: "Supplier orders" },
  { href: "/deliveries", label: "Deliveries" },
];

export function KitchenNav({ restaurant, active, badgeHref }: { restaurant: string; active: string; badgeHref: string }) {
  return (
    <header className="border-b border-steel-dark bg-steel/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
        <Link href="/" className="font-display text-2xl font-extrabold uppercase tracking-wide text-ink">
          {restaurant}
          <span className="ml-2 align-middle font-mono text-[11px] font-medium tracking-normal text-ink-soft normal-case">
            zero-waste kitchen
          </span>
        </Link>
        <nav className="flex flex-1 flex-wrap gap-1 text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active === l.href ? "page" : undefined}
              className="rounded-md px-3 py-1.5 text-ink-soft hover:bg-white/70 hover:text-ink aria-[current=page]:bg-ink aria-[current=page]:text-white"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <Link
          href={badgeHref}
          className="rounded-md border border-basil px-3 py-1.5 text-sm font-medium text-basil hover:bg-basil hover:text-white"
        >
          Public badge ↗
        </Link>
      </div>
    </header>
  );
}
