// GET  /api/reviews?listing=<id>   → { avg, count, reviews:[…] } for approved reviews
// POST /api/reviews                → submit a new review (goes to status='pending')
const { sb, isConfigured, json, badReq, serverError, voterHash, spamScore, readJson } = require('./_lib.js');

module.exports = async (req, res) => {
  if (!isConfigured()) {
    return json(res, 200, { enabled: false, avg: 0, count: 0, reviews: [] });
  }

  if (req.method === 'GET') {
    const listing = (req.query && req.query.listing) || new URL(req.url, 'http://x').searchParams.get('listing');
    if (!listing) return badReq(res, 'listing required');
    try {
      const rows = await sb('reviews', {
        query: {
          select: 'id,rating,text,reviewer_name,created_at,helpful_count,owner_response',
          listing_id: 'eq.' + listing,
          status: 'eq.approved',
          order: 'created_at.desc',
          limit: '100',
        },
      });
      const count = rows.length;
      const avg = count ? rows.reduce((a, b) => a + b.rating, 0) / count : 0;
      return json(res, 200, { enabled: true, avg: +avg.toFixed(2), count, reviews: rows });
    } catch (e) { return serverError(res, e); }
  }

  if (req.method === 'POST') {
    let body;
    try { body = await readJson(req); } catch { return badReq(res, 'bad json'); }
    const listing_id   = String(body.listing_id || '').trim();
    const rating       = parseInt(body.rating, 10);
    const text         = String(body.text || '').trim();
    const reviewer_name  = String(body.reviewer_name || '').trim();
    const reviewer_email = String(body.reviewer_email || '').trim();
    if (!listing_id) return badReq(res, 'listing_id required');
    if (!(rating >= 1 && rating <= 5)) return badReq(res, 'rating must be 1-5');
    if (text.length < 10 || text.length > 2000) return badReq(res, 'text must be 10-2000 chars');
    if (reviewer_name.length < 2 || reviewer_name.length > 80) return badReq(res, 'name 2-80 chars');
    if (!/^\S+@\S+\.\S+$/.test(reviewer_email)) return badReq(res, 'valid email required');
    // Honeypot: real users don't fill this; bots do.
    if (body.website) return json(res, 200, { ok: true, pending: true });
    const score = spamScore(text);
    const ip_hash = voterHash(req);
    try {
      await sb('reviews', {
        method: 'POST',
        prefer: 'return=minimal',
        body: [{
          listing_id, rating, text, reviewer_name, reviewer_email,
          status: score >= 5 ? 'spam' : 'pending',
          ip_hash,
        }],
      });
      return json(res, 200, { ok: true, pending: true });
    } catch (e) { return serverError(res, e); }
  }

  res.status(405).end();
};
