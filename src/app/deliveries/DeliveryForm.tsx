"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function DeliveryForm({ catalog }: { catalog: { id: number; name: string }[] }) {
  const router = useRouter();
  const [ingredientId, setIngredientId] = useState<number | "">("");
  const [kg, setKg] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const kgNum = Number(kg);
    if (!ingredientId || !(kgNum > 0)) return setError("Pick the ingredient and a weight above 0.");
    setSaving(true);
    const res = await fetch("/api/deliveries", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ingredientId, kg: kgNum }),
    });
    setSaving(false);
    if (!res.ok) return setError("Couldn't record the delivery. Try again.");
    setError(null);
    setSaved(`Recorded ${kgNum} kg of ${catalog.find((c) => c.id === ingredientId)?.name}.`);
    setKg("");
    router.refresh();
  }

  return (
    <form onSubmit={submit} className="mt-6 flex flex-wrap items-end gap-2 rounded-xl border border-steel-dark bg-white/50 p-4">
      <label className="flex min-w-40 flex-1 flex-col text-xs text-ink-soft">
        Ingredient
        <select
          value={ingredientId}
          onChange={(e) => setIngredientId(e.target.value ? Number(e.target.value) : "")}
          className="mt-1 rounded-full border border-steel-dark bg-row px-4 py-2 text-sm text-ink"
        >
          <option value="">Choose…</option>
          {catalog.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="flex w-28 flex-col text-xs text-ink-soft">
        Weight (kg)
        <input
          value={kg}
          onChange={(e) => setKg(e.target.value)}
          inputMode="decimal"
          className="mt-1 rounded-full border border-steel-dark bg-row px-4 py-2 text-sm text-ink"
        />
      </label>
      <button disabled={saving} className="rounded-full bg-ink px-4 py-2 font-medium text-white disabled:opacity-50">
        Record delivery
      </button>
      {error && <p className="w-full text-sm text-tomato">{error}</p>}
      {saved && !error && <p className="w-full text-sm text-basil">{saved}</p>}
    </form>
  );
}
