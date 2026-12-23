#!/usr/bin/env node
// Backfill SEO-friendly `slug` on every hemp_cbd_listings doc.
// Format: <name-slug>-<city-slug>-<state-lc>, deduped against both hemp_cbd_listings
// and listings. Dry-run by default; pass --go to write.
require('dotenv').config();
const { MongoClient } = require('mongodb');

const GO = process.argv.includes('--go');

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-')
    .slice(0, 80);
}

(async () => {
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const d = c.db(process.env.MONGODB_DB || 'dispensary_reviews');
  const H = d.collection('hemp_cbd_listings');
  const L = d.collection('listings');

  const listingSlugs = new Set(await L.distinct('slug'));
  console.log(`[info] ${listingSlugs.size} existing listings slugs to avoid`);

  const taken = new Set(listingSlugs);
  const docs = await H.find({}, {
    projection: { externalId: 1, name: 1, city: 1, state: 1, slug: 1 },
  }).toArray();
  console.log(`[info] ${docs.length} hemp docs to process`);

  let assigned = 0, skipped = 0, dupeBumps = 0;
  const ops = [];
  const samples = [];

  for (const h of docs) {
    if (h.slug) { taken.add(h.slug); skipped++; continue; }
    const base = [slugify(h.name), slugify(h.city), (h.state || '').toLowerCase()]
      .filter(Boolean).join('-') || ('hemp-' + String(h.externalId || h._id).slice(0, 8));
    let s = base, n = 1;
    while (taken.has(s)) { n++; s = base + '-' + n; dupeBumps++; }
    taken.add(s);
    ops.push({ updateOne: { filter: { _id: h._id }, update: { $set: { slug: s } } } });
    assigned++;
    if (samples.length < 6) samples.push({ name: h.name, city: h.city, state: h.state, slug: s });
  }

  console.log('\n--- Samples ---');
  samples.forEach(s => console.log(`  ${s.name} | ${s.city}, ${s.state} -> ${s.slug}`));
  console.log('\n--- Stats ---');
  console.log(`  already had slug: ${skipped}`);
  console.log(`  to assign:        ${assigned}`);
  console.log(`  dedup bumps:      ${dupeBumps}`);

  if (!GO) {
    console.log('\n[DRY RUN] Pass --go to apply.');
    await c.close(); return;
  }

  console.log('\n[WRITE] applying in batches of 1000...');
  const batchSize = 1000;
  for (let i = 0; i < ops.length; i += batchSize) {
    const batch = ops.slice(i, i + batchSize);
    const r = await H.bulkWrite(batch, { ordered: false });
    console.log(`  batch ${i / batchSize + 1}: modified=${r.modifiedCount}`);
  }
  // Ensure index for fast lookup by slug
  await H.createIndex({ slug: 1 }, { unique: true, sparse: true });
  console.log('[done] slug index ensured (unique, sparse).');
  await c.close();
})();
