# Devpost submission — Zero-Waste Kitchen

Track: **Theme Track — Rethinking Waste**

> Paste each section into the matching Devpost field. Replace the bracketed links before submitting.

**Tagline:** A camera over the kitchen bin that cuts next week's supplier order — and proves it with a public badge.

**Links:** Repo: [GitHub URL] · Live demo: [Vercel URL] · Badge: [Vercel URL]/badge/casa-verde · Video: [YouTube URL]

---

## Theme paragraph — the waste problem and how we'd measure it

Restaurants waste food at the ordering stage, not just the plate: they buy perishables to last week's habit, throw away what goes off, and order the same again. Each kilo binned was also grown, packed, and trucked for nothing. Zero-Waste Kitchen targets **over-ordering of perishables in restaurant kitchens**. We measure success with one number per restaurant per week, the **waste rate**: € of food thrown away ÷ € of food bought, logged automatically at the bin and against deliveries. It works if (1) the weekly waste rate falls compared with the restaurant's first week, and (2) **kg of food never ordered** — the cuts on accepted supplier orders — keeps rising while the menu stays the same. Both numbers are public on the restaurant's badge page, computed only from logs, so anyone can check them.

## Inspiration

Restaurant owners can tell you what they spend on food. Almost none can tell you what they throw away, so the waste never reaches the one decision that could prevent it: next week's order. Dashboards that show waste don't change much on their own; we wanted the data to *do* something.

## What it does

- **Bin camera.** A webcam over the kitchen bin. When something goes in, the app takes a frame, a vision model names each item and estimates its weight, and the app prices it at the restaurant's wholesale cost. A big counter shows the money going in the bin this week.
- **Human in the loop.** Anything the model isn't sure about (under 70% confidence) or doesn't recognise gets a one-tap confirm card. Every correction is saved next to the model's guess, so each kitchen builds its own labelled dataset.
- **Supplier re-order engine.** One click compares the last 7 days of deliveries with the bin log and drafts next week's order for each supplier. An ingredient that was 30% wasted is ordered 30% lighter (never more than half), rounded up to the supplier's pack size. You get a ready-to-send email and a CSV; accepting the order books it as next Monday's delivery.
- **Verified Zero-Waste badge.** A public page and QR code for the restaurant's window, menu, or Google Maps listing. It shows the live waste rate, the change since week one, and kg never ordered. Certification only holds while this week's waste is under 10%, and the numbers are recalculated from the logs on every view. Nobody can type them in.

## How we built it

- **Next.js 16** (App Router, TypeScript) for the pages and API routes; **Tailwind CSS** for the UI.
- **Gemini Flash** for vision, called with the restaurant's ingredient catalog and a strict JSON schema (`item`, `category`, `estimated_weight_kg`, `confidence`). Replies are validated with Zod; malformed entries are dropped instead of crashing the logger. The provider sits behind an interface so OpenAI or Claude can be swapped in.
- **Catalog matching** handles aliases, plurals and Spanish names ("tomates", "pimientos").
- **Motion-triggered capture** in the browser: it compares 64×48 frames for movement, waits for 2 s of stillness, then shoots.
- **Postgres via Drizzle ORM**: Supabase in production, embedded PGlite locally so it runs with zero setup.
- **44 automated tests** cover the money logic: week boundaries in Madrid time (including daylight-saving weeks), the rolling waste rate, the order-cut formula, pack rounding, badge state, the write routes, the passcode check, and one booked order per supplier per week.

## Challenges we ran into

- **Honest numbers mid-week.** Deliveries land on Monday, but waste builds up all week, so a raw rate looks excellent every Monday. That would make the badge greenwashing. The badge uses the last 7 days instead: one weekly delivery and a full week of bin logs, every time. The badge page explains this.
- **When the AI is wrong or down.** A logger that stops when the API fails loses data. Low-confidence results go to the cook to confirm, and if the model is unreachable the page switches to logging by hand.
- **Rounding.** Suppliers sell in packs. Rounding the cut quantity naively overshot by a whole pack on floating-point edge cases; we round up with a tolerance and test it.

## Accomplishments that we're proud of

- The full loop runs end to end: a throw in the bin changes next week's supplier order.
- The badge can't be edited by hand. It's only ever a view of the logs.

## What we learned

The automation matters more than the dashboard. Showing an owner a waste chart rarely changes behaviour; changing the order they're about to send does.

## What's next

- Integrate with supplier ordering systems and invoice inboxes, so deliveries are logged automatically.
- A scale under the bin to calibrate the model's weight estimates, and a fine-tuned model trained on each kitchen's confirmed corrections.
- Menu-level insights: link waste to dishes and prep schedules.
- Multi-restaurant accounts, and a public directory of certified restaurants.

## Feasibility and running cost

Hardware is a USB webcam (~€30) and any laptop or tablet already in the kitchen. Hosting runs on free tiers (Vercel + Supabase) for a single restaurant. Vision cost: a busy kitchen might log about 40 throws a day, roughly 1,200 small image calls a month. At Flash-tier pricing that is a few euros a month at most (check current Gemini pricing), against hundreds of euros of food a month that the order cuts can save.
