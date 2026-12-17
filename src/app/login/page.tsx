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
    <form onSubmit={submit} className="mx-auto mt-24 w-full max-w-sm rounded-2xl border border-stone-200 bg-white p-8 shadow-sm">
      <h1 className="text-xl font-semibold text-stone-900">Kitchen access</h1>
      <p className="mt-1 text-sm text-stone-500">Enter the kitchen passcode to log waste and manage orders.</p>
      <label className="mt-6 block text-sm font-medium text-stone-700" htmlFor="pass">
        Passcode
      </label>
      <input
        id="pass"
        type="password"
        autoFocus
        value={passcode}
        onChange={(e) => setPasscode(e.target.value)}
        className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 outline-none focus:border-emerald-600 focus:ring-2 focus:ring-emerald-600/20"
      />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <button
        disabled={busy}
        className="mt-6 w-full rounded-lg bg-emerald-600 px-4 py-2.5 font-medium text-white hover:bg-emerald-700 disabled:opacity-60"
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
