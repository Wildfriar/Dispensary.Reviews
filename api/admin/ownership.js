// GET    /api/admin/ownership?listingId=   → who owns this listing
// DELETE /api/admin/ownership { listingId } → revoke ownership + sync role
//
// When admin removes a claim, profile.role is reset to 'user' if the user
// has no other owned listings. Admins are never demoted.
const { requireAdmin, requireFreshSession, json, syncOwnerRole } = require('../_session.js');
const { db } = require('../_db.js');

async function readJson(req) {
  let s = ''; for await (const c of req) s += c;
  return s ? JSON.parse(s) : {};
}

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    const listingId = String(url.searchParams.get('listingId') || '').trim().slice(0, 200);
    if (!listingId) return json(res, 400, { error: 'listingId required' });
    const own = await d.collection('listing_ownership').findOne({ listingId });
    return json(res, 200, { ownership: own });
  }

  if (req.method === 'DELETE') {
    if (!(await requireFreshSession(req, res, ctx, 10))) return;
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const listingId = String(body.listingId || '').trim();
    if (!listingId) return json(res, 400, { error: 'listingId required' });
    const own = await d.collection('listing_ownership').findOne({ listingId });
    if (!own) return json(res, 404, { error: 'no ownership' });
    await d.collection('listing_ownership').deleteOne({ listingId });
    await syncOwnerRole(own.userId);
    await d.collection('audit_log').insertOne({
      actor: ctx.user.id, actorEmail: ctx.profile.email,
      action: 'ownership.revoke',
      target: { listingId, userId: own.userId },
      at: new Date(),
    });
    return json(res, 200, { ok: true });
  }

  res.statusCode = 405; res.end();
};
