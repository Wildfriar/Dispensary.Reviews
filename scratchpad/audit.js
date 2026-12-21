// Listing completeness audit
const fs = require('fs');
const path = require('path');

const src = fs.readFileSync('e:/VC/Dispensary.reviews/site/data.js', 'utf8');
// Strip prefix like "window.__DATA = " and trailing ";"
let jsonText = src.replace(/^\s*window\.__DATA\s*=\s*/, '').trim();
if (jsonText.endsWith(';')) jsonText = jsonText.slice(0, -1);
const data = JSON.parse(jsonText);
const listings = data.listings || [];

const isHttps = v => typeof v === 'string' && /^https?:\/\//i.test(v);
const nonEmptyStr = v => typeof v === 'string' && v.trim().length > 0;
const num = v => typeof v === 'number' && !isNaN(v);

function classify(l) {
  if (l.tier === 'premium' || l.prem) return 'premium';
  if (l.tier === 'select') return 'select';
  return 'free';
}

function countHwDays(hw) {
  if (!hw || typeof hw !== 'object') return 0;
  const days = ['mon','tue','wed','thu','fri','sat','sun'];
  let c = 0;
  for (const d of days) {
    const v = hw[d];
    if (typeof v === 'string' && v.trim().length > 0) c++;
  }
  return c;
}

function countPicsHttps(pics) {
  if (!Array.isArray(pics)) return 0;
  return pics.filter(p => p && isHttps(p.u || p.url || p)).length;
}

function checkPremium(l) {
  const miss = [];
  if (!nonEmptyStr(l.n)) miss.push('n');
  if (!nonEmptyStr(l.a)) miss.push('a');
  if (!nonEmptyStr(l.c)) miss.push('c');
  if (!nonEmptyStr(l.s)) miss.push('s');
  if (!nonEmptyStr(l.z)) miss.push('z');
  if (!nonEmptyStr(l.ph)) miss.push('ph');
  if (!nonEmptyStr(l.web)) miss.push('web');
  if (!num(l.lt) || !num(l.ln)) miss.push('lt_ln');
  if (countHwDays(l.hw) < 5) miss.push('hw_ge5days');
  if (!num(l.r)) miss.push('r');
  if (!num(l.rc) || l.rc < 5) miss.push('rc_ge5');
  if (!nonEmptyStr(l.desc) || l.desc.length < 200) miss.push('desc_ge200');
  if (countPicsHttps(l.pics) < 4) miss.push('pics_ge4');
  if (!isHttps(l.logo)) miss.push('logo');
  if (!isHttps(l.img)) miss.push('img');
  if (!Array.isArray(l.prod) || l.prod.length < 3) miss.push('prod_ge3');
  if (!Array.isArray(l.pay) || l.pay.length < 1) miss.push('pay');
  if (!Array.isArray(l.am) || l.am.length < 1) miss.push('am');
  if (!Array.isArray(l.cats) || l.cats.length < 1) miss.push('cats');
  return miss;
}
const PREMIUM_REQUIRED = 19;

function checkSelect(l) {
  const miss = [];
  if (!nonEmptyStr(l.n)) miss.push('n');
  if (!nonEmptyStr(l.a)) miss.push('a');
  if (!nonEmptyStr(l.c)) miss.push('c');
  if (!nonEmptyStr(l.s)) miss.push('s');
  if (!nonEmptyStr(l.z)) miss.push('z');
  if (!nonEmptyStr(l.ph)) miss.push('ph');
  if (!nonEmptyStr(l.web)) miss.push('web');
  if (!num(l.lt) || !num(l.ln)) miss.push('lt_ln');
  if (countHwDays(l.hw) < 5) miss.push('hw_ge5days');
  if (!num(l.r)) miss.push('r');
  if (!num(l.rc) || l.rc < 1) miss.push('rc_ge1');
  if (!nonEmptyStr(l.desc) || l.desc.length < 80) miss.push('desc_ge80');
  if (countPicsHttps(l.pics) < 3) miss.push('pics_ge3');
  if (!Array.isArray(l.prod) || l.prod.length < 2) miss.push('prod_ge2');
  if (!Array.isArray(l.pay) || l.pay.length < 1) miss.push('pay');
  if (!Array.isArray(l.cats) || l.cats.length < 1) miss.push('cats');
  return miss;
}
const SELECT_REQUIRED = 16;

function checkFree(l) {
  const miss = [];
  if (!nonEmptyStr(l.n)) miss.push('n');
  if (!nonEmptyStr(l.a)) miss.push('a');
  if (!nonEmptyStr(l.c)) miss.push('c');
  if (!nonEmptyStr(l.s)) miss.push('s');
  if (!Array.isArray(l.cats) || l.cats.length < 1) miss.push('cats');
  if (!num(l.r)) miss.push('r_optional');
  return miss;
}
const FREE_REQUIRED = 5; // r is optional

const buckets = { premium: [], select: [], free: [] };
for (const l of listings) buckets[classify(l)].push(l);

function analyze(list, checkFn, requiredCount, isFree=false) {
  const missingBy = {};
  const samples = {};
  let fullyComplete = 0;
  let sumFill = 0;
  const allListings = list.length;
  for (const l of list) {
    const miss = checkFn(l);
    const effectiveMiss = isFree ? miss.filter(m => m !== 'r_optional') : miss;
    if (effectiveMiss.length === 0) fullyComplete++;
    const filled = requiredCount - effectiveMiss.length;
    sumFill += (filled / requiredCount);
    for (const m of miss) {
      missingBy[m] = (missingBy[m] || 0) + 1;
      if (!samples[m]) samples[m] = [];
      if (samples[m].length < 3) samples[m].push(l.id || l.n);
    }
  }
  const avgFill = allListings ? (sumFill / allListings) * 100 : 0;
  return {
    requiredFields: requiredCount,
    total: allListings,
    fullyComplete,
    partiallyComplete: allListings - fullyComplete,
    avgFillPercent: Math.round(avgFill * 10) / 10,
    missingBy,
    samples
  };
}

const premiumReport = analyze(buckets.premium, checkPremium, PREMIUM_REQUIRED);
const selectReport = analyze(buckets.select, checkSelect, SELECT_REQUIRED);
const freeReport = analyze(buckets.free, checkFree, FREE_REQUIRED, true);

const out = {
  generatedAt: new Date().toISOString(),
  totals: {
    premium: buckets.premium.length,
    select: buckets.select.length,
    free: buckets.free.length,
    all: listings.length
  },
  premium: premiumReport,
  select: selectReport,
  free: freeReport
};

fs.writeFileSync('e:/VC/Dispensary.reviews/scratchpad/listing-audit.json', JSON.stringify(out, null, 2));

// Print concise summary to stdout
function topN(obj, n) {
  return Object.entries(obj).sort((a,b)=>b[1]-a[1]).slice(0, n);
}
console.log('TOTALS', out.totals);
console.log('PREMIUM complete:', premiumReport.fullyComplete, '/', buckets.premium.length, 'avg%:', premiumReport.avgFillPercent);
console.log('PREMIUM top missing:', topN(premiumReport.missingBy, 10));
console.log('SELECT complete:', selectReport.fullyComplete, '/', buckets.select.length, 'avg%:', selectReport.avgFillPercent);
console.log('SELECT top missing:', topN(selectReport.missingBy, 10));
console.log('FREE complete:', freeReport.fullyComplete, '/', buckets.free.length, 'avg%:', freeReport.avgFillPercent);
console.log('FREE missing:', freeReport.missingBy);
