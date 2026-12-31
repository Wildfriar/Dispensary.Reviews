// Regenerates site/data.js from the MongoDB `listings` collection.
// Replaces the current ~500 hand-verified entries with all ~11,485 imported rows.
// Uses the same compact SPA shape (id, n, c, s, a, z, cats, x, y, ...) and the
// same d3-geo Albers USA projection as scripts/generate-data.js so the map pins
// render at the correct spots.
//
// Usage: node scripts/generate-data-from-mongo.js
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const d3 = require('d3-geo');
const { MongoClient } = require('mongodb');
const { toSpaFields, DETAIL_PROJECTION } = require('./lib/listing-details.js');

const root = path.join(__dirname, '..');
const dataFile = path.join(root, 'site', 'data.js');

// Preserve the states array (SPA still needs it for the state picker and legal flags)
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), ctx);
const oldData = ctx.window.__DATA;
const states = oldData.states;

// Carry over hand-authored premium/sel/img flags from existing listings by slug+name key.
const prevById = Object.fromEntries((oldData.listings || []).map(l => [l.id, l]));

const proj = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);

const NO_ADULT_USE = new Set(['AL','AR','FL','GA','HI','ID','IN','IA','KS','KY','LA','MS','NE','NH','NC','ND','OK','PA','SC','SD','TN','TX','UT','VA','WV','WI','WY']);
function catsFromListing(l) {
  // Hemp/CBD retail kept in the listings collection goes to the hemp chunk.
  if (l.retailType === 'hemp_cbd') return ['hemp'];
  const out = [];
  if (l.isRecreational) out.push('rec');
  if (l.isMedical) out.push('med');
  if (!out.length) {
    // Fall back to mainTag parsing
    const t = (l.mainTag || '').toUpperCase();
    if (t.includes('REC')) out.push('rec');
    if (t.includes('MED')) out.push('med');
    if (!out.length) out.push('rec'); // default
  }
  // A store in a state without adult-use sales is not shown as recreational.
  if (out.length === 1 && out[0] === 'rec' && NO_ADULT_USE.has(String(l.state || '').toUpperCase())) return [];
  return out;
}

