// scripts/e2e-qa.js
// Walks the full self-serve flow end-to-end against production:
//   1. Create a fresh test user (email signup) + session cookie
//   2. Create a fresh admin user (signup) + promote to admin via Mongo
//   3. Pick a target listing (first one not yet claimed in CA)
//   4. User submits a claim
//   5. Admin approves the claim -> user becomes owner
//   6. Owner submits an edit (new description)
//   7. Admin approves the edit
//   8. Public SSR page /dispensary/<slug>/ shows the new description
//   9. Clean up: unclaim the listing, delete the test users from Mongo
//
// Usage: node -r dotenv/config scripts/e2e-qa.js [--base URL] [--keep]
//
require('dotenv').config();
const { MongoClient, ObjectId } = require('mongodb');

const args = process.argv.slice(2);
const BASE = (args.indexOf('--base') > -1 ? args[args.indexOf('--base')+1] : 'https://dispensary.reviews').replace(/\/$/, '');
const KEEP = args.includes('--keep');

const now = Date.now();
const USER_EMAIL  = `e2e-user-${now}@test.dev`;
const ADMIN_EMAIL = `e2e-admin-${now}@test.dev`;
const PASS = 'TestPass12345!';
const NEW_DESCRIPTION = `[E2E ${now}] This description was set by the automated QA run at ${new Date(now).toISOString()}.`;

const steps = [];
const pass = (msg) => { console.log('   ✓', msg); steps.push({ ok: true, msg }); };
const fail = (msg, extra) => { console.log('   ✗', msg, extra||''); steps.push({ ok: false, msg, extra: String(extra||'') }); };
const section = (n) => console.log('\n' + n);

async function request(path, { method='GET', cookie, body } = {}) {
  const headers = { 'content-type': 'application/json', 'origin': BASE };
  if (cookie) headers.cookie = cookie;
  const r = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const setCookies = typeof r.headers.getSetCookie === 'function' ? r.headers.getSetCookie() : [];
  const text = await r.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  return { status: r.status, text, json, setCookies, headers: r.headers };
}

function sessionCookie(setCookies) {
  for (const c of setCookies) {
    if (/better-auth\.session_token=/.test(c)) return c.split(';')[0];
  }
  return null;
}

async function signUp(email) {
  const r = await request('/api/auth/sign-up/email', { method: 'POST', body: { email, password: PASS, name: email.split('@')[0] } });
  if (r.status !== 200) throw new Error(`sign-up ${email}: ${r.status} ${r.text.slice(0,120)}`);
  const cookie = sessionCookie(r.setCookies);
  if (!cookie) throw new Error(`sign-up ${email}: no session cookie in response`);
  return { cookie, userId: r.json?.user?.id };
}

