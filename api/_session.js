// Session + profile helpers for API routes.
//
// getSession(req)            → the Better Auth session + user, or null
// getProfile(req)            → profiles doc (lazy-creates with role='user')
// requireUser(req, res)      → session OR 401 (returns null if sent)
// requireAdmin(req, res)     → admin profile OR 401/403
// requireOwner(req, res)     → owner profile OR 401/403
const { getAuth } = require('./_auth.js');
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

// Allow-list of trusted origins for state-changing requests. The production
// origin comes from BETTER_AUTH_URL; localhost is only allowed when the env
// is unset, so a deployed instance never trusts localhost.
function trustedOrigins() {
  const base = process.env.BETTER_AUTH_URL;
  if (base) return [base.replace(/\/+$/, '')];
  return ['http://localhost:3000', 'http://localhost:3361', 'http://127.0.0.1:3000'];
}

// Reject non-GET requests whose Origin (or Referer, when Origin is missing)
// does not match a trusted origin. This is a CSRF guard: a malicious page
// at evil.com can set cookies on dispensary.reviews requests (SameSite=Lax
// allows top-level nav), but it cannot set Origin to dispensary.reviews.
function csrfCheck(req) {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return true;
  const origin = req.headers.origin;
  const referer = req.headers.referer;
  const allowed = trustedOrigins();
  const check = (u) => {
    try { return allowed.some(a => new URL(u).origin === new URL(a).origin); }
    catch { return false; }
  };
  if (origin) return check(origin);
  if (referer) return check(referer);
  return false; // non-GET with neither header: refuse
}

async function requireUser(req, res) {
  if (!csrfCheck(req)) { json(res, 403, { error: 'origin check failed' }); return null; }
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
  if (ctx.profile.role !== 'owner') {
    json(res, 403, { error: 'owner only' });
    return null;
  }
  return ctx;
}

// Explicit per-resource ownership check. Use INSIDE an endpoint after
// requireOwner/requireUser to confirm the caller actually owns the listing
// they're mutating. requireOwner alone is a role check, not an authz check.
async function requireOwnership(req, res, ctx, listingSlug) {
  const d = await db();
  const own = await d.collection('listing_ownership').findOne({
    listingId: listingSlug, userId: ctx.user.id,
  });
  if (!own) { json(res, 403, { error: 'not the owner of this listing' }); return false; }
  return true;
}

// Step-up authentication. Destructive admin ops (promote-to-admin, revoke
// ownership, tier changes) require a session fresher than maxAgeMinutes.
// A stolen session cookie can read admin data but cannot escalate privileges
// or move money-adjacent state without the attacker re-authenticating via
// email magic link within the window.
async function requireFreshSession(req, res, ctx, maxAgeMinutes = 60) {
  const createdAt = ctx?.session?.createdAt;
  if (!createdAt) { json(res, 403, { error: 'session_stale', message: 'Re-authenticate to perform this action.' }); return false; }
  const ageMs = Date.now() - new Date(createdAt).getTime();
  if (ageMs > maxAgeMinutes * 60 * 1000) {
    json(res, 403, { error: 'session_stale', message: `Re-authenticate (sign in again) to perform this action. Session must be fresher than ${maxAgeMinutes} minutes.` });
    return false;
  }
  return true;
}

// Keep profile.role in sync with ownership state. Call after creating or
// deleting a listing_ownership row.
async function syncOwnerRole(userId) {
  const d = await db();
  const prof = await d.collection('profiles').findOne({ userId });
  if (!prof || prof.role === 'admin') return; // never demote an admin
  const owns = await d.collection('listing_ownership').countDocuments({ userId });
  const newRole = owns > 0 ? 'owner' : 'user';
  if (prof.role !== newRole) {
    await d.collection('profiles').updateOne({ userId }, { $set: { role: newRole, updatedAt: new Date() } });
  }
}

module.exports = {
  getSession, getProfile,
  requireUser, requireAdmin, requireOwner, requireOwnership,
  requireFreshSession, syncOwnerRole,
  json, ObjectId,
};
