# School Kids' Game Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A page per kitchen at `/play/<slug>` where a school's students see how much food their school throws away each month and play "Rescue the Food", plus a `/kids` page where the kitchen gets the link and QR code.

**Architecture:** Monthly bin totals come from a pure domain function fed by one new query; the page is a server component (numbers) wrapping a client component (game). The game is a pure reducer in `src/domain/rescueGame.ts` driven by a small React shell. Food facts live in one data file. A second demo kitchen, Sunflower Primary, is seeded alongside the smoothie bar.

**Tech Stack:** Next.js 16 App Router, TypeScript, Tailwind 4, Drizzle on Postgres/PGlite, Vitest, `qrcode`.

**Spec:** `docs/superpowers/specs/2026-12-25-school-kids-game-design.md`

## Global Constraints

- No data about children leaves the device: no sign-in, cookies, analytics, fetches or server writes from `/play`. Best score in `localStorage` only, key `kz-play-best-<slug>`.
- Food thrown away = sum of `waste_logs.kg` where `isScrap(label)` is false (trim never counts).
- Months are calendar months in Europe/Madrid, like the weeks in `src/domain/week.ts`.
- Every fact in `kidsFacts.ts` has a `source.url` starting `https://`, read during Task 4.
- Copy: "orders the exact amount", never "orders less". Never name the earlier hackathon.
- Local DB commands use `ZWK_LOCAL_DB=1`. Never read `.env.local`. Never commit `public/story.html`, `public/music.mp3`, `gallery/`, `video/`, `zero-waste-kitchen-gallery.zip`.
- Work on branch `kids-game`. Push only when the user says "push".
- Tap and keyboard work everywhere drag does; `prefers-reduced-motion` turns off the float/shake animations.

## Review Focus

- A kitchen with no bin logs at all (fresh sign-up): `/play` shows "No throws logged yet" instead of 0-kg bars or a NaN headline. → test in Task 1 (`monthTotals` of empty) and Task 6 (page copy branch).
- The current month is partial: the headline must compare the two latest **full** months, never "so far" against a full month. → test in Task 1.
- A month where waste went **up**: headline says "X kg more than October — let's bring it down", never a negative "cut". → test in Task 1 (`monthHeadline`).
- Unknown slug: `/play/nope` and `/kids` for a missing kitchen return 404, not a crash. → Task 6 uses `notFound()`.
- Seeding a second kitchen must not change the smoothie bar's numbers or which kitchen the app opens. → tests in Task 3.

---

### Task 1: Monthly totals (domain)

**Files:**
- Modify: `src/domain/week.ts` (add `monthStart`, `shiftMonth`)
- Create: `src/domain/monthStats.ts`
- Test: `src/domain/monthStats.test.ts`

**Interfaces:**
- Produces:
  - `monthStart(d: Date): Date` — 1st of the month 00:00 Europe/Madrid containing `d`.
  - `shiftMonth(d: Date, offset: number): Date` — `monthStart` `offset` months away.
  - `type MonthTotal = { monthStart: Date; kg: number; isCurrent: boolean }`
  - `monthTotals(logs: { at: Date; kg: number; label: string }[], now: Date, months: number): MonthTotal[]` — oldest first, trim excluded via `isScrap`, kg rounded to 0.1.
  - `type MonthHeadline = { kind: "none" } | { kind: "cut" | "more" | "same"; kg: number; month: Date; prev: Date }`
  - `monthHeadline(totals: MonthTotal[]): MonthHeadline` — compares the last two months with `isCurrent === false`; `kind:"none"` when fewer than two full months have any kg; `"same"` when |diff| < 0.5 kg.

- [ ] **Step 1: Write failing tests** in `monthStats.test.ts`:
  - `monthStart(new Date("2026-12-25T10:00:00+01:00"))` equals `new Date("2026-12-01T00:00:00+01:00")`; `shiftMonth(that, -1)` equals `2026-11-01T00:00:00+01:00` (CET both, so no DST edge) and `shiftMonth(new Date("2026-04-15T12:00:00+02:00"), -1)` equals `2026-03-01T00:00:00+01:00`.
  - `monthTotals([], NOW, 4)` → 4 entries, all `kg: 0`, last has `isCurrent: true`.
  - logs `{Nov 10, 2 kg, "Bread"}`, `{Nov 11, 5 kg, "Banana peel"}`, `{Dec 2, 1.25 kg, "Pear"}` with `NOW = 2026-12-25` → Nov `kg: 2` (peel excluded), Dec `kg: 1.3`.
  - `monthHeadline` with Sep 40, Oct 30, Nov 19, Dec(current) 5 → `{ kind: "cut", kg: 11, month: Nov 1, prev: Oct 1 }` (current month ignored).
  - Oct 20, Nov 26 → `kind: "more", kg: 6`. Oct 20, Nov 20.3 → `kind: "same"`. all zero → `kind: "none"`.
