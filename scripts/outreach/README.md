# Path C — Operator-Cooperative Outreach

Free, no-API campaign to populate the 720 Premium + Select listings with operator-supplied content (logos, photos, descriptions, hours, payment methods).

## What's here

| File | Purpose |
|---|---|
| `export-operators.js` | Rebuilds `scratchpad/outreach/operators.csv` from `site/data.js`. |
| `email-template.md` | First-touch, follow-up, and final-nudge email templates. |
| `scratchpad/outreach/operators.csv` | **The working list** — 720 rows, all editable. |

## Current state

- **720 operators** exported.
- **310** already have a phone or website in our data — contact is available immediately.
- **410** have neither — contact info needs to be looked up before outreach.

## Step-by-step

### Step 1 — Rebuild the CSV (already done, re-run any time)

```bash
node scripts/outreach/export-operators.js
```

Writes `scratchpad/outreach/operators.csv`.

### Step 2 — Fill in emails for the 310 already-contactable operators (quick)

Open the CSV. For each row where `has_contact` is `yes`:

1. Open the website in the `website` column.
2. Grab the `info@…` / `contact@…` / `hello@…` email from its contact page or footer.
3. Paste it into a new `email` column you add to the CSV.

Typical pace: **30–40 operators per hour** manually. Full 310 ≈ 8–10 hours.

### Step 3 — Fill in the 410 with no contact info (slower, free)

For each `has_contact = no` row, Google `"{business name}" {city} {state} dispensary`:

1. First result is almost always the shop's website or Google Business Profile.
2. Grab the website → repeat Step 2's email lookup.
3. If only a GBP exists, use the "Message" button later as fallback — some shops don't publish email.

Typical pace: **15–20 operators per hour**. Full 410 ≈ 20–25 hours.

**Total upfront time to build the mailing list: ~30–35 hours of plain web lookups.**

### Step 4 — Send Template A to everyone with an email

Use the templates in `email-template.md`. Any mail tool works — Gmail with mail-merge (free with Google Workspace trial), Outlook with mail-merge, or a simple Node script that drives Gmail via SMTP.

Suggested cadence:
- Day 0: Template A
- Day 7–10: Template B (non-repliers)
- Day 21: Template C (non-repliers)
- Day 45: mark `unreachable` and stop

### Step 5 — Process responses

Every reply either:

- **Claims the listing** → they land at https://dispensary.reviews/for-dispensaries/, sign up, hit `POST /api/claims`, admin verifies, they edit through `PATCH /api/owner/listing`. All already wired.
- **Sends content directly** → you upload the logo + photos to Cloudinary, paste the description and hours into MongoDB, and the next `generate-data-from-mongo.js` pass carries the data into `site/data.js`.

## Realistic outcome

With the sending cadence in `email-template.md`:

| Metric | Realistic range |
|---|---|
| Open rate | 35–50% |
| Reply rate | 20–35% |
| Content delivered | 15–25% of all 720 |
| **Listings fully populated** | **110–180 of 720** |

For the remaining **540–610** that don't respond, the fallback is either:
- Keep whatever generic data is already there (do nothing).
- Run the Path A paid-API pass later ($50–150) to fill structurally.
- Scrape the dispensary's own website (free, legal gray area).

## Why no scraping script here

Path C's whole point is zero API cost and zero fabrication risk. The email-lookup step is manual on purpose — it keeps every contact verifiably real and avoids the "automated scraping against dispensary sites" question. If you later want a free scraper for the email-lookup phase, we can add one; it would use plain `fetch` + regex against the shops' own `/contact` pages.
