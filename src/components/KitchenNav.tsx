import Link from "next/link";

const LINKS = [
  { href: "/", label: "Dashboard" },
  { href: "/bin", label: "Bin camera" },
  { href: "/orders", label: "Supplier orders" },
  { href: "/deliveries", label: "Deliveries" },
];

export function KitchenNav({ restaurant, active, badgeHref }: { restaurant: string; active: string; badgeHref: string }) {
  return (
    <header className="sticky top-0 z-20 bg-steel/85 backdrop-blur">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-5 py-4">
        <Link href="/" className="flex items-center gap-3 text-ink">
          <span aria-hidden className="grid size-10 place-items-center rounded-full bg-ink font-display text-lg font-black text-lime">
            {restaurant.charAt(0)}
          </span>
          <span className="leading-tight">
            <span className="block text-[11px] text-ink-soft">zero-waste kitchen</span>
            <span className="block font-display text-lg font-extrabold">{restaurant}</span>
          </span>
        </Link>
        <nav className="order-last flex w-full gap-1 overflow-x-auto rounded-full bg-ink p-1.5 text-sm sm:order-none sm:w-auto sm:flex-1 sm:justify-center md:flex-none">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active === l.href ? "page" : undefined}
              className="shrink-0 rounded-full px-4 py-2 text-white/75 hover:text-white aria-[current=page]:bg-lime aria-[current=page]:font-semibold aria-[current=page]:text-ink"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <Link
          href={badgeHref}
          className="ml-auto rounded-full bg-lime px-4 py-2 text-sm font-semibold text-ink shadow-sm hover:brightness-95"
        >
          Public badge ↗
        </Link>
      </div>
    </header>
  );
}
