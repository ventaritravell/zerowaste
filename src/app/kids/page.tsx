import { Suspense } from "react";
import type { Metadata } from "next";
import { headers } from "next/headers";
import { connection } from "next/server";
import { notFound } from "next/navigation";
import Link from "next/link";
import QRCode from "qrcode";
import { getDb } from "@/db/client";
import { currentRestaurant } from "@/server/restaurant";
import { siteUrlFrom } from "@/lib/siteUrl";
import { KitchenNav } from "@/components/KitchenNav";
import { PageLoading } from "@/components/PageLoading";
import { ShareButton } from "../badge/[slug]/ShareButton";

export const metadata: Metadata = { title: "Kids' game" };

async function KidsContent() {
  await connection();
  const db = await getDb();
  const rest = await currentRestaurant(db);
  if (!rest) notFound();
  const url = `${siteUrlFrom(await headers())}/play/${rest.slug}`;
  const qr = await QRCode.toString(url, { type: "svg", margin: 0, color: { dark: "#0b0d12", light: "#00000000" } });

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/kids" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-3xl space-y-4 px-4 py-6 text-ink lg:px-8">
        <header>
          <h1 className="font-display text-3xl font-extrabold sm:text-4xl">Your students&apos; game</h1>
          <p className="mt-2 text-ink-soft">
            Share this link with the children who eat here. They see how much food your kitchen throws away each month,
            then run the school kitchen for a week in a 3D game: serve the oldest food first, cook leftovers before they spoil and order the exact amount.
          </p>
        </header>

        <section className="grid gap-4 rounded-3xl bg-white p-5 shadow-sm sm:grid-cols-[1fr_11rem]">
          <div className="flex flex-col gap-3">
            <p className="text-sm font-semibold text-ink-soft">Game link</p>
            <p className="rounded-2xl bg-row px-4 py-3 font-mono text-sm break-all">{url}</p>
            <ShareButton url={url} title={`Kitchen Week · ${rest.name}`} className="w-full rounded-full bg-ink py-3.5 text-base font-bold text-white hover:bg-ink-2" />
            <Link href={`/play/${rest.slug}`} className="block rounded-full bg-row py-3.5 text-center font-bold hover:bg-steel-dark">
              Open the game
            </Link>
          </div>
          <figure className="flex flex-col items-center justify-center rounded-2xl bg-row p-4 text-center">
            <div role="img" className="w-32" aria-label={`QR code linking to ${url}`} dangerouslySetInnerHTML={{ __html: qr }} />
            <figcaption className="mt-2 text-xs text-ink-soft">Print it for the classroom or the dining hall</figcaption>
          </figure>
        </section>

        <p className="text-sm text-ink-soft">
          Anyone with the link can play. Nothing children do in the game is saved or sent anywhere: no names, no sign-in,
          and their best score stays on their own device.
        </p>
      </main>
    </>
  );
}

export default function KidsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <KidsContent />
    </Suspense>
  );
}