- [ ] **Step 2:** `npx vitest run src/domain/monthStats.test.ts` → FAIL (module not found).
- [ ] **Step 3: Implement.** `monthStart` follows `weekStart`'s wall-clock pattern (`madridOffsetMinutes` + `fromMadridWallClock`, which must be exported or the helper written inside `week.ts`). `shiftMonth` uses `Date.UTC(y, m + offset, 1)` on the wall clock, then converts back.
- [ ] **Step 4:** same command → PASS. Then `npx vitest run` → all green.
- [ ] **Step 5: Commit** `feat(kids): monthly bin totals and the headline`.

### Task 2: Month series query

**Files:**
- Modify: `src/db/queries.ts` (add `getMonthSeries`)
- Test: `src/db/queries.test.ts` (add a describe block)

**Interfaces:**
- Consumes: `monthTotals`, `shiftMonth` from Task 1.
- Produces: `getMonthSeries(db: Db, restaurantId: number, months: number, now: Date): Promise<MonthTotal[]>` — selects `loggedAt, kg, label` for the restaurant since `shiftMonth(now, -(months - 1))`, passes to `monthTotals`.

- [ ] **Step 1: Failing test:** memory db, two restaurants inserted by hand; logs for both; `getMonthSeries(db, a.id, 3, NOW)` counts only restaurant A, excludes a `"Mango pit"` log, and ignores a log 5 months back.
- [ ] **Step 2:** `npx vitest run src/db/queries.test.ts` → FAIL (`getMonthSeries` is not a function).
- [ ] **Step 3: Implement** the query (one select, `gte(wasteLogs.loggedAt, since)`, `eq(restaurantId)`).
- [ ] **Step 4:** → PASS; full `npx vitest run` green.
- [ ] **Step 5: Commit** `feat(kids): month series query`.

### Task 3: Seed the demo school

**Files:**
- Modify: `src/db/seed.ts` (add `SCHOOL_SLUG`, `seedSchool`, call it at the end of `seed`)
- Modify: `src/db/seed.test.ts`

