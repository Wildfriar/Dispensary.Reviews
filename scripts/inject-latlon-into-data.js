// One-off patch: read site/data.js, add lt/ln (lat/lon) to each listing from
// Mongo, write it back. Avoids the slow full-regen path on a cold Atlas by
// querying only {slug, lat, lon}, which is tiny over the wire.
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
  console.log('[patch] loaded', data.listings.length, 'listings from data.js');

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'dispensary_reviews');
  console.log('[patch] connected; querying slug/lat/lon');
  const rows = await db.collection('listings').find({}, { projection: { slug: 1, lat: 1, lon: 1 } }).toArray();
  await client.close();
  console.log('[patch] fetched', rows.length, 'lat/lon rows');

  const bySlug = Object.fromEntries(rows.map(r => [r.slug, r]));
  let added = 0, missing = 0;
  for (const l of data.listings) {
    const r = bySlug[l.id];
    if (!r) { missing++; continue; }
    if (r.lat != null && r.lon != null) {
      l.lt = +Number(r.lat).toFixed(4);
      l.ln = +Number(r.lon).toFixed(4);
      added++;
    }
  }
  console.log(`[patch] added lt/ln to ${added} listings; ${missing} unmatched`);

  const js = 'window.__DATA=' + JSON.stringify(data) + ';\n';
  fs.writeFileSync(dataFile, js);
  const sizeMb = (js.length / 1024 / 1024).toFixed(2);
  console.log(`[patch] wrote site/data.js: ${sizeMb} MB`);
})().catch(e => { console.error(e); process.exit(1); });
