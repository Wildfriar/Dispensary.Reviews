// Resolve Dutchie embed slugs for every listing using the curated
// brand → slug-pattern map in source-data/dutchie-slugs.json.
//
// HIGH-confidence matches are auto-embedded as live menus on every page.
// MEDIUM/LOW matches write out an outbound 'Shop menu on Dutchie →' link only.
//
// Writes source-data/dutchie-resolved.json with:
//   { high: {<listing-id>: slug}, med: {<listing-id>: slug} }
//
// Build picks this up via: const resolved = require('./dutchie-resolved.json')
// and listing.dutchie is set from it when the listing doesn't already carry
// a hand-verified slug.

const fs = require('fs');
const path = require('path');

const CFG = require('../source-data/dutchie-slugs.json');

const norm = s => (s || '')
  .toLowerCase()
  .replace(/[^\w\s-]/g, '')
  .replace(/\s+/g, ' ')
  .trim();
const slugify = s => norm(s).replace(/\s+/g, '-');

// Return the canonical brand record if the listing's name starts with a brand or alias.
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

// Returns { slug, source: 'override'|'pattern'|null }
function slugFor(brand, listing) {
  // 1) Explicit override — HIGH confidence only when this fires.
  const probes = [
    (listing.n || '').split('|')[1],
    listing.c,
    listing.a,
  ].filter(Boolean).map(x => x.trim());

  if (brand.overrides) {
    for (const probe of probes) {
      for (const [key, slug] of Object.entries(brand.overrides)) {
        // Require the override key to be a meaningful substring (≥ 4 chars) to avoid "N" matching "N College Ave"
        if (key.length >= 4 && probe && probe.toLowerCase().includes(key.toLowerCase())) {
          return { slug, source: 'override' };
        }
      }
    }
  }

  // 2) Pattern-based — never HIGH, always needs operator verification before embed.
  if (brand.pattern === 'exact' || brand.pattern === 'base') {
    return { slug: brand.base, source: 'pattern' };
  }
  if (brand.pattern === 'base-{city-slug}') {
    return { slug: `${brand.base}-${slugify(listing.c)}`, source: 'pattern' };
  }
  if (brand.pattern === 'base-{street-slug}') {
    const m = (listing.a || '').match(/\d+\s+([A-Za-z0-9\s]+?)(?:\s+(?:St|Street|Ave|Avenue|Blvd|Boulevard|Rd|Road|Dr|Drive|Way|Ln|Lane|Ct|Court|Pl|Pkwy|Pike)\b|$)/i);
    const word = m ? m[1].trim().split(/\s+/).filter(w => w.length >= 3).pop() : null;
    const token = word ? slugify(word) : slugify(listing.c);
    return { slug: `${brand.base}-${token}`, source: 'pattern' };
  }
  return null;
}

function run(listingsFile = path.join(__dirname, '..', 'source-data', 'verified.txt')) {
  if (!fs.existsSync(listingsFile)) {
    console.error('Listings file missing:', listingsFile);
    process.exit(1);
  }
  const lines = fs.readFileSync(listingsFile, 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#'));
  const high = {};
  const med = {};
  const stats = { total: 0, matched: 0, high: 0, med: 0 };

  // verified.txt format: ST|cat|name|street|city|zip|source
  for (const line of lines) {
    const parts = line.split('|');
    if (parts.length < 6) continue;
    const listing = { s: parts[0], cat: parts[1], n: parts[2], a: parts[3], c: parts[4], z: parts[5] };
    // Synthesize a stable ID from brand + city + ZIP (we don't carry per-row IDs here).
    listing.id = (listing.s + '-' + slugify(listing.n) + '-' + slugify(listing.c) + '-' + (listing.z || '')).toLowerCase();
    stats.total++;
    const brand = matchBrand(listing.n, listing.s);
    if (!brand) continue;
    const res = slugFor(brand, listing);
    if (!res) continue;
    stats.matched++;
    // Auto-embed (HIGH) only when the brand is high-confidence AND an explicit override fired.
    if (brand.confidence === 'high' && res.source === 'override') { high[listing.id] = res.slug; stats.high++; }
    else { med[listing.id] = res.slug; stats.med++; }
  }

  const out = { generated: new Date().toISOString(), stats, high, med };
  const outPath = path.join(__dirname, '..', 'source-data', 'dutchie-resolved.json');
  fs.writeFileSync(outPath, JSON.stringify(out, null, 2));
  console.log(`Dutchie matcher: scanned ${stats.total} listings → ${stats.matched} matched (${stats.high} high, ${stats.med} medium). Wrote ${outPath}`);
  return out;
}

if (require.main === module) run();
module.exports = { run };
