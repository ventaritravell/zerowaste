# Zero-Waste Kitchen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A deployable Next.js app that logs kitchen bin waste from a webcam via a vision model, cuts next week's supplier order by the waste rate, and publishes a verifiable Zero-Waste badge.

**Architecture:** Next.js App Router (TypeScript) with server components reading via Drizzle; pure domain logic in `src/domain/*` (unit-tested); API routes for writes behind a passcode cookie; vision behind a `VisionProvider` interface. DB is PGlite locally (no `DATABASE_URL`) and Supabase Postgres in production.

**Tech Stack:** Next.js (latest, App Router, TS, Tailwind), Drizzle ORM, `@electric-sql/pglite`, `pg`, `@google/genai`, `qrcode`, `recharts`, Vitest.

**Spec:** `docs/superpowers/specs/2026-12-17-zero-waste-kitchen-design.md`

## Global Constraints

- Currency €, weights kg; display € with 2 decimals, kg with 1.
- Week = Monday 00:00 Europe/Madrid → next Monday 00:00.
- Confidence threshold for confirm card: 0.7 (`CONFIDENCE_THRESHOLD`).
- Order cut: `next = purchased × (1 − min(wasteRate, 0.5))`, rounded **up** to pack size; skip ingredients with 0 purchased.
- Badge target waste rate: 0.10 (`restaurants.target_waste_rate`). Badge rate = wasted € ÷ purchased € for the current week.
- Thumbnails ≤ 320 px JPEG, stored as base64 text.
- No secret ever committed; `.env.example` lists `DATABASE_URL`, `GEMINI_API_KEY`, `VISION_PROVIDER` (default `gemini`), `KITCHEN_PASSCODE`.
- Any rate with denominator 0 renders "—", never NaN/Infinity.

## Review Focus

1. Vision returns malformed JSON / no items / unknown ingredient → route returns 200 with `items: []` or unmatched items flagged `needsReview`, never 500. (Task 3 test)
2. Vision API key missing or quota error → 503 with `{ error: "vision_unavailable" }`; bin page shows manual form prompt. (Task 3 test)
3. Week boundary: a log at Sunday 23:30 Madrid belongs to that week, Monday 00:10 to the next (DST-correct). (Task 2 test)
4. Week with no purchases → badge shows "—" and "Working toward certification", not "Certified". (Task 2 test)
5. Write route without passcode cookie → 401; badge page works with no cookie. (Task 4 test)

---

### Task 1: Scaffold, schema, DB client, seed

**Files:**
- Create: project via `npx create-next-app@latest . --ts --tailwind --app --src-dir --eslint --use-npm --import-alias "@/*" --yes`
- Create: `src/db/schema.ts`, `src/db/client.ts`, `src/db/seed.ts`, `drizzle.config.ts`, `vitest.config.ts`, `.env.example`
- Test: `src/db/seed.test.ts`

**Interfaces:**
- Produces tables (Drizzle, pg-core):
  - `restaurants(id serial, slug text unique, name text, city text, target_waste_rate real default 0.1, created_at timestamptz)`
  - `suppliers(id, restaurant_id, name, email)`
  - `ingredients(id, restaurant_id, supplier_id, name text, aliases text[], category text, price_per_kg real, pack_size_kg real)`
  - `deliveries(id, restaurant_id, ingredient_id, kg real, delivered_at timestamptz, source text 'seed'|'manual'|'order')`
  - `waste_logs(id, restaurant_id, ingredient_id nullable, label text, kg real, cost real, confidence real nullable, source text 'vision'|'manual', predicted_label text nullable, predicted_kg real nullable, corrected bool default false, thumbnail text nullable, logged_at timestamptz)`
  - `orders(id, restaurant_id, supplier_id, week_start timestamptz, lines jsonb OrderLine[], status text 'draft'|'accepted', created_at)`
- Produces `getDb(): Promise<Db>` in `src/db/client.ts` — `pg` Pool when `DATABASE_URL` set, else PGlite at `.data/pglite`; runs migrations from `drizzle/` on first call.
- Produces `seed(db: Db, now: Date): Promise<void>` — idempotent (truncates then inserts) "Casa Verde" (slug `casa-verde`, Valencia), 2 suppliers (Huerta Fresca – produce; Mercat Central – meat/fish/dairy), 12 ingredients (tomatoes, lettuce, onions, peppers, potatoes, lemons, bread, rice, chicken, hake, mussels, cream) with realistic €/kg and pack sizes; Monday deliveries for weeks −2, −1, 0; waste logs for weeks −2 (~18% rate) and −1 (~11%) and a few in week 0.
- Script: `npm run db:seed` → `tsx src/db/seed.ts`; `npm test` → `vitest run`.

