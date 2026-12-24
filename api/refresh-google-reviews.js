// Monthly cron: refresh Google Places reviews for all paid listings (select +
// premium) that have a googlePlaceId. Writes into google_reviews_cache.
//
// Auth: allows Vercel cron (Authorization: Bearer CRON_SECRET) or a manual
// token via ?token=REVIEWS_REFRESH_TOKEN.
//
// Schedule (vercel.json): "0 5 1 * *" — 05:00 UTC on the 1st of each month,
// one hour after the fresh $200 credit lands. Weekly IndexNow cron sits at
// "0 4 * * 1" so they don't overlap.

const { db } = require('./_db.js');
const { refreshOneListingReviews } = require('./_google-reviews.js');

const CRON_SECRET = process.env.CRON_SECRET;
const MANUAL_TOKEN = process.env.REVIEWS_REFRESH_TOKEN;

function authorized(req) {
  const auth = (req.headers['authorization'] || '').trim();
  if (CRON_SECRET && auth === 'Bearer ' + CRON_SECRET) return true;
  const url = new URL(req.url, 'http://x');
  const token = url.searchParams.get('token');
  if (MANUAL_TOKEN && token && token === MANUAL_TOKEN) return true;
  return false;
}

module.exports = async (req, res) => {
  if (!authorized(req)) {
    res.statusCode = 401;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: false, error: 'unauthorized' }));
    return;
  }

  const started = Date.now();
  const database = await db();
  const listings = await database.collection('listings').find({
    featureTier: { $in: ['select', 'premium'] },
    googlePlaceId: { $exists: true, $nin: [null, ''] },
  }, { projection: { _id: 1, slug: 1, name: 1, featureTier: 1, googlePlaceId: 1 } }).toArray();

  const stats = { total: listings.length, ok: 0, failed: 0, skipped: 0, started: new Date(started).toISOString() };
  const failures = [];
  for (let i = 0; i < listings.length; i++) {
    const l = listings[i];
    const r = await refreshOneListingReviews(l);
    if (r.ok) stats.ok++;
    else { stats.failed++; failures.push({ slug: l.slug, reason: r.reason }); }
    // Gentle pacing so we don't burst against per-second API limits.
    if (i < listings.length - 1) await new Promise((r) => setTimeout(r, 100));
  }

  stats.durationMs = Date.now() - started;
  stats.failures = failures.slice(0, 20); // cap for response size

  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/json');
  res.end(JSON.stringify(stats, null, 2));
};
