// GET    /api/admin/claims                                        → list pending claims
// GET    /api/admin/claims?ownership=<listingId>                   → look up who owns a listing
// PATCH  /api/admin/claims { id, status, reason }                  → verify/reject a claim
// DELETE /api/admin/claims { listingId }                           → revoke ownership
//
// Ownership + claims live in one route because they share a domain and the
// Hobby plan caps us at 12 Serverless Functions per deployment.
const { requireAdmin, requireFreshSession, json, syncOwnerRole } = require('../../api/_session.js');
const { db } = require('../../api/_db.js');
const { ObjectId } = require('mongodb');
const { readJson } = require('../../api/_body.js');

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  const d = await db();

  if (req.method === 'GET') {
    const url = new URL(req.url, 'http://x');
    const ownershipSlug = url.searchParams.get('ownership');
    if (ownershipSlug) {
      const own = await d.collection('listing_ownership').findOne({ listingId: String(ownershipSlug).slice(0, 200) });
      return json(res, 200, { ownership: own });
    }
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
      // Promote the user to 'owner' unless already admin. syncOwnerRole
      // also handles future revokes (via DELETE /api/admin/ownership).
      await syncOwnerRole(claim.userId);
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

  if (req.method === 'DELETE') {
    if (!(await requireFreshSession(req, res, ctx, 60))) return;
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
