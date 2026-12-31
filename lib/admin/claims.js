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

async function emailApproved(claim, paidTier) {
  const key = process.env.RESEND_API_KEY;
  if (!key || !claim.email) return;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        from: process.env.MAGIC_LINK_FROM || 'Dispensary.Reviews <onboarding@resend.dev>',
        to: [claim.email], reply_to: 'hello@dispensary.reviews',
        subject: 'Your listing claim is approved',
        text: `Your claim for ${claim.listingName || claim.listingId} is approved${paidTier ? `, and your ${paidTier === 'premium' ? 'Premium' : 'Select'} plan is on` : ''}.\n\nManage your listing: https://dispensary.reviews/dashboard/\n\nQuestions? Reply to this email.`,
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (e) { console.error('[claims] approval email failed:', e?.message || e); }
}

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

    // Paid plan: switched on only when the admin says the payment arrived.
    const paidTier = ['select', 'premium'].includes(claim.tier) && body.paid === true ? claim.tier : null;
    if (status === 'verified') {
      if (!claim.listingId) return json(res, 400, { error: 'This store is not in the directory yet. Add the listing first, then ask the owner to claim it.' });
      const listing = await d.collection('listings').findOne({ slug: claim.listingId }, { projection: { _id: 1 } });
      if (!listing) {
        // Hemp, smoke and vape shops live in their own collection; an owned one moves to listings.
        const h = await d.collection('hemp_cbd_listings').findOne({ slug: claim.listingId });
        if (!h) return json(res, 404, { error: 'listing not found' });
        await d.collection('listings').updateOne({ slug: claim.listingId }, { $setOnInsert: {
          slug: h.slug, name: h.name, address1: h.address1 || '', city: h.city || '', state: h.state || '', zip: h.zip || '',
          phone: h.phone || '', website: h.website || '', lat: h.lat, lon: h.lon,
          retailType: 'hemp_cbd', mainTag: 'Hemp & CBD', isMedical: false, isRecreational: false,
          featureTier: 'info', source: 'checkout-claim', createdAt: new Date(),
        } }, { upsert: true });
      }
      if (paidTier) await d.collection('listings').updateOne({ slug: claim.listingId }, { $set: { featureTier: paidTier } });
    }

    const now = new Date();
    const patch = { status, reason, decidedBy: ctx.user.id, decidedAt: now, updatedAt: now };
    await d.collection('listing_claims').updateOne({ _id }, { $set: patch });

    if (status === 'verified') {
      // Create ownership (unique on listingId; one listing per user by default).
      await d.collection('listing_ownership').updateOne(
        { listingId: claim.listingId },
        { $set: { listingId: claim.listingId, userId: claim.userId, email: claim.email || null, verifiedAt: now, ...(paidTier ? { tier: paidTier, billing: claim.billing || 'm' } : {}) } },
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

    if (status === 'verified' && claim.status !== 'verified') await emailApproved(claim, paidTier);

    // Audit log
    await d.collection('audit_log').insertOne({
      actor: ctx.user.id, actorEmail: ctx.profile.email,
      action: 'claim.' + status, target: { claimId: id, listingId: claim.listingId, userId: claim.userId, tier: paidTier },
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
