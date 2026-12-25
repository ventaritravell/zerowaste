import Link from "next/link";
import { HelpButton } from "./HelpButton";
import { TelegramGlyph } from "./TelegramGlyph";
import { NavIcon } from "./NavIcons";
import { Welcome } from "./Welcome";
import { HideOverCamera } from "./HideOverCamera";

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
 * The app shell: a slim top bar (restaurant, Telegram, public badge, help) and the menu bar along the
 * bottom on every screen size. Page padding for both lives in globals.css (.kitchen-shell).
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

      {/* top bar: the restaurant, Telegram, the kids' game, the public badge and help */}
      <header className="kitchen-shell sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-ink/8 bg-white/90 px-4 backdrop-blur lg:px-8">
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
        <Link href="/kids" aria-label="Kids' game" title="Kids' game" className="grid size-9 place-items-center rounded-full bg-row text-ink">
          <NavIcon name="kids" />
        </Link>
        <Link href={badgeHref} aria-label="Public badge" title="Public badge" className="grid size-9 place-items-center rounded-full bg-row text-ink">
          <NavIcon name="badge" />
        </Link>
        <HelpButton
          className="grid size-9 place-items-center rounded-full bg-row text-ink"
          label="How it works"
        >
          <NavIcon name="help" />
        </HelpButton>
      </header>

      {/* the menu bar along the bottom, on every screen size; out of the way while the bin camera fills the screen */}
      <HideOverCamera>
      <nav
        aria-label="Sections"
        className="fixed inset-x-3 bottom-3 z-30 mx-auto flex max-w-[82rem] justify-between rounded-full bg-ink p-1.5 shadow-xl lg:inset-x-8"
      >
        {LINKS.map((l) => (
          <Link
            key={l.href}
            href={l.href}
            aria-current={active === l.href ? "page" : undefined}
            className="flex flex-1 flex-col items-center gap-0.5 rounded-full py-1.5 text-[10px] text-white/70 lg:flex-row lg:justify-center lg:gap-2 lg:py-2.5 lg:text-sm aria-[current=page]:bg-white aria-[current=page]:font-semibold aria-[current=page]:text-ink"
          >
            <NavIcon name={l.icon} className="size-5" />
            {l.label}
          </Link>
        ))}
      </nav>
      </HideOverCamera>
    </>
  );
}
