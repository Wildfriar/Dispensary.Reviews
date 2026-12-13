// GET   /api/admin/listings?q=&state=&page=&limit=    → list with search
// PATCH /api/admin/listings { id, changes:{...} }     → admin direct edit
// DELETE /api/admin/listings { id }                   → remove listing
const { requireAdmin, requireFreshSession, json } = require('../_session.js');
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
    // Cap search length so a malicious regex can't scan every doc in Mongo.
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const state = (url.searchParams.get('state') || '').trim().toUpperCase().slice(0, 2);
    const page = Math.max(1, toInt(url.searchParams.get('page'), 1));
    const limit = Math.min(200, Math.max(1, toInt(url.searchParams.get('limit'), 50)));
    const skip = (page - 1) * limit;

    const tier = (url.searchParams.get('tier') || '').trim();

    const filter = {};
    if (state) filter.state = state;
    if (q) filter.$or = [
      { name: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      { slug: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
      { city: new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i') },
    ];
    // tier filter values: 'premium' | 'select' | 'free-claimed' | 'free-unclaimed'
    // The paid filters key off featureTier directly. Free-claimed/-unclaimed
    // require an ownership join we apply below after fetching the page.
    if (tier === 'premium' || tier === 'select') filter.featureTier = tier;
    else if (tier === 'free-unclaimed' || tier === 'free-claimed') {
      filter.featureTier = { $nin: ['select', 'premium'] };
    }

    const total = await col.countDocuments(filter);
    let listings = await col.find(filter)
      .project({ slug: 1, name: 1, city: 1, state: 1, featureTier: 1, suspended: 1, rating: 1, reviewCount: 1, featuredImage: 1 })
      .sort({ name: 1 }).skip(skip).limit(limit).toArray();

    // Join ownership + owner email per returned page
    const slugs = listings.map(l => l.slug);
    const owns = await d.collection('listing_ownership').find({ listingId: { $in: slugs } }).toArray();
    const ownerIds = owns.map(o => o.userId);
    const { ObjectId } = require('mongodb');
    const oids = ownerIds.map(id => { try { return new ObjectId(id); } catch { return null; } }).filter(Boolean);
    const users = oids.length ? await d.collection('user').find({ _id: { $in: oids } })
      .project({ _id: 1, email: 1, name: 1 }).toArray() : [];
    const umap = Object.fromEntries(users.map(u => [String(u._id), u]));
    const ownBySlug = {};
    for (const o of owns) {
      const u = umap[o.userId];
      ownBySlug[o.listingId] = { userId: o.userId, email: u?.email || null, name: u?.name || null };
    }
    listings = listings.map(l => ({ ...l, owner: ownBySlug[l.slug] || null }));

    // Free-claimed / -unclaimed filter: apply after join, within the page
    if (tier === 'free-claimed') listings = listings.filter(l => l.owner);
    else if (tier === 'free-unclaimed') listings = listings.filter(l => !l.owner);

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
    // Step-up auth for tier changes + suspension — money-adjacent and
    // takeover-relevant. Stale admin sessions can read but can't act.
    if (('featureTier' in clean) || ('suspended' in clean)) {
      if (!(await requireFreshSession(req, res, ctx, 10))) return;
    }
    // Capture before-state for high-value fields so the audit log carries
    // real forensic value (what changed from what to what), not just a
    // list of field names.
    const highValue = ['featureTier', 'rating', 'suspended', 'website', 'email', 'name'];
    const beforeFields = highValue.filter(f => f in clean);
    const before = beforeFields.length
      ? await col.findOne({ _id }, { projection: Object.fromEntries(beforeFields.map(f => [f, 1])) })
      : null;
    clean.updatedAt = new Date();
    clean.updatedBy = ctx.user.id;
    const r = await col.updateOne({ _id }, { $set: clean });
    await d.collection('audit_log').insertOne({
      actor: ctx.user.id,
      action: 'listing.update',
      target: { listingId: id, fields: Object.keys(clean) },
      before: before ? Object.fromEntries(beforeFields.map(f => [f, before[f] ?? null])) : null,
      after:  beforeFields.length ? Object.fromEntries(beforeFields.map(f => [f, clean[f]])) : null,
      at: new Date(),
    });
    return json(res, 200, { ok: true, matched: r.matchedCount, modified: r.modifiedCount });
  }

  if (req.method === 'DELETE') {
    if (!(await requireFreshSession(req, res, ctx, 10))) return;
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
