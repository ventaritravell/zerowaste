# Deploying (Supabase + Vercel, free tiers)

About 15 minutes. You need a GitHub account, a Supabase account and a Vercel account.

## 1. Database — Supabase

1. Create a project at supabase.com (pick an EU region, e.g. Ireland (eu-west-1)).
2. Project → **Connect** → copy the **Transaction pooler** connection string (port 6543). Put the database password in it.
3. On your machine, in the project folder, put it in `.env.local`:
   ```
   DATABASE_URL=postgresql://postgres.xxxx:PASSWORD@aws-0-eu-central-1.pooler.supabase.com:6543/postgres
   ```
4. Create the tables and load the demo restaurant:
   ```bash
   npm run db:migrate
   npm run db:seed
   ```

## 2. Vision key — Google AI Studio

Create an API key at https://aistudio.google.com/apikey. The free tier is enough for the demo.

## 3. Hosting — Vercel

1. Push the repo to GitHub (public — the hackathon requires a public repo).
2. vercel.com → **Add New Project** → import the repo. Framework: Next.js (auto-detected).
3. Environment variables:

   | Name | Value |
   | --- | --- |
   | `DATABASE_URL` | the Supabase pooler URL from step 1 |
   | `GEMINI_API_KEY` | your key |
   | `KITCHEN_PASSCODE` | a passcode for the kitchen screens |
   | `NEXT_PUBLIC_SITE_URL` | `https://<your-project>.vercel.app` (after the first deploy) |
   | `CRON_SECRET` | any long random string — lets Vercel's daily cron rebuild the demo data |

   `vercel.json` pins functions to Dublin (`dub1`, next to your Supabase project in eu-west-1) and runs `/api/cron/reseed` daily at 08:00 UTC, so the demo restaurant's weeks stay current during judging. Without `KITCHEN_PASSCODE` the production kitchen screens stay locked.

4. Deploy. Open `/badge/casa-verde` to check the public page, then `/bin` (enter the passcode).
5. After setting `NEXT_PUBLIC_SITE_URL`, redeploy so the QR code points at the real address.

## Reset the demo before filming

```bash
npm run db:seed   # with DATABASE_URL in .env.local pointing at Supabase
```

## Troubleshooting

- **"The camera AI isn't reachable"** — `GEMINI_API_KEY` missing or quota hit. The app tries `gemini-3.1-flash-lite`, then `gemini-3.5-flash-lite`, skipping a model that has not answered within 4 s. If Google retires both, set `GEMINI_MODEL` to a comma-separated list of current Flash-Lite models from AI Studio. The Vercel logs (`vision unavailable: …`) show each model's error.
- **Camera doesn't open** — browsers only allow cameras on `https://` or `localhost`. Vercel URLs are https.
- **Kitchen pages loop back to the passcode screen** — cookies are `Secure` in production; use the https URL.
