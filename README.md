# Kitchen Zero

**A camera over the school kitchen bin that orders the exact amount next week — so school meal money feeds children, not the bin.**

School kitchens throw away a lot of food. They order perishables out of habit, some goes off before it's served, and next week the same order goes out again. Every euro in the bin is a euro a tight school meal budget can't spend on children's food, and the waste adds to the climate crisis children will grow up in.

Kitchen Zero closes that loop. It's built first for school cafeterias, and works the same way in restaurants and any other kitchen that buys food every week:

1. **Bin camera** — a webcam or phone above the kitchen bin. Every throw is named, weighed and priced at the kitchen's wholesale cost. Mixed throws are split item by item. Staff just throw: no buttons, no scales.
2. **Supplier order engine** — predicts next week's need per ingredient from the last 4 weeks of deliveries, bin logs and run-outs: a product that was 30% wasted is ordered 30% lighter (never more than half), one that ran out is ordered more, rounded to the supplier's pack size. The order goes to the supplier on **Telegram**; accepting it books next Monday's delivery.
3. **Compost for the school garden** — fruit and veg scraps are offered in one tap to the school garden or a community garden.
4. **A game for the students** — each kitchen gets its own page for the children who eat there. They see how much food their school kitchen throws away each month, then play *Kitchen Week*, a 3D game where they run the school kitchen for a week. [Try the demo school](https://zerowaste-beta.vercel.app/play/sunflower-primary).
5. **Verified Zero-Waste badge** — a public page with a QR code that a school can share with parents, teachers and students (or a restaurant can put in its window). It shows the kitchen's live waste rate, computed only from bin logs and deliveries. Nobody can type the numbers in, and skipping the camera can't earn it (see below).

Entered in **unihacks** (Waste and Recycling track), a high school hackathon inspired by issues UNICEF works on. Built in December 2026 — see [Prior work](#prior-work-and-credits). The live demo kitchen is a smoothie bar in Valencia, "Verde Smoothie Bar", reset every morning; a school kitchen uses the same screens.

## For the students

Built during unihacks. A kitchen opens **Kids' game** in the top bar and gets a link and a QR code for its students: `/play/<kitchen>`.

- **Their school's bin, month by month.** "We cut 12.7 kg of food waste in November", with one bar per month, worked out from the bin logs each time the page opens.
- **Kitchen Week.** A full-screen 3D school kitchen, built in code with three.js (nothing to download): a fridge, an oven, a window onto the school garden, one crate per food, and a chalkboard showing the school's own bin, month by month. The week starts on Sunday night with an order sheet: a normal week in each of the last three months, showing what the kitchen ordered out of habit, what was eaten, what went in the bin, and when it ran out. Children order the whole week for 100 students and 20 teachers. Then they run the kitchen from Monday to Friday. After each lunch some food starts to go off, even when the order was right: they drag it to the oven (banana bread, croutons, soup: still lunch), the compost (only for mouldy food) or the bin. After Friday, food they ordered too much of is wasted. They get up to three stars (an exact order, every rescue right, nobody went without) and see their order next to the exact amount Kitchen Zero would order. Each food comes with a fact and a tip for home, behind a Notes button.
- **Nothing about the children.** No sign-in, no names, no cookies, no tracking. The best score stays on the child's own device.
- **Demo:** [Sunflower Primary](https://zerowaste-beta.vercel.app/play/sunflower-primary), a made-up school with four months of simulated bin logs, reset every morning.

## Why school kitchens

- **Meal budgets go further.** Food that's never over-ordered is money the school keeps for better meals.
- **Less pollution where children live.** Less food in landfill means less methane, and smaller orders mean fewer delivery trucks near schools.
- **Scraps grow food.** Peels and trimmings become compost for school gardens, where students can grow vegetables.
- **Students learn from it.** Their own page shows the school's bin month by month, and a two-minute game teaches what to eat, cook, freeze or compost at home.
- **Students can follow it.** The badge turns the cafeteria's waste into one number the whole school can watch fall, week by week.

## Screens

| Screen | Path |
| --- | --- |
| Today — food binned this week, compost, stock and what to order | `/` |
| Bin camera — live boxes, log throws by camera, photo, or by hand | `/bin` |
| Orders — next week's order per supplier, send on Telegram, import past orders | `/orders` |
| Deliveries — record what came in | `/deliveries` |
| Telegram setup — connect the shop's own bot | `/telegram` |
| Kids' game — link and QR code for students | `/kids` |
| Students' page and game | `/play/sunflower-primary` |
| Public badge + QR | `/badge/verde-smoothies` |

There is no sign-in: every screen opens straight away.

## How the AI is used

Two models, each doing what it's good at:

- **On-device boxes (YOLO11n).** In the browser, a YOLO11n ONNX model runs in a web worker (WebGPU or WASM) and spots the few foods it knows. Gemini names every food and finds the bin; a small on-device follower (`src/app/bin/follow.ts`) then keeps each box on the food about 30 times a second. When followed food vanishes at the bin, that is a throw and it's logged by itself (`src/app/bin/watch.ts`). YOLO's own class names are never shown: they're often wrong for kitchen food.
- **Naming and weighing (Gemini Flash-Lite).** While something moves over the bin, up to two frames a second go to `gemini-3.1-flash-lite` (falling back to `gemini-3.5-flash-lite`) with the kitchen's ingredient catalog and a strict JSON schema. Each box gets a name, a piece count and one piece's weight, shown live in side cards (`≈ 120 g`, CO2e, on your stock list or not).
- **Logging a throw.** Motion-triggered capture (movement over the bin, then 2 s of stillness, 5 s cooldown) sends one frame with the same schema. The reply is a **list**, one entry per item, so a mixed throw (banana peels + half a mango + spinach) logs as three rows, not one:
  `{ item, category, count, unit_weight_kg, estimated_weight_kg, hand_visible, spoiled, confidence }`.
- **Weight calibration.** A single overhead photo can't weigh food, so the model counts pieces and estimates one piece; the app holds that piece weight within 0.5×–1.5× of a typical piece for ~30 known items (a banana ≈ 120 g, a handful of spinach ≈ 30 g, an avocado ≈ 200 g). Dense items stop being over-guessed and leafy ones stop looking heavier than they are. With no hand in the shot to show the scale, the throw goes to the cook to check, and the confirm card has **− / + one piece** buttons.
- **Human in the loop.** Anything under 70% confidence, or not in the catalog, shows a one-tap confirm card. Each correction is stored next to the model's original guess and a 320 px thumbnail. The bin page shows the loop working: **right first time** per week, and the number of **corrections saved as training data**.
- If the model is unreachable, the page says so and the cook logs by hand — the numbers never stop.

## How the numbers work

- **Waste rate** = € thrown away ÷ € bought.
- **Rolling 7 days, not the calendar week.** Deliveries arrive Monday but waste builds all week, so a calendar-week rate would look perfect every Monday morning — greenwashing. The current rate (and the badge) always covers the last 7 days: one weekly delivery and a full week of bin logs.
- **Trim isn't waste.** Peels, pits, cores and tops are thrown even with a perfect order. They're logged as **trim**: no cost, never in the waste rate, never linked to an ingredient, so the order engine won't cut oranges when only orange peels hit the bin. They go to compost.
- **Compost.** Fruit, veg and trim (no dairy) can be offered to a nearby vegetable garden in one tap (WhatsApp, Telegram or copy). The dashboard shows kilos diverted to compost per week, next to kilos of food binned.
- **Badge guard against under-logging.** A kitchen could look certified by not using the camera on busy shifts. Each week, throws logged per kg delivered are compared with the kitchen's previous 3 weeks. If fewer than half the usual throws were logged for the food delivered, the badge goes **on hold** until logging catches up. A quiet week (fewer deliveries too) doesn't trigger it.
- **Certified** only while the last-7-days rate ≤ the target (10%) and there's no logging gap.
- **One booked order per supplier per week**, so deliveries can't be double-counted.

## Order channels — what's live

| Channel | Status |
| --- | --- |
| **Telegram** | **Live.** Connect the shop's own bot with a BotFather token on `/telegram` and send each supplier their link. Orders go out from `/orders`, and supplier replies are read back into the app. |
| Import past orders | **Live.** Paste a chat or photograph a ticket on `/orders`; the AI reads the lines into deliveries. |
| WhatsApp Business | Built, not switched on (needs Meta approval). Shown as "coming soon". |
| Metro account link | Coming soon. |

## Run it locally

Needs Node 20+.

```bash
npm install
cp .env.example .env.local   # add GEMINI_API_KEY
npm run db:seed              # demo smoothie bar "Verde Smoothie Bar" with 5 weeks of data
npm run dev                  # http://localhost:3000
```

With no `DATABASE_URL`, data lives in an embedded Postgres (PGlite) under `.data/`. Without `GEMINI_API_KEY` everything works except camera recognition (log by hand).

```bash
npm test                     # 188 unit + integration tests
```

Deploying: see [docs/DEPLOY.md](docs/DEPLOY.md). The public demo kitchen is rebuilt every morning by a Vercel cron (`/api/cron/reseed`, needs `CRON_SECRET`) so its weeks stay current.

## Stack

Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Drizzle ORM on Postgres (Supabase in production, PGlite locally) · Google Gemini Flash-Lite · YOLO11n on onnxruntime-web · Telegram Bot API · Vitest.

## Privacy

Point the camera at the bin opening, not at the kitchen. Only frames taken while something moves over the bin are sent for recognition; a 320 px thumbnail is kept with each log for auditing.

## Project layout

```
src/domain/     pure logic: weeks, waste rate, order prediction, badge, bin stats, compost (unit-tested)
src/vision/     VisionProvider interface, Gemini implementation, catalog matching, piece weights
src/app/bin/    camera, YOLO worker, tracker, live overlay
src/server/     request handlers (detect, identify, writes, Telegram, imports, dashboard data)
src/db/         schema, client (Postgres or PGlite), queries, seed
docs/           submission writeup, video script, deploy guide
```

## Prior work and credits

- **Where it started.** I started building Kitchen Zero in December 2026, first as a tool for restaurant kitchens. That version already had the bin camera, the order engine, compost and the public badge.
- **What changed for unihacks.** I refocused the project on school kitchens and the children they feed: the problem statement, the impact and this README, plus a new demo video. I also built the students' page, the *Kitchen Week* 3D game, and the Sunflower Primary demo school.
- **Food facts.** The numbers in the game come from WRAP: [loose fruit and vegetables (2024)](https://www.wrap.ngo/media-centre/press-releases/loose-fruit-and-vegetables-cut-household-food-waste) and [milk waste (2018)](https://www.wrap.ngo/content/opportunities-reduce-waste-along-journey-milk-dairy-home).
- **AI tools.** Claude (Anthropic) helped write the code, the docs and the demo video. Inside the app, Google Gemini names and weighs food, and YOLO11n by Ultralytics (AGPL-3.0) finds it on the device.
- **Open-source code and services.** Next.js, Tailwind CSS, Drizzle ORM, PGlite, onnxruntime-web and Vitest, under their own licences; Supabase, Vercel and the Telegram Bot API on their free tiers.

## License

AGPL-3.0 (see [LICENSE](LICENSE)). The live bin-camera boxes use the YOLO11n model by Ultralytics,
which is licensed under AGPL-3.0, so this project is too: if you run a modified version as a web
service, you must publish your changes under the same licence.
