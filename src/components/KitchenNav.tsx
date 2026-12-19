import Link from "next/link";
import { HelpButton } from "./HelpButton";
import { TelegramGlyph } from "./TelegramGlyph";
import { NavIcon } from "./NavIcons";
import { Welcome } from "./Welcome";

const LINKS = [
  { href: "/", label: "Today", icon: "today", hint: "What needs you" },
  { href: "/bin", label: "Bin camera", icon: "bin", hint: "Log what's thrown" },
  {
    href: "/orders",
    label: "Orders",
    icon: "orders",
    hint: "Next week's order",
  },
  {
    href: "/deliveries",
    label: "Deliveries",
    icon: "deliveries",
    hint: "What arrived",
  },
] as const;

/**
 * The app shell. PC: a light sidebar on the left (sections, help, the public badge).
 * Phone: a slim top bar and a tab bar at the bottom. Page padding for both lives in globals.css (.kitchen-shell).
 */
export function KitchenNav({
  restaurant,
  active,
  badgeHref,
}: {
  restaurant: string;
  active: string;
  badgeHref: string;
}) {
  return (
    <>
      <Welcome restaurant={restaurant} />

      {/* PC sidebar: a light panel with round icon buttons, help and the restaurant at the bottom */}
      <aside className="kitchen-shell fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-ink/8 bg-[#e9ece1] px-5 py-6 lg:flex">
        <Link href="/" className="flex items-center gap-3">
          <span
            aria-hidden
            className="grid size-11 place-items-center rounded-full bg-ink"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/food/seedling.png" alt="" className="size-7" />
          </span>
          <span className="font-display text-lg leading-tight font-extrabold">
            Zero-Waste
          </span>
        </Link>

        <nav aria-label="Sections" className="mt-10 space-y-2">
          {LINKS.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              aria-current={active === l.href ? "page" : undefined}
              title={l.hint}
              className="group flex items-center gap-3 rounded-full py-1 pr-3 text-sm text-ink-soft transition-colors hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink"
            >
              <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/80 shadow-sm transition-colors group-hover:bg-white group-aria-[current=page]:bg-ink group-aria-[current=page]:text-lime">
                <NavIcon name={l.icon} />
              </span>
              {l.label}
            </Link>
          ))}
        </nav>

        <div className="mt-auto space-y-2 text-sm">
          <HelpButton className="group flex w-full items-center gap-3 rounded-full py-1 pr-3 text-ink-soft hover:text-ink">
            <span className="grid size-10 place-items-center rounded-full bg-white/80 shadow-sm group-hover:bg-white">
              <NavIcon name="help" />
            </span>
            How it works
          </HelpButton>
          <Link
            href="/telegram"
            aria-current={active === "/telegram" ? "page" : undefined}
            className="group flex items-center gap-3 rounded-full py-1 pr-3 text-ink-soft hover:text-ink aria-[current=page]:font-semibold aria-[current=page]:text-ink"
          >
            <span className="grid size-10 place-items-center rounded-full bg-white/80 text-[#2AABEE] shadow-sm group-hover:bg-white">
              <TelegramGlyph className="size-5" />
            </span>
            Telegram
          </Link>
          <Link
            href={badgeHref}
            className="group flex items-center gap-3 rounded-full py-1 pr-3 text-ink-soft hover:text-ink"
          >
            <span className="grid size-10 place-items-center rounded-full bg-white/80 shadow-sm group-hover:bg-white">
              <NavIcon name="badge" />
            </span>
            Public badge ↗
          </Link>
          <div className="flex items-center gap-3 border-t border-ink/10 pt-4">
            <span
              aria-hidden
              className="grid size-10 place-items-center rounded-full bg-lime font-display font-black text-ink"
            >
              {restaurant.charAt(0)}
            </span>
            <span className="min-w-0 leading-tight">
              <span className="block truncate font-semibold text-ink">
                {restaurant}
              </span>
              <span className="block text-xs text-ink-soft">
                Zero-waste kitchen
              </span>
            </span>
          </div>
        </div>
      </aside>

      {/* phone top bar */}
      <header className="kitchen-shell sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink/8 bg-white/90 px-4 backdrop-blur lg:hidden">
        <span
          aria-hidden
          className="grid size-9 place-items-center rounded-xl bg-ink"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/food/seedling.png" alt="" className="size-6" />
        </span>
        <span className="min-w-0 flex-1 truncate font-display text-base font-extrabold">
          {restaurant}
        </span>
        <Link href="/telegram" aria-label="Telegram settings" className="grid size-9 place-items-center rounded-full bg-row text-[#2AABEE]">
          <TelegramGlyph className="size-5" />
        </Link>
        <HelpButton
          className="grid size-9 place-items-center rounded-full bg-row text-ink"
          label="How it works"
        >
          <NavIcon name="help" />
        </HelpButton>
      </header>

      {/* phone tab bar */}
      <nav
        aria-label="Sections"
        className="fixed inset-x-3 bottom-3 z-30 flex justify-between rounded-full bg-ink p-1.5 shadow-xl lg:hidden"
      >
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active === l.href ? "page" : undefined}
            className="flex flex-1 flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] text-white/70 aria-[current=page]:bg-lime aria-[current=page]:font-semibold aria-[current=page]:text-ink"
          >
            <NavIcon name={l.icon} className="size-5" />
            {l.label}
          </Link>
        ))}
      </nav>
    </>
  );
}
