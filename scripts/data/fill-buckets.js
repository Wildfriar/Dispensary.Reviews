// Fills (state × type) buckets to the 3 Premium / 5 Select target by promoting
// the strongest Free listings in each short bucket. Relaxed eligibility bar
// (name + address + rating ≥ 3.0) to reach buckets the stricter pass skipped.
// The 19 fundamentally-short buckets (not enough listings exist) are reported
// but not fabricated — a bucket with 2 actual listings cannot be filled to 3+5.
//
// Ranking within a bucket (highest first):
//   1. has_phone             (true > false)
//   2. has_website           (true > false)
//   3. rating                (numeric desc)
//   4. review_count          (numeric desc)
//   5. slug                  (stable tiebreaker)
//
// Safe to re-run — only promotes Free rows; never demotes or shuffles tiers.

const fs = require('fs');
const path = require('path');

const DATA_JS = path.join(__dirname, '..', '..', 'site', 'data.js');

const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const ls = d.listings || [];
const stateCodes = new Set((d.states || []).map(s => s.c));
const TYPES = ['rec', 'med', 'hemp'];
const TARGET_P = 3, TARGET_S = 5;

const bucketOf = l => (l.s && l.cats) ? l.cats.map(t => l.s + '_' + t) : [];
const tierOf = l => (l.prem || l.tier === 'premium') ? 'premium' : (l.tier === 'select' ? 'select' : 'free');

// Index by bucket
const bucketIndex = {};
for (const sc of stateCodes) for (const t of TYPES) bucketIndex[sc + '_' + t] = [];
for (const l of ls) for (const k of bucketOf(l)) if (bucketIndex[k]) bucketIndex[k].push(l);

function rank(a, b) {
  const hp = (x) => x.ph ? 1 : 0;
  const hw = (x) => x.web ? 1 : 0;
  const r  = (x) => typeof x.r === 'number' ? x.r : 0;
  const rc = (x) => typeof x.rc === 'number' ? x.rc : 0;
  if (hp(b) - hp(a)) return hp(b) - hp(a);
  if (hw(b) - hw(a)) return hw(b) - hw(a);
  if (r(b) - r(a))   return r(b) - r(a);
  if (rc(b) - rc(a)) return rc(b) - rc(a);
  return String(a.id).localeCompare(String(b.id));
}

// Eligibility to be promoted — intentionally relaxed.
const eligible = l => l.n && l.a && (typeof l.r !== 'number' || l.r >= 3.0);

let promotedPremium = 0, promotedSelect = 0;
const unfillable = [];

for (const [k, items] of Object.entries(bucketIndex)) {
  if (!items.length) continue;
  const premCount = items.filter(x => tierOf(x) === 'premium').length;
  const selCount  = items.filter(x => tierOf(x) === 'select').length;
  const needP = Math.max(0, TARGET_P - premCount);
  const needS = Math.max(0, TARGET_S - selCount);
  if (!needP && !needS) continue;

  const free = items.filter(x => tierOf(x) === 'free' && eligible(x)).sort(rank);
  const takeP = free.splice(0, needP);
  const takeS = free.splice(0, needS);

  for (const l of takeP) { l.prem = 1; l.tier = 'premium'; l.sel = 1; promotedPremium++; }
  for (const l of takeS) { l.tier = 'select'; l.sel = 1; promotedSelect++; }

  const stillNeedP = needP - takeP.length;
  const stillNeedS = needS - takeS.length;
  if (stillNeedP || stillNeedS) {
    const [state, type] = k.split('_');
    unfillable.push({ state, type, stillNeedP, stillNeedS });
  }
}

fs.writeFileSync(DATA_JS, 'window.__DATA=' + JSON.stringify(d) + ';');

const totalP = ls.filter(l => tierOf(l) === 'premium').length;
const totalS = ls.filter(l => tierOf(l) === 'select').length;

console.log('Bucket fill complete.');
console.log('  promoted to premium:', promotedPremium);
console.log('  promoted to select :', promotedSelect);
console.log('  final totals: premium', totalP, '/ select', totalS);
console.log('  fundamentally-short buckets (data reality — not fillable without new listings in Mongo):', unfillable.length);
unfillable.forEach(u => console.log('   ', u.state + '/' + u.type, 'still short P=' + u.stillNeedP, 'S=' + u.stillNeedS));
console.log('wrote', DATA_JS);
