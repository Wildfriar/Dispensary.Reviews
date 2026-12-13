// Demo-tier setup:
// - Promote 2 listings to Verified Pro (featureTier: 'premium')
// - Promote 3 listings to Select (featureTier: 'select')
// - Mark 5 listings as Free — claimed (no tier change, but add ownership row)
// - Set contact email on all 10 to info@dispensary.reviews
// - Create / reuse the "info@dispensary.reviews" user and attach owner role
// - Insert listing_ownership rows for every claimed listing (all 10)
//
// This updates Mongo only. Run scripts/inject-tiers-into-data.js afterwards
// (or regenerate site/data.js) to push the colored ticks to the public site.
require('dotenv').config();
const { MongoClient, ObjectId } = require('mongodb');

const OWNER_EMAIL = 'info@dispensary.reviews';
const OWNER_NAME  = 'Dispensary.Reviews';

const PREMIUM = ['the-farm', 'swed-a-snoop-dogg-dispensary-lax'];
const SELECT  = ['denver-kush-club', 'jars-cannabis-detroit-east', 'the-green-door-seattle'];
const FREE    = ['portland-pot-shop', 'marina-greens', 'wallflower-cannabis-house', 'higher-grade-downtown', 'elevated-sf'];
const ALL     = [...PREMIUM, ...SELECT, ...FREE];

(async () => {
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const d = c.db(process.env.MONGODB_DB || 'dispensary_reviews');
  console.log('[seed] connected');

  // 1. Verify all slugs exist
  const found = await d.collection('listings').find({ slug: { $in: ALL } })
    .project({ slug: 1, name: 1 }).toArray();
  const foundSlugs = new Set(found.map(f => f.slug));
  const missing = ALL.filter(s => !foundSlugs.has(s));
  if (missing.length) {
    console.error('[seed] missing listings — abort:', missing);
    await c.close(); process.exit(1);
  }
  console.log('[seed] all 10 listings resolved');

  // 2. Create or reuse the info@ owner user (Better Auth 'user' collection)
  const now = new Date();
  let user = await d.collection('user').findOne({ email: OWNER_EMAIL });
  if (!user) {
    const r = await d.collection('user').insertOne({
      email: OWNER_EMAIL,
      name:  OWNER_NAME,
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    user = { _id: r.insertedId, email: OWNER_EMAIL, name: OWNER_NAME };
    console.log('[seed] created user', String(r.insertedId));
  } else {
    console.log('[seed] reusing user', String(user._id));
  }
  const userId = String(user._id);

  // 3. Make sure the profile row exists and is role=owner
  await d.collection('profiles').updateOne(
    { userId },
    { $set: { userId, email: OWNER_EMAIL, role: 'owner', updatedAt: now },
      $setOnInsert: { createdAt: now } },
    { upsert: true },
  );
  console.log('[seed] profile role=owner');

  // 4. Set tier + email on each listing
  const updates = [
    ...PREMIUM.map(slug => ({ slug, tier: 'premium' })),
    ...SELECT .map(slug => ({ slug, tier: 'select'  })),
    ...FREE   .map(slug => ({ slug, tier: null      })),
  ];
  for (const u of updates) {
    const set = { email: OWNER_EMAIL, updatedAt: now };
    if (u.tier) set.featureTier = u.tier;
    else set.featureTier = 'basic'; // keep it free; wipe any prior tier
    await d.collection('listings').updateOne({ slug: u.slug }, { $set: set });
    console.log(`[seed] ${u.slug.padEnd(42)} → ${u.tier || 'free'}`);
  }

  // 5. Ownership rows for all 10 (so they all show as claimed in admin)
  for (const slug of ALL) {
    await d.collection('listing_ownership').updateOne(
      { listingId: slug, userId },
      { $set: { listingId: slug, userId, updatedAt: now },
        $setOnInsert: { createdAt: now, source: 'seed-demo-tiers' } },
      { upsert: true },
    );
  }
  console.log('[seed] inserted/updated', ALL.length, 'ownership rows');

  await c.close();
  console.log('[seed] done. Run scripts/inject-tiers-into-data.js next.');
})().catch(e => { console.error(e); process.exit(1); });
