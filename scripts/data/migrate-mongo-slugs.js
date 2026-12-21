// Applies the slug alias map to MongoDB.
//
// Reads scripts/data/slug-aliases.json (old -> new) and updates:
//   - listings.slug            :  old slug         -> new slug
//     listings.legacySlugs     :  push(old slug)   so lookups by old slug still work if needed
//   - listing_ownership        :  listingId old    -> new (keeps claim->listing link alive)
//   - listing_claims           :  listingId old    -> new (keeps pending/verified claims attached)
//   - listing_edits            :  listingId old    -> new (keeps edit queue attached)
//
// Dry-run by default. Pass --apply to write.
//
// Usage:
//   MONGODB_URI=... node scripts/data/migrate-mongo-slugs.js             # dry run, prints counts
//   MONGODB_URI=... node scripts/data/migrate-mongo-slugs.js --apply     # actually writes
//
// Safe to re-run: on a listing whose slug is already the new value, the
// update is a no-op. The `legacySlugs` array uses $addToSet so re-runs do
// not duplicate.

const path = require('path');
const fs = require('fs');

const APPLY = process.argv.includes('--apply');
const ALIAS_PATH = path.join(__dirname, 'slug-aliases.json');
const aliases = JSON.parse(fs.readFileSync(ALIAS_PATH, 'utf8'));

if (!process.env.MONGODB_URI) {
  console.error('MONGODB_URI not set. Export it and re-run.');
  process.exit(1);
}

(async () => {
  const { MongoClient } = require('mongodb');
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  // Match the DB resolution used by api/_db.js and the data regenerator —
  // MONGODB_DB env var wins, URI path is only a fallback.
  const dbName = process.env.MONGODB_DB
    || new URL(process.env.MONGODB_URI).pathname.replace(/^\//, '')
    || 'dispensary_reviews';
  const d = client.db(dbName);

  const entries = Object.entries(aliases);
  console.log((APPLY ? 'APPLYING' : 'DRY RUN'), 'with', entries.length, 'alias pairs against', dbName);

  let listingsUpdated = 0;
  let ownershipUpdated = 0;
  let claimsUpdated = 0;
  let editsUpdated = 0;
  let listingsLegacyPushed = 0;

  // Batch in chunks so a huge bulk op doesn't blow memory on Mongo Atlas free tiers.
  const CHUNK = 500;
  for (let i = 0; i < entries.length; i += CHUNK) {
    const batch = entries.slice(i, i + CHUNK);
    const listingOps = [];
    const ownershipOps = [];
    const claimsOps = [];
    const editsOps = [];

    for (const [oldSlug, newSlug] of batch) {
      if (oldSlug === newSlug) continue;

      listingOps.push({
        updateOne: {
          filter: { slug: oldSlug },
          update: {
            $set: { slug: newSlug },
            $addToSet: { legacySlugs: oldSlug },
          },
        },
      });

      ownershipOps.push({
        updateMany: {
          filter: { listingId: oldSlug },
          update: { $set: { listingId: newSlug } },
        },
      });

      claimsOps.push({
        updateMany: {
          filter: { listingId: oldSlug },
          update: { $set: { listingId: newSlug } },
        },
      });

      editsOps.push({
        updateMany: {
          filter: { listingId: oldSlug },
          update: { $set: { listingId: newSlug } },
        },
      });
    }

    if (APPLY) {
      if (listingOps.length) {
        const r = await d.collection('listings').bulkWrite(listingOps, { ordered: false });
        listingsUpdated += r.modifiedCount || 0;
        listingsLegacyPushed += r.modifiedCount || 0;
      }
      if (ownershipOps.length) {
        const r = await d.collection('listing_ownership').bulkWrite(ownershipOps, { ordered: false });
        ownershipUpdated += r.modifiedCount || 0;
      }
      if (claimsOps.length) {
        const r = await d.collection('listing_claims').bulkWrite(claimsOps, { ordered: false });
        claimsUpdated += r.modifiedCount || 0;
      }
      if (editsOps.length) {
        const r = await d.collection('listing_edits').bulkWrite(editsOps, { ordered: false });
        editsUpdated += r.modifiedCount || 0;
      }
    }

    if ((i / CHUNK) % 10 === 0) {
      console.log('  processed', Math.min(i + CHUNK, entries.length), '/', entries.length);
    }
  }

  // Index on legacySlugs so future lookups by old slug still work from Mongo.
  if (APPLY) {
    try {
      await d.collection('listings').createIndex({ legacySlugs: 1 });
      console.log('Ensured listings.legacySlugs index.');
    } catch (e) { console.warn('index create warning:', e.message); }
  }

  console.log('');
  console.log(APPLY ? 'APPLIED.' : 'DRY RUN complete (no writes).');
  if (APPLY) {
    console.log('  listings.slug updated :', listingsUpdated);
    console.log('  listing_ownership     :', ownershipUpdated);
    console.log('  listing_claims        :', claimsUpdated);
    console.log('  listing_edits         :', editsUpdated);
    console.log('  legacySlugs pushed    :', listingsLegacyPushed);
  }

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