**Interfaces:**
- Produces: `export const SCHOOL_SLUG = "sunflower-primary"`; `seedSchool(db: Db, now: Date): Promise<number>` (returns the school's id). Restaurant row: `{ slug: SCHOOL_SLUG, name: "Sunflower Primary", city: "Valencia", targetWasteRate: 0.1 }`, inserted **after** the smoothie bar so `currentRestaurant`'s fallback still opens the smoothie bar.
- School catalog (one supplier "Escola Fresh Supplies", `orders@escolafresh.example`): Bread, Pears, Apples, Carrots, Potatoes, Tomatoes, Lettuce, Rice, Whole milk (L), Yogurt, Cheese, Croissants — sensible prices and weekly kg for ~300 meals a day.
- History: weekly Monday deliveries for the last 17 weeks (offsets −16…0, only `<= now`); school-day (Mon–Fri) waste logs whose weekly total kg falls in a straight line from ~18 kg/week (offset −16) to ~7 kg/week (offset 0), spread over the catalog by a fixed weight per food, plus daily trim (`"Apple core"`, `"Orange peel"`-style labels that `isScrap` matches). Deterministic: no `Math.random`.

- [ ] **Step 1: Failing tests:**
  - existing first test: `restaurants` count becomes 2; the smoothie bar's `weekRate` helper must filter by the smoothie bar's id (add `eq(wasteLogs.restaurantId, …)`/`eq(deliveries.restaurantId, …)`), and its existing expectations stay unchanged.
  - new: after `seed(db, NOW)`, `getMonthSeries(db, school.id, 4, NOW)` has 4 months with kg > 0, and the three full months strictly decrease; `monthHeadline` is `kind: "cut"`.
  - new: `currentRestaurant(db)` (default slug) returns the smoothie bar.
  - every school trim label satisfies `isScrap`.
- [ ] **Step 2:** `npx vitest run src/db/seed.test.ts` → FAIL.
- [ ] **Step 3: Implement** `seedSchool`.
- [ ] **Step 4:** → PASS; full suite green (fix any other test that counted rows across all kitchens by scoping it to the smoothie bar — ledger each such change).
- [ ] **Step 5: Commit** `feat(kids): seed Sunflower Primary as the demo school`.

### Task 4: Food facts and tips

**Files:**
- Create: `src/domain/kidsFacts.ts`
- Modify: `src/domain/foodIcon.ts` (add `[/croissant/i, "🥐"]` before the bread rule)
- Test: `src/domain/kidsFacts.test.ts`

**Interfaces:**
- Produces:
  - `type GameAction = "eat" | "cook" | "freeze" | "compost"`
  - `type KidsFood = { id: string; name: string; rescue: ("cook" | "freeze")[]; fact: string; source: { name: string; url: string } | null; tip: string }`
  - `KIDS_FOODS: KidsFood[]` — exactly these ids, in this order: `pear, carrot, croissant, bread, banana, apple, milk, rice, potato, tomato, lettuce, cheese`.
- `rescue` values (what works when it's getting old): pear `[cook, freeze]` (crumble; freeze slices), carrot `[cook]`, croissant `[freeze, cook]`, bread `[freeze, cook]` (toast, croutons), banana `[freeze, cook]`, apple `[cook]`, milk `[cook, freeze]`, rice `[freeze]` (cooled fast), potato `[cook]`, tomato `[cook]`, lettuce `[cook]` (soup), cheese `[freeze, cook]`.
- Sources to read, in this order: WRAP / Love Food Hate Waste (UK household food waste by food), UNEP Food Waste Index Report 2024, FAO. Write a number only if you read it on the page you link. Otherwise set `source: null` and write the fact without a number.

- [ ] **Step 1: Failing tests:** 12 foods with the ids above; every `fact` and `tip` non-empty and ≤ 160 chars; when `source` is set its `url` matches `/^https:\/\//`; any `fact` containing a digit has a `source`; `rescue` non-empty and never contains `"eat"`/`"compost"`; `foodIcon("Croissant")` is `"🥐"`.
- [ ] **Step 2:** `npx vitest run src/domain/kidsFacts.test.ts` → FAIL.
- [ ] **Step 3:** Research and write the data (browser or web fetch; record each URL read in the ledger).
- [ ] **Step 4:** → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(kids): food facts and home tips with sources`.

### Task 5: Game rules (pure reducer)

**Files:**
- Create: `src/domain/rescueGame.ts`
- Test: `src/domain/rescueGame.test.ts`

**Interfaces:**
- Consumes: `KIDS_FOODS`, `GameAction` from Task 4.
- Produces:
  - constants: `ROUND_MS = 120_000`, `SPAWN_MS = 4_000`, `FRESH_MS = 6_000`, `OLD_MS = 12_000` (age at which food spoils), `BIN_MS = 18_000` (age at which spoiled food is binned), `MAX_ON_SCREEN = 4`.
  - `type Stage = "fresh" | "old" | "spoiled"`
  - `type Item = { key: number; foodId: string; age: number }`
  - `type Outcome = { foodId: string; stage: Stage; action: GameAction | "binned"; points: number; result: "rescued" | "eaten" | "composted" | "wasted" | "too-late" }`
  - `type GameState = { elapsed: number; nextKey: number; untilSpawn: number; order: string[]; items: Item[]; score: number; outcomes: Outcome[]; over: boolean }`
  - `newGame(seed: number): GameState` — `order` is `KIDS_FOODS` ids shuffled by a seeded PRNG (mulberry32), repeated as needed; one item on screen at start.
  - `stageOf(age: number): Stage`
  - `tick(s: GameState, ms: number): GameState` — ages items, spawns every `SPAWN_MS` while under `MAX_ON_SCREEN`, moves items with `age >= BIN_MS` to outcomes as `binned`/`wasted` (−5), sets `over` at `ROUND_MS` (remaining items are binned).
  - `act(s: GameState, key: number, action: GameAction): GameState` — removes the item and records an outcome.
- Points table (stage × action): fresh: eat +10 `eaten`; cook/freeze +5 `rescued`; compost −5 `wasted`. old: action in that food's `rescue` +15 `rescued`; eat +5 `eaten`; cook/freeze not in `rescue` 0 `too-late`; compost −5 `wasted`. spoiled: compost +3 `composted`; anything else 0 `too-late`.

- [ ] **Step 1: Failing tests:** `newGame(1)` and `newGame(1)` are equal and `newGame(2).order` differs; `stageOf(5_999)`="fresh", `stageOf(6_000)`="old", `stageOf(12_000)`="spoiled"; one test per row of the points table (use `pear`, whose rescue includes cook; and `carrot` for "freeze not in rescue → too-late"); never more than 4 items after `tick(s, 60_000)` in 100 ms steps; an untouched item is binned at 18 s with −5; `over` after 120 s and all items binned; `act` on a missing key returns the same state.
- [ ] **Step 2:** `npx vitest run src/domain/rescueGame.test.ts` → FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** → PASS; full suite green.
- [ ] **Step 5: Commit** `feat(kids): Rescue the Food game rules`.

### Task 6: The `/play/[slug]` page

**Files:**
- Create: `src/app/play/[slug]/page.tsx` (server)
- Create: `src/app/play/[slug]/RescueGame.tsx` (`"use client"`)
- Create: `src/app/play/[slug]/MonthBars.tsx` (server-safe, no hooks)

**Interfaces:**
- Consumes: `getRestaurant`, `getMonthSeries`, `monthHeadline`, `KIDS_FOODS`, game reducer, `FoodIcon`, `PageLoading`.
- `RescueGame({ slug }: { slug: string })`.

- [ ] **Step 1: Page.** Same `Suspense` + `connection()` pattern as `badge/[slug]/page.tsx`; `notFound()` for an unknown slug. Top: school name, headline line from `monthHeadline` (`cut`: "We cut {kg} kg of food waste in {Month}"; `more`: "{kg} kg more than {prev} — let's bring it down"; `same`: "About the same as {prev}"; `none`: "No throws logged yet — play the game while your kitchen gets started"), then `MonthBars` (4 bars, kg label on each, current month labelled "so far"). `metadata` title "Rescue the Food · {School}". Demo note under the bars when slug is `sunflower-primary`: "Sunflower Primary is a demo school: its numbers are simulated and reset every morning."
- [ ] **Step 2: Game.** Start screen (title, 3-line how-to, Play button). During play: a `requestAnimationFrame` loop calls `tick`; items show as cards with `FoodIcon`, a freshness bar and a look per stage (fresh bright; old dull/yellowed; spoiled grey-green with spots); four action buttons along the bottom. Tap a card to select it, then tap an action (drag a card onto an action does the same; arrow keys + Enter for keyboard). After each `act`, show that food's fact card (fact, "Source: {name}" link, tip) for 2.5 s without pausing spawns. End screen: score, rescued / binned counts, the 3 most-shown tips, best score from `localStorage` (`kz-play-best-<slug>`), Play again. `seed` = `Date.now()` on Play.
- [ ] **Step 3: Verify in the browser** (`npm run dev` via `preview_start`, with `ZWK_LOCAL_DB=1` and a fresh local seed): `/play/sunflower-primary` shows 4 bars and a "We cut … kg" line; a full round plays to the end screen on a 375×812 viewport and on desktop; no console errors; no network requests fired during play (check `read_network_requests`); `/play/nope` is a 404.
- [ ] **Step 4:** `npm run lint`, `npx tsc --noEmit`, `npx vitest run` → all clean.
- [ ] **Step 5: Commit** `feat(kids): the /play page with the school's months and the game`.

### Task 7: The kitchen's `/kids` page and top-bar icon

**Files:**
- Create: `src/app/kids/page.tsx`
- Modify: `src/components/KitchenNav.tsx` (add `kidsHref` prop and icon), every caller of `KitchenNav` (pass `kidsHref="/kids"`)
- Modify: `src/components/NavIcons.tsx` (add a `"kids"` icon)

- [ ] **Step 1:** `/kids` uses `currentRestaurant(db)`; shows "Your students' game", the full link (`siteUrlFrom(headers)` + `/play/<slug>`), a QR SVG (same `QRCode.toString` call as the badge), `ShareButton` (import from the badge folder), an "Open the game" link, and one line: "Anyone with the link can play. Nothing children do in the game is saved or sent anywhere."
- [ ] **Step 2:** Top-bar icon between Telegram and the badge, `aria-label="Kids' game"`.
- [ ] **Step 3: Verify in the browser:** icon opens `/kids`; QR scans to the right URL (decode with the browser or check the SVG's URL text in the page); share copies the link on desktop.
- [ ] **Step 4:** lint, tsc, vitest clean.
- [ ] **Step 5: Commit** `feat(kids): a page to share the game with students`.

### Task 8: Docs

**Files:**
- Modify: `README.md` (a short "For the students" section with the demo link `https://zerowaste-beta.vercel.app/play/sunflower-primary`, built during unihacks; credit the fact sources)

- [ ] **Step 1:** Write the section (school first, first person "I" where the README already uses it).
- [ ] **Step 2:** `grep -ri arbiter README.md` → no output.
- [ ] **Step 3: Commit** `docs: the students' game`.

## After the last task

- `npx vitest run`, `npm run lint`, `npx tsc --noEmit`, `npm run build` → all pass.
- Tell the user what changes on the live app (new pages, the demo school appears after the next morning reseed or a manual reseed) and wait for "push" before pushing `kids-game` / merging to `main`.
