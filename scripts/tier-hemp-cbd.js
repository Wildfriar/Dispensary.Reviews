#!/usr/bin/env node
// Assigns featureTier: 'premium' (top 3 per state) and 'select' (next 5 per
// state) to shops in hemp_cbd_listings. All other shops stay untiered.
// Dry-run by default; pass --go to write.
//
// Scoring:
//   score = (rating * log10(reviewCount + 1))        // real reviews, main signal
//         + (hasFeaturedImage ? 2 : 0)               // scraped OG image = real web presence
//         + (hasWebsite ? 1 : 0)                     // has a site at all
//         + (hasPhone ? 0.3 : 0)                     // reachable
//   ties → smallest externalId wins (deterministic)
//
// For states with fewer than 8 tier-eligible shops, fills what's available.

require('dotenv').config();
const { MongoClient } = require('mongodb');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i >= 0) {
    const next = process.argv[i + 1];
    return next && !next.startsWith('--') ? next : true;
  }
  return def;
}

const GO = !!arg('go', false);
const PREMIUM_N = parseInt(arg('premium', 3)) || 3;
const SELECT_N = parseInt(arg('select', 5)) || 5;
const PREVIEW_STATE = arg('preview-state', 'CA');

function score(d) {
  const rating = Number(d.rating) || 0;
  const reviews = Number(d.reviewCount) || 0;
  let s = rating * Math.log10(reviews + 1);
  if (d.featuredImage) s += 2;
  if (d.website) s += 1;
  if (d.phone) s += 0.3;
  return s;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'dispensary_reviews';
  if (!uri) throw new Error('MONGODB_URI missing');

  const client = new MongoClient(uri);
  await client.connect();
  const coll = client.db(dbName).collection('hemp_cbd_listings');

  // Query per state to avoid long-running cursor drops on Atlas.
  const stateList = await coll.distinct('state');
  const states = stateList.filter(s => s).map(s => s.toUpperCase()).sort();
  console.log(`[tier] ${states.length} states, reading per state…`);

  const byState = {};
  const projection = { externalId: 1, name: 1, city: 1, state: 1, rating: 1, reviewCount: 1, website: 1, phone: 1, featuredImage: 1 };
  for (const st of states) {
    const docs = await coll.find(
      { state: { $in: [st, st.toLowerCase()] } },
      { projection },
    ).toArray();
    byState[st] = docs;
  }
  const totalRead = Object.values(byState).reduce((a, b) => a + b.length, 0);
  console.log(`[tier] read ${totalRead} shops across ${states.length} states`);

  const assignments = []; // { _id, state, tier, scoreVal, rank }
  const stats = { premium: 0, select: 0, statesShort: [] };

  for (const st of states) {
    const shops = byState[st].slice();
    // Score + sort; ties → smaller externalId
    for (const d of shops) d._score = score(d);
    shops.sort((a, b) => {
      if (b._score !== a._score) return b._score - a._score;
      return String(a.externalId || a._id).localeCompare(String(b.externalId || b._id));
    });
    const premium = shops.slice(0, PREMIUM_N);
    const select = shops.slice(PREMIUM_N, PREMIUM_N + SELECT_N);
    for (const [i, d] of premium.entries()) assignments.push({ _id: d._id, state: st, tier: 'premium', scoreVal: d._score, rank: i + 1, name: d.name, city: d.city });
    for (const [i, d] of select.entries()) assignments.push({ _id: d._id, state: st, tier: 'select', scoreVal: d._score, rank: i + 1, name: d.name, city: d.city });
    stats.premium += premium.length;
    stats.select += select.length;
    if (premium.length < PREMIUM_N || select.length < SELECT_N) {
      stats.statesShort.push(`${st} (${premium.length}p+${select.length}s, pool=${shops.length})`);
    }
  }

  console.log(`\n[tier] total: ${stats.premium} premium + ${stats.select} select = ${stats.premium + stats.select}`);
  if (stats.statesShort.length) console.log(`[tier] states short of 3+5:`, stats.statesShort.join(', '));

  // Preview for one state
  console.log(`\n[tier] preview for state=${PREVIEW_STATE}:`);
  const previewShops = assignments.filter(a => a.state === PREVIEW_STATE);
  for (const a of previewShops) {
    console.log(`  ${a.tier.padEnd(8)} #${a.rank}  score=${a.scoreVal.toFixed(2).padStart(6)}  ${a.name} (${a.city})`);
  }

  if (!GO) {
    console.log(`\n[dry-run] no DB writes. Pass --go to persist.`);
    await client.close();
    return;
  }

  // Wipe prior tiers first so re-running is idempotent
  console.log(`\n[write] clearing prior featureTier values…`);
  await coll.updateMany(
    { featureTier: { $in: ['premium', 'select'] } },
    { $unset: { featureTier: '', featureRank: '' } },
  );

  console.log(`[write] setting featureTier on ${assignments.length} shops…`);
  let written = 0;
  for (let i = 0; i < assignments.length; i += 500) {
    const chunk = assignments.slice(i, i + 500);
    const ops = chunk.map(a => ({
      updateOne: {
        filter: { _id: a._id },
        update: { $set: { featureTier: a.tier, featureRank: a.rank, featureScore: a.scoreVal, tieredAt: new Date() } },
      },
    }));
    const res = await coll.bulkWrite(ops, { ordered: false });
    written += res.modifiedCount || 0;
    process.stdout.write(`\r  written ${Math.min(i + 500, assignments.length)}/${assignments.length}`);
  }
  console.log(`\n[write] done. modified=${written}`);
  await client.close();
}

main().catch(e => { console.error(e); process.exit(1); });
