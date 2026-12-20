import Image from "next/image";
import { fmtKg } from "@/domain/format";
import { compostMessage, type Compost } from "@/domain/compost";
import { FoodIcon } from "@/components/FoodIcon";
import { WhatsappGlyph } from "@/components/WhatsappGlyph";
import { TelegramGlyph } from "@/components/TelegramGlyph";
import { CopyMessage } from "./CopyMessage";

/**
 * The bin's second life: this week's fruit and veg scraps, how much compost they make, and one tap
 * to offer them to a vegetable garden on WhatsApp or Telegram.
 */
export function CompostCard({
  compost,
  kitchen,
  city,
  trimKg = 0,
  binnedKg = 0,
  history = [],
  className = "",
}: {
  compost: Compost;
  kitchen: string;
  city: string;
  /** peels, pits, cores: compost, never counted as waste or cut from an order */
  trimKg?: number;
  /** avoidable food binned over the same 7 days */
  binnedKg?: number;
  /** kg diverted to compost per rolling week, oldest first */
  history?: number[];
  className?: string;
}) {
  const { scrapsKg, compostKg, top } = compost;
  const empty = scrapsKg < 0.05;
  const msg = compostMessage(kitchen, city, scrapsKg);
  const find = `https://www.google.com/maps/search/${encodeURIComponent(`huerto urbano ${city}`)}`;
  const btn =
    "inline-flex items-center justify-center gap-2 rounded-full px-4 py-2.5 text-sm font-semibold transition hover:brightness-105";

  return (
    <section
      aria-labelledby="compost-h"
      className={`overflow-hidden rounded-[2rem] bg-basil-soft p-5 text-ink lg:p-6 ${className}`}
    >
      <div className="grid items-center gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto]">
        <div>
          <p className="font-mono text-xs text-basil">✦ Compost from the bin</p>
          <h2 id="compost-h" className="mt-1 font-display text-2xl leading-tight">
            Give your scraps to a vegetable garden
          </h2>
          <p className="mt-1 text-sm text-ink-soft">
            The bin camera knows what you threw away. Fruit and greens become compost for a garden nearby. Milk
            and dairy stay out.
          </p>
        </div>

        {empty ? (
          <p className="rounded-[1.5rem] bg-white/70 p-4 text-sm text-ink-soft">
            No fruit or veg scraps yet this week. Once the bin camera logs some, they show up here.
          </p>
        ) : (
          <div className="flex flex-wrap items-center gap-3 rounded-[1.5rem] bg-white p-4 shadow-sm">
            <div className="min-w-0">
              <p className="font-mono text-[11px] tracking-wide text-ink-soft uppercase">Scraps · 7 days</p>
              <p className="font-display text-3xl tabular-nums">{fmtKg(scrapsKg)}</p>
              <ul className="mt-1 flex -space-x-2" aria-label="Biggest scraps">
                {top.map((t) => (
                  <li key={t.name} title={`${t.name} · ${fmtKg(t.kg)}`}>
                    <FoodIcon name={t.name} size={28} className="drop-shadow" />
                  </li>
                ))}
              </ul>
            </div>
            <span aria-hidden className="flex items-center px-1">
              <span className="h-0.5 w-8 rounded-full bg-basil/40" />
              <span className="-ml-0.5 text-basil">▸</span>
            </span>
            <div className="min-w-0">
              <p className="font-mono text-[11px] tracking-wide text-ink-soft uppercase">Compost for a garden</p>
              <p className="font-display text-3xl text-basil tabular-nums">≈ {fmtKg(compostKg)}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-ink-soft">
                <Image src="/food/seedling.png" alt="" width={20} height={20} className="size-5" />
                ready in about 2–3 months
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2 sm:flex-row lg:flex-col">
          {!empty && (
            <>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(msg)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`${btn} bg-basil text-white`}
              >
                <WhatsappGlyph className="size-4" /> Offer on WhatsApp
              </a>
              <a
                href={`https://t.me/share/url?url=${encodeURIComponent(" ")}&text=${encodeURIComponent(msg)}`}
                target="_blank"
                rel="noopener noreferrer"
                className={`${btn} bg-white text-ink shadow-sm`}
              >
                <TelegramGlyph className="size-4" /> Offer on Telegram
              </a>
              <CopyMessage text={msg} className={`${btn} bg-white text-ink shadow-sm`} />
            </>
          )}
          <a href={find} target="_blank" rel="noopener noreferrer" className="text-center text-sm font-semibold text-basil hover:underline">
            Find a garden near you ↗
          </a>
        </div>
      </div>
      {!empty && (
        <div className="mt-4 grid gap-3 rounded-[1.5rem] bg-white/70 p-4 text-sm sm:grid-cols-[auto_minmax(0,1fr)] sm:items-end">
          <div>
            <p className="font-mono text-[11px] tracking-wide text-ink-soft uppercase">Diverted to compost · last 4 weeks</p>
            <ol className="mt-2 flex h-14 items-end gap-2" aria-label="Kilos of compost per week, oldest first">
              {history.map((kg, i) => (
                <li key={i} className="flex w-9 flex-col items-center gap-1" title={`${fmtKg(kg)}`}>
                  <span
                    className={`w-full rounded-t-md ${i === history.length - 1 ? "bg-basil" : "bg-basil/35"}`}
                    style={{ height: `${Math.max(6, (kg / Math.max(...history, 0.1)) * 40)}px` }}
                  />
                  <span className="font-mono text-[10px] tabular-nums text-ink-soft">{kg < 10 ? kg.toFixed(1) : Math.round(kg)}</span>
                </li>
              ))}
            </ol>
          </div>
          <p className="text-ink-soft">
            This week: <b className="text-basil">{fmtKg(scrapsKg)} to compost</b> vs <b className="text-ink">{fmtKg(binnedKg)} of food binned</b>.{" "}
            {trimKg > 0.05 && (
              <>
                {fmtKg(trimKg)} of it is trim (peels, pits, cores): thrown even with a perfect order, so it never counts
                as waste or changes an order.{" "}
              </>
            )}
            Scraps lose about 70% of their weight as they turn into compost.
          </p>
        </div>
      )}
    </section>
  );
}
