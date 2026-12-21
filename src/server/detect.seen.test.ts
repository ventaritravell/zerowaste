import { expect, it } from "vitest";
import { createMemoryDb } from "@/db/client";
import { wasteLogs } from "@/db/schema";
import { seed } from "@/db/seed";
import { detectHandler } from "./detect";

it("logs a throw the live camera saw without asking the AI again", async () => {
  const db = await createMemoryDb();
  await seed(db, new Date("2026-12-16T12:00:00Z"));
  const before = (await db.select().from(wasteLogs)).length;
  const res = await detectHandler(
    new Request("http://x/api/detect", {
      method: "POST",
      body: JSON.stringify({
        image: "a".repeat(200),
        seen: [
          { item: "Bananas", kg: 0.12, confidence: 0.9 },
          { item: "Banana peel", kg: 0.04, confidence: 0.9 },
          { item: "Mango", kg: null, confidence: 0.9 },
        ],
      }),
    }),
    {
      db,
      provider: {
        detect: async () => {
          throw new Error("must not be called");
        },
      },
    },
  );
  expect(res.status).toBe(200);
  const { items } = await res.json();
  expect(items[0]).toMatchObject({ label: "Bananas", kg: 0.12, needsReview: false });
  expect(items[0].cost).toBeGreaterThan(0);
  expect(items[1]).toMatchObject({ label: "Banana peel", ingredientId: null, cost: 0, needsReview: false });
  expect(items[2]).toMatchObject({ label: "Mango", needsReview: true }); // no weight from the AI: a person checks it
  expect((await db.select().from(wasteLogs)).length).toBe(before + 3);
});
