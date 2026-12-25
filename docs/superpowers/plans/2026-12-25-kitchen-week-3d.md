# Kitchen Week (3D) Implementation Plan

**Spec:** `docs/superpowers/specs/2026-12-25-kitchen-week-3d-design.md` · Branch `kids-game`.

1. **Rules** — `src/domain/kitchenWeek.ts` + tests: `KITCHEN_FOODS` (6 foods: unit €, per-day
   amount, fresh days, old days, start order, recipe), `newWeek()`, `stageOf`, `handle(state,
   pileId, "cook"|"compost"|"bin")`, `nextDay(state)` (auto-bin spoiled piles, age, lunch eats
   oldest first), `orderScore(order)`, `weekTotals(state)`. Pure, deterministic.
2. **3D scene** — `src/app/play/[slug]/KitchenScene.tsx`: three.js loaded in the browser only;
   counter, oven, compost, bin, low-poly foods coloured by stage, drag a pile onto a station
   (raycast on the counter plane), limited orbit, pause when hidden, dispose on unmount.
3. **Game shell** — `src/app/play/[slug]/KitchenWeek.tsx`: start screen, day bar, pile list with
   buttons, result card (fact + tip), Friday clipboard, results, best score.
4. **Swap** — page uses `KitchenWeek`; delete `RescueGame.tsx`, `rescueGame.ts` and its test.
5. **Check** — browser on phone and desktop; tests, lint, tsc, build; fresh review; README.
