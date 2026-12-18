import Link from "next/link";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/bin", label: "Bin camera" },
  { href: "/orders", label: "Supplier orders" },
  { href: "/deliveries", label: "Deliveries" },
];

/** Slim dark bar: who you are on the left, the four places in the middle, the public badge on the right. */
export function KitchenNav({ restaurant, active, badgeHref }: { restaurant: string; active: string; badgeHref: string }) {
  return (
    <header className="sticky top-0 z-30 bg-ink text-white">
      <div className="mx-auto flex h-16 max-w-[90rem] items-center gap-4 px-4 lg:px-6">
        <Link href="/" className="flex shrink-0 items-center gap-2.5">
          <span aria-hidden className="grid size-9 place-items-center rounded-xl bg-lime font-display text-lg font-black text-ink">
            {restaurant.charAt(0)}
          </span>
          <span className="hidden leading-tight sm:block">
            <span className="block text-[11px] text-white/55">zero-waste kitchen</span>
            <span className="block font-display text-base font-extrabold">{restaurant}</span>
          </span>
        </Link>
        <nav aria-label="Sections" className="mx-auto flex min-w-0 gap-1 overflow-x-auto rounded-full bg-white/10 p-1 text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active === l.href ? "page" : undefined}
              className="shrink-0 rounded-full px-4 py-1.5 text-white/70 transition-colors hover:text-white aria-[current=page]:bg-lime aria-[current=page]:font-semibold aria-[current=page]:text-ink"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <Link
          href={badgeHref}
          className="hidden shrink-0 rounded-full border border-white/25 px-4 py-1.5 text-sm font-medium hover:border-lime hover:text-lime md:block"
        >
          Public badge ↗
        </Link>
      </div>
    </header>
  );
}
