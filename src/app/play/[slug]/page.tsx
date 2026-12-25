import { Suspense } from "react";
import type { Metadata, Viewport } from "next";
import { Lilita_One } from "next/font/google";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import { getDb } from "@/db/client";
import { getFirstLogAt, getMonthSeries, getRestaurant } from "@/db/queries";
import { SCHOOL_SLUG } from "@/db/seed";
import { monthHeadline, type MonthHeadline } from "@/domain/monthStats";
import { PageLoading } from "@/components/PageLoading";
import { monthName } from "./MonthBars";
import { KitchenWeek } from "./KitchenWeek";
import type { BoardData } from "./kitchenRoom";

/** the game's chunky, toy-like display type (names, buttons, banners) */
const kids = Lilita_One({ variable: "--font-kids", subsets: ["latin"], weight: "400" });

export const metadata: Metadata = { title: "Kitchen Week" };
export const viewport: Viewport = { themeColor: "#2a33c9" };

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
  const board: BoardData = {
    school: school.name,
    headline: headlineText(monthHeadline(months, firstLogAt)),
    months: months.map((m) => ({ label: monthName(m.monthStart), kg: m.kg, current: m.isCurrent })),
  };

  return (
    <main className={kids.variable}>
      <KitchenWeek slug={school.slug} school={school.name} board={board} demo={slug === SCHOOL_SLUG} />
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