- [ ] Step 1: Scaffold Next app; add deps (`drizzle-orm @electric-sql/pglite pg @google/genai qrcode recharts zod`; dev `drizzle-kit vitest tsx @types/pg @types/qrcode`). Add `.data/` and `.env*.local` to `.gitignore`.
- [ ] Step 2: Write `seed.test.ts`: seed into an in-memory PGlite at `now = 2026-12-17T12:00+01:00`; assert 1 restaurant, 12 ingredients, deliveries exist in each of the 3 weeks, week −2 waste € / purchased € between 0.15 and 0.21, week −1 between 0.09 and 0.13; running seed twice leaves counts unchanged.
- [ ] Step 3: Run `npm test` → FAIL (no schema).
- [ ] Step 4: Implement schema, `drizzle-kit generate`, client, seed.
- [ ] Step 5: `npm test` → PASS; `npm run db:seed` succeeds; `npm run build` succeeds.
- [ ] Step 6: Commit `feat: scaffold, schema and seed data`.

### Task 2: Domain logic

**Files:** Create `src/domain/week.ts`, `src/domain/metrics.ts`, `src/domain/orders.ts`, `src/domain/badge.ts`, `src/domain/format.ts`; tests alongside (`*.test.ts`).

**Interfaces:**
- `weekStart(d: Date): Date` / `weekRange(d: Date): { start: Date; end: Date }` — Europe/Madrid Monday 00:00, DST-correct (use `Intl.DateTimeFormat` offset lookup; no tz library).
- `type IngredientWeek = { ingredientId: number; name: string; supplierId: number; purchasedKg: number; wastedKg: number; wastedCost: number; purchasedCost: number; packSizeKg: number }`
- `wasteRate(wasted: number, purchased: number): number | null` — null when purchased ≤ 0.
- `weekTotals(rows: IngredientWeek[]): { wastedKg; wastedCost; purchasedCost; rate: number | null }`
- `type OrderLine = { ingredientId; name; lastWeekKg; wasteRate: number; nextKg; savedKg }`
- `buildOrderLines(rows: IngredientWeek[]): OrderLine[]` — Global Constraints formula; `savedKg = lastWeekKg − nextKg` (≥ 0).
- `badgeState(input: { rate: number | null; baselineRate: number | null; target: number; kgAvoided: number }): { certified: boolean; rateLabel: string; reductionPct: number | null; progress: number }` — progress = clamp((baseline − rate)/(baseline − target), 0, 1); certified only when rate !== null && rate ≤ target.
- `orderEmail(supplierName, restaurantName, weekStart, lines): { subject: string; body: string }`, `orderCsv(lines): string` (header `ingredient,last_week_kg,waste_rate,next_week_kg`).
- `fmtEur(n)`, `fmtKg(n)`, `fmtPct(n | null)` → "—" for null.

- [ ] Step 1: Tests: `weekStart` for `2026-12-20T22:30Z` (Sun 23:30 Madrid) → `2026-12-14T23:00Z`; `2026-12-20T23:10Z` → `2026-12-20T23:00Z`; a date in the March-29-2026 DST week. `wasteRate(1,0)` → null. `buildOrderLines`: 10 kg purchased, 3 wasted, pack 2 → next 8 (7 rounded up to 2s), saved 2; 10 purchased, 8 wasted → rate capped 0.5 → next 5 rounded to 6 with pack 2; 0 purchased → line omitted. `badgeState`: rate null → certified false, label "—"; rate 0.08 target 0.1 → certified; baseline 0.18, rate 0.14, target 0.1 → progress 0.5. `orderCsv` header + one row per line. `fmtPct(null)` → "—".
- [ ] Step 2: Run → FAIL. Step 3: implement. Step 4: Run → PASS.
- [ ] Step 5: Commit `feat: domain logic for weeks, rates, orders, badge`.

### Task 3: Vision provider and detect route

**Files:** Create `src/vision/types.ts`, `src/vision/gemini.ts`, `src/vision/index.ts`, `src/vision/match.ts`, `src/app/api/detect/route.ts`; tests `src/vision/match.test.ts`, `src/app/api/detect/route.test.ts`.

