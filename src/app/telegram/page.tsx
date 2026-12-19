import { Suspense } from "react";
import { connection } from "next/server";
import Link from "next/link";
import { PageLoading } from "@/components/PageLoading";
import { KitchenNav } from "@/components/KitchenNav";
import { Pill } from "@/components/ui";
import { TelegramGlyph } from "@/components/TelegramGlyph";
import { ComingSoon } from "@/components/ComingSoon";
import { MakroMark } from "@/components/MakroMark";
import { WhatsappGlyph } from "@/components/WhatsappGlyph";
import { getDb } from "@/db/client";
import { currentRestaurant } from "@/server/restaurant";
import { supplierLinks, telegramView } from "@/server/telegram";
import { CopyButton, DisconnectButton, PullUpdates, SkipButton, TokenForm } from "./TelegramForm";

const A = ({ href, children }: { href: string; children: React.ReactNode }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="font-semibold text-ink underline decoration-[#2AABEE] decoration-2 underline-offset-2">
    {children} ↗
  </a>
);

function Step({ n, title, children }: { n: number; title: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-4 pb-8 last:pb-0">
      <span className="grid size-10 place-items-center rounded-full bg-ink font-display text-lg font-bold text-lime">{n}</span>
      <div className="min-w-0 pt-1.5">
        <h3 className="font-display text-xl font-bold">{title}</h3>
        <div className="mt-2 space-y-2 text-[15px] leading-relaxed text-ink-soft">{children}</div>
      </div>
    </li>
  );
}

async function TelegramContent() {
  await connection();
  const db = await getDb();
  const rest = await currentRestaurant(db);
  if (!rest) return <p className="p-10">No restaurant found.</p>;
  const [view, links] = await Promise.all([telegramView(db, rest.slug), supplierLinks(db, rest.slug)]);
  const connected = view.state === "connected";

  return (
    <>
      <KitchenNav restaurant={rest.name} active="/telegram" badgeHref={`/badge/${rest.slug}`} />
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 pb-28 lg:px-8 lg:py-8">
        <header className="flex flex-wrap items-center gap-4">
          <span aria-hidden className="hidden size-16 shrink-0 place-items-center rounded-[1.25rem] bg-[#2AABEE] text-white shadow-sm sm:grid">
            <TelegramGlyph className="size-9" />
          </span>
          <div className="min-w-0 flex-1 basis-60">
            <h1 className="font-display text-3xl font-bold lg:text-4xl">Connect Telegram</h1>
            <p className="mt-0.5 max-w-2xl text-ink-soft">
              Your own order bot: next week&apos;s order goes to each supplier with one tap, and their replies show up on the Orders page. About 2 minutes, once.
            </p>
          </div>
          {connected ? <Pill tone="green">Connected</Pill> : view.state === "skipped" ? <Pill tone="grey">Skipped for now</Pill> : <Pill tone="amber">Not set up</Pill>}
        </header>

        {connected ? (
          <section className="flex flex-wrap items-center gap-4 rounded-[1.75rem] bg-ink p-5 text-white">
            <span className="grid size-12 place-items-center rounded-full bg-[#2AABEE]">
              <TelegramGlyph />
            </span>
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-display text-2xl font-bold">@{view.botUsername}</p>
              <p className="text-sm text-white/70">
                {view.webhookOk
                  ? "Orders send from this bot, and suppliers' replies come in."
                  : "Orders send from this bot. Telegram can't reach this computer, so the app checks for new messages while this page or Orders is open."}
              </p>
            </div>
            {!view.webhookOk && <PullUpdates />}
            <DisconnectButton />
          </section>
        ) : (
          <section className="flex flex-wrap items-center gap-4 rounded-[1.75rem] bg-lime-soft p-5">
            <div className="min-w-0 flex-1 basis-60">
              <p className="font-display text-xl font-bold">Not now?</p>
              <p className="text-sm text-ink-soft">
                Skip it. Orders still work: the send button opens Telegram with the order already typed, and you pick the chat and press send. Come back any time from the menu.
              </p>
            </div>
            <SkipButton className="rounded-full bg-ink px-6 py-3 font-bold text-white hover:bg-ink/90" />
          </section>
        )}

        {!view.canSave && (
          <p role="alert" className="rounded-2xl bg-[#fff1cc] px-4 py-3 text-sm text-[#8a5a00]">
            This server can&apos;t store bot tokens yet. Whoever runs it needs to add <code>ZWK_SECRET_KEY</code> to its settings (see <code>.env.example</code>), then
            connecting will work.
          </p>
        )}

        <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <section aria-label="How to connect" className="rounded-[1.75rem] bg-white p-6 shadow-sm">
            <ol>
              <Step n={1} title="Make your bot">
                <p>
                  In Telegram, open <A href="https://t.me/BotFather">@BotFather</A> (Telegram&apos;s own bot for making bots) and send <code>/newbot</code>.
                </p>
                <p>
                  Give it a name people will see, like “{rest.name} orders”, then a username ending in <b>bot</b>, like <code>{rest.slug.replace(/-/g, "_")}_bot</code>.
                </p>
              </Step>
              <Step n={2} title="Paste the token here">
                <p>
                  BotFather answers with a token under <b>“Use this token to access the HTTP API”</b>. Copy that line and paste it in the box on the right. The app checks it with
                  Telegram straight away.
                </p>
              </Step>
              <Step n={3} title="Send each supplier their link">
                <p>
                  Telegram bots can only write to people who started a chat with them. So each supplier opens their own link once and taps <b>Start</b>. Send it however you
                  usually talk to them.
                </p>
                {connected ? (
                  <ul className="divide-y divide-ink/8 rounded-2xl bg-row px-4">
                    {links.map((l) => (
                      <li key={l.id} className="flex flex-wrap items-center gap-3 py-3">
                        <span className="min-w-0 flex-1 basis-40">
                          <span className="block font-semibold text-ink">{l.name}</span>
                          <span className="block text-xs">{l.linked ? `Connected${l.who ? ` · ${l.who}` : ""}` : "Hasn't opened the link yet"}</span>
                        </span>
                        {l.linked ? <Pill tone="green">Linked</Pill> : l.link && <CopyButton value={l.link} />}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="rounded-xl bg-row px-3 py-2 text-sm">Each supplier&apos;s link shows up here once the bot is connected.</p>
                )}
              </Step>
            </ol>
          </section>

          <aside className="space-y-4 lg:sticky lg:top-6">
            <section aria-labelledby="form-h" className="rounded-[1.75rem] bg-white p-5 shadow-sm">
              <h2 id="form-h" className="mb-3 font-display text-xl font-bold">
                {connected ? "Change bot" : "Your bot"}
              </h2>
              <TokenForm canSave={view.canSave} connected={connected} />
            </section>
            <ComingSoon
              icon={<span className="grid size-10 place-items-center bg-[#25D366] text-white"><WhatsappGlyph className="size-6" /></span>}
              title="WhatsApp"
              text="Send orders from your WhatsApp Business number." />
            <ComingSoon
              icon={<MakroMark />}
              title="Connect Metro / Makro"
              text="Link your Metro / Makro account and your orders are read automatically. For now, snap the ticket on the Orders page." />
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

export default function TelegramPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <TelegramContent />
    </Suspense>
  );
}
