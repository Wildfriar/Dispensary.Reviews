// POST /api/leads (rewritten to api/listings.js?op=leads; underscore file = not its own function)  { listingId, name, email, phone?, message, website? (honeypot) }
// Saves a "Contact Now" message for a Premium or Select listing into the `leads`
// collection (status 'new'), for the listing owner / admin to follow up.
// Public endpoint: guarded by an origin check, a per-IP rate limit, a
// honeypot field and strict length/format validation. No IP is stored.
const { json } = require('./_session.js');
const { db } = require('./_db.js');
const rl = require('./_ratelimit.js');
const { readJson } = require('./_body.js');

const EMAIL = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[^\s@<>"']{2,24}$/;

function originOk(req) {
  const o = req.headers.origin || req.headers.referer;
  if (!o) return false;
  let host;
  try { host = new URL(o).host.toLowerCase(); } catch { return false; }
  const base = process.env.BETTER_AUTH_URL;
  if (base) { try { if (new URL(base).host.toLowerCase() === host) return true; } catch { /* ignore */ } }
  return host === 'dispensary.reviews' || host.endsWith('.dispensary.reviews')
    || /^localhost(:\d+)?$/.test(host) || /^127\.0\.0\.1(:\d+)?$/.test(host);
}

const clean = (v, max) => String(v == null ? '' : v).replace(/[\u0000-\u0008\u000B-\u001F\u007F]/g, '').trim().slice(0, max);

module.exports = async (req, res) => {
  if (req.method !== 'POST') { res.statusCode = 405; res.setHeader('Allow', 'POST'); return res.end(); }
  if (!originOk(req)) return json(res, 403, { error: 'forbidden' });
  if (!rl.limit(req, res, { bucket: 'leads.post', limit: 5, windowMs: 3600 * 1000 })) return;

  let body;
  try { body = await readJson(req); } catch { return json(res, 400, { error: 'bad request' }); }

  // Honeypot: real users never fill this hidden field. Pretend success.
  if (clean(body.website, 200)) return json(res, 201, { ok: true });

  const listingId = clean(body.listingId, 160);
  const name = clean(body.name, 100);
  const email = clean(body.email, 254).toLowerCase();
  const phone = clean(body.phone, 30).replace(/[^\d+()\-.\s]/g, '');
  const message = clean(body.message, 2000);
  // "correction" = listing-correction request (any listing, reviewed by the directory team);
  // otherwise a contact message to a Premium/Select dispensary.
  const correction = body.kind === 'correction';

  if (!listingId) return json(res, 400, { error: 'Missing listing.' });
  if (name.length < 2) return json(res, 400, { error: 'Please enter your name.' });
  if (!EMAIL.test(email)) return json(res, 400, { error: 'Please enter a valid email address.' });
  if (message.length < 10) return json(res, 400, { error: 'Please write a short message (at least 10 characters).' });
  if (/https?:\/\/\S+.*https?:\/\/\S+.*https?:\/\//i.test(message)) return json(res, 400, { error: 'Please remove the links from your message.' });

  const d = await db();
  const listing = await d.collection('listings').findOne({ slug: listingId }, { projection: { featureTier: 1, name: 1 } });
  if (!listing || (!correction && !['premium', 'select'].includes(listing.featureTier))) return json(res, 404, { error: 'This dispensary does not accept messages here.' });

  await d.collection('leads').insertOne({
    listingId, listingName: listing.name || null,
    name, email, phone: phone || null, message,
    status: 'new', source: correction ? 'correction' : 'contact-now',
    createdAt: new Date(),
  });
  return json(res, 201, { ok: true });
};
