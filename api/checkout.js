// POST /api/checkout — records a request to claim or upgrade a listing.
// It never grants anything: no payment is taken here and nothing proves the
// sender runs the store. The request goes to the admin Claims tab as a pending
// claim; ownership and the paid tier start when an admin approves it
// (lib/admin/claims.js). The sender gets an email to set a password.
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

// Tells the team a request is waiting. A failed notice never fails the request.
async function notifyAdmin(r) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  try {
    await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
      body: JSON.stringify({
        from: process.env.MAGIC_LINK_FROM || 'Dispensary.Reviews <onboarding@resend.dev>',
        to: [process.env.ADMIN_NOTIFY_EMAIL || 'hello@dispensary.reviews'],
        subject: `Listing request: ${r.tier}`,
        text: `Plan: ${r.tier}\nListing: ${r.listing}\nName: ${r.name}\nEmail: ${r.email}\nPhone: ${r.phone || '-'}\nRole: ${r.role || '-'}\n\nReview it: https://dispensary.reviews/admin/#/claims`,
      }),
      signal: AbortSignal.timeout(5000),
    });
  } catch (e) { console.error('[checkout] admin notice failed:', e?.message || e); }
}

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

    if (userId) {
      const owner = listingSlug ? await d.collection('listing_ownership').findOne({ listingId: listingSlug }) : null;
      const key = { userId, email, status: 'pending', listingId: listingSlug || null };
      if (!listingSlug) key['newListing.name'] = intent.newListing.name;
      await d.collection('listing_claims').updateOne(key, {
        $set: {
          tier, billing, listingName: intent.listingName, newListing: intent.newListing,
          name: `${firstName} ${lastName}`.trim(), phone, role,
          evidenceUrl: email, source: 'checkout', intentId: String(insertedId),
          ownedByOther: !!(owner && owner.userId && owner.userId !== userId),
          updatedAt: new Date(),
        },
        $setOnInsert: { createdAt: new Date() },
      }, { upsert: true });
      await notifyAdmin({ tier, email, name: `${firstName} ${lastName}`, phone, role,
        listing: intent.listingName || (intent.newListing && `${intent.newListing.name}, ${intent.newListing.city}, ${intent.newListing.state} (new)`) || listingSlug });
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
