# Zero-Waste Kitchen

**A camera over the kitchen bin that stops the waste before it's bought.**

Restaurants throw away food they paid for, then order the same amount again next week. Zero-Waste Kitchen closes that loop:

1. **Bin camera** — a webcam above the kitchen bin. Every throw is identified by a vision model (item, weight, confidence) and priced at the restaurant's wholesale cost. A live counter shows the money going in the bin.
2. **Supplier re-order engine** — compares the last 7 days of deliveries with what was thrown away and drafts next week's order per supplier: an ingredient that was 30% wasted is ordered 30% lighter (never more than half), rounded up to the supplier's pack size. Ready-to-send email + CSV. Accepting an order books it as next Monday's delivery.
3. **Verified Zero-Waste badge** — a public page with a QR code for the window or menu. It shows the restaurant's live waste rate, computed only from bin logs and deliveries. Nobody can type the numbers in.

Built for **Arbiter Hacks V1 — Theme Track: Rethinking Waste**.

## Screens

| Screen | Path | Who |
| --- | --- | --- |
| Dashboard — money thrown away, weekly waste rate, where it went | `/` | owner (public read) |
| Bin camera — log throws by camera, photo, or by hand | `/bin` | kitchen (passcode) |
| Supplier orders — generate, email, CSV, accept | `/orders` | owner (passcode) |
| Deliveries — record what came in | `/deliveries` | kitchen (passcode) |
| Public badge + QR | `/badge/verde-smoothies` | anyone |

## How the AI is used

- The bin frame goes to **Gemini Flash** with the restaurant's ingredient catalog and a strict JSON schema: `{ item, category, estimated_weight_kg, confidence }`.
- Labels are matched to the catalog (aliases, plurals, Spanish names), costed at €/kg.
- **Human in the loop:** anything under 70% confidence, or not in the catalog, shows a one-tap confirm card. Each correction is stored next to the model's original guess and a small thumbnail, so the kitchen builds a labelled dataset of its own waste.
- If the model is unreachable, the page says so and the cook logs by hand — the numbers never stop.
- Motion-triggered capture: the camera watches for movement over the bin, waits for 2 s of stillness, then shoots (5 s cooldown).

## How the numbers work

- **Waste rate** = € thrown away ÷ € bought, per calendar week (Monday 00:00, Madrid time).
- The **current rate** (and the badge) covers the **last 7 days**. Deliveries arrive Monday but waste builds all week, so a calendar-week rate would look perfect every Monday morning — which would be greenwashing. A rolling window always holds one weekly delivery and a full week of bin logs.
- **Certified** only while the last-7-days rate ≤ the target (10%).
- **One booked order per supplier per week.** Once next week's order to a supplier is accepted, regenerating won't draft another, so deliveries can't be double-counted.
- **Food never ordered** = sum of kg cut on accepted orders.

## Run it locally

Needs Node 20+.

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY and a KITCHEN_PASSCODE
npm run db:seed              # demo smoothie bar "Verde Smoothie Bar" with 3 weeks of data
npm run dev                  # http://localhost:3000
```

With no `DATABASE_URL`, data lives in an embedded Postgres (PGlite) under `.data/`. Without `GEMINI_API_KEY` everything works except camera recognition (log by hand). Without `KITCHEN_PASSCODE` the kitchen screens are open in local dev; in production they stay locked until it is set.

```bash
npm test                     # 44 unit + integration tests (domain logic, routes, queries)
```

Deploying: see [docs/DEPLOY.md](docs/DEPLOY.md). The public demo restaurant is rebuilt every morning by a Vercel cron (`/api/cron/reseed`, needs `CRON_SECRET`) so its weeks stay current.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Drizzle ORM on Postgres (Supabase in production, PGlite locally) · Google Gemini Flash · Vitest.

## Privacy

Point the camera at the bin opening, not at the kitchen. Only frames taken at the moment of a throw are sent for recognition; a 320 px thumbnail is kept with each log for auditing.

## Project layout

```
src/domain/     pure logic: weeks, waste rate, order cuts, badge state (unit-tested)
src/vision/     VisionProvider interface, Gemini implementation, catalog matching
src/server/     request handlers (detect, writes, dashboard data)
src/db/         schema, client (Postgres or PGlite), queries, seed
src/app/        pages and API routes
docs/           design, plan, submission writeup, video script, deploy guide
```

## License

AGPL-3.0 (see [LICENSE](LICENSE)). The live bin-camera boxes use the YOLO11n model by Ultralytics,
which is licensed under AGPL-3.0, so this project is too: if you run a modified version as a web
service, you must publish your changes under the same licence.
