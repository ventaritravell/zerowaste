// Switched off for now: orders go through Telegram. Kept ready for when WhatsApp comes back.
import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import Link from "next/link";
import { PageLoading } from "@/components/PageLoading";
import { KitchenNav } from "@/components/KitchenNav";
import { Pill } from "@/components/ui";
import { getDb } from "@/db/client";
import { currentRestaurant } from "@/server/restaurant";
import { connectionView } from "@/server/whatsappAccount";
import { WhatsappGlyph } from "@/components/WhatsappGlyph";
import { ConnectForm, CopyField, DisconnectButton, SkipButton } from "./ConnectForm";

async function siteUrl() {
  if (process.env.NEXT_PUBLIC_SITE_URL) return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-lime decoration-2 underline-offset-2">
    {children} ↗
  </a>
);

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="relative grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 pb-8 last:pb-0">
      <span aria-hidden className="absolute top-10 bottom-0 left-5 w-px bg-ink/10 [li:last-child_&]:hidden" />
      <span className="relative grid size-10 place-items-center rounded-full bg-ink font-display text-lg font-bold text-lime">{n}</span>
      <div className="min-w-0 pt-1.5">
        <h3 className="font-display text-xl font-bold">{title}</h3>
        <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-ink-soft">{children}</div>
      </div>
    </li>
  );
}

