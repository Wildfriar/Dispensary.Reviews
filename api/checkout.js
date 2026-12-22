// POST /api/checkout — records a checkout intent and returns ok.
// Test mode: no payment is taken for any tier. After this call succeeds,
// the client calls Better Auth's /api/auth/sign-in/magic-link to send the
// real magic-link email that signs the submitter in.
const crypto = require('crypto');
const { db } = require('./_db.js');
const rl = require('./_ratelimit.js');
const { readJson } = require('./_body.js');
const { getAuth } = require('./_auth.js');

function json(res, code, body) {
  res.statusCode = code;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}

const PLANS = { free: 1, select: 1, premium: 1 };

module.exports = async (req, res) => {
  if (req.method !== 'POST') return json(res, 405, { error: 'method not allowed' });
  if (!rl.limit(req, res, { bucket: 'checkout.post', limit: 10, windowMs: 3600 * 1000 })) return;

  let body;
  try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad json' }); }

  const tier = String(body.tier || '').toLowerCase();
  const billing = body.billing === 'y' ? 'y' : 'm';
  const email = String(body.email || '').trim().toLowerCase();
  const firstName = String(body.firstName || '').trim().slice(0, 80);
  const lastName = String(body.lastName || '').trim().slice(0, 80);
  const phone = String(body.phone || '').trim().slice(0, 40);
  const role = String(body.role || '').trim().slice(0, 40);
  const listingSlug = String(body.listingSlug || '').trim();
  const nl = body.newListing && typeof body.newListing === 'object' ? body.newListing : null;

  if (!PLANS[tier]) return json(res, 400, { error: 'bad tier' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json(res, 400, { error: 'bad email' });
  if (!firstName || !lastName) return json(res, 400, { error: 'name required' });
  if (!listingSlug && !nl) return json(res, 400, { error: 'listing required' });

  const d = await db();

  const listingName = String(body.listingName || '').trim().slice(0, 200);
  let listing = null;
  if (listingSlug) {
    listing = await d.collection('listings').findOne({ slug: listingSlug });
  }

  const intent = {
    tier, billing, email, firstName, lastName, phone, role,
    listingSlug: listingSlug || null,
    listingName: listing ? listing.name : (listingName || null),
    listingInMongo: !!listing,
    newListing: (listingSlug || listing) ? null : {
      name: String(nl?.name || '').slice(0, 200),
      address: String(nl?.address || '').slice(0, 200),
      city: String(nl?.city || '').slice(0, 120),
      state: String(nl?.state || '').slice(0, 10),
      zip: String(nl?.zip || '').slice(0, 20),
      license: String(nl?.license || '').slice(0, 120),
    },
    status: 'pending',
    paymentMode: 'test',
    source: 'checkout-form',
    createdAt: new Date(),
  };

  const { insertedId } = await d.collection('checkout_intents').insertOne(intent);

  let userId = null;
  try {
    const auth = await getAuth();
    let existing = await d.collection('user').findOne({ email });
    if (!existing) {
      const randomPass = crypto.randomBytes(24).toString('base64').replace(/[^A-Za-z0-9]/g, '').slice(0, 20) + 'Aa1!';
      try {
        const signed = await auth.api.signUpEmail({
          body: { email, password: randomPass, name: `${firstName} ${lastName}`.trim() },
          returnHeaders: false,
        });
        userId = signed?.user?.id || null;
      } catch (e) {
        if (!/already exists|USER_ALREADY_EXISTS/i.test(String(e?.message || e?.body?.message || ''))) throw e;
      }
      if (!userId) {
        existing = await d.collection('user').findOne({ email });
        userId = existing?.id || existing?._id?.toString() || null;
      }
    } else {
      userId = existing.id || existing._id?.toString() || null;
    }

    if (listingSlug && userId) {
      if (!listing) {
        await d.collection('listings').updateOne(
          { slug: listingSlug },
          { $setOnInsert: {
            slug: listingSlug,
            name: listingName || listingSlug,
            city: '', state: '', address1: '',
            featureTier: tier === 'free' ? 'info' : tier,
            isMedical: false, isRecreational: false,
            source: 'checkout-claim',
            createdAt: new Date(),
          } },
          { upsert: true }
        );
      } else if (tier !== 'free' && listing.featureTier !== tier) {
        await d.collection('listings').updateOne({ slug: listingSlug }, { $set: { featureTier: tier } });
      }
      await d.collection('listing_ownership').updateOne(
        { listingId: listingSlug },
        { $set: { listingId: listingSlug, userId, email, claimedAt: new Date(), tier, billing } },
        { upsert: true }
      );
      // Promote the user to the 'owner' role so /api/owner/listing (which is
      // gated on profile.role) will serve their dashboard. getProfile lazily
      // creates the row on first request, so set-on-insert covers both cases.
      await d.collection('profiles').updateOne(
        { userId },
        {
          $set: { role: 'owner', email, updatedAt: new Date() },
          $setOnInsert: {
            userId,
            name: `${firstName} ${lastName}`.trim(),
            createdAt: new Date(),
          },
        },
        { upsert: true }
      );
    }

    const base = process.env.BETTER_AUTH_URL || 'https://dispensary.reviews';
    const redirectTo = base.replace(/\/+$/, '') + '/auth/set-password/';
    await auth.api.requestPasswordReset({
      body: { email, redirectTo },
      returnHeaders: false,
    });
  } catch (e) {
    console.error('[checkout] email/ownership step failed:', e?.message || e);
    return json(res, 502, { error: 'email send failed', detail: String(e?.message || e).slice(0, 200) });
  }

  return json(res, 200, { ok: true, intentId: String(insertedId) });
};
