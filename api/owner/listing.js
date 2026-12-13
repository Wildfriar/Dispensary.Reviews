// GET   /api/owner/listing             → owner's claimed listing + latest pending edit
// PATCH /api/owner/listing { changes } → submit an edit (admin approves)
const { requireOwner, json } = require('../_session.js');
const { db } = require('../_db.js');
const { readJson } = require('../_body.js');

// Owner-editable fields. Identity-sensitive fields (name/address/license) are intentionally excluded —
// those require admin.
const OWNER_EDITABLE = new Set([
  'phone', 'email', 'website', 'description', 'featuredImage',
  'hours', 'deliveryEnabled', 'pickupEnabled', 'orderPartners',
  'acceptsCash', 'acceptsCredit', 'acceptsDebit', 'hasAtm',
  'hasVeteranDiscount', 'isAdaAccessible', 'hasReservations',
]);

module.exports = async (req, res) => {
  const ctx = await requireOwner(req, res); if (!ctx) return;
  const d = await db();

  const own = await d.collection('listing_ownership').findOne({ userId: ctx.user.id });
  if (!own) return json(res, 404, { error: 'no listing claimed' });

  // listingId is the slug — all writers store it that way.
  const listing = await d.collection('listings').findOne({ slug: own.listingId });
  if (!listing) return json(res, 404, { error: 'listing missing' });

  if (req.method === 'GET') {
    const pending = await d.collection('listing_edits').findOne({ listingId: own.listingId, status: 'pending' });
    return json(res, 200, { listing, pendingEdit: pending || null });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const changes = body.changes || {};
    const clean = {};
    for (const [k, v] of Object.entries(changes)) if (OWNER_EDITABLE.has(k)) clean[k] = v;
    if (!Object.keys(clean).length) return json(res, 400, { error: 'no editable fields' });

    // Upsert pending edit (one per listing at a time)
    await d.collection('listing_edits').updateOne(
      { listingId: own.listingId, status: 'pending' },
      {
        $set: { changes: clean, updatedAt: new Date() },
        $setOnInsert: { listingId: own.listingId, userId: ctx.user.id, createdAt: new Date(), status: 'pending' },
      },
      { upsert: true },
    );
    return json(res, 200, { ok: true });
  }

  res.statusCode = 405; res.end();
};
