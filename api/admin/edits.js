// GET   /api/admin/edits?status=pending
// PATCH /api/admin/edits { id, status: 'approved'|'rejected', reason? }
// On approve: writes nothing to listings — the dispensary.js endpoint overlays
// approved edits at read time. (Keeps original intact + enables rollback.)
const { requireAdmin, json } = require('../_session.js');
const { db } = require('../_db.js');
const { ObjectId } = require('mongodb');

async function readJson(req) {
  let s = ''; for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    const status = url.searchParams.get('status') || 'pending';
    const rows = await d.collection('listing_edits').find({ status }).sort({ createdAt: 1 }).limit(200).toArray();
    return json(res, 200, { edits: rows });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const id = String(body.id || '');
    const status = String(body.status || '');
    const reason = String(body.reason || '').slice(0, 500);
    if (!['approved', 'rejected'].includes(status)) return json(res, 400, { error: 'bad status' });
    let _id; try { _id = new ObjectId(id); } catch { return json(res, 400, { error: 'bad id' }); }
    const edit = await d.collection('listing_edits').findOne({ _id });
    if (!edit) return json(res, 404, { error: 'not found' });
    await d.collection('listing_edits').updateOne({ _id }, {
      $set: { status, reason, decidedBy: ctx.user.id, decidedAt: new Date() },
    });
    await d.collection('audit_log').insertOne({
      actor: ctx.user.id, action: 'edit.' + status, target: { editId: id, listingId: edit.listingId }, at: new Date(),
    });
    return json(res, 200, { ok: true });
  }

  res.statusCode = 405; res.end();
};