async function main() {
  console.log(`\nE2E QA against ${BASE}`);
  console.log(`user:  ${USER_EMAIL}`);
  console.log(`admin: ${ADMIN_EMAIL}\n`);

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'dispensary_reviews');

  let userCookie, userId, adminCookie, adminId, listing, claimId, originalDesc;
  let flowOk = true;

  try {
    section('1. Signup regular user');
    ({ cookie: userCookie, userId } = await signUp(USER_EMAIL));
    pass(`signed up user, userId=${userId}, got session cookie`);
    const p = await request('/api/profile', { cookie: userCookie });
    if (p.status === 200 && p.json?.profile?.email === USER_EMAIL) pass(`/api/profile returns profile for the user`);
    else fail(`/api/profile`, `${p.status} ${p.text.slice(0,100)}`);

    section('2. Signup admin user and promote');
    ({ cookie: adminCookie, userId: adminId } = await signUp(ADMIN_EMAIL));
    pass(`signed up admin, userId=${adminId}`);
    await db.collection('profiles').updateOne(
      { userId: adminId },
      { $set: { role: 'admin', updatedAt: new Date() } },
      { upsert: true },
    );
    pass('promoted admin via direct DB write');
    const adminStats = await request('/api/admin/stats', { cookie: adminCookie });
    if (adminStats.status === 200) pass(`admin can read /api/admin/stats (listings=${adminStats.json?.listings||'?'})`);
    else fail('/api/admin/stats', `${adminStats.status} ${adminStats.text.slice(0,100)}`);

    section('3. Pick a test listing');
    const taken = new Set(
      (await db.collection('listing_ownership').find({}).project({ listingId: 1 }).toArray()).map(o => String(o.listingId))
    );
    const pending = new Set(
      (await db.collection('listing_claims').find({ status: 'pending' }).project({ listingId: 1 }).toArray()).map(o => String(o.listingId))
    );
    const cand = await db.collection('listings').find({ state: 'CA' }).limit(50).toArray();
    listing = cand.find(l => !taken.has(String(l._id)) && !pending.has(String(l._id)));
    if (!listing) throw new Error('no unclaimed CA listing available');
    originalDesc = listing.description || '';
    pass(`target listing: ${listing.name} (${listing.slug}), _id=${listing._id}`);

    section('4. User submits a claim');
    const claimRes = await request('/api/claims', { method: 'POST', cookie: userCookie, body: { listingId: String(listing._id), evidenceUrl: 'https://example.com/proof' } });
    if (claimRes.status === 200 || claimRes.status === 201) pass(`claim submitted: ${JSON.stringify(claimRes.json).slice(0,120)}`);
    else fail('claim submit', `${claimRes.status} ${claimRes.text.slice(0,150)}`);
    claimId = claimRes.json?.id ? new ObjectId(String(claimRes.json.id)) : null;
    const claim = await db.collection('listing_claims').findOne({ listingId: String(listing._id), userId, status: 'pending' });
    if (claim) { claimId = claim._id; pass(`claim is in DB as pending`); }
    else fail('claim not found in DB');

    section('5. Admin approves the claim');
    if (claimId) {
      const approveRes = await request('/api/admin/claims', { method: 'PATCH', cookie: adminCookie, body: { id: String(claimId), status: 'verified' } });
      if (approveRes.status === 200) pass('admin approved claim');
      else fail('admin approve claim', `${approveRes.status} ${approveRes.text.slice(0,150)}`);
      const own = await db.collection('listing_ownership').findOne({ listingId: String(listing._id), userId });
      if (own) pass(`listing_ownership row exists for user+listing`);
      else fail('listing_ownership row missing after approval');
      const profile = await db.collection('profiles').findOne({ userId });
      if (profile?.role === 'owner') pass(`profile.role was promoted to owner`);
      else fail('profile.role not owner', `is '${profile?.role}'`);
    }

    section('6. Owner fetches and edits their listing');
    const ownerGet = await request('/api/owner/listing', { cookie: userCookie });
    if (ownerGet.status === 200 && ownerGet.json?.listing?.slug === listing.slug) pass('owner can GET /api/owner/listing');
    else fail('owner GET /api/owner/listing', `${ownerGet.status} ${ownerGet.text.slice(0,150)}`);

    const editRes = await request('/api/owner/listing', { method: 'PATCH', cookie: userCookie, body: { changes: { description: NEW_DESCRIPTION } } });
    if (editRes.status === 200) pass('owner submitted description edit');
    else fail('owner submit edit', `${editRes.status} ${editRes.text.slice(0,150)}`);

    section('7. Admin approves the edit');
    const pendingEdit = await db.collection('listing_edits').findOne({ listingId: String(listing._id), status: 'pending' });
    if (!pendingEdit) { fail('pending edit not in DB'); throw new Error('no pending edit'); }
    const approveEdit = await request('/api/admin/edits', { method: 'PATCH', cookie: adminCookie, body: { id: String(pendingEdit._id), status: 'approved' } });
    if (approveEdit.status === 200) pass('admin approved edit');
    else fail('admin approve edit', `${approveEdit.status} ${approveEdit.text.slice(0,150)}`);

    section('8. Public SSR page shows the new description');
    // small pause so Vercel edge cache is fresh for a new URL (first hit bypasses cache)
    const ssr = await request(`/dispensary/${listing.slug}/`);
    if (ssr.status === 200) pass(`/dispensary/${listing.slug}/ returned 200`);
    else fail('SSR page status', `${ssr.status}`);
    if (ssr.text.includes(NEW_DESCRIPTION)) pass('SSR HTML contains the new description');
    else fail('SSR HTML does NOT contain the new description', `looking for: ${NEW_DESCRIPTION.slice(0,60)}…`);
  } catch (e) {
    flowOk = false;
    console.log('\n!! flow halted:', e.message);
  }

  if (!KEEP) {
    section('9. Cleanup');
    try {
      await db.collection('listing_ownership').deleteMany({ listingId: String(listing?._id) });
      await db.collection('listing_claims').deleteMany({ listingId: String(listing?._id) });
      await db.collection('listing_edits').deleteMany({ listingId: String(listing?._id) });
      await db.collection('profiles').deleteMany({ userId: { $in: [userId, adminId].filter(Boolean) } });
      await db.collection('user').deleteMany({ id: { $in: [userId, adminId].filter(Boolean) } });
      await db.collection('user').deleteMany({ email: { $in: [USER_EMAIL, ADMIN_EMAIL] } });
      await db.collection('session').deleteMany({ userId: { $in: [userId, adminId].filter(Boolean) } });
      await db.collection('account').deleteMany({ userId: { $in: [userId, adminId].filter(Boolean) } });
      if (listing && originalDesc !== undefined) {
        if (originalDesc) await db.collection('listings').updateOne({ _id: listing._id }, { $set: { description: originalDesc } });
        else await db.collection('listings').updateOne({ _id: listing._id }, { $unset: { description: '' } });
      }
      pass('cleaned up test data');
    } catch (e) { fail('cleanup failed', e.message); }
  } else {
    console.log('\n--keep: leaving test data in place');
  }

  await client.close();

  console.log('\n----- E2E RESULT -----');
  const okN = steps.filter(s => s.ok).length;
  const failN = steps.filter(s => !s.ok).length;
  console.log(`${okN} passed, ${failN} failed`);
  if (failN) {
    for (const s of steps.filter(x => !x.ok)) console.log('  FAIL:', s.msg, s.extra ? '→ ' + s.extra : '');
  }
  process.exit(failN ? 1 : 0);
}

main().catch(e => { console.error(e); process.exit(2); });
