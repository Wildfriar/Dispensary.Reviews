// GET    /api/admin/me          → current admin's profile, account info
// PATCH  /api/admin/me          → update name (only field admins edit directly here;
//                                   email/password/delete go through Better Auth)
// DELETE /api/admin/me          → cascade-delete the admin's own account
//
// Mirrors the "My Profile" surface shown to signed-in admins — account
// approval + email-verification state, profile fields, and account timestamps.
// Mutations other than name are proxied by the client to Better Auth's
// built-in /api/auth/* endpoints, which already handle password hashing,
// email-change verification, and rate limiting.
const { requireAdmin, requireFreshSession, json, ObjectId } = require('../../api/_session.js');
const { db } = require('../../api/_db.js');
const { readJson } = require('../../api/_body.js');
const rl = require('../../api/_ratelimit.js');

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();
  const userIdStr = ctx.user.id;

  if (req.method === 'GET') {
    if (!rl.limit(req, res, { bucket: 'admin.me.get', limit: 30, windowMs: 60 * 1000 })) return;

    // Better Auth stores the canonical user doc in `user`; we store app-side
    // state (role, createdAt) in `profiles`. Return both.
    let userDoc = null;
    try { userDoc = await d.collection('user').findOne({ _id: new ObjectId(userIdStr) }); }
    catch { userDoc = await d.collection('user').findOne({ _id: userIdStr }); }

    const session = ctx.session || {};
    const profile = ctx.profile || {};

    return json(res, 200, {
      user: {
        id: userIdStr,
        email: userDoc?.email || ctx.user.email,
        name: userDoc?.name || ctx.user.name || '',
        emailVerified: !!(userDoc?.emailVerified),
        image: userDoc?.image || null,
      },
      profile: {
        role: profile.role || 'user',
        createdAt: profile.createdAt || userDoc?.createdAt || null,
        updatedAt: profile.updatedAt || userDoc?.updatedAt || null,
      },
      session: {
        createdAt: session.createdAt || null,
        expiresAt: session.expiresAt || null,
        lastActive: session.updatedAt || session.createdAt || null,
      },
      account: {
        approved: profile.role === 'admin' || profile.role === 'owner',
        emailVerified: !!(userDoc?.emailVerified),
      },
    });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const name = String(body.name || '').trim().slice(0, 120);
    if (!name) return json(res, 400, { error: 'name required' });

    const now = new Date();

    // Update Better Auth's user doc AND our profiles row in one transaction-ish
    // sequence. Both lookups accept the user id as an ObjectId OR a bare string
    // depending on how Better Auth stored it.
    try {
      await d.collection('user').updateOne({ _id: new ObjectId(userIdStr) }, { $set: { name, updatedAt: now } });
    } catch {
      await d.collection('user').updateOne({ _id: userIdStr }, { $set: { name, updatedAt: now } });
    }
    await d.collection('profiles').updateOne({ userId: userIdStr }, { $set: { name, updatedAt: now } });

    return json(res, 200, { ok: true, name });
  }

  if (req.method === 'DELETE') {
    // Destructive. Requires a fresh session (≤10 min since last sign-in) AND
    // an explicit confirm in the body. Cascades the user out of every app
    // collection so no dangling claims/edits/ownership rows remain.
    if (!(await requireFreshSession(req, res, ctx, 10))) return;
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    if (body.confirm !== 'DELETE MY ACCOUNT') {
      return json(res, 400, { error: 'confirm required', message: 'Pass {"confirm":"DELETE MY ACCOUNT"} in the body.' });
    }

    // Safety: the last remaining admin cannot delete themselves — leave at
    // least one admin in the system.
    const admins = await d.collection('profiles').countDocuments({ role: 'admin' });
    if (admins <= 1) return json(res, 400, { error: 'last_admin', message: 'You are the only admin. Promote another admin before deleting your account.' });

    // Cascade. Order matters: clear FK rows first, then profile, then Better
    // Auth's user+session+account rows so a half-deleted state can never leave
    // a session cookie valid.
    await d.collection('listing_ownership').deleteMany({ userId: userIdStr });
    await d.collection('listing_claims').deleteMany({ userId: userIdStr });
    await d.collection('listing_edits').deleteMany({ userId: userIdStr });
    await d.collection('profiles').deleteOne({ userId: userIdStr });
    await d.collection('session').deleteMany({ userId: userIdStr });
    await d.collection('account').deleteMany({ userId: userIdStr });
    try { await d.collection('user').deleteOne({ _id: new ObjectId(userIdStr) }); }
    catch { await d.collection('user').deleteOne({ _id: userIdStr }); }

    // Clear the session cookie so the next request lands at sign-in.
    res.setHeader('Set-Cookie', 'better-auth.session_token=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax');
    return json(res, 200, { ok: true });
  }

  res.statusCode = 405; res.end();
};
