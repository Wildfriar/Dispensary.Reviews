// GET   /api/admin/listings?q=&state=&page=&limit=    → list with search
// PATCH /api/admin/listings { id, changes:{...} }     → admin direct edit
// DELETE /api/admin/listings { id }                   → remove listing
const { requireAdmin, requireFreshSession, json } = require('../../api/_session.js');
const { db, escapeRegex } = require('../../api/_db.js');
const { ObjectId } = require('mongodb');
const { readJson } = require('../../api/_body.js');
const rl = require('../../api/_ratelimit.js');

const ALLOWED_FIELDS = new Set([
  'name', 'phone', 'email', 'website', 'description', 'address1', 'address2',
  'city', 'state', 'zip', 'lat', 'lon', 'featureTier', 'isMedical', 'isRecreational',
  'featuredImage', 'logo', 'pics', 'rating', 'reviewCount', 'organizationName', 'mainTag',
  'hw', 'hrs', 'paymentMethods', 'productCategories', 'amenities',
  'youtubeUrl', 'videoEmbed', 'googleMapsUrl',
  'dutchie', 'jane', 'menu', 'logoDark',
  'suspended', 'suspendReason',
]);

function toInt(v, d) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; }

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();
  const col = d.collection('listings');

  if (req.method === 'GET') {
    // Speed-bump a compromised admin session: 60 reads/min is plenty for a
    // real human clicking through the dashboard, but keeps a scripted
    // exfiltration of the whole user+listings corpus from completing in
    // seconds.
    if (!rl.limit(req, res, { bucket: 'admin.listings.get', limit: 60, windowMs: 60 * 1000 })) return;
    const url = new URL(req.url, 'http://x');

    // Single-fetch mode for the edit view — returns the full document plus
    // its current owner(s).
    const single = (url.searchParams.get('slug') || '').trim();
    const singleId = (url.searchParams.get('id') || '').trim();
    if (single || singleId) {
      const query = single
        ? { slug: single }
        : (() => { try { return { _id: new ObjectId(singleId) }; } catch { return null; } })();
      if (!query) return json(res, 400, { error: 'bad id' });
      const listing = await col.findOne(query);
      if (!listing) return json(res, 404, { error: 'not_found' });
      const owns = await d.collection('listing_ownership').find({ listingId: listing.slug }).toArray();
      const oids = owns.map(o => { try { return new ObjectId(o.userId); } catch { return null; } }).filter(Boolean);
      const users = oids.length ? await d.collection('user').find({ _id: { $in: oids } })
        .project({ _id: 1, email: 1, name: 1 }).toArray() : [];
      const umap = Object.fromEntries(users.map(u => [String(u._id), u]));
      const owners = owns.map(o => ({ userId: o.userId, email: umap[o.userId]?.email || null, name: umap[o.userId]?.name || null, since: o.createdAt || null }));
      return json(res, 200, { listing, owners });
    }
    // Cap search length so a malicious regex can't scan every doc in Mongo.
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const state = (url.searchParams.get('state') || '').trim().toUpperCase().slice(0, 2);
    const page = Math.max(1, toInt(url.searchParams.get('page'), 1));
    const limit = Math.min(200, Math.max(1, toInt(url.searchParams.get('limit'), 50)));
    const skip = (page - 1) * limit;

    const tier = (url.searchParams.get('tier') || '').trim();

    const filter = {};
    if (state) filter.state = state;
    if (q) {
      const rx = new RegExp(escapeRegex(q), 'i');
      filter.$or = [{ name: rx }, { slug: rx }, { city: rx }];
    }
    if (tier === 'premium' || tier === 'select') filter.featureTier = tier;
    else if (tier === 'free-unclaimed' || tier === 'free-claimed') {
      filter.featureTier = { $nin: ['select', 'premium'] };
    }

    // For free-claimed/-unclaimed we need the ownership join in-DB so the
    // total count and pagination are correct. Otherwise a plain find() is
    // cheaper and paginates straight off the listings index.
    let total, listings;
    if (tier === 'free-claimed' || tier === 'free-unclaimed') {
      const match = tier === 'free-claimed' ? { 'owns.0': { $exists: true } } : { 'owns.0': { $exists: false } };
      const pipeline = [
        { $match: filter },
        { $lookup: { from: 'listing_ownership', localField: 'slug', foreignField: 'listingId', as: 'owns' } },
        { $match: match },
      ];
      const counted = await col.aggregate([...pipeline, { $count: 'n' }]).toArray();
      total = counted[0]?.n || 0;
      listings = await col.aggregate([
        ...pipeline,
        { $sort: { name: 1 } },
        { $skip: skip },
        { $limit: limit },
        { $project: { slug: 1, name: 1, city: 1, state: 1, featureTier: 1, suspended: 1, rating: 1, reviewCount: 1, featuredImage: 1, description: 1, email: 1, phone: 1, website: 1, mainTag: 1, isMedical: 1, isRecreational: 1, owns: 1 } },
      ]).toArray();
    } else {
      total = await col.countDocuments(filter);
      listings = await col.find(filter)
        .project({ slug: 1, name: 1, city: 1, state: 1, featureTier: 1, suspended: 1, rating: 1, reviewCount: 1, featuredImage: 1, description: 1, email: 1, phone: 1, website: 1, mainTag: 1, isMedical: 1, isRecreational: 1 })
        .sort({ name: 1 }).skip(skip).limit(limit).toArray();
    }

    // Join owner email per returned page
    const slugs = listings.map(l => l.slug);
    const owns = await d.collection('listing_ownership').find({ listingId: { $in: slugs } }).toArray();
    const ownerIds = owns.map(o => o.userId);
    const oids = ownerIds.map(id => { try { return new ObjectId(id); } catch { return null; } }).filter(Boolean);
    const users = oids.length ? await d.collection('user').find({ _id: { $in: oids } })
      .project({ _id: 1, email: 1, name: 1 }).toArray() : [];
    const umap = Object.fromEntries(users.map(u => [String(u._id), u]));
    const ownBySlug = {};
    for (const o of owns) {
      const u = umap[o.userId];
      ownBySlug[o.listingId] = { userId: o.userId, email: u?.email || null, name: u?.name || null };
    }
    listings = listings.map(l => { const { owns: _, ...rest } = l; return { ...rest, owner: ownBySlug[l.slug] || null }; });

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
      if (!(await requireFreshSession(req, res, ctx, 60))) return;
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
    if (!(await requireFreshSession(req, res, ctx, 60))) return;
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
