// GET   /api/owner/listing             → owner's claimed listing, latest pending edit, tier capabilities
// PATCH /api/owner/listing { changes } → submit an edit (admin approves)
const { requireUser, json } = require('../_session.js');
const { db } = require('../_db.js');
const { readJson } = require('../_body.js');

// Tier matrix — what each paid tier unlocks on top of the one below it.
// Everything a tier owns is also editable by the tiers above it.
// Fields NOT in any set here are admin-only and never editable by owners
// (identity-sensitive: name/address/geo/slug, regulatory flags, tier itself,
// ratings, suspension).
const TIER_FIELDS = {
  free: new Set([
    'phone', 'email', 'website',
    'hw', 'hrs',
    'deliveryEnabled', 'pickupEnabled', 'hasReservations',
    'isAdaAccessible', 'hasVeteranDiscount', 'hasAtm',
    'acceptsCash', 'acceptsCredit', 'acceptsDebit',
  ]),
  select: new Set([
    'description', 'mainTag',
    'featuredImage', 'logo',
    'paymentMethods', 'productCategories', 'amenities',
    'menu',
  ]),
  premium: new Set([
    'logoDark',
    'pics',
    'youtubeUrl', 'videoEmbed', 'googleMapsUrl',
    'dutchie', 'jane',
    'organizationName',
  ]),
};

const TIER_ORDER = ['free', 'select', 'premium'];

function normalizeTier(t) {
  const s = String(t || '').toLowerCase();
  if (s === 'premium' || s === 'verified-pro' || s === 'verified_pro' || s === 'pro') return 'premium';
  if (s === 'select') return 'select';
  return 'free';
}

// Set of fields this tier (and all tiers below it) is allowed to edit.
function editableForTier(tier) {
  const t = normalizeTier(tier);
  const out = new Set();
  for (const name of TIER_ORDER) {
    for (const f of TIER_FIELDS[name]) out.add(f);
    if (name === t) break;
  }
  return out;
}

module.exports = async (req, res) => {
  // Accept any signed-in user; the real authz is the listing_ownership row.
  // If they own a listing but their profile role hasn't been promoted yet
  // (claim happened before the role fix), self-heal the role here.
  const ctx = await requireUser(req, res); if (!ctx) return;
  const d = await db();

  const own = await d.collection('listing_ownership').findOne({ userId: ctx.user.id });
  if (!own) {
    const waiting = await d.collection('listing_claims').findOne({ userId: ctx.user.id, status: 'pending' }, { projection: { listingName: 1, listingId: 1 } });
    return json(res, 404, { error: 'no listing claimed', pendingClaim: waiting ? (waiting.listingName || waiting.listingId || 'your new listing') : null });
  }

  if (ctx.profile.role !== 'owner') {
    await d.collection('profiles').updateOne(
      { userId: ctx.user.id },
      { $set: { role: 'owner', updatedAt: new Date() } }
    );
  }

  // listingId is the slug — all writers store it that way.
  const listing = await d.collection('listings').findOne({ slug: own.listingId });
  if (!listing) return json(res, 404, { error: 'listing missing' });

  const tier = normalizeTier(listing.featureTier);
  const editable = editableForTier(tier);

  if (req.method === 'GET') {
    const pending = await d.collection('listing_edits').findOne({ listingId: own.listingId, status: 'pending' });
    return json(res, 200, {
      listing,
      pendingEdit: pending || null,
      ownership: { tier, billing: own.billing || 'm', claimedAt: own.claimedAt || null },
      capabilities: {
        tier,
        editable: [...editable],
        // Fields the dashboard should show as "upgrade to unlock". Useful to
        // render consistent lock hints without duplicating the matrix client-side.
        lockedForTier: TIER_ORDER
          .filter(t => TIER_ORDER.indexOf(t) > TIER_ORDER.indexOf(tier))
          .flatMap(t => [...TIER_FIELDS[t]]),
      },
    });
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }
    const changes = body.changes || {};
    const clean = {};
    const rejected = [];
    for (const [k, v] of Object.entries(changes)) {
      if (editable.has(k)) clean[k] = v;
      else rejected.push(k);
    }
    if (!Object.keys(clean).length) {
      return json(res, 400, {
        error: 'no editable fields',
        rejected,
        hint: rejected.length ? `These fields are not available on the "${tier}" tier.` : undefined,
      });
    }

    // Upsert pending edit (one per listing at a time)
    await d.collection('listing_edits').updateOne(
      { listingId: own.listingId, status: 'pending' },
      {
        $set: { changes: clean, updatedAt: new Date() },
        $setOnInsert: { listingId: own.listingId, userId: ctx.user.id, createdAt: new Date(), status: 'pending' },
      },
      { upsert: true },
    );
    return json(res, 200, { ok: true, saved: Object.keys(clean), rejected });
  }

  res.statusCode = 405; res.end();
};
