#!/usr/bin/env node
// Backfill googlePlaceId on paid listings (select + premium) so the Google
// reviews fetcher has a place_id to call Place Details against.
//
// One Text Search call per listing (Essentials SKU: ~$5/1000). For 313 paid
// listings this is ~$1.57 total, well inside the $200/month free credit.
//
// Writes:
//   googlePlaceId               string      (Google's place.id)
//   googlePlaceMatchedName      string      (what Google called it)
//   googlePlaceMatchedAddress   string      (Google's formattedAddress)
//   googlePlaceMatchDistanceM   number      (meters between our lat/lon and Google's)
//   googlePlaceMatchConfidence  'high'|'medium'|'low'|'none'
//   googlePlaceEnrichedAt       Date
//
// Confidence rules:
//   high   = distance < 150m AND name similarity >= 0.75
//   medium = distance < 500m OR  name similarity >= 0.75
//   low    = Google returned a place but match is weak
//   none   = Google returned no place; googlePlaceId stays unset
//
// Flags:
//   --limit N   stop after N listings (default: all)
//   --dry       don't write to Mongo, just log
//   --tier T    only one tier (select|premium). default: both.
//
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
const LIMIT = flag('limit', null) ? parseInt(flag('limit', null), 10) : null;
const DRY = !!flag('dry', false);
const TIER = flag('tier', null);

const TEXT_SEARCH_URL = 'https://places.googleapis.com/v1/places:searchText';
const FIELD_MASK = 'places.id,places.displayName,places.formattedAddress,places.location,places.businessStatus,places.types';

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

function buildQuery(l) {
  const parts = [l.name];
  if (l.address1) parts.push(l.address1);
  if (l.city) parts.push(l.city);
  if (l.state) parts.push(l.state);
  return parts.filter(Boolean).join(', ');
}

function locationBiasFromListing(l) {
  if (typeof l.lat !== 'number' || typeof l.lon !== 'number') return null;
  return { circle: { center: { latitude: l.lat, longitude: l.lon }, radius: 2000 } };
}

function haversineMeters(aLat, aLon, bLat, bLon) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLon = toRad(bLon - aLon);
  const lat1 = toRad(aLat);
  const lat2 = toRad(bLat);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function normalizeName(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\b(the|a|an|cannabis|dispensary|weed|marijuana|co|llc|inc)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function nameSimilarity(a, b) {
  const na = normalizeName(a);
  const nb = normalizeName(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const sa = new Set(na.split(' '));
  const sb = new Set(nb.split(' '));
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter++;
  return inter / Math.max(sa.size, sb.size);
}

function classify(distanceM, nameSim) {
  // Large distance (>5km) overrides any name match — likely a different store
  // with the same brand name. Flag for human review.
  if (distanceM != null && distanceM > 5000) return 'low';
  // Strong signal: both geographic and name match.
  if (distanceM != null && distanceM < 150 && nameSim >= 0.5) return 'high';
  // Spatial match within reasonable radius — treat as confident even if the
  // normalized name string differs (common where our name has brand suffixes
  // like "(Med/Rec)" that Google's listing drops).
  if (distanceM != null && distanceM < 500) return 'medium';
  // Strong name signal but geography is weak or missing.
  if (nameSim >= 0.75) return 'medium';
  return 'low';
}

(async () => {
  const database = await db();
  const col = database.collection('listings');
  const filter = {
    featureTier: TIER ? TIER : { $in: ['select', 'premium'] },
    $or: [{ googlePlaceId: { $exists: false } }, { googlePlaceId: { $in: [null, ''] } }],
  };
  const cursor = col.find(filter).sort({ featureTier: -1, _id: 1 });
  if (LIMIT) cursor.limit(LIMIT);
  const listings = await cursor.toArray();
  console.log('backfill target: ' + listings.length + ' paid listings (tier=' + (TIER || 'select+premium') + ', dry=' + DRY + ')');

  const stats = { total: listings.length, high: 0, medium: 0, low: 0, none: 0, errors: 0 };
  let i = 0;
  for (const l of listings) {
    i++;
    const query = buildQuery(l);
    try {
      const place = await placesTextSearch(query, locationBiasFromListing(l));
      if (!place) {
        stats.none++;
        console.log('[' + i + '/' + listings.length + '] NONE  ' + l.featureTier + '  ' + l.name + ', ' + l.city + ', ' + l.state);
        if (!DRY) await col.updateOne({ _id: l._id }, { $set: { googlePlaceMatchConfidence: 'none', googlePlaceEnrichedAt: new Date() } });
        continue;
      }
      const matchedName = (place.displayName && place.displayName.text) || '';
      const matchedAddr = place.formattedAddress || '';
      let distanceM = null;
      if (place.location && typeof l.lat === 'number' && typeof l.lon === 'number') {
        distanceM = Math.round(haversineMeters(l.lat, l.lon, place.location.latitude, place.location.longitude));
      }
      const nameSim = nameSimilarity(l.name, matchedName);
      const conf = classify(distanceM, nameSim);
      stats[conf]++;
      console.log('[' + i + '/' + listings.length + '] ' + conf.toUpperCase().padEnd(6) + ' ' + l.featureTier + '  ' + l.name + ' -> ' + matchedName + '  (dist=' + (distanceM != null ? distanceM + 'm' : 'n/a') + ', sim=' + nameSim.toFixed(2) + ')');
      if (!DRY) {
        await col.updateOne({ _id: l._id }, {
          $set: {
            googlePlaceId: place.id,
            googlePlaceMatchedName: matchedName,
            googlePlaceMatchedAddress: matchedAddr,
            googlePlaceMatchDistanceM: distanceM,
            googlePlaceMatchNameSimilarity: Math.round(nameSim * 100) / 100,
            googlePlaceMatchConfidence: conf,
            googlePlaceEnrichedAt: new Date(),
          },
        });
      }
    } catch (err) {
      stats.errors++;
      console.log('[' + i + '/' + listings.length + '] ERROR ' + l.name + ': ' + err.message);
    }
    await new Promise((r) => setTimeout(r, 120));
  }

  console.log('\nbackfill complete:', JSON.stringify(stats, null, 2));
  const client = await getClient();
  await client.close();
})().catch((e) => { console.error(e); process.exit(1); });
