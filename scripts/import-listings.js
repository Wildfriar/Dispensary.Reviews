#!/usr/bin/env node
// Imports the Leafly CSV (with featuredImage column added) into MongoDB
// `listings` collection. Wipes the collection first to match "remove all
// current listings and push the new ones" directive.
//
// Also creates indexes needed by /api/listings query patterns.
//
// Usage:
//   node scripts/import-listings.js [--file <csv>] [--wipe|--append] [--dry]

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i >= 0) {
    const next = process.argv[i + 1];
    return next && !next.startsWith('--') ? next : true;
  }
  return def;
}

const FILE = arg('file', 'leafly-dispensaries-us-2026-12-06+images.csv');
const WIPE = arg('append', false) ? false : true;
const DRY = !!arg('dry', false);

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { inQ = false; }
      else field += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c === '\r') { /* skip */ }
      else field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function toBool(v) { return v === 'true' || v === 'TRUE' || v === '1' || v === true; }
function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

async function main() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'dispensary_reviews';
  if (!uri) throw new Error('MONGODB_URI missing');

  const text = fs.readFileSync(path.resolve(FILE), 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const data = rows.slice(1).filter(r => r.length === header.length);
  const col = (n) => header.indexOf(n);
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));

  console.log(`[import] parsed ${data.length} rows from ${FILE}`);

  const docs = data.map((r) => {
    const g = (k) => r[idx[k]] ?? '';
    const lat = toNum(g('lat'));
    const lon = toNum(g('lon'));
    return {
      leaflyId: g('id') || null,
      slug: g('slug') || null,
      name: g('name') || '',
      address1: g('address1') || '',
      address2: g('address2') || '',
      city: g('city') || '',
      state: (g('state') || '').toUpperCase(),
      stateSlug: (g('sourceState') || '').toLowerCase(),
      zip: g('zip') || '',
      country: g('country') || 'US',
      phone: g('phone') || '',
      email: g('email') || '',
      website: g('website') || '',
      license: g('license') || '',
      description: g('description') || '',
      rating: toNum(g('rating')) ?? 0,
      reviewCount: toNum(g('reviewCount')) ?? 0,
      menuItems: toNum(g('menuItems')) ?? 0,
      hasMenuItems: toBool(g('hasMenuItems')),
      isMedical: toBool(g('isMedical')),
      isRecreational: toBool(g('isRecreational')),
      retailType: g('retailType') || 'dispensary',
      featureTier: g('featureTier') || 'info',
      mainTag: g('mainTag') || '',
      loc: (lat != null && lon != null) ? { type: 'Point', coordinates: [lon, lat] } : null,
      lat, lon,
      timeZone: g('timeZone') || '',
      flags: {
        acceptsCash: toBool(g('acceptsCash')),
        acceptsCredit: toBool(g('acceptsCredit')),
        acceptsDebit: toBool(g('acceptsDebit')),
        hasAtm: toBool(g('hasAtm')),
        hasVeteranDiscount: toBool(g('hasVeteranDiscount')),
        deliveryEnabled: toBool(g('deliveryEnabled')),
        pickupEnabled: toBool(g('pickupEnabled')),
        isAdaAccessible: toBool(g('isAdaAccessible')),
        hasReservations: toBool(g('hasReservations')),
        hasChat: toBool(g('hasChat')),
      },
      delivery: {
        fee: toNum(g('deliveryFee')) ?? 0,
        minimum: toNum(g('deliveryMinimum')) ?? 0,
        radiusMiles: toNum(g('deliveryRadiusMiles')) ?? 0,
      },
      orderPartners: g('orderPartners') || '',
      organizationName: g('organizationName') || '',
      leaflyUrl: g('leaflyUrl') || '',
      featuredImage: g('featuredImage') || '',
      featuredImageSource: g('featuredImageSource') || '',
      source: 'leafly-import-2026-12-06',
      createdAt: g('created') ? new Date(g('created')) : new Date(),
      lastMenuUpdate: g('lastMenuUpdate') ? new Date(g('lastMenuUpdate')) : null,
      importedAt: new Date(),
    };
  }).filter(d => d.slug && d.name);

  console.log(`[import] prepared ${docs.length} docs (skipped ${data.length - docs.length} with no slug/name)`);

  if (DRY) {
    console.log('[import] --dry — not writing. Sample:');
    console.log(JSON.stringify(docs[0], null, 2));
    return;
  }

  const client = new MongoClient(uri, { maxPoolSize: 10 });
  await client.connect();
  const db = client.db(dbName);
  const listings = db.collection('listings');

  if (WIPE) {
    const before = await listings.countDocuments();
    await listings.deleteMany({});
    console.log(`[import] wiped ${before} existing docs from listings`);
  }

  // Insert in batches
  const BATCH = 500;
  let inserted = 0;
  for (let i = 0; i < docs.length; i += BATCH) {
    const batch = docs.slice(i, i + BATCH);
    const res = await listings.insertMany(batch, { ordered: false });
    inserted += res.insertedCount;
    if ((i / BATCH) % 4 === 0) console.log(`[import]   ${inserted}/${docs.length}`);
  }
  console.log(`[import] inserted ${inserted} docs`);

  // Indexes
  console.log('[import] creating indexes...');
  await listings.createIndex({ slug: 1 }, { unique: true, name: 'slug_unique' });
  await listings.createIndex({ state: 1, city: 1, name: 1 }, { name: 'state_city_name' });
  await listings.createIndex({ stateSlug: 1 }, { name: 'stateSlug' });
  await listings.createIndex({ rating: -1, reviewCount: -1 }, { name: 'rating_reviewCount' });
  await listings.createIndex({ featureTier: 1 }, { name: 'featureTier' });
  await listings.createIndex({ loc: '2dsphere' }, { name: 'loc_2dsphere' });
  await listings.createIndex(
    { name: 'text', city: 'text', description: 'text' },
    { name: 'name_city_desc_text', weights: { name: 10, city: 5, description: 1 } },
  );
  console.log('[import] indexes created');

  const total = await listings.countDocuments();
  console.log(`[import] DONE. listings collection now has ${total} docs`);

  await client.close();
}

main().catch(e => { console.error(e); process.exit(1); });
