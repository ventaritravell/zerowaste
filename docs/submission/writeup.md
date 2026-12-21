# Devpost submission — Kitchen Zero

Track: **Theme Track — Rethinking Waste**

> Paste each section into the matching Devpost field. It matches the README word for word on the AI pipeline, the order channels and the numbers.

**Name:** Kitchen Zero

**Tagline:** A camera over the kitchen bin that orders the exact amount next week — and proves it with a public badge.

**Links:** Repo: https://github.com/ventaritravell/zerowaste · Live demo: https://zerowaste-beta.vercel.app · Badge: https://zerowaste-beta.vercel.app/badge/verde-smoothies · Video: [YouTube URL]

---

## Theme paragraph — the waste problem and how we'd measure it

Restaurants waste food at the ordering stage, not just the plate: they buy perishables to last week's habit, throw away what goes off, and order the same again. Each kilo binned was also grown, packed and trucked for nothing. Kitchen Zero targets **over-ordering of perishables in restaurant kitchens**. We measure it with one number per restaurant, the **waste rate**: € of food thrown away ÷ € of food bought, over the **last 7 days**, logged automatically at the bin and against deliveries. It works if (1) the waste rate falls compared with the restaurant's first week, and (2) **kg of food never ordered** keeps rising while the menu stays the same. Both are public on the restaurant's badge page, computed only from logs.

## Inspiration

Restaurant owners can tell you what they spend on food. Almost none can tell you what they throw away, so the waste never reaches the one decision that could prevent it: next week's order. A dashboard that shows waste doesn't change much on its own; we wanted the data to *do* something.

## What it does

- **Bin camera.** A webcam or phone over the kitchen bin. Boxes follow the food live, each with its name and weight (`Bananas · ≈ 360 g`). When something goes in, the throw is logged and priced at the restaurant's wholesale cost. A mixed throw is split item by item.
- **Trim isn't waste.** Peels, pits, cores and tops are thrown even with a perfect order, so they're logged as trim: no cost, not in the waste rate, and they never cut an order. Orange peels in the bin won't make you order fewer oranges.
- **Human in the loop.** Anything under 70% confidence, or not in the catalog, gets a one-tap confirm card with − / + one piece buttons. Every correction is saved next to the model's guess and a thumbnail, and the bin page shows the loop working: the camera's "right first time" rate per week and the number of corrections saved as training data.
- **Supplier order engine.** It predicts next week's need per ingredient from the last 4 weeks of deliveries, bin logs and run-outs, so the kitchen orders the exact amount: a product that was 30% wasted is ordered 30% lighter, one that ran out is ordered more, rounded to the supplier's pack size. The order goes to the supplier on **Telegram** (live today: connect your own bot in a minute), and supplier replies are read back into the app. Past orders can be imported by pasting a chat or photographing a ticket. WhatsApp Business and a Metro account link are built or planned and marked "coming soon".
- **Compost.** Fruit, veg and trim (no dairy) are offered to a nearby vegetable garden in one tap. The dashboard tracks kilos diverted to compost each week next to kilos of food binned.
- **Verified Zero-Waste badge.** A public page and QR code for the window, menu or Google Maps listing. It shows the live waste rate, the change since week one, and kg never ordered. Nobody can type the numbers in: they're recalculated from the logs on every view.

## How we built it

- **Next.js 16** (App Router, TypeScript) and **Tailwind CSS 4**.
- **Two vision models, each doing one job.** **YOLO11n** (ONNX, onnxruntime-web, in a web worker on the device) spots the foods it knows, and a small on-device follower keeps each box on the food about 30 times a second. Food that vanishes at the bin is logged as a throw. **Gemini Flash-Lite** (`gemini-3.1-flash-lite`, falling back to `gemini-3.5-flash-lite`) names and weighs what's in each box, called with the restaurant's ingredient catalog and a strict JSON schema that returns a **list** of items: `{ item, category, count, unit_weight_kg, estimated_weight_kg, hand_visible, spoiled, confidence }`. Replies are validated with Zod; malformed entries are dropped instead of crashing the logger.
- **Weight calibration.** One overhead photo can't weigh food, so the model counts pieces and estimates one piece, and the app holds that piece weight within 0.5×–1.5× of a typical piece for ~30 items (a banana ≈ 120 g, a handful of spinach ≈ 30 g). With no hand in the shot to show the scale, the throw goes to the cook to check.
- **Motion-triggered capture:** movement over the bin, then 2 s of stillness, then one shot (5 s cooldown).
- **Telegram Bot API** for orders and supplier replies; the bot token is stored encrypted.
- **Postgres via Drizzle ORM**: Supabase in production, embedded PGlite locally so it runs with zero setup.
- **188 automated tests** cover the money logic: week boundaries in Madrid time, the rolling waste rate, order prediction and pack rounding, trim vs waste, the logging-gap check on every weekday, badge state, piece-weight calibration, the write routes, Telegram and order imports.

## Challenges we ran into

- **Honest numbers on a Monday morning.** Deliveries land on Monday but waste builds up all week, so a calendar-week rate looks excellent every Monday morning, right after the delivery. That would make the badge greenwashing. The rate and the badge use a **rolling 7-day window** instead: always one weekly delivery and a full week of bin logs.
- **A badge you can't earn by not logging.** A kitchen could look certified by skipping the camera on busy shifts. Each week, throws logged per kg delivered are compared with the kitchen's previous 3 weeks. Far fewer throws for as much food puts the badge **on hold** until logging catches up. A genuinely quiet week (fewer deliveries too) doesn't trigger it.
- **Weighing from a photo.** Flat single-number weight guesses came back as ~0.2 kg for almost everything. Asking for a piece count and one piece's weight, then calibrating that against typical pieces, made the numbers believable; the cook's − / + one piece fixes the rest.
- **When the AI is wrong or down.** Low-confidence results go to the cook to confirm, and if the model is unreachable the page switches to logging by hand, so the numbers never stop.

## Accomplishments that we're proud of

- The full loop runs end to end: a throw in the bin changes next week's supplier order on Telegram.
- The badge can't be edited by hand, and can't be earned by not logging.
- Live boxes on a phone: on-device YOLO for speed, Gemini for the right name and weight.

## What we learned

The automation matters more than the dashboard. Showing an owner a waste chart rarely changes behaviour; changing the order they're about to send does.

## What's next

- WhatsApp Business ordering (built; waiting for Meta approval) and a Metro account link, so deliveries log themselves.
- A scale under the bin to calibrate weights, and a model fine-tuned on each kitchen's own corrections.
- Menu-level insights: link waste to dishes and prep schedules.
- Multi-restaurant accounts, and a public directory of certified restaurants.

## Feasibility and running cost

Hardware is a USB webcam (~€30) or an old phone, and any laptop or tablet already in the kitchen. Hosting runs on free tiers (Vercel + Supabase) for a single restaurant. Box-finding runs on the device, so only frames while something moves over the bin reach Gemini Flash-Lite: a few euros a month at most for a busy kitchen (check current Gemini pricing), against hundreds of euros of food a month.
