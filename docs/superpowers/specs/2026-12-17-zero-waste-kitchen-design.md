# Zero-Waste Kitchen — design

Date: 2026-12-17 · Hackathon: Arbiter Hacks V1, Theme Track "Rethinking Waste"
Deadline: 2026-12-20 21:00 PST = 2026-12-21 06:00 CET (late = not judged)

## Intent

A B2B tool for restaurant owners that closes the loop from food thrown away to
food not bought: a camera over the kitchen bin logs what is wasted and what it
cost; weekly, the system cuts next week's supplier order by what was wasted;
restaurants that stay under a waste threshold earn a public, verifiable badge.
Waste is prevented upstream (not grown, not shipped), which is the theme
track's "central, not bolted on" test.

## Hackathon constraints (from the rules page)

- Submit: public repo, 2–3 min demo video (YouTube/Vimeo), written description
  (what / how / next), plus a theme paragraph: the specific waste problem and how
  success is measured. Missing repo or video = ineligible.
- Rubric (theme): waste impact 35, technical execution 25, feasibility 20,
  presentation 20. Side prize: Best ML Usage.
- One track only; entrants must be students (user's responsibility).

## Goals

1. **Bin logger** (`/bin`): browser webcam; capture a frame on demand ("Log
   throw") and optionally on an interval when motion is detected. Frame goes to a
   server route that calls a vision model with a structured-JSON prompt returning
   `{ items: [{ item, category, estimated_weight_kg, confidence }] }`. Server
   matches `item` to the restaurant's ingredient catalog and computes cost from
   the catalog's wholesale €/kg. Live "Money thrown away this week" counter.
2. **Human-in-the-loop**: detections below a confidence threshold (default 0.7)
   or unmatched items show a one-tap confirm/correct card. Every correction is
   stored with the original prediction (labelled data → Best ML Usage story).
   A manual "log item" form is the fallback for demos.
3. **Dashboard** (`/`): this week's waste € and kg, waste by ingredient, waste %
   per ingredient (wasted kg ÷ purchased kg), trend vs. week 1 baseline,
   recent log feed.
4. **Supplier re-order engine** (`/orders`): per supplier, per ingredient:
   `next_qty = purchased_qty × (1 − waste_rate)`, waste_rate capped at 50% (never
   cut more than half in one week), rounded up to the supplier's pack size,
   ingredients with no purchases skipped. Output: a ready-to-send email
   (subject + body, copy button, `mailto:` link) and a CSV download. Generated
   orders are saved so "kg not ordered" accumulates as an impact metric. No
   email is actually sent by the app.
5. **Public badge** (`/badge/[slug]`): no login; shows restaurant name, current
   waste rate (wasted € ÷ purchased €, rolling 7 days), reduction vs. baseline
   week, kg avoided via order cuts, a progress bar to target, and a QR code to
   its own URL. "Certified" state only while waste rate ≤ target (default 10%);
   otherwise shows "Working toward certification". Numbers come straight from
   the log — no manual override — so it's verifiable. Last-updated timestamp.
6. **Seed data**: one demo restaurant ("Casa Verde", Valencia-style menu) with
   ~12 ingredients, 2 suppliers, 2 past weeks of invoices and waste logs where
   week 2 is visibly better than week 1, so every screen has data.

## Non-goals

- Auth/multi-tenant accounts (single demo restaurant, slug-addressed badge).
- Sending emails, supplier integrations, invoice OCR.
- Native/hardware apps; a social-media generator.

## Anti-goals

- Numbers on the badge that can be edited by hand (would be greenwashing).
- A demo that breaks if the vision API misfires — manual fallback must exist.
- Committing any API key.

## Approaches considered

1. **Next.js (App Router, TypeScript) + Supabase Postgres, deployed on Vercel**
   — chosen. One codebase for UI + API routes, free hosting, real public URL so
   the QR badge works; Supabase gives a hosted DB and a table editor for demos.
2. Python FastAPI + SQLite on a laptop — simplest, but the badge dies when the
   laptop is off; weak on feasibility.
3. Streamlit — fastest dashboard, but webcam capture and a public badge page are
   awkward and it looks like a prototype (hurts polish).

## Decisions

- Vision provider: Google Gemini Flash (free tier) behind a small provider
  interface so OpenAI or Claude can be swapped in via env var. If no key is
  set, the route returns a clear error and the UI points to manual logging.
- Currency €; weights kg.
- Project lives at `Desktop/zero-waste-kitchen`, separate from other repos.
- User places their own keys in `.env.local`; `.env.example` is committed.
- Submission docs in repo: `README.md`, `docs/submission/writeup.md`
  (description + theme paragraph + per-restaurant cost estimate),
  `docs/submission/video-script.md` (2–3 min shot list).

## Builder calls (settled after design review)

- **Time window:** everything (dashboard, waste %, badge, order engine) uses the
  current calendar week, Monday 00:00 Europe/Madrid. Purchases are deliveries
  dated in that week. Baseline = the restaurant's first week with data. Seed
  covers 3 weeks: two past weeks + the current week's Monday delivery, so no
  screen ever divides by zero (rates show "—" if purchases are 0).
- **Purchases:** a simple "Record delivery" form (ingredient, kg, date) exists
  next to the seed data. A generated order can be **accepted**, which records it
  as next Monday's delivery — closing the loop; "kg avoided" = Σ(purchased last
  week − ordered) on accepted orders.
- **Write protection:** all write routes and `/bin` require a shared kitchen
  passcode (`KITCHEN_PASSCODE` env, cookie after entry). Badge and dashboard
  reads are public. This keeps the badge's numbers trustworthy and protects the
  vision quota.
- **Labelled data:** each detection stores prediction, correction (if any),
  and a small JPEG thumbnail (≤ 320 px, stored inline in the DB — no object
  storage). README notes the camera should face the bin, not staff.
- **Database:** Drizzle ORM on Postgres. Locally, with no `DATABASE_URL`, it uses
  PGlite (embedded Postgres, file in `.data/`) so building is never blocked on
  accounts; production points `DATABASE_URL` at Supabase. Same schema and SQL
  for both. Supabase + Vercel accounts are created by the user before deploy
  (target: Saturday).

## Left to the builder

Schema details, component structure, styling (clean, light, green accent),
motion-detection method, chart library, test layout. Keep the pure logic
(cost, waste rate, order cut, badge state) in plain functions with unit tests.