(async () => {
  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'dispensary_reviews');

  const listings = await db.collection('listings').find(
    { closedAt: { $exists: false } }, // closed stores stay in Mongo (audit trail) but leave the directory
    { projection: { slug: 1, name: 1, city: 1, state: 1, address1: 1, zip: 1,
      lat: 1, lon: 1, phone: 1, website: 1, featuredImage: 1, isMedical: 1,
      isRecreational: 1, mainTag: 1, retailType: 1, featureTier: 1, rating: 1, reviewCount: 1,
      description: 1, ...DETAIL_PROJECTION } },
  ).toArray();

  console.log(`[gen] read ${listings.length} listings from Mongo`);

  // Listing pages decide index/noindex from fields that free listings do not
  // carry in data.js (phone, website, hours, description). Record the slugs the
  // page handler serves as indexable so the sitemap can list exactly those.
  // Keep this rule in step with isThick() in api/dispensary-page.js.
  const indexable = listings.filter(l => {
    const tier = String(l.featureTier || '').toLowerCase();
    if (['premium', 'verified-pro', 'verified_pro', 'pro', 'select'].includes(tier)) return true;
    if (l.retailType === 'hemp_cbd' && l.city && l.state) return true;
    const hasDesc = !!(l.description && l.description.length >= 60);
    const hasHours = !!(l.hours && Object.keys(l.hours).length >= 3);
    return !!l.phone && (hasDesc || hasHours || !!l.website);
  }).map(l => l.slug).filter(Boolean).sort();
  fs.writeFileSync(path.join(root, 'scripts', 'indexable-listing-ids.json'), JSON.stringify(indexable) + '\n');
  console.log(`[gen] wrote scripts/indexable-listing-ids.json: ${indexable.length} indexable licensed listings`);

  const pixelPositions = {};
  const out = listings.map(l => {
    const xy = (l.lat != null && l.lon != null) ? proj([l.lon, l.lat]) : null;
    const cats = catsFromListing(l);
    const o = {
      id: l.slug,
      n: l.name,
      c: l.city || '',
      s: (l.state || '').toUpperCase(),
      a: l.address1 || '',
      z: l.zip || '',
      cats,
      x: xy ? +xy[0].toFixed(1) : null,
      y: xy ? +xy[1].toFixed(1) : null,
      lt: (l.lat != null) ? +Number(l.lat).toFixed(4) : null,
      ln: (l.lon != null) ? +Number(l.lon).toFixed(4) : null,
      sel: 0,
    };
    if (l.featureTier === 'premium') o.tier = 'premium';
    else if (l.featureTier === 'select') o.tier = 'select';
    if (o.tier) { o.sel = 1; if (o.tier === 'premium') o.prem = 1; }
    // Select / Premium profiles render their detail fields from data.js.
    if (o.tier) Object.assign(o, toSpaFields(l));
    // Detail fields (desc, phone, website) stay out of the SPA payload for free listings; a
    // Cloudinary image suffix is included so list/card renders can show the
    // real storefront. Placeholders are omitted (SPA falls back to local stock).
    if (l.featuredImage && !l.featuredImageIsPlaceholder) {
      const m = String(l.featuredImage).split('/image/upload/');
      if (m[1] && !m[1].includes('/placeholders/')) o.img = m[1];
    }
    if (l.rating) o.r = +Number(l.rating).toFixed(1);
    if (l.reviewCount) o.rc = l.reviewCount;

    // Carry over hand-authored premium/sel flags from the previous data.js
    const prev = prevById[o.id];
    if (prev) {
      for (const k of ['prem', 'sel']) if (prev[k] !== undefined && o[k] === undefined) o[k] = prev[k];
    }
    return o;
  }).filter(o => o.n && o.s);

  // Spread out pins that share a position so they don't overlap on the map.
  for (const o of out) {
    if (o.x == null) continue;
    const k = o.x + ',' + o.y;
    pixelPositions[k] = (pixelPositions[k] || 0) + 1;
    if (pixelPositions[k] > 1) {
      const a = pixelPositions[k] * 2.4;
      const r = 1.4 + pixelPositions[k] * 0.45;
      o.x = +(o.x + Math.cos(a) * r).toFixed(1);
      o.y = +(o.y + Math.sin(a) * r).toFixed(1);
    }
  }

  // Also pull Hemp & CBD shops from hemp_cbd_listings. Minimal fields only
  // (id/name/city/state/zip/cats/xy/lt/ln) to keep data.js payload sane.
  // Query per-state to avoid Atlas cursor timeouts on big reads.
  const hempStates = await db.collection('hemp_cbd_listings').distinct('state');
  const hemp = [];
  for (const st of hempStates) {
    if (!st) continue;
    const docs = await db.collection('hemp_cbd_listings').find(
      { state: st },
      { projection: { externalId: 1, slug: 1, name: 1, city: 1, state: 1, zip: 1, lat: 1, lon: 1, featuredImage: 1, featureTier: 1, category: 1, website: 1, phone: 1, hours: 1 } },
    ).toArray();
    hemp.push(...docs);
  }
  console.log(`[gen] read ${hemp.length} hemp/cbd shops from Mongo`);
  // Shops search engines may index (hemp/CBD sign, or enriched); the sitemap lists only these.
  const { isIndexableShop } = require('../api/_hemp.js');
  require('fs').writeFileSync(require('path').join(__dirname, 'hemp-evidence-ids.json'), JSON.stringify(hemp.filter(isIndexableShop).map(h => h.slug || ('hemp-' + (h.externalId || String(h._id)))).sort()));

  const have = new Set(out.map(o => o.id));
  for (const h of hemp) {
    if (h.slug && have.has(h.slug)) continue; // claimed shop, already read from listings
    const xy = (h.lat != null && h.lon != null) ? proj([h.lon, h.lat]) : null;
    const o = {
      id: h.slug || ('hemp-' + (h.externalId || String(h._id))),
      n: h.name,
      c: h.city || '',
      s: (h.state || '').toUpperCase(),
      z: h.zip || '',
      cats: ['hemp'],
      x: xy ? +xy[0].toFixed(1) : null,
      y: xy ? +xy[1].toFixed(1) : null,
      lt: (h.lat != null) ? +Number(h.lat).toFixed(4) : null,
      ln: (h.lon != null) ? +Number(h.lon).toFixed(4) : null,
      sel: 0,
    };
    if (h.featureTier === 'premium') { o.tier = 'premium'; o.sel = 1; o.prem = 1; }
    else if (h.featureTier === 'select') { o.tier = 'select'; o.sel = 1; }
    if (o.n && o.s) out.push(o);
  }

  // Spread pins again now that hemp shops are mixed in (preserve the earlier pass by resetting).
  for (const o of out) {
    if (o.x == null) continue;
    const k = o.x + ',' + o.y;
    pixelPositions[k] = (pixelPositions[k] || 0) + 1;
  }

  // Split: main data.js carries licensed listings only (rec/med); hemp/CBD
  // ships as a separate chunk loaded lazily by the SPA when a user filters
  // by hemp. Hemp is 69% of the payload, and on the homepage the only thing
  // we need from it is a total + per-state counts for the tiles, which we
  // precompute here. Shrinks the blocking data.js from ~10 MB uncompressed
  // to ~3 MB, big LCP win on mobile.
  const licensed = out.filter(o => !(o.cats && o.cats.includes('hemp')));
  const hempList = out.filter(o => o.cats && o.cats.includes('hemp'));
  const hempByState = {};
  for (const h of hempList) { if (h.s) hempByState[h.s] = (hempByState[h.s] || 0) + 1; }
  const hempTotal = hempList.length;
  const final = { states, listings: licensed, hempTotal, hempByState };
  const js = 'window.__DATA=' + JSON.stringify(final) + ';\n';
  fs.writeFileSync(dataFile, js);
  const hempFile = path.join(root, 'site', 'data-hemp.js');
  const hempJs = 'window.__HEMP=' + JSON.stringify(hempList) + ';\n';
  fs.writeFileSync(hempFile, hempJs);
  const sizeMb = (js.length / 1024 / 1024).toFixed(2);
  const hempMb = (hempJs.length / 1024 / 1024).toFixed(2);
  console.log(`[gen] wrote site/data.js:      ${licensed.length} licensed listings, ${sizeMb} MB`);
  console.log(`[gen] wrote site/data-hemp.js: ${hempList.length} hemp/CBD shops,   ${hempMb} MB (lazy-loaded)`);
  console.log(`[gen] records without lat/lon (no map pin):`, out.filter(o => o.x == null).length);

  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
