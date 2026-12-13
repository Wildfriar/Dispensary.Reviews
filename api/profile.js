// GET  /api/profile  → current user's profile + owned listing (if any)
// PATCH /api/profile → update phone, name
const { requireUser, json } = require('./_session.js');
const { db } = require('./_db.js');

async function readJson(req) {
  let data = ''; for await (const c of req) data += c;
  return data ? JSON.parse(data) : {};
}

module.exports = async (req, res) => {
  const ctx = await requireUser(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    const owned = await d.collection('listing_ownership').findOne({ userId: ctx.user.id });
    const pendingClaim = await d.collection('listing_claims').findOne({ userId: ctx.user.id, status: 'pending' });
    return json(res, 200, {
      profile: {
        userId: ctx.profile.userId,
        email: ctx.profile.email,
        name: ctx.profile.name,
        phone: ctx.profile.phone || '',
        role: ctx.profile.role,
      },
      ownedListingId: owned?.listingId || null,
      pendingClaimListingId: pendingClaim?.listingId || null,
    });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const patch = { updatedAt: new Date() };
    if (typeof body.name === 'string')  patch.name  = body.name.trim().slice(0, 120);
    if (typeof body.phone === 'string') patch.phone = body.phone.trim().slice(0, 40);
    await d.collection('profiles').updateOne({ userId: ctx.user.id }, { $set: patch });
    return json(res, 200, { ok: true });
  }

  res.statusCode = 405; res.end();
};
