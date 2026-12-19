import { Suspense } from "react";
import { connection } from "next/server";
import { PageLoading } from "@/components/PageLoading";
import { getDb } from "@/db/client";
import { getDashboardData } from "@/server/dashboard";
import { KitchenNav } from "@/components/KitchenNav";
import { BinCamera } from "./BinCamera";

async function BinPageContent() {
  await connection();
  const data = await getDashboardData(await getDb());
  if (!data) return <p className="p-10">No restaurant found. Run <code>npm run db:seed</code>.</p>;
  return (
    <>
      <KitchenNav restaurant={data.restaurant.name} active="/bin" badgeHref={`/badge/${data.restaurant.slug}`} />
      <main>
        <BinCamera catalog={data.catalog} startTotal={data.current.wastedCost} startKg={data.current.wastedKg} oldestBox={data.today.oldestBox} />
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
