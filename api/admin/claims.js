// GET   /api/admin/claims            → list pending claims
// PATCH /api/admin/claims { id, status, reason } → verify/reject
// On verify: creates a listing_ownership row and promotes the user to 'owner'.
const { requireAdmin, json } = require('../_session.js');
const { db } = require('../_db.js');
const { ObjectId } = require('mongodb');

async function readJson(req) {
  let data = ''; for await (const c of req) data += c;
  return data ? JSON.parse(data) : {};
}

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    const status = url.searchParams.get('status') || 'pending';
    const rows = await d.collection('listing_claims')
      .find({ status })
      .sort({ createdAt: 1 })
      .limit(200)
      .toArray();
    return json(res, 200, { claims: rows });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const id = String(body.id || '').trim();
    const status = String(body.status || '').trim();
    const reason = String(body.reason || '').trim().slice(0, 500);
    if (!id) return json(res, 400, { error: 'id required' });
    if (!['verified', 'rejected', 'pending'].includes(status)) return json(res, 400, { error: 'bad status' });

    let _id; try { _id = new ObjectId(id); } catch { return json(res, 400, { error: 'bad id' }); }
    const claim = await d.collection('listing_claims').findOne({ _id });
    if (!claim) return json(res, 404, { error: 'not found' });

    const now = new Date();
    const patch = { status, reason, decidedBy: ctx.user.id, decidedAt: now, updatedAt: now };
    await d.collection('listing_claims').updateOne({ _id }, { $set: patch });

    if (status === 'verified') {
      // Create ownership (unique on listingId; one listing per user by default).
      await d.collection('listing_ownership').updateOne(
        { listingId: claim.listingId },
        { $set: { listingId: claim.listingId, userId: claim.userId, verifiedAt: now } },
        { upsert: true },
      );
      // Promote the user to 'owner' unless already admin.
      await d.collection('profiles').updateOne(
        { userId: claim.userId, role: { $ne: 'admin' } },
        { $set: { role: 'owner', updatedAt: now } },
      );
      // Reject other pending claims on this listing (one owner per listing).
      await d.collection('listing_claims').updateMany(
        { listingId: claim.listingId, status: 'pending', _id: { $ne: _id } },
        { $set: { status: 'rejected', reason: 'superseded by verified claim', decidedBy: ctx.user.id, decidedAt: now } },
      );
    }

    // Audit log
    await d.collection('audit_log').insertOne({
      actor: ctx.user.id, actorEmail: ctx.profile.email,
      action: 'claim.' + status, target: { claimId: id, listingId: claim.listingId, userId: claim.userId },
      at: now,
    });

    return json(res, 200, { ok: true, id, status });
  }

  res.statusCode = 405; res.end();
};
