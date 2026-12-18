import { describe, expect, it } from "vitest";
import { createMemoryDb } from "./client";
import { seed } from "./seed";
import { getForecast, getPastOrders, getRestaurant } from "./queries";

const NOW = new Date("2026-12-18T12:00:00+01:00");

describe("monthly prediction on the demo month", () => {
  it("tells the distributor fewer bananas and more oat milk", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const lines = await getForecast(db, rid, NOW);

    const bananas = lines.find((l) => l.name === "Bananas")!;
    const milk = lines.find((l) => l.name === "Oat milk")!;
    expect(bananas.nextKg).toBeLessThan(bananas.usualKg);
    expect(bananas.reasons.join(" ")).toMatch(/bin/);
    expect(milk.unit).toBe("L");
    expect(milk.nextKg).toBeGreaterThan(milk.usualKg);
    expect(milk.reasons.join(" ")).toMatch(/Ran out on Mon and Thu/);
  });

  it("keeps the avocado order and says to use the older box first", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const lines = await getForecast(db, rid, NOW);
    const avo = lines.find((l) => l.name === "Avocado")!;
    expect(avo.wasteRate).toBeGreaterThan(0.15);
    expect(avo.nextKg).toBe(avo.usualKg);
    expect(avo.reasons[0]).toMatch(/older batch spoiled.*first in, first out/);
    // bananas spoil too, but come once a week: that's buying too many, not rotation
    expect(lines.find((l) => l.name === "Bananas")!.reasons.join(" ")).not.toMatch(/first in/);
  });

  it("other milks were bought right", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const lines = await getForecast(db, rid, NOW);
    for (const name of ["Whole milk", "Almond milk"]) {
      const l = lines.find((x) => x.name === name)!;
      expect(l.nextKg).toBe(l.usualKg);
      expect(l.wasteRate).toBeLessThan(0.05);
    }
  });

  it("lists the month's past orders per delivery, newest first, with where they came from", async () => {
    const db = await createMemoryDb();
    await seed(db, NOW);
    const rid = (await getRestaurant(db, "verde-smoothies"))!.id;
    const past = await getPastOrders(db, rid, NOW);
    expect(past.length).toBeGreaterThanOrEqual(4);
    const times = past.map((p) => new Date(p.deliveredAt).getTime());
    expect(times).toEqual([...times].sort((a, b) => b - a));
    expect(past.every((p) => p.supplier.length > 0)).toBe(true);
    const topUp = past.find((p) => p.source === "import")!;
    expect(topUp.lines).toEqual([{ name: "Oat milk", kg: 3, unit: "L" }]);
  });
});
