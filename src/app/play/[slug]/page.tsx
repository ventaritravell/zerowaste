import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { getFirstLogAt, getMonthSeries, getRestaurant } from "@/db/queries";
import { SCHOOL_SLUG } from "@/db/seed";
import { monthHeadline, type MonthHeadline } from "@/domain/monthStats";
import { PageLoading } from "@/components/PageLoading";
import { MonthBars, monthName } from "./MonthBars";
import { KitchenWeek } from "./KitchenWeek";

export const metadata: Metadata = { title: "Kitchen Week" };

function headlineText(h: MonthHeadline): string {
  const kg = (n: number) => `${n.toLocaleString("en-GB")} kg`;
  switch (h.kind) {
    case "cut":
      return `We cut ${kg(h.kg)} of food waste in ${monthName(h.month, "long")}`;
    case "more":
      return `${kg(h.kg)} more than ${monthName(h.prev, "long")}. Let's bring it down`;
    case "same":
      return `About the same as ${monthName(h.prev, "long")}`;
    case "starting":
      return `We started counting our bin in ${monthName(h.since, "long")}. Check back next month to see what we cut`;
    default:
      return "No throws logged yet. Play the game while your kitchen gets started";
  }
}

async function PlayContent({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  await connection();
  const db = await getDb();
  const school = await getRestaurant(db, slug);
  if (!school) notFound();
  const [months, firstLogAt] = await Promise.all([getMonthSeries(db, school.id, 4, new Date()), getFirstLogAt(db, school.id)]);
  const headline = monthHeadline(months, firstLogAt);
  const anyLogs = months.some((m) => m.kg > 0);

  return (
    <main className="min-h-dvh bg-steel text-ink">
      <div className="mx-auto max-w-2xl space-y-5 px-4 py-6 sm:py-10">
        <header className="text-center">
          <p className="text-xs font-semibold tracking-[0.2em] text-ink-soft uppercase">{school.name}</p>
          <h1 className="mt-2 font-display text-3xl leading-tight font-extrabold text-balance sm:text-4xl">{headlineText(headline)}</h1>
        </header>

        {anyLogs && (
          <section aria-label="Our school's bin" className="rounded-3xl bg-lime-soft p-5">
            <h2 className="mb-3 text-sm font-semibold text-ink-soft">Food thrown away in our school kitchen, month by month</h2>
            <MonthBars months={months} />
            {slug === SCHOOL_SLUG && (
              <p className="mt-3 text-xs text-ink-soft">Sunflower Primary is a demo school: its numbers are simulated and reset every morning.</p>
            )}
          </section>
        )}

        <KitchenWeek slug={school.slug} school={school.name} />

        <p className="pb-4 text-center text-xs text-ink-soft">
          Kitchen Zero · a camera over the school kitchen bin. Nothing you do in this game is saved or sent anywhere.
        </p>
      </div>
    </main>
  );
}

export default function PlayPage({ params }: PageProps<"/play/[slug]">) {
  return (
    <Suspense fallback={<PageLoading />}>
      <PlayContent params={params} />
    </Suspense>
  );
}
