// Session + profile helpers for API routes.
//
// getSession(req)            → the Better Auth session + user, or null
// getProfile(req)            → profiles doc (lazy-creates with role='user')
// requireUser(req, res)      → session OR 401 (returns null if sent)
// requireAdmin(req, res)     → admin profile OR 401/403
// requireOwner(req, res)     → owner profile OR 401/403
const { getAuth } = require('../lib/auth.js');
const { db } = require('./_db.js');
const { ObjectId } = require('mongodb');

async function getSession(req) {
  try {
    const auth = await getAuth();
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers || {})) {
      if (v == null) continue;
      if (Array.isArray(v)) v.forEach(x => headers.append(k, x));
      else headers.set(k, v);
    }
    return await auth.api.getSession({ headers });
  } catch (e) {
    console.error('[session]', e.message);
    return null;
  }
}

async function getProfile(req) {
  const session = await getSession(req);
  if (!session?.user) return null;
  const d = await db();
  const userId = session.user.id;
  let profile = await d.collection('profiles').findOne({ userId });
  if (!profile) {
    const now = new Date();
    profile = {
      userId,
      email: session.user.email,
      name: session.user.name || '',
      role: 'user',
      createdAt: now,
      updatedAt: now,
    };
    await d.collection('profiles').insertOne(profile);
  }
  return { profile, user: session.user, session: session.session };
}

function json(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

async function requireUser(req, res) {
  const ctx = await getProfile(req);
  if (!ctx) { json(res, 401, { error: 'auth required' }); return null; }
  return ctx;
}

async function requireAdmin(req, res) {
  const ctx = await requireUser(req, res);
  if (!ctx) return null;
  if (ctx.profile.role !== 'admin') { json(res, 403, { error: 'admin only' }); return null; }
  return ctx;
}

async function requireOwner(req, res) {
  const ctx = await requireUser(req, res);
  if (!ctx) return null;
  if (!['owner', 'admin'].includes(ctx.profile.role)) {
    json(res, 403, { error: 'owner only' });
    return null;
  }
  return ctx;
}

module.exports = {
  getSession, getProfile,
  requireUser, requireAdmin, requireOwner,
  json, ObjectId,
};
