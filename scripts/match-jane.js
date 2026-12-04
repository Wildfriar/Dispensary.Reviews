// Resolve Jane (iheartjane.com) menu slugs for every listing using
// source-data/jane-slugs.json. Mirrors scripts/match-dutchie.js.
//
// HIGH matches populate listing.jane (outbound link + embed); MEDIUM
// matches populate listing.jane_hint (outbound link only). Writes
// source-data/jane-resolved.json, consumed by generate-data.js.
const fs = require('fs');
const path = require('path');

const CFG = require('../source-data/jane-slugs.json');

const norm = s => (s || '').toLowerCase().replace(/[^\w\s-]/g, '').replace(/\s+/g, ' ').trim();
const slugify = s => norm(s).replace(/\s+/g, '-');

function matchBrand(listingName, stateCode) {
  const n = norm(listingName);
  for (const b of CFG.brands) {
    if (!b.states.includes(stateCode)) continue;
    const names = [b.brand, ...(b.aliases || [])];
    for (const name of names) {
      const nn = norm(name);
      if (n === nn || n.startsWith(nn + ' ') || n.startsWith(nn + '|')) return b;
    }
  }
  return null;
}

function slugFor(brand, listing) {
  const probes = [
    (listing.n || '').split('|')[1],
    listing.c,
    listing.a,
  ].filter(Boolean).map(x => x.trim());

  if (brand.overrides) {
    for (const probe of probes) {
      for (const [key, slug] of Object.entries(brand.overrides)) {
        if (key.length >= 4 && probe && probe.toLowerCase().includes(key.toLowerCase())) {
          return { slug, source: 'override' };
        }
      }
    }
  }
  if (brand.pattern === 'exact' || brand.pattern === 'base') return { slug: brand.base, source: 'pattern' };
  if (brand.pattern === 'base-{city-slug}') return { slug: `${brand.base}-${slugify(listing.c)}`, source: 'pattern' };
  return null;
}

function run(listingsFile = path.join(__dirname, '..', 'source-data', 'verified.txt')) {
  if (!fs.existsSync(listingsFile)) { console.error('Listings file missing:', listingsFile); process.exit(1); }
  const lines = fs.readFileSync(listingsFile, 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#'));
  const high = {}; const med = {};
  const stats = { total: 0, matched: 0, high: 0, med: 0 };
  for (const line of lines) {
    const parts = line.split('|');
    if (parts.length < 6) continue;
    const listing = { s: parts[0], cat: parts[1], n: parts[2], a: parts[3], c: parts[4], z: parts[5] };
    listing.id = (listing.s + '-' + slugify(listing.n) + '-' + slugify(listing.c) + '-' + (listing.z || '')).toLowerCase();
    stats.total++;
    const brand = matchBrand(listing.n, listing.s);
    if (!brand) continue;
    const res = slugFor(brand, listing);
    if (!res) continue;
    stats.matched++;
    if (brand.confidence === 'high' && res.source === 'override') { high[listing.id] = res.slug; stats.high++; }
    else { med[listing.id] = res.slug; stats.med++; }
  }
  const out = { generated: new Date().toISOString(), stats, high, med };
  const outPath = path.join(__dirname, '..', 'source-data', 'jane-resolved.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`Jane matcher: scanned ${stats.total} listings → ${stats.matched} matched (${stats.high} high, ${stats.med} medium).`);
  return out;
}

if (require.main === module) run();
module.exports = { run };
