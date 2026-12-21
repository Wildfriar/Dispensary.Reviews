// GET    /api/admin/users?q=&page=&limit=
// PATCH  /api/admin/users { userId, role?, suspended? }
// DELETE /api/admin/users { userId, confirm:true }
const { requireAdmin, requireFreshSession, json } = require('../../api/_session.js');
const { db, escapeRegex } = require('../../api/_db.js');
const { readJson } = require('../../api/_body.js');
const { ObjectId } = require('mongodb');
const rl = require('../../api/_ratelimit.js');
function toInt(v, d) { const n = parseInt(v, 10); return Number.isFinite(n) ? n : d; }

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    // Speed-bump a compromised admin session enumerating the user table.
    if (!rl.limit(req, res, { bucket: 'admin.users.get', limit: 60, windowMs: 60 * 1000 })) return;
    const url = new URL(req.url, 'http://x');
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    const page = Math.max(1, toInt(url.searchParams.get('page'), 1));
    const limit = Math.min(200, Math.max(1, toInt(url.searchParams.get('limit'), 50)));
    const skip = (page - 1) * limit;

    const filter = q ? (() => { const rx = new RegExp(escapeRegex(q), 'i'); return { $or: [{ email: rx }, { name: rx }] }; })() : {};

    const total = await d.collection('user').countDocuments(filter);
    const users = await d.collection('user').find(filter)
      .project({ _id: 1, email: 1, name: 1, createdAt: 1, emailVerified: 1 })
      .sort({ createdAt: -1 }).skip(skip).limit(limit).toArray();

    // Attach profile + ownership
    const ids = users.map(u => String(u._id));
    const profiles = await d.collection('profiles').find({ userId: { $in: ids } }).toArray();
    const pmap = Object.fromEntries(profiles.map(p => [p.userId, p]));
    const ownerships = await d.collection('listing_ownership').find({ userId: { $in: ids } }).toArray();
    const omap = {}; for (const o of ownerships) (omap[o.userId] ||= []).push(o.listingId);

    const out = users.map(u => ({
      id: String(u._id),
      email: u.email, name: u.name, emailVerified: u.emailVerified, createdAt: u.createdAt,
      role: pmap[String(u._id)]?.role || 'user',
      suspended: pmap[String(u._id)]?.suspended || false,
      ownedListingIds: omap[String(u._id)] || [],
    }));
    return json(res, 200, { total, page, limit, users: out });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const userId = String(body.userId || '');
    if (!userId) return json(res, 400, { error: 'userId required' });
    const patch = { updatedAt: new Date() };
    if (body.role && ['user', 'owner', 'admin'].includes(body.role)) patch.role = body.role;
    if (typeof body.suspended === 'boolean') patch.suspended = body.suspended;
    if (Object.keys(patch).length === 1) return json(res, 400, { error: 'no changes' });
    // Prevent self-demotion from admin
    if (userId === ctx.user.id && patch.role && patch.role !== 'admin') {
      return json(res, 400, { error: 'cannot demote yourself' });
    }
    // Capture the before-state for a forensic audit trail.
    const before = await d.collection('profiles').findOne({ userId }, { projection: { role: 1, suspended: 1 } });
    // Promotions to admin must be explicitly confirmed — a one-char typo on
    // a dropdown shouldn't mint a new persistent admin. Compromised admin
    // cookie still can, but not via a stray click.
    if (patch.role === 'admin' && before?.role !== 'admin' && body.confirm !== true) {
      return json(res, 400, { error: 'admin promotion requires confirm:true' });
    }
    // Step-up auth: role changes AND suspending users require a fresh session.
    // Stolen cookies can read admin data but not escalate privileges.
    if (!(await requireFreshSession(req, res, ctx, 60))) return;
    await d.collection('profiles').updateOne(
      { userId },
      { $set: patch, $setOnInsert: { userId, createdAt: new Date() } },
      { upsert: true },
    );
    await d.collection('audit_log').insertOne({
      actor: ctx.user.id,
      action: 'user.update',
      target: { userId },
      before: { role: before?.role || null, suspended: !!before?.suspended },
      after: { role: patch.role ?? before?.role ?? 'user', suspended: patch.suspended ?? !!before?.suspended },
      at: new Date(),
    });
    return json(res, 200, { ok: true });
  }

  if (req.method === 'DELETE') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const userId = String(body.userId || '');
    if (!userId) return json(res, 400, { error: 'userId required' });
    if (body.confirm !== true) return json(res, 400, { error: 'confirm:true required' });
    if (userId === ctx.user.id) return json(res, 400, { error: 'cannot delete yourself (use the My Profile tab)' });

    // Resolve the user doc first so we can also cascade by email
    let _id; try { _id = new ObjectId(userId); } catch { return json(res, 400, { error: 'bad userId' }); }
    const u = await d.collection('user').findOne({ _id });
    if (!u) return json(res, 404, { error: 'user_not_found' });

    // Last-admin guard — don't let an admin delete the only remaining admin.
    const victimProfile = await d.collection('profiles').findOne({ userId });
    if (victimProfile?.role === 'admin') {
      const admins = await d.collection('profiles').countDocuments({ role: 'admin' });
      if (admins <= 1) return json(res, 400, { error: 'cannot_delete_last_admin' });
    }

    // Step-up: deleting another user is destructive.
    if (!(await requireFreshSession(req, res, ctx, 60))) return;

    // Cascade. Order matters only for the audit trail; nothing is referentially
    // dependent — we drop the owner from listings (free-unclaimed) by removing
    // listing_ownership rows, then wipe all auth and profile records.
    const ownedCount = await d.collection('listing_ownership').countDocuments({ userId });
    await d.collection('listing_ownership').deleteMany({ userId });
    await d.collection('listing_claims').deleteMany({ userId });
    await d.collection('listing_edits').deleteMany({ userId });
    await d.collection('profiles').deleteMany({ userId });
    await d.collection('session').deleteMany({ userId });
    await d.collection('account').deleteMany({ userId });
    if (u.email) await d.collection('verification').deleteMany({ identifier: u.email });
    await d.collection('user').deleteOne({ _id });

    await d.collection('audit_log').insertOne({
      actor: ctx.user.id,
      action: 'user.delete',
      target: { userId, email: u.email || null },
      before: { role: victimProfile?.role || 'user', suspended: !!victimProfile?.suspended, ownedListings: ownedCount },
      at: new Date(),
    });

    return json(res, 200, { ok: true, cascaded: { ownershipsRemoved: ownedCount } });
  }

  res.statusCode = 405; res.end();
};
