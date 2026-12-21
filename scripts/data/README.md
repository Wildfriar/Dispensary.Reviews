# Slug-alias migration (2026-12-21)

Fix for the long-standing issue where thousands of listings had a slug (the
`id` field in `site/data.js` and the `slug` field in MongoDB `listings`) that
no longer matched the current business name — usually because the shop
renamed or was acquired. Example: `greenleaf-compassionate-care` carried
"Newport Cannabis Co" data, so the URL was `/dispensary/greenleaf-compassionate-care/`
even though the page showed Newport Cannabis Co.

Scope: all 36,009 mismatched listings across every tier (148 premium, 249
select, 35,612 free). 19 collisions with no clean disambiguator kept their
old slug. Every pre-migration URL is kept alive via 301 redirect.

## Files

| File | Purpose |
|---|---|
| `build-slug-aliases.js` | Reads `site/data.js`, computes new slugs, writes `slug-aliases.json`. Deterministic — safe to re-run. |
| `apply-slug-aliases.js` | Rewrites `site/data.js` to use new slugs. Safe to re-run (no-op after first pass). |
| `migrate-mongo-slugs.js` | Applies the same map to MongoDB. **This is the one you run against the production DB.** |
| `slug-aliases.json` | The map itself, keyed by old slug. Checked in so the handler can ship it to Vercel. |

The matching copy of `slug-aliases.json` under `api/` is what the SSR handler
loads at cold start to 301 old URLs to new ones.

## Collision resolution

For each listing with a mismatch we try these candidate slugs in order:

1. `slugify(name)`
2. `slugify(name)-slugify(city)`
3. `slugify(name)-slugify(city)-state_code`
4. `slugify(name)-slugify(city)-state_code-zip`

First candidate not already owned by another listing wins. Breakdown:

- 26,544 resolved with name alone
- 8,526 with name+city
- 619 with name+city+state
- 320 with name+city+state+zip
- 19 unresolvable — kept old slug

## How to run the MongoDB migration

**Step 1 — dry-run and inspect**

```bash
MONGODB_URI=mongodb+srv://... node scripts/data/migrate-mongo-slugs.js
```

This prints what it would touch without writing. Expect ~36,000 pairs
processed across 4 collections.

**Step 2 — take a snapshot in Atlas** (recommended: Snapshot → "Create Now").

**Step 3 — apply**

```bash
MONGODB_URI=mongodb+srv://... node scripts/data/migrate-mongo-slugs.js --apply
```

Expect ~36,000 `listings.slug` updates plus whatever rows exist in
`listing_ownership`, `listing_claims`, and `listing_edits` keyed on old
slugs. On a fresh pre-launch database with no claims yet, the latter three
counts will mostly be 0, which is fine.

**Step 4 — verify a spot check**

```bash
mongosh "$MONGODB_URI" --eval '
  const r = db.listings.findOne({ slug: "newport-cannabis-co" });
  print(JSON.stringify({ slug: r.slug, legacy: r.legacySlugs, name: r.name }));
'
```

Expected: `{ slug: "newport-cannabis-co", legacy: ["greenleaf-compassionate-care"], name: "Newport Cannabis Co" }`.

## Reverting

The migration adds a `legacySlugs` array to each updated listing. To revert
completely, run against each updated listing:

```js
db.listings.find({ legacySlugs: { $exists: true, $ne: [] } }).forEach(l => {
  const old = l.legacySlugs[0];
  db.listings.updateOne({ _id: l._id }, { $set: { slug: old }, $unset: { legacySlugs: 1 } });
});
```

A local-only revert of `site/data.js` is simpler: restore from `site/data.js.bak`
(written by the migration pass that produced this doc).

## Interaction with the data pipeline

`scripts/generate-data-from-mongo.js` reads `listings.slug` from Mongo and
emits each listing's `id` field. After the Mongo migration runs, that
regenerator will produce the same new slugs on its own — the apply step
here is only needed until the Mongo side has caught up.

## 301 behavior in production

`/api/dispensary-page.js` loads `./slug-aliases.json` at cold start (~2.4
MB, ~300 ms cold cost, cached). On a request for an old slug:

1. Mongo lookup by that slug misses.
2. Alias map hit → 301 to `/dispensary/<new-slug>/` with `s-maxage=86400`.
3. New slug served by static page (Premium/Select) or SSR (Free).

Every pre-migration URL in Google, Reddit, Twitter, or anyone's bookmarks
keeps working.
