"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

const ERRORS: Record<string, string> = {
  bad_token: "Telegram didn't accept that token. Copy the whole line BotFather sent after “Use this token”, like 123456789:AAH…",
  telegram_unreachable: "Couldn't reach Telegram to check it. Try again in a minute.",
  no_secret_key: "Can't connect yet: this server is missing its secret key (ZWK_SECRET_KEY), so it has nowhere safe to keep the token. Add it to the server's settings, restart it, and try again.",
};

async function call(body: unknown) {
  const res = await fetch("/api/telegram/connect", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const data = (await res?.json().catch(() => ({}))) as { error?: string };
  return res?.ok ? null : (ERRORS[data.error ?? ""] ?? "Something went wrong. Try again.");
}

/** Step 2: paste the bot token; Telegram is asked before anything is saved. */
export function TokenForm({ canSave, connected }: { canSave: boolean; connected: boolean }) {
  const router = useRouter();
  const [token, setToken] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return setError(ERRORS.no_secret_key);
    setBusy(true);
    setError(null);
    const err = await call({ action: "connect", token: token.trim() });
    setBusy(false);
    if (err) return setError(err);
    setToken("");
    router.refresh();
  }

  return (
    <form onSubmit={connect} className="space-y-3">
      <label className="block">
        <span className="text-sm font-semibold">Bot token</span>
        <input
          value={token}
          onChange={(e) => setToken(e.target.value)}
          type="password"
          autoComplete="off"
          placeholder={connected ? "Paste a new one to change bot" : "123456789:AAH…"}
          className="mt-1 w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 font-mono text-sm outline-none focus:border-ink focus:ring-2 focus:ring-ink/15"
          required
        />
        <span className="mt-1 block text-xs text-ink-soft">Stored locked. Nobody, including you, can read it back from the app.</span>
      </label>
      {error && (
        <p role="alert" className="rounded-xl bg-tomato-soft px-3 py-2 text-sm text-tomato">
          {error}
        </p>
      )}
      <button disabled={busy} className="w-full rounded-full bg-[#2AABEE] py-3 font-bold text-white hover:brightness-110 disabled:opacity-50">
        {busy ? "Checking with Telegram…" : connected ? "Change bot" : "Connect Telegram"}
      </button>
    </form>
  );
}

export function SkipButton({ className = "", label = "Skip for now" }: { className?: string; label?: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await call({ action: "skip" });
        router.push("/");
        router.refresh();
      }}
      className={className}
    >
      {busy ? "Skipping…" : label}
    </button>
  );
}

export function DisconnectButton() {
  const router = useRouter();
  const [sure, setSure] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        if (!sure) return setSure(true);
        await call({ action: "disconnect" });
        setSure(false);
        router.refresh();
      }}
      className="rounded-full border border-white/30 px-4 py-2 text-sm font-semibold text-white hover:bg-white/10"
    >
      {sure ? "Tap again to disconnect" : "Disconnect"}
    </button>
  );
}

export function CopyButton({ value, label = "Copy link" }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(value);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="shrink-0 rounded-full bg-ink px-4 py-2 text-xs font-bold text-white hover:bg-ink/90"
    >
      {copied ? "Copied" : label}
    </button>
  );
}

/** While this page is open on a laptop, fetch new bot messages so supplier links turn "Linked". */
export function PullUpdates() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.visibilityState !== "visible") return;
      const res = await fetch("/api/telegram/pull", { method: "POST" }).catch(() => null);
      const data = (await res?.json().catch(() => null)) as { got?: number } | null;
      if (data?.got) router.refresh();
    }, 4000);
    return () => clearInterval(timer);
  }, [router]);
  return null;
}
