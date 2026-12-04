// Regenerates site/data.js from source-data/verified.txt.
// Adapted from source-data/gen2.original.js. State info, phone numbers (ph) and
// Select flags (sel) are carried over from the current site/data.js, since they
// are not stored in verified.txt.
// Usage: npm run data
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const d3 = require('d3-geo');
const cities = require('cities.json').filter(c => c.country === 'US');

const root = path.join(__dirname, '..');
const dataFile = path.join(root, 'site', 'data.js');
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(dataFile, 'utf8'), ctx);
const old = ctx.window.__DATA;
const S = {}; old.states.forEach(s => (S[s.c] = s));
const lkey = l => l.s + '|' + l.n + '|' + l.a;
const prev = {}; old.listings.forEach(l => (prev[lkey(l)] = l));

const norm = s => s.toLowerCase().replace(/^st\.? /, 'saint ').replace(/^mt\.? /, 'mount ').replace(/[^a-z]/g, '');
const idx = {}; for (const c of cities) { const k = norm(c.name) + '|' + c.admin1; if (!idx[k]) idx[k] = c; }
const alias = {'Lutherville|MD':'Lutherville-Timonium','Manchaca|TX':'Austin','Mashantucket|CT':'Ledyard','St. Pete Beach|FL':'Saint Pete Beach','New York|NY':'New York City','Westover|WV':'Morgantown','Lewis Center|OH':'Westerville','North Logan|UT':'Logan','Bonner Springs|KS':'Bonner Springs','Little Ferry|NJ':'Little Ferry','Kingston|NJ':'Princeton','Mount Holly|NJ':'Mount Holly','Felton|DE':'Dover','Sharon|MA':'Sharon','Morenci|MI':'Morenci','Buchanan|MI':'Buchanan','Chichester|NH':'Concord','Plaistow|NH':'Haverhill','Ferguson|KY':'Somerset','Owasso|OK':'Owasso','Tomah|WI':'Tomah'};
const proj = d3.geoAlbersUsa().scale(1300).translate([487.5, 305]);
const slug = s => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const L = [], miss = [], seen = {};
for (const ln of fs.readFileSync(path.join(root, 'source-data', 'verified.txt'), 'utf8').split('\n')) {
  if (!ln.trim() || ln[0] === '#') continue;
  const [st, cat, name, street, city, zip, src] = ln.split('|');
  const key = st + '|' + name + '|' + street;
  const cats = [...cat].map(c => ({ R: 'rec', M: 'med', H: 'hemp' }[c]));
  if (seen[key]) { cats.forEach(c => !seen[key].cats.includes(c) && seen[key].cats.push(c)); continue; }
  const c = idx[norm(city) + '|' + st] || idx[norm(alias[city + '|' + st] || '') + '|' + st];
  if (!c) miss.push(city + ',' + st);
  const xy = c ? proj([+c.lng, +c.lat]) : null;
  const o = { id: slug(name + '-' + city + '-' + st + '-' + street.split(' ')[0]), n: name, c: city, s: st, a: street, z: zip || '', src, cats,
    x: xy ? +xy[0].toFixed(1) : null, y: xy ? +xy[1].toFixed(1) : null, sel: 0 };
  seen[key] = o; L.push(o);
}
// Spread out pins that share a city.
const pos = {};
for (const o of L) { if (o.x == null) continue; const k = o.x + ',' + o.y; pos[k] = (pos[k] || 0) + 1;
  if (pos[k] > 1) { const a = pos[k] * 2.4, r = 1.4 + pos[k] * .45; o.x = +(o.x + Math.cos(a) * r).toFixed(1); o.y = +(o.y + Math.sin(a) * r).toFixed(1); } }
// Carry over IDs (keeps existing links working), Select flags and phone numbers.
for (const o of L) { const p = prev[lkey(o)]; if (p) { o.id = p.id; o.sel = p.sel || 0; if (p.ph) o.ph = p.ph; if (p.prem) o.prem = p.prem; for (const k of ["desc","prod","am","pay","hrs","web","img","deal","dutchie"]) if (p[k] !== undefined) o[k] = p[k]; } }

// Auto-wire POS platform menu slugs from the matchers.
// HIGH matches populate listing.<platform> (triggers full embed).
// MEDIUM matches populate listing.<platform>_hint (outbound button only).
// Any pre-existing hand-verified listing.<platform> wins.
const _slugify = s => (s || '').toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, '-').trim();
for (const [platform, file] of [['dutchie', '../source-data/dutchie-resolved.json'], ['jane', '../source-data/jane-resolved.json']]) {
  try {
    const m = require(file);
    const hintKey = platform + '_hint';
    let wiredHigh = 0, wiredMed = 0;
    for (const o of L) {
      const key = (o.s + '-' + _slugify(o.n) + '-' + _slugify(o.c) + '-' + (o.z || '')).toLowerCase();
      if (!o[platform] && m.high[key]) { o[platform] = m.high[key]; wiredHigh++; }
      else if (!o[platform] && !o[hintKey] && m.med[key]) { o[hintKey] = m.med[key]; wiredMed++; }
    }
    console.log(`${platform} wired: ${wiredHigh} HIGH (embed) + ${wiredMed} MED (outbound link)`);
  } catch (e) { /* matcher output missing — build still works */ }
}

const cnt = {}; for (const s of old.states) cnt[s.c] = { rec: 0, med: 0, hemp: 0, tot: 0 };
for (const l of L) { if (!cnt[l.s]) { console.error('Unknown state', l.s); process.exit(1); } cnt[l.s].tot++; l.cats.forEach(c => cnt[l.s][c]++); }
console.log('listings', L.length, 'missing geo', miss);
const dropped = old.listings.filter(l => !L.some(n => lkey(n) === lkey(l))).map(l => l.id);
if (dropped.length) console.log('removed vs. previous data.js:', dropped);
fs.writeFileSync(dataFile, 'window.__DATA=' + JSON.stringify({ states: old.states, listings: L }) + ';\n');
console.log('wrote site/data.js');
