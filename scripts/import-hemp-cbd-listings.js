#!/usr/bin/env node
// Imports smoke_vape_shops_full.csv into MongoDB collection `hemp_cbd_listings`.
// Dry-run by default (--go to actually write). Wipes the target collection
// before insert unless --append is passed.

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

const FILE = arg('file', 'smoke_vape_shops_full.csv');
const APPEND = !!arg('append', false);
const GO = !!arg('go', false);
const LIMIT = parseInt(arg('limit', 0)) || 0; // without --go, dry-run only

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

function toNum(v) { const n = Number(v); return Number.isFinite(n) ? n : null; }

function mapRow(r, idx) {
  const g = (k) => (idx[k] != null ? (r[idx[k]] ?? '') : '');
  const lat = toNum(g('lat'));
  const lon = toNum(g('lon'));
  const slugKey = g('slug_key') || ''; // e.g. "alabama/birmingham"
  const stateSlug = (g('state_slug') || slugKey.split('/')[0] || '').toLowerCase();
  const citySlug = slugKey.split('/')[1] || '';
  return {
    externalId: g('id') || null,
    source: g('source') || null,
    name: g('name') || '',
    category: g('category') || '',
    retailType: 'hemp_cbd',
    address1: g('street') || '',
    city: g('city') || '',
    state: (g('state') || '').toUpperCase(),
    stateName: g('state_name') || '',
    stateSlug,
    citySlug,
    zip: g('zip') || '',
    country: 'US',
    lat, lon,
    loc: (lat != null && lon != null) ? { type: 'Point', coordinates: [lon, lat] } : null,
    phone: g('phone') || '',
    website: g('website') || '',
    openStatus: g('open_status') || '',
    timeZone: g('timezone') || '',
    hours: {
      summary: g('hours_summary') || '',
      source: g('hours_source') || '',
      weekly: g('hours_weekly') || '',
    },
    description: g('editorial') || '',
    ae: {
      services: g('ae_services') || '',
      prices: g('ae_prices') || '',
      policies: g('ae_policies') || '',
      uniqueFact: g('ae_unique_fact') || '',
      version: g('ae_version') || '',
      factCheckedOn: g('fact_checked_on') || '',
    },
    cityShopCount: toNum(g('city_shop_count')),
    nearbyShops: g('nearby_shops') || '',
    guides: g('guides') || '',
    anchorUrl: g('anchor_url') || '',
    listingUrl: g('listing_url') || '',
    cityUrl: g('city_url') || '',
    rating: toNum(g('rating')),
    reviewCount: toNum(g('review_count')),
    shopperMentions: g('shopper_mentions') || '',
    hasWebsiteFlag: g('has_website_flag') === '1' || g('has_website_flag') === 'true',
    busiestTimeNote: g('busiest_time_note') || '',
    googleMapsSource: g('google_maps_source') || '',
    featuredImage: '',
    featuredImageSource: '',
    importedAt: new Date(),
  };
}

async function main() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'dispensary_reviews';
  if (!uri) throw new Error('MONGODB_URI missing');

  const text = fs.readFileSync(path.resolve(FILE), 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const idx = Object.fromEntries(header.map((h, i) => [h, i]));
  const data = rows.slice(1).filter(r => r.length === header.length);

  console.log(`[import] parsed ${data.length} data rows from ${FILE}`);
  console.log(`[import] header has ${header.length} columns`);

  const sliced = LIMIT ? data.slice(0, LIMIT) : data;
  const docs = sliced.map(r => mapRow(r, idx)).filter(d => d.name && (d.city || d.state));
  console.log(`[import] mapped ${docs.length} docs (skipped ${data.length - docs.length} without name+city/state)`);

  // Source breakdown
  const bySource = {};
  const byState = {};
  const byCategory = {};
  let withLatLon = 0, withPhone = 0, withWebsite = 0, withEditorial = 0;
  for (const d of docs) {
    bySource[d.source] = (bySource[d.source] || 0) + 1;
    byState[d.state] = (byState[d.state] || 0) + 1;
    byCategory[d.category || '(none)'] = (byCategory[d.category || '(none)'] || 0) + 1;
    if (d.lat != null && d.lon != null) withLatLon++;
    if (d.phone) withPhone++;
    if (d.website) withWebsite++;
    if (d.description) withEditorial++;
  }

  console.log(`\n[stats] by source:`, bySource);
  console.log(`[stats] top 10 states:`, Object.entries(byState).sort((a, b) => b[1] - a[1]).slice(0, 10));
  console.log(`[stats] top 10 categories:`, Object.entries(byCategory).sort((a, b) => b[1] - a[1]).slice(0, 10));
  console.log(`[stats] coverage: lat/lon=${withLatLon}, phone=${withPhone}, website=${withWebsite}, editorial=${withEditorial}`);

  console.log(`\n[sample] first 3 docs:`);
  for (let i = 0; i < 3 && i < docs.length; i++) {
    const d = { ...docs[i] };
    // keep the sample readable
    for (const k of Object.keys(d)) if (typeof d[k] === 'string' && d[k].length > 160) d[k] = d[k].slice(0, 160) + '…';
    console.log(JSON.stringify(d, null, 2));
  }

  if (!GO) {
    console.log(`\n[dry-run] no DB writes. Pass --go to actually insert.`);
    return;
  }

  console.log(`\n[write] connecting to MongoDB…`);
  const client = new MongoClient(uri);
  await client.connect();
  try {
    const db = client.db(dbName);
    const coll = db.collection('hemp_cbd_listings');
    if (!APPEND) {
      const before = await coll.countDocuments();
      console.log(`[write] wiping ${before} existing docs in hemp_cbd_listings…`);
      await coll.deleteMany({});
    }
    console.log(`[write] inserting ${docs.length} docs in batches of 1000…`);
    for (let i = 0; i < docs.length; i += 1000) {
      await coll.insertMany(docs.slice(i, i + 1000), { ordered: false });
      process.stdout.write(`\r  inserted ${Math.min(i + 1000, docs.length)}/${docs.length}`);
    }
    console.log(`\n[write] creating indexes…`);
    await coll.createIndex({ loc: '2dsphere' });
    await coll.createIndex({ stateSlug: 1, citySlug: 1 });
    await coll.createIndex({ externalId: 1 });
    await coll.createIndex({ category: 1 });
    const after = await coll.countDocuments();
    console.log(`[write] done. hemp_cbd_listings now has ${after} docs.`);
  } finally {
    await client.close();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
