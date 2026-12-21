// Exports Premium + Select operators to CSV for the Path C outreach campaign.
// Output: scratchpad/outreach/operators.csv
// Columns: tier, slug, name, city, state, address, phone, website, listing_url, has_contact

const fs = require('fs');
const path = require('path');

const src = fs.readFileSync(path.join(__dirname, '..', '..', 'site', 'data.js'), 'utf8')
  .replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const ls = d.listings || [];

const sel = ls.filter(l => (l.prem || l.tier === 'premium' || l.tier === 'select'));

const esc = v => {
  const s = String(v == null ? '' : v);
  return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};

const rows = [['tier', 'slug', 'name', 'city', 'state', 'address', 'phone', 'website', 'listing_url', 'has_contact']];
for (const l of sel) {
  const tier = (l.prem || l.tier === 'premium') ? 'premium' : 'select';
  const slug = l.id || '';
  const hasContact = !!(l.ph || l.web);
  rows.push([
    tier, slug, l.n || '', l.c || '', l.s || '', l.a || '',
    l.ph || '', l.web || '',
    'https://dispensary.reviews/dispensary/' + slug + '/',
    hasContact ? 'yes' : 'no',
  ].map(esc));
}

const outDir = path.join(__dirname, '..', '..', 'scratchpad', 'outreach');
fs.mkdirSync(outDir, { recursive: true });
const out = path.join(outDir, 'operators.csv');
fs.writeFileSync(out, rows.map(r => r.join(',')).join('\n'));

const withContact = rows.slice(1).filter(r => r[9] === 'yes').length;
console.log('Wrote', rows.length - 1, 'operators to', out);
console.log('  with phone or website:', withContact);
console.log('  needs contact lookup:', rows.length - 1 - withContact);
