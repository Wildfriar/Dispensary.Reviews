// Per-state demo tier seed.
//
// For every state that has any listings in the DB:
//   - Pick the top 10 highest-rated listings
//   - 2 → Verified Pro (featureTier: 'premium')
//   - 3 → Select         (featureTier: 'select')
//   - 5 → Free-claimed   (featureTier: 'basic', ownership row only)
//   - Set contact email on those 10 to info@dispensary.reviews
//   - Insert listing_ownership rows for all 10
//
// Everything OUTSIDE those 10 per state is untouched: no tier change, no
// email change, no ownership. Also wipes any lingering tier/ownership/email
// from the earlier 10-listing demo seed before starting, so there are no
// orphans.
//
// Run scripts/inject-tiers-into-data.js afterwards (or full data regen).
require('dotenv').config();
const { MongoClient } = require('mongodb');

const OWNER_EMAIL = 'info@dispensary.reviews';
const OWNER_NAME  = 'Dispensary.Reviews';

const PREMIUM_N = 2;
const SELECT_N  = 3;
const FREE_N    = 5;
const PER_STATE = PREMIUM_N + SELECT_N + FREE_N; // 10

(async () => {
  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const d = c.db(process.env.MONGODB_DB || 'dispensary_reviews');
  console.log('[seed] connected');

  // 1. Owner user + profile
  const now = new Date();
  let user = await d.collection('user').findOne({ email: OWNER_EMAIL });
  if (!user) {
    const r = await d.collection('user').insertOne({
      email: OWNER_EMAIL, name: OWNER_NAME, emailVerified: true, createdAt: now, updatedAt: now,
    });
    user = { _id: r.insertedId };
    console.log('[seed] created user', String(r.insertedId));
  } else {
    console.log('[seed] reusing user', String(user._id));
  }
  const userId = String(user._id);
  await d.collection('profiles').updateOne(
    { userId },
    { $set: { userId, email: OWNER_EMAIL, role: 'owner', updatedAt: now },
      $setOnInsert: { createdAt: now } },
    { upsert: true },
  );

  // 2. Wipe previous demo state: anything this script owns should be un-tiered
  //    and un-owned first, so re-runs don't leave orphans in states that no
  //    longer qualify.
  const prior = await d.collection('listing_ownership').find({ userId, source: { $in: ['seed-demo-tiers', 'seed-tiers-per-state'] } })
    .project({ listingId: 1 }).toArray();
  const priorSlugs = prior.map(p => p.listingId);
  if (priorSlugs.length) {
    await d.collection('listings').updateMany(
      { slug: { $in: priorSlugs } },
      { $set: { featureTier: 'basic', email: '' }, $currentDate: { updatedAt: true } },
    );
    await d.collection('listing_ownership').deleteMany({ userId, listingId: { $in: priorSlugs } });
    console.log(`[seed] cleared ${priorSlugs.length} prior demo listings`);
  }

  // 3. Distinct states (only ones with listings)
  const states = (await d.collection('listings').distinct('state'))
    .filter(s => s && typeof s === 'string' && s.length === 2);
  states.sort();
  console.log(`[seed] ${states.length} states have listings`);

  let totalPremium = 0, totalSelect = 0, totalFree = 0, statesSeeded = 0, statesSkipped = 0;

  // 4. Per state: pick top 10 by rating, break ties with reviewCount, then name
  for (const state of states) {
    const pool = await d.collection('listings').find({
      state,
      // Prefer listings with real signal; skip clearly-empty stubs.
      $or: [ { rating: { $gt: 0 } }, { reviewCount: { $gt: 0 } } ],
    })
      .project({ slug: 1, name: 1, rating: 1, reviewCount: 1 })
      .sort({ rating: -1, reviewCount: -1, name: 1 })
      .limit(PER_STATE)
      .toArray();

    if (pool.length < PER_STATE) {
      // Backfill with any remaining listings in the state so we still get 10
      const have = new Set(pool.map(p => p.slug));
      const extra = await d.collection('listings').find({ state, slug: { $nin: [...have] } })
        .project({ slug: 1, name: 1 })
        .sort({ name: 1 })
        .limit(PER_STATE - pool.length)
        .toArray();
      pool.push(...extra);
    }

    if (pool.length < PER_STATE) {
      console.log(`[seed] ${state}: only ${pool.length} listings — skip`);
      statesSkipped++;
      continue;
    }

    const premium = pool.slice(0, PREMIUM_N).map(p => p.slug);
    const select  = pool.slice(PREMIUM_N, PREMIUM_N + SELECT_N).map(p => p.slug);
    const free    = pool.slice(PREMIUM_N + SELECT_N, PER_STATE).map(p => p.slug);

    const apply = async (slugs, tier) => {
      const set = { email: OWNER_EMAIL, featureTier: tier, updatedAt: now };
      await d.collection('listings').updateMany({ slug: { $in: slugs } }, { $set: set });
    };
    await apply(premium, 'premium');
    await apply(select,  'select');
    await apply(free,    'basic');

    const ops = pool.slice(0, PER_STATE).map(p => ({
      updateOne: {
        filter: { listingId: p.slug, userId },
        update: {
          $set: { listingId: p.slug, userId, updatedAt: now },
          $setOnInsert: { createdAt: now, source: 'seed-tiers-per-state' },
        },
        upsert: true,
      },
    }));
    await d.collection('listing_ownership').bulkWrite(ops);

    totalPremium += premium.length;
    totalSelect  += select.length;
    totalFree    += free.length;
    statesSeeded++;
    console.log(`[seed] ${state}: 2 pro + 3 select + 5 free`);
  }

  console.log('\n[seed] done.');
  console.log(`[seed] seeded ${statesSeeded} states, skipped ${statesSkipped} (too few listings)`);
  console.log(`[seed] totals → Verified Pro: ${totalPremium}, Select: ${totalSelect}, Free-claimed: ${totalFree}`);
  console.log('[seed] now run: node scripts/inject-tiers-into-data.js');

  await c.close();
})().catch(e => { console.error(e); process.exit(1); });
