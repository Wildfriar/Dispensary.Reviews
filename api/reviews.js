// /api/reviews — public endpoint for native (first-party) reviews.
//
//   GET  /api/reviews?slug=<slug>            → approved reviews for a listing
//   POST /api/reviews   { slug, rating, title, body, authorName, authorEmail?, honeypot? }
//                                            → submit a review (status=pending)
//
// Admin moderation lives at /api/admin/reviews (lib/admin/reviews.js).

const { db } = require('./_db.js');
const { readJson } = require('./_body.js');
const { limit } = require('./_ratelimit.js');
const { clientIp, hashIp, validate, sanitize } = require('./_reviews.js');

function json(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function findListing(d, slug) {
  const l = await d.collection('listings').findOne({ slug }, { projection: { slug: 1 } });
  if (l) return { slug: l.slug, listingType: 'licensed' };
  const h = await d.collection('hemp_cbd_listings').findOne({ slug }, { projection: { slug: 1 } });
  if (h) return { slug: h.slug, listingType: 'hemp' };
  return null;
}

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    const d = await db();

    if (req.method === 'GET') {
      const slug = String(url.searchParams.get('slug') || '').trim().slice(0, 200);
      if (!slug) return json(res, 400, { error: 'slug required' });
      const reviews = await d.collection('dispensary_reviews')
        .find({ slug, status: 'approved' }, {
          projection: { rating: 1, title: 1, body: 1, authorName: 1, createdAt: 1, decidedAt: 1 },
          sort: { decidedAt: -1 },
          limit: 50,
        }).toArray();
      const agg = reviews.length
        ? { count: reviews.length, avg: Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10 }
        : { count: 0, avg: null };
      return json(res, 200, { reviews, aggregate: agg });
    }

    if (req.method === 'POST') {
      // Stricter limit: 3 review submissions per IP per 10 minutes, and
      // 1 review per IP per listing per 24h (enforced on insert below).
      if (!limit(req, res, { bucket: 'reviews-submit', limit: 3, windowMs: 10 * 60 * 1000 })) return;

      let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
      const slug = String(body.slug || '').trim().slice(0, 200);
      if (!slug) return json(res, 400, { error: 'slug required' });
      const listing = await findListing(d, slug);
      if (!listing) return json(res, 404, { error: 'listing not found' });

      const reasons = validate(body);
      // honeypot → silently 200 (so bots don't learn they're blocked)
      if (reasons.includes('honeypot')) return json(res, 200, { ok: true, status: 'pending' });
      if (reasons.length) return json(res, 400, { error: 'validation', reasons });

      const ip = clientIp(req);
      const ipH = hashIp(ip);

      // One review per IP per listing per 24h.
      const dupe = await d.collection('dispensary_reviews').findOne({
        slug: listing.slug,
        ipHash: ipH,
        createdAt: { $gte: new Date(Date.now() - 24 * 3600 * 1000) },
      });
      if (dupe) return json(res, 429, { error: 'already reviewed this listing in the last 24 hours' });

      const doc = {
        slug: listing.slug,
        listingType: listing.listingType,
        rating: Number(body.rating),
        title: sanitize(body.title).slice(0, 120),
        body: sanitize(body.body).slice(0, 4000),
        authorName: sanitize(body.authorName).slice(0, 80),
        authorEmail: body.authorEmail ? sanitize(body.authorEmail).slice(0, 200) : null,
        status: 'pending',
        createdAt: new Date(),
        ipHash: ipH,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 200),
        flagReasons: [],
      };
      await d.collection('dispensary_reviews').insertOne(doc);
      return json(res, 201, { ok: true, status: 'pending', message: 'Thanks \u2014 your review is pending moderation and will appear once approved.' });
    }

    res.statusCode = 405;
    return res.end();
  } catch (e) {
    console.error('[reviews]', e);
    return json(res, 500, { error: 'internal' });
  }
};
