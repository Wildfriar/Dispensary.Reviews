// Copy the Select / Premium detail fields (phone, website, description, hours,
// payment, amenities, products, menu links) from Mongo into site/data.js, so
// the SPA renders real profile data instead of its placeholder fallbacks.
// Only tiered listings are touched. Mirrors inject-tiers-into-data.js: avoids
// the slow full regen. Run after scripts/apply-enrichment.js --apply.
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { MongoClient } = require('mongodb');
const { toSpaFields, SPA_KEYS, DETAIL_PROJECTION } = require('./lib/listing-details.js');

(async () => {
  const dataFile = path.join(__dirname, '..', 'site', 'data.js');
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), ctx);
  const data = ctx.window.__DATA;
  const before = fs.statSync(dataFile).size;

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'dispensary_reviews');
  const rows = await db.collection('listings').find(
    { featureTier: { $in: ['select', 'premium'] } },
    { projection: { slug: 1, ...DETAIL_PROJECTION } },
  ).toArray();
  await client.close();
  const bySlug = Object.fromEntries(rows.map(r => [r.slug, r]));

  let updated = 0, verified = 0, withHours = 0, stripped = 0;
  for (const l of data.listings) {
    const doc = bySlug[l.id];
    if (!doc || !(l.tier === 'select' || l.tier === 'premium')) {
      // Untiered listings carry no researched details (e.g. after losing a tier).
      if (l.v) { for (const k of SPA_KEYS) delete l[k]; stripped++; }
      continue;
    }
    for (const k of SPA_KEYS) delete l[k];
    Object.assign(l, toSpaFields(doc));
    updated++;
    if (l.v) verified++;
    if (l.hrs) withHours++;
  }

  const js = 'window.__DATA=' + JSON.stringify(data) + ';\n';
  fs.writeFileSync(dataFile, js);
  console.log(`[details] tiered in mongo=${rows.length} updated in data.js=${updated} verified=${verified} with hours=${withHours} stripped=${stripped}`);
  console.log(`[details] data.js ${(before / 1048576).toFixed(2)} MB -> ${(js.length / 1048576).toFixed(2)} MB`);
})().catch(e => { console.error(e); process.exit(1); });
