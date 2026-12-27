// GET /api/listings
// Query params:
//   q       — text search (name / city / description)
//   state   — 2-letter state code (CA, CO, ...) or state slug (california, colorado)
//   city    — city name (case-insensitive exact)
//   tier    — featureTier (info, basic, standard, pro, premium)
//   medical — "1" / "true" to filter isMedical=true
//   rec     — "1" / "true" to filter isRecreational=true
//   near    — "lat,lon" to sort by distance (uses 2dsphere index)
//   sort    — "rating" (default when no q), "name", "new", "distance" (needs near)
//   page    — 1-based, default 1
//   limit   — default 24, max 100
// Returns { total, page, limit, listings: [...] }
const { db } = require('./_db.js');

function toInt(v, d) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; }

module.exports = async (req, res) => {
  // /api/leads is rewritten here (vercel.json) to stay under the Hobby 12-function cap.
  if (new URL(req.url, 'http://x').searchParams.get('op') === 'leads') return require('./_leads.js')(req, res);
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  const url = new URL(req.url, 'http://x');
  const p = url.searchParams;

  const q = (p.get('q') || '').trim();
  const state = (p.get('state') || '').trim();
  const city = (p.get('city') || '').trim();
  const tier = (p.get('tier') || '').trim();
  const medical = ['1', 'true'].includes((p.get('medical') || '').toLowerCase());
  const rec = ['1', 'true'].includes((p.get('rec') || '').toLowerCase());
  const near = (p.get('near') || '').trim();
  const sort = (p.get('sort') || '').trim();
  const page = Math.max(1, toInt(p.get('page'), 1));
  const limit = Math.min(100, Math.max(1, toInt(p.get('limit'), 24)));
  const skip = (page - 1) * limit;

  // Licensed, open dispensaries only: closed stores and hemp/CBD retail stay out.
  const filter = { closedAt: { $exists: false }, retailType: { $ne: 'hemp_cbd' } };
  if (state) {
    if (state.length === 2) filter.state = state.toUpperCase();
    else filter.stateSlug = state.toLowerCase();
  }
  if (city) filter.city = new RegExp('^' + city.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '$', 'i');
  if (tier) filter.featureTier = tier;
  if (medical) filter.isMedical = true;
  if (rec) filter.isRecreational = true;

  const d = await db();
  const col = d.collection('listings');

  // Geo sort via $near
  if (near && /^-?\d+\.?\d*,-?\d+\.?\d*$/.test(near)) {
    const [lat, lon] = near.split(',').map(Number);
    filter.loc = { $near: { $geometry: { type: 'Point', coordinates: [lon, lat] }, $maxDistance: 100000 } };
  } else if (q) {
    filter.$text = { $search: q };
  }

  // Projection (slim payload)
  const projection = {
    slug: 1, name: 1, city: 1, state: 1, stateSlug: 1, address1: 1, zip: 1,
    rating: 1, reviewCount: 1, isMedical: 1, isRecreational: 1, featureTier: 1,
    featuredImage: 1, lat: 1, lon: 1, phone: 1, website: 1, mainTag: 1,
  };

  let cursor = col.find(filter, { projection });

  // Sort
  if (near) {
    // $near already orders by distance
  } else if (q) {
    cursor = cursor.project({ ...projection, score: { $meta: 'textScore' } })
                   .sort({ score: { $meta: 'textScore' } });
  } else if (sort === 'name') cursor = cursor.sort({ name: 1 });
  else if (sort === 'new') cursor = cursor.sort({ createdAt: -1 });
  else cursor = cursor.sort({ rating: -1, reviewCount: -1 });

  const total = await col.countDocuments(filter);
  const listings = await cursor.skip(skip).limit(limit).toArray();

  res.statusCode = 200;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=60, stale-while-revalidate=300');
  res.end(JSON.stringify({ total, page, limit, listings }));
};
