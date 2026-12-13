// POST /api/claims  { listingId, evidenceUrl, note }  → create pending claim
// GET  /api/claims                                     → current user's claims
const { requireUser, json } = require('./_session.js');
const { db } = require('./_db.js');
const rl = require('./_ratelimit.js');

async function readJson(req) {
  let data = ''; for await (const c of req) data += c;
  return data ? JSON.parse(data) : {};
}

module.exports = async (req, res) => {
  const ctx = await requireUser(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    const mine = await d.collection('listing_claims')
      .find({ userId: ctx.user.id })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    return json(res, 200, { claims: mine });
  }

  if (req.method === 'POST') {
    if (!rl.limit(req, res, { bucket: 'claims.post', limit: 10, windowMs: 3600 * 1000 })) return;
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const listingId   = String(body.listingId || '').trim();
    const evidenceUrl = String(body.evidenceUrl || '').trim();
    const note        = String(body.note || '').trim().slice(0, 1000);
    if (!listingId)   return json(res, 400, { error: 'listingId required' });
    // evidenceUrl must be either an http(s) URL (strict scheme check) or a
    // plain email address — never javascript:/data: URIs, which could render
    // as a clickable XSS in the admin dashboard.
    const isEmail = /^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(evidenceUrl);
    let isUrl = false;
    try {
      const u = new URL(evidenceUrl);
      isUrl = u.protocol === 'http:' || u.protocol === 'https:';
    } catch { /* not a URL */ }
    if (!isUrl && !isEmail) {
      return json(res, 400, { error: 'evidenceUrl must be an http(s) URL or an email address' });
    }

    // Already owned?
    const already = await d.collection('listing_ownership').findOne({ listingId });
    if (already) return json(res, 409, { error: 'this listing is already claimed' });

    // One pending/verified per user — DB rule.
    const mineActive = await d.collection('listing_claims')
      .findOne({ userId: ctx.user.id, status: { $in: ['pending', 'verified'] } });
    if (mineActive) return json(res, 409, { error: 'you already have an active claim' });

    // One pending per listing per user.
    const dup = await d.collection('listing_claims')
      .findOne({ listingId, userId: ctx.user.id, status: 'pending' });
    if (dup) return json(res, 200, { ok: true, id: dup._id, duplicate: true });

    const doc = {
      listingId, userId: ctx.user.id,
      email: ctx.profile.email,
      evidenceUrl, note,
      status: 'pending',
      createdAt: new Date(),
    };
    const r = await d.collection('listing_claims').insertOne(doc);
    return json(res, 201, { ok: true, id: r.insertedId });
  }

  res.statusCode = 405; res.end();
};
