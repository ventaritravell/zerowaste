import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getDashboardData } from "@/server/dashboard";
import { KitchenNav } from "@/components/KitchenNav";
import { BinCamera } from "./BinCamera";
import { cameraAccuracy } from "@/domain/binStats";

async function BinPageContent() {
  await connection();
  const data = await getDashboardData(await getDb());
  if (!data) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const acc = cameraAccuracy(data.binWeeks);
  return (
    <>
      <KitchenNav restaurant={data.restaurant.name} active="/bin" badgeHref={`/badge/${data.restaurant.slug}`} />
      <main>
        <BinCamera catalog={data.catalog} startTotal={data.current.wastedCost} startKg={data.current.wastedKg} oldestBox={data.today.oldestBox} />
        {/* the feedback loop, visible: every fix the kitchen makes is a labelled example for its own model */}
        {acc.rightFirstTime !== null && (
          <section aria-label="How the camera is doing" className="mx-auto mb-10 max-w-6xl px-4">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-3 rounded-[2rem] bg-white p-5 shadow-sm">
              <p className="font-mono text-xs text-ink-soft">✦ Camera, last 4 weeks</p>
              <p>
                <span className="font-display text-3xl tabular-nums">{Math.round(acc.rightFirstTime * 100)}%</span>{" "}
                <span className="text-sm text-ink-soft">right first time ({acc.cameraThrows} throws)</span>
              </p>
              <p>
                <span className="font-display text-3xl tabular-nums">{acc.corrections}</span>{" "}
                <span className="text-sm text-ink-soft">
                  {acc.corrections === 1 ? "correction" : "corrections"} saved with the photo and the AI&apos;s first guess, as training data
                </span>
              </p>
              <ol className="ml-auto flex items-end gap-1.5" aria-label="Right first time, week by week, oldest first">
                {[...data.binWeeks].reverse().map((w, i) => {
                  const pct = w.cameraThrows ? (w.cameraThrows - w.corrections) / w.cameraThrows : null;
                  return (
                    <li key={i} className="flex w-8 flex-col items-center gap-1" title={pct === null ? "no camera throws" : `${Math.round(pct * 100)}%`}>
                      <span className="w-full rounded-t-md bg-scan/70" style={{ height: `${Math.max(4, (pct ?? 0) * 36)}px` }} />
                      <span className="font-mono text-[10px] text-ink-soft">{pct === null ? "—" : `${Math.round(pct * 100)}`}</span>
                    </li>
                  );
                })}
              </ol>
            </div>
          </section>
        )}
      </main>
    </>
  );
}

export default function BinPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <BinPageContent />
    </Suspense>
  );
}
