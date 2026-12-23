#!/usr/bin/env node
// Enrich Mongo `listings` with Google Places (New) data.
//
// Strategy:
//   1. Pick listings missing `hours` (the biggest SEO gap), oldest first.
//   2. Text-search Google Places for `name address city, state` to find a place.
//   3. Call Place Details once to pull regularOpeningHours, formattedPhone,
//      websiteUri, business_status, and the googlePlaceId.
//   4. Write back only fields the listing is missing. Never clobber existing
//      phone / website.
//   5. Record googlePlaceId + enrichedAt so we don't re-query.
//
// Flags:
//   --limit N     stop after N listings (default 100 = sample run)
//   --state XX    only enrich listings in state XX
//   --dry         don't write to Mongo, just print what would change
//
// Cost (as of 2026-12): ~$0.049 per listing ($32 text search + $17 details
// per 1k calls). $200 free credit ≈ 4,000 listings per month free.
require('dotenv').config();
const { db, getClient } = require('../api/_db.js');

const API_KEY = process.env.GOOGLE_PLACES_API_KEY;
if (!API_KEY) {
  console.error('GOOGLE_PLACES_API_KEY missing in .env');
  process.exit(1);
}

const argv = process.argv.slice(2);
const flag = (name, def) => {
  const i = argv.indexOf('--' + name);
  if (i < 0) return def;
  const v = argv[i + 1];
  return (v && !v.startsWith('--')) ? v : true;
};
const LIMIT = parseInt(flag('limit', '100'), 10);
const STATE = (flag('state', null) || '').toUpperCase() || null;
const DRY = !!flag('dry', false);

const TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.businessStatus,places.types';
const DETAILS_FIELD_MASK = 'id,regularOpeningHours,currentOpeningHours,internationalPhoneNumber,nationalPhoneNumber,websiteUri,googleMapsUri,businessStatus,types';

async function placesTextSearch(query, locationBias) {
  const body = { textQuery: query, maxResultCount: 1 };
  if (locationBias) body.locationBias = locationBias;
  const res = await fetch(TEXT_SEARCH_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': FIELD_MASK,
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error('TextSearch ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const j = await res.json();
  return (j.places && j.places[0]) || null;
}

async function placeDetails(id) {
  const url = 'https://places.googleapis.com/v1/places/' + encodeURIComponent(id);
  const res = await fetch(url, {
    headers: {
      'X-Goog-Api-Key': API_KEY,
      'X-Goog-FieldMask': DETAILS_FIELD_MASK,
    },
  });
  if (!res.ok) throw new Error('Details ' + res.status + ': ' + (await res.text()).slice(0, 200));
  return res.json();
}

function buildQuery(l) {
  const parts = [l.name];
  if (l.address1) parts.push(l.address1);
  if (l.city) parts.push(l.city);
  if (l.state) parts.push(l.state);
  return parts.filter(Boolean).join(', ');
}

function locationBiasFromListing(l) {
  if (typeof l.lat !== 'number' || typeof l.lon !== 'number') return null;
  return {
    circle: {
      center: { latitude: l.lat, longitude: l.lon },
      radius: 2000,
    },
  };
}

function convertHours(regularOpeningHours) {
  if (!regularOpeningHours || !Array.isArray(regularOpeningHours.periods)) return null;
  const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const out = {};
  for (const d of days) out[d] = 'closed';
  for (const p of regularOpeningHours.periods) {
    if (!p.open || typeof p.open.day !== 'number') continue;
    const d = days[p.open.day];
    const open = pad(p.open.hour, p.open.minute);
    const close = p.close ? pad(p.close.hour, p.close.minute) : '24:00';
    out[d] = open + '-' + close;
  }
  return out;
}
function pad(h, m) { return String(h || 0).padStart(2, '0') + ':' + String(m || 0).padStart(2, '0'); }

function sleep(ms) { return new Promise(r => setTimeout(r, ms)); }

(async () => {
  const d = await db();
  const col = d.collection('listings');

  const query = { googlePlaceId: { $exists: false } };
  if (STATE) query.state = STATE;

  const picks = await col.find(query)
    .sort({ featureTier: 1, importedAt: 1 })
    .limit(LIMIT)
    .toArray();

  console.log('[enrich] picked ' + picks.length + ' listings (limit=' + LIMIT + (STATE ? ', state=' + STATE : '') + ')' + (DRY ? ' DRY RUN' : ''));

  let hit = 0, miss = 0, err = 0, apiCalls = 0;
  const updatedFields = { hours: 0, phone: 0, website: 0, placeId: 0 };

  for (let i = 0; i < picks.length; i++) {
    const l = picks[i];
    const label = (i + 1) + '/' + picks.length + ' ' + (l.name || l.slug);
    try {
      const q = buildQuery(l);
      const bias = locationBiasFromListing(l);
      const place = await placesTextSearch(q, bias);
      apiCalls++;
      if (!place || !place.id) { miss++; console.log('  - ' + label + ' → no match'); continue; }

      const det = await placeDetails(place.id);
      apiCalls++;
      hit++;

      const update = { googlePlaceId: place.id, enrichedAt: new Date() };
      updatedFields.placeId++;
      const hoursMap = convertHours(det.regularOpeningHours);
      if (hoursMap && (!l.hours || Object.keys(l.hours).length === 0)) { update.hours = hoursMap; updatedFields.hours++; }
      const ph = det.nationalPhoneNumber || det.internationalPhoneNumber;
      if (ph && !l.phone) { update.phone = ph; updatedFields.phone++; }
      if (det.websiteUri && !l.website) { update.website = det.websiteUri; updatedFields.website++; }
      if (det.businessStatus) update.googleBusinessStatus = det.businessStatus;

      if (!DRY) await col.updateOne({ _id: l._id }, { $set: update });
      console.log('  ✓ ' + label + ' → ' + Object.keys(update).filter(k => k !== 'enrichedAt').join(', '));
    } catch (e) {
      err++;
      console.log('  ✗ ' + label + ' → ' + e.message);
    }
    await sleep(60);
  }

  const estCost = (apiCalls * 0.0245).toFixed(2);
  console.log('\n[enrich] done');
  console.log('  matched (hit)   :', hit);
  console.log('  not matched     :', miss);
  console.log('  errors          :', err);
  console.log('  api calls       :', apiCalls);
  console.log('  est. gross cost : $' + estCost + ' (before $200 free credit)');
  console.log('  fields updated  : hours=' + updatedFields.hours + ', phone=' + updatedFields.phone + ', website=' + updatedFields.website + ', placeId=' + updatedFields.placeId);

  const client = await getClient();
  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
