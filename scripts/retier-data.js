// Display-layer re-tier of site/data.js (does NOT touch Mongo/ownership).
// Reset every listing to free, then per state pick 3 premium + 5 select,
// each from a DISTINCT brand so the featured/geo rows show variety.
// Selection order: rating desc, review-count desc, name asc.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const PREMIUM_PER_STATE = 3;
const SELECT_PER_STATE = 5;

function brandKey(n) {
  let w = String(n || '').toLowerCase()
    .replace(/[''`.,&]/g, '')
    .replace(/[-–—]/g, ' ')
    .split(/\s+/).filter(Boolean);
  if (w[0] === 'the' || w[0] === 'a') w = w.slice(1);
  return w[0] || '';   // first meaningful token = brand (collapses "RISE X"/"gLeaf Y")
}

const dataFile = path.join(__dirname, '..', 'site', 'data.js');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), ctx);
const data = ctx.window.__DATA;

// 1) everyone free
for (const l of data.listings) { delete l.tier; delete l.prem; l.sel = 0; }

// 2) per state, distinct-brand picks
const byState = {};
for (const l of data.listings) (byState[l.s] ||= []).push(l);

let prem = 0, sel = 0, statesFullPrem = 0, statesFullSel = 0;
for (const st of Object.keys(byState)) {
  const ranked = byState[st].slice().sort((a, b) =>
    (b.r || 0) - (a.r || 0) || (b.rc || 0) - (a.rc || 0) || String(a.n).localeCompare(String(b.n)));
  const usedBrands = new Set();
  let p = 0, s = 0;
  for (const l of ranked) {
    const bk = brandKey(l.n);
    if (usedBrands.has(bk)) continue;
    if (p < PREMIUM_PER_STATE) {
      l.tier = 'premium'; l.prem = 1; l.sel = 1; usedBrands.add(bk); p++; prem++;
    } else if (s < SELECT_PER_STATE) {
      l.tier = 'select'; l.sel = 1; usedBrands.add(bk); s++; sel++;
    } else break;
  }
  if (p === PREMIUM_PER_STATE) statesFullPrem++;
  if (s === SELECT_PER_STATE) statesFullSel++;
}

const js = 'window.__DATA=' + JSON.stringify(data) + ';\n';
fs.writeFileSync(dataFile, js);
console.log(`[retier] premium=${prem} select=${sel} across ${Object.keys(byState).length} states`);
console.log(`[retier] states with full 3 premium: ${statesFullPrem}, full 5 select: ${statesFullSel}`);
console.log(`[retier] wrote site/data.js: ${(js.length / 1024 / 1024).toFixed(2)} MB`);