**Interfaces:**
- `type Detection = { item: string; category: string; estimated_weight_kg: number; confidence: number }`
- `interface VisionProvider { detect(jpegBase64: string, catalog: string[]): Promise<Detection[]> }` — throws `VisionUnavailableError` on missing key/quota/network.
- `getVisionProvider(): VisionProvider` selects by `VISION_PROVIDER` (only `gemini` implemented; model `gemini-2.5-flash` or newest Flash, configurable via `GEMINI_MODEL`); uses JSON response schema; prompt gives the ingredient catalog names and asks for items in the photo of food waste, weight estimate in kg, confidence 0–1; parse with zod and drop invalid entries.
- `matchIngredient(label: string, ingredients: {id; name; aliases}[]): { id: number } | null` — case/accents-insensitive exact or alias match, then singular/plural.
- `POST /api/detect` body `{ image: string /* base64 jpeg */, thumbnail: string }` → `{ items: Array<{ logId: number; label; kg; cost; confidence; ingredientId: number | null; needsReview: boolean }> }`. Each detection is inserted as a `waste_logs` row (source `vision`, predicted_* set, cost = kg × price_per_kg or 0 if unmatched). `needsReview = confidence < 0.7 || ingredientId === null`. Errors: missing key/quota → 503 `{ error: "vision_unavailable" }`; bad body → 400.
- Route takes the provider via an injectable `detectHandler(req, deps)` export so tests pass a fake provider and PGlite db.

- [ ] Step 1: Tests: `matchIngredient("Tomatoes")`, `"tomate"` (alias), `"Pimientos"` → matched; `"banana"` → null. Route: fake provider returning one confident tomato 0.5 kg → 1 row, cost = 0.5 × tomato price, needsReview false; fake returns `[]` → 200 `items: []`; fake throws `VisionUnavailableError` → 503; body without image → 400.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS.
- [ ] Step 5: Commit `feat: vision provider and detect route`.

### Task 4: Passcode and write routes

**Files:** Create `src/lib/auth.ts`, `src/app/api/login/route.ts`, `src/app/api/waste/route.ts` (POST manual log), `src/app/api/waste/[id]/route.ts` (PATCH correct, DELETE), `src/app/api/deliveries/route.ts`, `src/app/api/orders/route.ts` (POST generate), `src/app/api/orders/[id]/accept/route.ts`, `src/app/login/page.tsx`; test `src/lib/auth.test.ts`, `src/app/api/write-routes.test.ts`.

**Interfaces:**
- `isAuthorized(req: Request): boolean` — cookie `zwk_pass` equals HMAC-SHA256(`KITCHEN_PASSCODE`, "zwk") hex; if `KITCHEN_PASSCODE` unset, always true (local dev) and a console warning.
- `POST /api/login {passcode}` → sets cookie (httpOnly, sameSite lax, 30 days) or 401.
- `POST /api/waste {ingredientId, kg}` → manual log, cost from catalog.
- `PATCH /api/waste/:id {ingredientId, kg}` → sets `corrected=true`, recomputes cost, keeps predicted_*.
- `POST /api/deliveries {ingredientId, kg, deliveredAt?}`.
- `POST /api/orders` → builds draft orders for current week per supplier via `buildOrderLines`, returns them.
- `POST /api/orders/:id/accept` → status accepted; inserts deliveries (source `order`) dated next week's Monday 08:00 Madrid.
- `/api/detect` also requires auth. `src/middleware.ts` redirects `/bin`, `/orders`, `/deliveries` to `/login` when unauthorized.

- [ ] Step 1: Tests: with `KITCHEN_PASSCODE=demo`, POST `/api/waste` without cookie → 401; with valid cookie → 201 and row cost = kg × price; PATCH sets corrected and keeps predicted_label; accept inserts deliveries in next week.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS.
- [ ] Step 5: Commit `feat: passcode-protected write routes`.

### Task 5: Data queries

**Files:** Create `src/db/queries.ts`; test `src/db/queries.test.ts`.

**Interfaces:**
- `getRestaurant(db, slug): Promise<Restaurant | null>`
- `getIngredientWeeks(db, restaurantId, weekStartDate): Promise<IngredientWeek[]>`
- `getWeekSeries(db, restaurantId, weeks: number, now): Promise<Array<{ weekStart: Date; wastedCost; purchasedCost; rate: number | null }>>`
- `getBaselineRate(db, restaurantId): Promise<number | null>` — earliest week with deliveries.
- `getKgAvoided(db, restaurantId): Promise<number>` — Σ savedKg over accepted orders.
- `getRecentLogs(db, restaurantId, limit): Promise<WasteLog[]>`

