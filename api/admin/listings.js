// GET   /api/admin/listings?q=&state=&page=&limit=    → list with search
// PATCH /api/admin/listings { id, changes:{...} }     → admin direct edit
// DELETE /api/admin/listings { id }                   → remove listing
const { requireAdmin, json } = require('../_session.js');
const { db } = require('../_db.js');
const { ObjectId } = require('mongodb');

async function readJson(req) {
  let s = ''; for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

const ALLOWED_FIELDS = new Set([
  'name', 'phone', 'email', 'website', 'description', 'address1', 'address2',
  'city', 'state', 'zip', 'featureTier', 'isMedical', 'isRecreational',
  'featuredImage', 'rating', 'reviewCount', 'organizationName', 'mainTag',
  'suspended', 'suspendReason',
]);

function toInt(v, d) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; }

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();
  const col = d.collection('listings');

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    const q = (url.searchParams.get('q') || '').trim();
    const state = (url.searchParams.get('state') || '').trim().toUpperCase();
    const page = Math.max(1, toInt(url.searchParams.get('page'), 1));
    const limit = Math.min(200, Math.max(1, toInt(url.searchParams.get('limit'), 50)));
    const skip = (page - 1) * limit;

    const filter = {};
    if (state) filter.state = state;
    if (q) filter.$or = [
      { name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      { slug: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      { city: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
    ];

    const total = await col.countDocuments(filter);
    const listings = await col.find(filter)
      .project({ slug: 1, name: 1, city: 1, state: 1, featureTier: 1, suspended: 1, rating: 1, reviewCount: 1, featuredImage: 1 })
      .sort({ name: 1 }).skip(skip).limit(limit).toArray();
    return json(res, 200, { total, page, limit, listings });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const id = String(body.id || '');
    const changes = body.changes || {};
    if (!id) return json(res, 400, { error: 'id required' });
    let _id; try { _id = new ObjectId(id); } catch { return json(res, 400, { error: 'bad id' }); }
    const clean = {};
    for (const [k, v] of Object.entries(changes)) if (ALLOWED_FIELDS.has(k)) clean[k] = v;
    if (!Object.keys(clean).length) return json(res, 400, { error: 'no allowed fields' });
    clean.updatedAt = new Date();
    clean.updatedBy = ctx.user.id;
    const r = await col.updateOne({ _id }, { $set: clean });
    await d.collection('audit_log').insertOne({ actor: ctx.user.id, action: 'listing.update', target: { listingId: id, fields: Object.keys(clean) }, at: new Date() });
    return json(res, 200, { ok: true, matched: r.matchedCount, modified: r.modifiedCount });
  }

  if (req.method === 'DELETE') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const id = String(body.id || '');
    if (!id) return json(res, 400, { error: 'id required' });
    let _id; try { _id = new ObjectId(id); } catch { return json(res, 400, { error: 'bad id' }); }
    const r = await col.deleteOne({ _id });
    await d.collection('audit_log').insertOne({ actor: ctx.user.id, action: 'listing.delete', target: { listingId: id }, at: new Date() });
    return json(res, 200, { ok: true, deleted: r.deletedCount });
  }

  res.statusCode = 405; res.end();
};
