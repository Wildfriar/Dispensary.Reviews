// /api/admin/reviews — admin moderation for native reviews.
//   GET   /api/admin/reviews?status=pending|approved|rejected   (default pending)
//   PATCH /api/admin/reviews { id, status: 'approved'|'rejected', note? }

const { requireAdmin, json } = require('../../api/_session.js');
const { db } = require('../../api/_db.js');
const { readJson } = require('../../api/_body.js');
const { ObjectId } = require('mongodb');

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    const status = ['pending', 'approved', 'rejected'].includes(url.searchParams.get('status'))
      ? url.searchParams.get('status')
      : 'pending';
    const [reviews, counts] = await Promise.all([
      d.collection('dispensary_reviews')
        .find({ status })
        .sort({ createdAt: -1 })
        .limit(200)
        .project({ ipHash: 0, userAgent: 0 })
        .toArray(),
      d.collection('dispensary_reviews').aggregate([
        { $group: { _id: '$status', n: { $sum: 1 } } },
      ]).toArray(),
    ]);
    const countsObj = { pending: 0, approved: 0, rejected: 0 };
    for (const c of counts) countsObj[c._id] = c.n;
    return json(res, 200, { reviews, counts: countsObj });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const id = String(body.id || '').trim();
    const status = String(body.status || '').trim();
    const note = String(body.note || '').trim().slice(0, 500);
    if (!id) return json(res, 400, { error: 'id required' });
    if (!['approved', 'rejected'].includes(status)) return json(res, 400, { error: 'bad status' });
    let oid; try { oid = new ObjectId(id); } catch { return json(res, 400, { error: 'bad id' }); }
    const r = await d.collection('dispensary_reviews').updateOne(
      { _id: oid },
      { $set: { status, decidedAt: new Date(), decidedBy: ctx.user.id, decisionNote: note || null } },
    );
    if (!r.matchedCount) return json(res, 404, { error: 'not found' });
    return json(res, 200, { ok: true });
  }

  res.statusCode = 405;
  return res.end();
};
