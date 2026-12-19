"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { fmtAmount, parseAmount } from "@/domain/format";

type Item = { id: number; name: string; unit: string };

export function DeliveryForm({ catalog }: { catalog: Item[] }) {
  const router = useRouter();
  const [ingredientId, setIngredientId] = useState<number | "">("");
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const item = catalog.find((c) => c.id === ingredientId);
  const unit = item?.unit ?? "kg";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const kgNum = parseAmount(amount);
    if (!item || !(kgNum > 0)) return setError(`Pick the product and an amount above 0, like ${unit === "L" ? "12 L" : "15 kg"}.`);
    setSaving(true);
    const res = await fetch("/api/deliveries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ingredientId, kg: kgNum }),
    });
    setSaving(false);
    if (!res.ok) return setError("Couldn't record the delivery. Try again.");
    setError(null);
    setSaved(`Recorded ${fmtAmount(kgNum, unit)} of ${item.name}.`);
    setAmount("");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="rounded-[1.75rem] bg-white p-5 shadow-sm">
      <h2 className="font-display text-xl font-extrabold">Record a delivery</h2>
      <p className="mt-0.5 text-sm text-ink-soft">Something arrived that isn&apos;t listed? Add it here.</p>
      <label className="mt-4 block text-xs font-medium text-ink-soft">
        Product
        <select
          value={ingredientId}
          onChange={(e) => {
            setIngredientId(e.target.value ? Number(e.target.value) : "");
            setSaved(null);
          }}
          className="mt-1 w-full rounded-full border border-steel-dark bg-row px-4 py-2.5 text-sm text-ink"
        >
          <option value="">Choose…</option>
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="mt-3 block text-xs font-medium text-ink-soft">
        Amount ({unit === "L" ? "L" : "kg or g"})
        <input
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          inputMode="decimal"
          placeholder={unit === "L" ? "12 L" : "15 kg"}
          className="mt-1 w-full rounded-full border border-steel-dark bg-row px-4 py-2.5 text-sm text-ink"
        />
      </label>
      <button disabled={saving} className="mt-4 w-full rounded-full bg-ink py-3 font-semibold text-white hover:bg-ink/90 disabled:opacity-50">
        {saving ? "Recording…" : "Record delivery"}
      </button>
      {error && <p className="mt-2 text-sm text-tomato">{error}</p>}
      {saved && !error && <p className="mt-2 text-sm text-basil">{saved}</p>}
    </form>
  );
}
