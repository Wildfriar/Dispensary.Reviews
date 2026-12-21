// Merges scratchpad/scrape/results.jsonl back into site/data.js.
//
// Policy — only fill fields that are currently empty. Never overwrites
// existing data. Never writes a value we don't have high confidence in:
//   - phone: only if cleaned has 10 digits.
//   - email: only if a well-formed address and current `email` is empty.
//   - desc:  only if current `desc` is missing or <40 chars.
//   - hours: only days where current `hw.<day>` is missing.
//   - products: appended to current `prod` array, deduped, capped at 10.
//   - payments: appended to `pay`, deduped.
//   - logo:  only if current `logo` empty and favicon is https/http.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_JS = path.join(ROOT, 'site', 'data.js');
const JSONL = path.join(ROOT, 'scratchpad', 'scrape', 'results.jsonl');

const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const ls = d.listings || [];
const byId = new Map(ls.map(l => [l.id, l]));

const lines = fs.readFileSync(JSONL, 'utf8').split('\n').filter(Boolean);
const scraped = lines.map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
console.log('scraped rows:', scraped.length);

const counts = { phone: 0, email: 0, desc: 0, hoursDays: 0, products: 0, payments: 0, logo: 0, hero: 0, gallery: 0, skipped: 0 };

for (const s of scraped) {
  const l = byId.get(s.id);
  if (!l || s.error) { counts.skipped++; continue; }

  // phone
  if (!l.ph && s.phone) {
    const digits = s.phone.replace(/[^0-9]/g, '');
    const normalized = digits.length === 11 && digits.startsWith('1') ? digits.slice(1) : digits;
    if (normalized.length === 10) { l.ph = normalized.slice(0,3) + '-' + normalized.slice(3,6) + '-' + normalized.slice(6); counts.phone++; }
  }

  // email
  if (!l.email && s.email && /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/i.test(s.email)) {
    // Skip obvious noreply / cookie-consent emails
    if (!/noreply|do-not-reply|wordfence|wordpress/i.test(s.email)) {
      l.email = s.email;
      counts.email++;
    }
  }

  // description
  if ((!l.desc || String(l.desc).length < 40) && s.desc && s.desc.length >= 60) {
    l.desc = s.desc.slice(0, 480);
    counts.desc++;
  }

  // hours — per-day fill only when missing
  if (s.hours && Object.keys(s.hours).length) {
    if (!l.hw) l.hw = {};
    for (const [day, v] of Object.entries(s.hours)) {
      if (!l.hw[day] && v) { l.hw[day] = v; counts.hoursDays++; }
    }
  }

  // products — merge
  if (s.products && s.products.length) {
    if (!l.prod) l.prod = [];
    const have = new Set(l.prod.map(p => String(p).toLowerCase()));
    let added = 0;
    for (const p of s.products) {
      if (!have.has(p.toLowerCase()) && l.prod.length < 10) { l.prod.push(p); have.add(p.toLowerCase()); added++; }
    }
    if (added) counts.products++;
  }

  // payments — merge
  if (s.payments && s.payments.length) {
    if (!l.pay) l.pay = [];
    const have = new Set(l.pay.map(p => String(p).toLowerCase()));
    let added = 0;
    for (const p of s.payments) {
      if (!have.has(p.toLowerCase())) { l.pay.push(p); have.add(p.toLowerCase()); added++; }
    }
    if (added) counts.payments++;
  }

  // logo — prefer scraped <img class="logo"> over favicon
  if (!l.logo) {
    if (s.logoImg && /^https?:\/\//i.test(s.logoImg)) { l.logo = s.logoImg; counts.logo++; }
    else if (s.favicon && /^https?:\/\//i.test(s.favicon)) { l.logo = s.favicon; counts.logo++; }
  }

  // hero image (populates l.img)
  if (!l.img && s.hero && /^https?:\/\//i.test(s.hero)) {
    l.img = s.hero;
    counts.hero++;
  }

  // gallery images (populates l.pics as array of {u, c})
  if (s.gallery && s.gallery.length) {
    if (!l.pics) l.pics = [];
    const have = new Set(l.pics.map(p => p.u || p));
    let added = 0;
    for (const g of s.gallery) {
      if (l.pics.length >= 6) break;
      if (!have.has(g) && /^https?:\/\//i.test(g)) { l.pics.push({ u: g, c: '' }); have.add(g); added++; }
    }
    if (added) counts.gallery++;
  }
}

fs.writeFileSync(DATA_JS, 'window.__DATA=' + JSON.stringify(d) + ';');

console.log('Merge complete.');
for (const [k, v] of Object.entries(counts)) console.log('  ' + k + ':', v);
console.log('wrote', DATA_JS);
