// Persist the display tiers in site/data.js into MongoDB so a future
// inject-tiers-into-data.js / full regen keeps the 3-premium + 5-select
// (distinct-brand) scheme. Mongo is driven FROM data.js, so the two can
// never disagree. Clears prior seed tiers/ownership/email first, then sets
// premium/select + owner email + ownership on exactly the data.js picks.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { MongoClient } = require('mongodb');

const OWNER_EMAIL = 'info@dispensary.reviews';
const OWNER_NAME = 'Dispensary.Reviews';
const SOURCE = 'sync-tiers-to-mongo';
const PRIOR_SOURCES = ['seed-demo-tiers', 'seed-tiers-per-state', SOURCE];

(async () => {
  // 1. Read tiers from data.js (source of truth for display)
  const ctx = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'site', 'data.js'), 'utf8'), ctx);
  const listings = ctx.window.__DATA.listings;
  const premium = listings.filter(l => l.tier === 'premium').map(l => l.id);
  const select = listings.filter(l => l.tier === 'select').map(l => l.id);
  console.log(`[sync] data.js: premium=${premium.length} select=${select.length}`);

  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const d = c.db(process.env.MONGODB_DB || 'dispensary_reviews');
  const now = new Date();
  console.log('[sync] connected');

  // 2. Owner user + profile
  let user = await d.collection('user').findOne({ email: OWNER_EMAIL });
  if (!user) {
    const r = await d.collection('user').insertOne({ email: OWNER_EMAIL, name: OWNER_NAME, emailVerified: true, createdAt: now, updatedAt: now });
    user = { _id: r.insertedId };
    console.log('[sync] created owner user', String(r.insertedId));
  }
  const userId = String(user._id);
  await d.collection('profiles').updateOne(
    { userId },
    { $set: { userId, email: OWNER_EMAIL, role: 'owner', updatedAt: now }, $setOnInsert: { createdAt: now } },
    { upsert: true },
  );

  // 3. Wipe prior seeded state so nothing is left tiered/owned outside the new picks
  const prior = await d.collection('listing_ownership')
    .find({ userId, source: { $in: PRIOR_SOURCES } }).project({ listingId: 1 }).toArray();
  const priorSlugs = prior.map(p => p.listingId);
  if (priorSlugs.length) {
    await d.collection('listings').updateMany(
      { slug: { $in: priorSlugs } },
      { $unset: { featureTier: '' }, $set: { email: '', updatedAt: now } },
    );
    await d.collection('listing_ownership').deleteMany({ userId, listingId: { $in: priorSlugs } });
    console.log(`[sync] cleared ${priorSlugs.length} prior seeded listings`);
  }

  // 4. Apply new tiers + owner email
  const apply = async (slugs, tier) => {
    for (let i = 0; i < slugs.length; i += 500) {
      await d.collection('listings').updateMany(
        { slug: { $in: slugs.slice(i, i + 500) } },
        { $set: { featureTier: tier, email: OWNER_EMAIL, updatedAt: now } },
      );
    }
  };
  await apply(premium, 'premium');
  await apply(select, 'select');

  // 5. Ownership rows for premium + select
  const owned = [...premium, ...select];
  for (let i = 0; i < owned.length; i += 500) {
    const ops = owned.slice(i, i + 500).map(slug => ({
      updateOne: {
        filter: { listingId: slug, userId },
        update: { $set: { listingId: slug, userId, updatedAt: now }, $setOnInsert: { createdAt: now, source: SOURCE } },
        upsert: true,
      },
    }));
    await d.collection('listing_ownership').bulkWrite(ops);
  }

  // 6. Verify
  const pCount = await d.collection('listings').countDocuments({ featureTier: 'premium' });
  const sCount = await d.collection('listings').countDocuments({ featureTier: 'select' });
  console.log(`[sync] mongo now: premium=${pCount} select=${sCount} (expected ${premium.length}/${select.length})`);
  console.log('[sync] done. run: node scripts/inject-tiers-into-data.js to re-verify data.js');
  await c.close();
})().catch(e => { console.error(e); process.exit(1); });
