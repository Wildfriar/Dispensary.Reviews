# Reviews — setup guide

User-submitted reviews are wired in but dark by default. They stay hidden
until you add Supabase credentials. Nothing changes on the live site until
you follow these four steps.

## 1. Create the Supabase project (~2 minutes)

1. Sign up at <https://supabase.com> (free tier is enough for ~500,000 reviews).
2. New project → name it `dispensary-reviews` → pick a region close to your users.
3. Wait ~2 minutes while Supabase provisions Postgres.

## 2. Create the tables (~30 seconds)

1. In Supabase, left sidebar → **SQL Editor** → **New query**.
2. Paste the contents of [`supabase/schema.sql`](supabase/schema.sql).
3. Click **Run**. You'll see `Success. No rows returned.`

## 3. Add four env vars to Vercel (~2 minutes)

In your Supabase project → left sidebar → **Settings → API**, grab:
- **Project URL** (`https://xxxxxxxx.supabase.co`)
- **service_role** key (⚠ server-side only; never commit, never share)

In Vercel → your project → **Settings → Environment Variables**, add:

| Name | Value |
|---|---|
| `SUPABASE_URL` | Your Supabase project URL |
| `SUPABASE_SERVICE_KEY` | Your service_role key |
| `ADMIN_PASSWORD` | A password for the moderation dashboard (make it long) |
| `ADMIN_COOKIE_SECRET` | A random string (e.g. the output of `openssl rand -hex 32`) |

Redeploy (Vercel does this automatically on env-var change).

## 4. You're live

- **Reviews now show on every listing page.** The "Write a review" button is visible.
  New submissions go to `status='pending'`.
- **Moderation dashboard:** <https://www.dispensary.reviews/admin/>
  Enter your `ADMIN_PASSWORD`. Approve, Reject or Spam each pending review.
  Approved reviews appear publicly within seconds.
- **Set up email notifications (optional):** in Supabase → **Database → Webhooks**,
  add a webhook on `INSERT into reviews` that POSTs to a notification service
  (e.g. Zapier, Make, or a Vercel function wired to Resend/SendGrid). Not
  required — you can just open `/admin/` once a day.

## Rich results in Google

Once a listing has at least 3 approved reviews, its pre-rendered page's
JSON-LD `aggregateRating` becomes eligible for Google's review-snippet
rich results (star ratings in search). Google re-crawls listings every
few days; expect stars in results within 2–4 weeks of hitting the
threshold.

## Rolling back

To disable reviews site-wide, remove `SUPABASE_URL` from Vercel. The
Reviews section auto-hides on every listing page. Your rows stay in
Supabase; nothing is lost.
