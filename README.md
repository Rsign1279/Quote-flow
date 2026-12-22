# QuoteFollow

A mobile-first follow-up tracker for small fence and deck contractors: log the estimates you've sent,
see who needs a follow-up **today**, copy a ready-made check-in message, log each contact, and record
which estimates turn into jobs.

Stack: **Next.js 16 (App Router)** · **Supabase Auth + Postgres with Row Level Security** · deployable to **Vercel**.

## Features

- **Today** (default screen): open estimates due today or overdue, oldest first; totals for open
  estimates and **"Won after a logged follow-up"** (Won this month, with ≥1 follow-up logged before closing).
- **Add estimate**: customer, project, amount (USD, stored as integer cents), date sent. Optional email,
  phone, notes. First follow-up defaults to *sent + 3 calendar days*; edit or clear it.
- **Estimates**: search by customer or project; filter Open / Won / Lost / All.
- **Estimate detail**: editable draft message whose wording changes after each logged follow-up. "Open in Texts" /
  "Open in Email" hand it to the owner's own app and get the log form ready; "Copy message" is the fallback.
  None of these log anything until the follow-up is saved. "Log follow-up"
  (email / text / call + next date or none); follow-up history; Mark Won / Lost with closed date; Reopen;
  Delete (with confirmation, for mistakes and duplicates).
- Due dates use the business's local calendar date (`businesses.timezone`, default `America/Chicago`).
- **Try demo**: `/demo` uses fictional customers stored only in the browser's localStorage — it never
  talks to the database, so it can't mix with real records.

## Data & security model

- `businesses` ← `business_members (user_id, role)` → `auth.users`. Every `estimates`/`follow_ups` row
  carries `business_id`; RLS allows access only to members of that business. Adding more businesses later
  is a matter of inserting more rows — no schema change.
- Follow-ups can only be written through the `log_follow_up()` RPC, which checks membership, requires the
  estimate to be Open, and atomically updates `next_follow_up_on`, `last_contacted_at`, `follow_up_count`.
- A trigger stops clients from forging server-maintained columns (`follow_up_count`, `last_contacted_at`,
  `business_id`, status on insert, …).
- `anon` has no table access. `/app` is gated by `proxy.ts` and a server-side session check.
- Public sign-ups are disabled; the owner account is created by an admin (below).

## Demo-only deployment (no database)

Import the repo into Vercel and deploy with **no environment variables**. The landing page and `/demo` work, and
sign-in is hidden. To turn on real accounts later, follow the setup below, add the two variables and redeploy.

## Setup: pilot owner account

1. **Create a Supabase project** at <https://supabase.com>.
2. **Apply the schema**: either `npx supabase link --project-ref <ref>` then `npx supabase db push`, or
   paste `supabase/migrations/20261206000000_init.sql` into *SQL Editor* and run it.
3. **Disable public sign-ups**: *Authentication → Sign In / Providers → Email*: turn off
   "Allow new users to sign up" (keep Email provider enabled).
4. **Create the owner user**: *Authentication → Users → Add user → Create new user*, enter the owner's
   email and a strong password, tick **Auto Confirm User**.
5. **Link the owner to the business** — in *SQL Editor* run:
   ```sql
   select public.setup_pilot_owner('owner@yourcompany.com', 'Your Fence & Deck Co', 'America/Chicago');
   ```
   (Only the SQL editor / service role can run this function.)
6. **Deploy to Vercel**: import the repo, set env vars from `.env.example`
   (`NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` — from *Project Settings → API*), deploy.
   In Supabase *Authentication → URL Configuration*, set Site URL to your Vercel URL.
7. Open the site, sign in with the owner's email/password, and tap **+ Add estimate**.

## Local development

```bash
npm install
npx supabase start          # needs Docker; applies migrations
cp .env.example .env.local  # fill with the URL + anon key printed by `supabase start`
npm run dev
```

Create a local owner the same way (Studio at http://127.0.0.1:54323 or the admin API), then run
`setup_pilot_owner(...)` with `psql postgresql://postgres:postgres@127.0.0.1:54322/postgres`.

## Checks

```bash
npm run typecheck && npm run lint && npm test   # unit tests: money, dates, queue, metrics, validation
node tests/demo.e2e.mjs                         # Browser checks in demo mode; no database. Build and start without env vars
node tests/e2e.mjs                              # Playwright acceptance flow against a running app + local Supabase
```

## Out of scope for the pilot

Billing, automatic sending, CRM integrations, team accounts, lead generation.
