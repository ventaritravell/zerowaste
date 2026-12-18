import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getRecentDeliveries } from "@/db/queries";
import { currentRestaurant, restaurantIngredients } from "@/server/restaurant";
import { fmtEur } from "@/domain/format";
import { fmtQty } from "@/domain/forecast";
import { KitchenNav } from "@/components/KitchenNav";
import { DeliveryForm } from "./DeliveryForm";

const SOURCE: Record<string, string> = { seed: "invoice", manual: "recorded", order: "from accepted order", import: "imported (WhatsApp / Makro)" };

async function DeliveriesPageContent() {
  await connection();
  const db = await getDb();
  const rest = await currentRestaurant(db);
  if (!rest) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  const [catalog, rows] = await Promise.all([restaurantIngredients(db, rest.id), getRecentDeliveries(db, rest.id, 60)]);

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/deliveries" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-4xl px-5 py-8">
        <h1 className="font-display text-4xl font-extrabold uppercase">Deliveries</h1>
        <p className="mt-1 text-ink-soft">What came in the door. Waste rates and supplier orders are worked out against these.</p>

        <DeliveryForm catalog={catalog.map((c) => ({ id: c.id, name: c.name }))} />

        <table className="mt-8 w-full text-sm">
          <thead className="text-left text-xs uppercase tracking-wider text-ink-soft">
            <tr className="border-b border-steel-dark">
              <th className="py-2 font-medium">Date</th>
              <th className="py-2 font-medium">Ingredient</th>
              <th className="py-2 text-right font-medium">Weight</th>
              <th className="py-2 text-right font-medium">Value</th>
              <th className="py-2 pl-4 font-medium">Source</th>
            </tr>
          </thead>
          <tbody className="font-mono">
            {rows.map((r) => (
              <tr key={r.id} className={`border-b border-dashed border-steel-dark/70 ${r.upcoming ? "text-basil" : ""}`}>
                <td className="py-1.5">
                  {r.deliveredAt.toLocaleDateString("en-GB", { timeZone: "Europe/Madrid", weekday: "short", day: "numeric", month: "short" })}
                </td>
                <td>{r.name}</td>
                <td className="text-right">{fmtQty(Math.round(r.kg * 10) / 10, r.unit)}</td>
                <td className="text-right">{fmtEur(Number(r.cost))}</td>
                <td className="pl-4 font-sans text-xs text-ink-soft">
                  {SOURCE[r.source]}
                  {r.upcoming ? " · booked" : ""}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </main>
    </>
  );
}

export default function DeliveriesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DeliveriesPageContent />
    </Suspense>
  );
}