async function WhatsappContent() {
  await connection();
  const db = await getDb();
  const rest = await currentRestaurant(db);
  if (!rest) return <p className="p-10">No restaurant found.</p>;
  const view = await connectionView(db, rest.slug);
  const webhook = `${await siteUrl()}/api/whatsapp/webhook`;
  const connected = view.state === "connected";

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/whatsapp" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 pb-28 lg:px-8 lg:py-8">
        <header className="flex flex-wrap items-center gap-4">
          <span aria-hidden className="hidden size-16 shrink-0 place-items-center rounded-[1.25rem] bg-[#25D366] text-white shadow-sm sm:grid">
            <WhatsappGlyph className="size-9" />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h1 className="font-display text-3xl font-bold lg:text-4xl">Connect WhatsApp</h1>
            <p className="mt-0.5 max-w-2xl text-ink-soft">
              So next week&apos;s order goes to your supplier with one tap, and their replies show up here. It takes about 10 minutes, once.
            </p>
          </div>
          {connected ? <Pill tone="green">Connected</Pill> : view.state === "skipped" ? <Pill tone="grey">Skipped for now</Pill> : <Pill tone="amber">Not set up</Pill>}
        </header>

        {connected ? (
          <section className="flex flex-wrap items-center gap-4 rounded-[1.75rem] bg-ink p-5 text-white">
            <span className="grid size-12 place-items-center rounded-full bg-[#25D366] text-ink">
              <WhatsappGlyph />
            </span>
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-display text-2xl font-bold">{view.fromEnv ? "Connected by the server" : (view.displayPhone ?? "Your number")}</p>
              <p className="text-sm text-white/70">
                {view.fromEnv
                  ? "This deployment already has a WhatsApp number in its settings. Connect your own below to use it instead."
                  : `Orders send from this number.${view.receives ? " Supplier replies come in too." : " To see supplier replies as well, do step 5."}`}
              </p>
            </div>
            {!view.fromEnv && <DisconnectButton />}
          </section>
        ) : (
          <section className="flex flex-wrap items-center gap-4 rounded-[1.75rem] bg-lime-soft p-5">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-display text-xl font-bold">Not now?</p>
              <p className="text-sm text-ink-soft">
                Skip it. Orders still work: the send button opens WhatsApp with the order already typed, and you press send yourself. You can come back here any time from the
                menu.
              </p>
            </div>
            <SkipButton className="rounded-full bg-ink px-6 py-3 font-bold text-white hover:bg-ink/90" />
          </section>
        )}

        {!view.canSave && (
          <p role="alert" className="rounded-2xl bg-[#fff1cc] px-4 py-3 text-sm text-[#8a5a00]">
            This server can&apos;t store WhatsApp tokens yet. Whoever runs it needs to add <code>WHATSAPP_SECRET_KEY</code> to its settings (see{" "}
            <code>.env.example</code>), then connecting will work.
          </p>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-labelledby="steps-h" className="rounded-[1.75rem] bg-white p-6 shadow-sm">
            <h2 id="steps-h" className="sr-only">
              How to connect
            </h2>
            <ol>
              <Step n={1} title="Make a free Meta app">
                <p>
                  Open <A href="https://developers.facebook.com/apps">Meta for Developers</A> and sign in with the Facebook account that runs your business. Click{" "}
                  <b>Create app</b>, choose <b>Business</b>, give it any name (like “{rest.name} orders”).
                </p>
                <p>
                  On the app&apos;s page, find <b>WhatsApp</b> and click <b>Set up</b>.
                </p>
              </Step>
              <Step n={2} title="Pick the number and copy its ID">
                <p>
                  Go to <b>WhatsApp → API Setup</b>. Meta gives you a free <b>test number</b> to try it (it can message up to 5 numbers you add there), or click{" "}
                  <b>Add phone number</b> to use the shop&apos;s own.
                </p>
                <p>
                  Under the number, copy the <b>Phone number ID</b>: a long row of digits. It&apos;s not the phone number itself.
                </p>
                <p className="rounded-xl bg-row px-3 py-2 text-sm">
                  A number used here can&apos;t be logged into the WhatsApp app on a phone at the same time. Many shops use a second SIM.
                </p>
              </Step>
              <Step n={3} title="Make a token that never runs out">
                <p>
                  The token on the API Setup page stops working after 24 hours, so make a permanent one instead. Open{" "}
                  <A href="https://business.facebook.com/settings/system-users">Business settings → System users</A>:
                </p>
                <ol className="list-decimal space-y-1 pl-5">
                  <li>
                    <b>Add</b> a system user with any name, role <b>Admin</b>.
                  </li>
                  <li>
                    <b>Assign assets</b>: your app (full control) and your WhatsApp account.
                  </li>
                  <li>
                    <b>Generate new token</b>: pick your app, expiry <b>Never</b>, and tick <code>whatsapp_business_messaging</code> and{" "}
                    <code>whatsapp_business_management</code>.
                  </li>
                  <li>Copy the token. It starts with EAA.</li>
                </ol>
              </Step>
              <Step n={4} title="Paste both here">
                <p>Paste them in the box on the right and press Connect. The app asks Meta first, so you&apos;ll know right away if something is off.</p>
              </Step>
              <Step n={5} title="Optional: see your suppliers' replies">
                <p>
                  In your Meta app, open <b>WhatsApp → Configuration</b>, click <b>Edit</b> next to Webhook, and paste:
                </p>
                <div className="space-y-2 rounded-2xl bg-row p-3">
                  <CopyField label="Callback URL" value={webhook} />
                  {view.verifyToken ? <CopyField label="Verify token" value={view.verifyToken} /> : <p className="text-sm">The verify token shows up here once you&apos;ve connected.</p>}
                </div>
                <p>
                  Then turn on <b>messages</b> under Webhook fields. Last, copy the <b>App secret</b> from <b>App settings → Basic</b> and paste it in the box on the right.
                </p>
              </Step>
            </ol>
          </section>

          <aside className="space-y-4 lg:sticky lg:top-6">
            <section aria-labelledby="form-h" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
              <h2 id="form-h" className="font-display text-xl font-bold">
                {connected && !view.fromEnv ? "Change number or token" : "Your number"}
              </h2>
              <p className="mb-4 text-sm text-ink-soft">From steps 2, 3 and 5.</p>
              <ConnectForm canSave={view.canSave} receives={view.receives} />
            </section>
            <p className="px-2 text-center text-xs text-ink-soft">
              <Link href="/orders" className="underline underline-offset-2">
                Back to orders
              </Link>
            </p>
          </aside>
        </div>
      </main>
    </>
  );
}

export function ConnectWhatsappPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <WhatsappContent />
    </Suspense>
  );
}
