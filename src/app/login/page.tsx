"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";

function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [passcode, setPasscode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await fetch("/api/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ passcode }),
    });
    setBusy(false);
    if (!res.ok) return setError("That passcode isn't right.");
    const next = params.get("next");
    router.replace(next && next.startsWith("/") ? next : "/bin");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="ticket mx-auto mt-20 w-full max-w-sm p-8">
      <h1 className="font-display text-3xl leading-none font-black uppercase">Kitchen access</h1>
      <p className="mt-1 text-sm text-ink-soft">Enter the kitchen passcode to log waste and manage orders.</p>
      <label className="mt-6 block text-sm font-medium text-ink" htmlFor="pass">
        Passcode
      </label>
      <input
        id="pass"
        type="password"
        autoFocus
        value={passcode}
        onChange={(e) => setPasscode(e.target.value)}
        className="mt-1 w-full rounded-full border border-steel-dark bg-row px-4 py-2.5 outline-none focus:border-ink focus:ring-2 focus:ring-lime"
      />
      {error && <p className="mt-2 text-sm text-tomato">{error}</p>}
      <button
        disabled={busy}
        className="mt-6 w-full rounded-full bg-ink px-4 py-3 font-semibold uppercase tracking-wide text-white hover:bg-ink/90 disabled:opacity-60"
      >
        {busy ? "Checking…" : "Enter kitchen"}
      </button>
    </form>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
