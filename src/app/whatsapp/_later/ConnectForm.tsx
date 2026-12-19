"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

const ERRORS: Record<string, string> = {
  bad_token: "Meta didn't accept that token. Make a new one (step 3) and paste all of it.",
  bad_number_id: "Meta doesn't know that Phone number ID with this token. Copy the long number under your phone number in API Setup, not the phone number itself.",
  meta_unreachable: "Couldn't reach Meta to check it. Try again in a minute.",
  no_secret_key: "This server can't store WhatsApp tokens yet (WHATSAPP_SECRET_KEY is missing).",
  bad_request: "The Phone number ID is digits only, and the token is a long code starting with EAA.",
};

async function call(body: unknown) {
  const res = await fetch("/api/whatsapp/connection", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
  const data = (await res?.json().catch(() => ({}))) as { error?: string };
  return res?.ok ? null : (ERRORS[data.error ?? ""] ?? "Something went wrong. Try again.");
}

/** Step 4: paste the two values; Meta is asked before anything is saved. */
export function ConnectForm({ canSave, receives }: { canSave: boolean; receives: boolean }) {
  const router = useRouter();
  const [phoneNumberId, setId] = useState("");
  const [token, setToken] = useState("");
  const [appSecret, setSecret] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const err = await call({ action: "connect", phoneNumberId: phoneNumberId.replace(/\s/g, ""), token: token.trim(), appSecret: appSecret.trim() || undefined });
    setBusy(false);
    if (err) return setError(err);
    setToken("");
    setSecret("");
    router.refresh();
  }

  const field = "w-full rounded-xl border border-ink/15 bg-white px-3 py-2.5 font-mono text-sm outline-none focus:border-ink focus:ring-2 focus:ring-ink/15";
  return (
    <form onSubmit={connect} className="space-y-3">
      <label className="block">
        <span className="text-sm font-semibold">Phone number ID</span>
        <input value={phoneNumberId} onChange={(e) => setId(e.target.value)} inputMode="numeric" autoComplete="off" placeholder="e.g. 109876543210987" className={field} required />
      </label>
      <label className="block">
        <span className="text-sm font-semibold">Access token</span>
        <input value={token} onChange={(e) => setToken(e.target.value)} type="password" autoComplete="off" placeholder="EAA…" className={field} required />
        <span className="mt-1 block text-xs text-ink-soft">Stored locked. Nobody, including you, can read it back from the app.</span>
      </label>
      <label className="block">
        <span className="text-sm font-semibold">
          App secret <span className="font-normal text-ink-soft">(optional, for step 5)</span>
        </span>
        <input
          value={appSecret}
          onChange={(e) => setSecret(e.target.value)}
          type="password"
          autoComplete="off"
          placeholder={receives ? "Saved. Paste a new one to change it" : "Only to see your suppliers' replies"}
          className={field}
        />
      </label>
      {error && (
        <p role="alert" className="rounded-xl bg-tomato-soft px-3 py-2 text-sm text-tomato">
          {error}
        </p>
      )}
      <button
        disabled={busy || !canSave}
        className="w-full rounded-full bg-[#25D366] py-3 font-bold text-ink hover:brightness-110 disabled:opacity-50"
      >
        {busy ? "Checking with Meta…" : "Connect WhatsApp"}
      </button>
    </form>
  );
}

export function SkipButton({ className = "" }: { className?: string }) {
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
      {busy ? "Skipping…" : "Skip for now"}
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
      className="rounded-full border border-ink/15 bg-white px-4 py-2 text-sm font-semibold hover:border-ink"
    >
      {sure ? "Tap again to disconnect" : "Disconnect"}
    </button>
  );
}

export function CopyField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <p className="text-xs text-ink-soft">{label}</p>
      <div className="mt-1 flex items-center gap-2 rounded-xl bg-white py-1 pr-1 pl-3 ring-1 ring-ink/10">
        <code className="min-w-0 flex-1 truncate text-sm">{value}</code>
        <button
          type="button"
          onClick={async () => {
            await navigator.clipboard.writeText(value);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
          className="rounded-lg bg-row px-3 py-1.5 text-xs font-semibold hover:bg-ink hover:text-white"
        >
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
    </div>
  );
}
