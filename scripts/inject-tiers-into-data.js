// Read site/data.js, pull {slug, featureTier} for every listing from Mongo,
// write the normalized `tier` field back into each listing in data.js.
// Mirrors inject-latlon-into-data.js — avoids the slow full regen.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { MongoClient } = require('mongodb');

(async () => {
  const dataFile = path.join(__dirname, '..', 'site', 'data.js');
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), ctx);
  const data = ctx.window.__DATA;
  console.log('[tiers] loaded', data.listings.length, 'listings');

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'dispensary_reviews');
  const rows = await db.collection('listings').find(
    { featureTier: { $in: ['select', 'premium'] } },
    { projection: { slug: 1, featureTier: 1 } },
  ).toArray();
  await client.close();
  console.log('[tiers] mongo returned', rows.length, 'tiered listings');

  const bySlug = Object.fromEntries(rows.map(r => [r.slug, r.featureTier]));
  let select = 0, premium = 0;
  for (const l of data.listings) {
    const t = bySlug[l.id];
    if (t === 'premium') { l.tier = 'premium'; l.sel = 1; l.prem = 1; premium++; }
    else if (t === 'select') { l.tier = 'select'; l.sel = 1; delete l.prem; select++; }
    else { delete l.tier; delete l.sel; delete l.prem; } // sel is recomputed in the browser; omitting 0 saves ~80KB
  }
  console.log(`[tiers] applied: premium=${premium} select=${select}`);

  const js = 'window.__DATA=' + JSON.stringify(data) + ';\n';
  fs.writeFileSync(dataFile, js);
  console.log(`[tiers] wrote site/data.js: ${(js.length / 1024 / 1024).toFixed(2)} MB`);
})().catch(e => { console.error(e); process.exit(1); });