- [ ] Step 1: Tests on seeded PGlite: current week returns 12 rows; series of 3 weeks has decreasing rate; baseline equals week −2 rate; kgAvoided 0 before accepting, > 0 after accepting a generated order.
- [ ] Step 2: FAIL. Step 3: implement. Step 4: PASS. Step 5: Commit `feat: dashboard queries`.

### Task 6: UI — layout, dashboard, bin page, deliveries

**Files:** `src/app/layout.tsx`, `src/app/page.tsx` (dashboard), `src/app/bin/page.tsx` + `src/app/bin/BinCamera.tsx` (client), `src/app/deliveries/page.tsx`, `src/components/*` (StatCard, WasteChart, LogFeed, ConfirmCard, ManualLogForm).

- Dashboard: header "Casa Verde"; stat cards: "Money thrown away this week" (€), kg wasted, waste rate, kg avoided; bar chart waste € by ingredient; line chart weekly rate (3 weeks) with target line; recent log feed (auto-refresh every 5 s via `router.refresh()`).
- Bin page: `getUserMedia` video; big "Log throw" button; "Auto" toggle that samples frames every 1 s at 64×48 and triggers capture when mean abs pixel diff > 12 and then 2 s of stillness (cooldown 5 s); capture → 768 px JPEG + 320 px thumbnail → `/api/detect`; results animate into a list; live counter animates; `needsReview` items show ConfirmCard (dropdown of ingredients + kg input, ✓ keeps, ✎ patches); 503 → banner "Camera AI unavailable — log manually" and ManualLogForm focused.
- Visual style: light, green accent (`emerald-600`), large numbers, works on a 1280×720 screen recording.
- [ ] Step 1: Implement. Step 2: `npm run build` passes. Step 3: Verify in browser preview: dashboard shows seeded numbers; manual log raises the counter; bin page renders camera prompt. Step 4: Commit `feat: dashboard and bin logger UI`.

### Task 7: UI — orders and badge

**Files:** `src/app/orders/page.tsx` + client `OrderPanel.tsx`; `src/app/badge/[slug]/page.tsx`; `src/app/badge/[slug]/qr.svg/route.ts`.

- Orders: button "Generate adjusted supplier order" → per supplier card: table of lines (last week kg, waste %, next week kg, saved kg), email preview with Copy and `mailto:` button, "Download CSV", "Accept order" (shows "Booked for Monday").
- Badge: public, no auth, `revalidate = 60`; big status ("Zero-Waste Certified ✓" or "Working toward certification"), waste rate this week, "% less waste than week 1", kg avoided, progress bar to target, last updated time, QR (SVG via `qrcode`) to the badge URL built from `NEXT_PUBLIC_SITE_URL` or request host; "How this is verified" short text: numbers come straight from logged bin data and deliveries, no manual edits.
- [ ] Step 1: Implement. Step 2: build passes. Step 3: Browser check: generate → accept → dashboard kg avoided rises; badge reflects current week; QR decodes to badge URL. Step 4: Commit `feat: supplier orders and public badge`.

### Task 8: Submission package

**Files:** `README.md`, `docs/submission/writeup.md`, `docs/submission/video-script.md`, `docs/DEPLOY.md`, `LICENSE` (MIT).

- README: one-paragraph pitch, screenshots placeholder list, local run (`npm i`, `npm run db:seed`, `npm run dev`), env vars, architecture diagram (text), privacy note (point camera at bin, not staff).
- writeup.md: Devpost fields — Inspiration, What it does, How we built it, Challenges, What's next; **Theme paragraph** (problem: restaurants over-order perishables → measured by weekly waste rate € wasted ÷ € purchased vs. baseline, and kg not ordered); cost estimate per restaurant/month (one Flash call per throw × ~40 throws/day, plus free-tier hosting).
- video-script.md: 2:30 shot list with timestamps: hook (0:00–0:15 € counter), problem (0:15–0:30), live bin demo (0:30–1:15), order engine (1:15–1:45), badge + QR on phone (1:45–2:10), impact + feasibility (2:10–2:30).
- DEPLOY.md: Supabase project → `DATABASE_URL` (pooled), Vercel import, env vars, `npm run db:seed` against prod.
- [ ] Step 1: Write. Step 2: Commit `docs: submission package`.

### Task 9: Final verification

- [ ] `npm test` all pass; `npm run build` passes; `npm run lint` clean.
- [ ] Full flow in browser preview from a fresh seed; screenshot each page.
- [ ] Confirm `git ls-files` contains no `.env.local` and no keys.
