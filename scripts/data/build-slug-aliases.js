// Computes new slugs for listings whose current `id` (slug) no longer matches
// their business name. Reads site/data.js, writes two files:
//
//   dist/slug-aliases.json   — { "old-slug": "new-slug", ... }  shipped with the site
//   scripts/data/slug-aliases.json — same, checked into repo as the source of truth
//
// Collision resolution: for each new target slug, try in order
//   1. slugify(name)
//   2. slugify(name) + "-" + slugify(city)
//   3. slugify(name) + "-" + slugify(city) + "-" + state.toLowerCase()
//   4. slugify(name) + "-" + slugify(city) + "-" + state.toLowerCase() + "-" + zip
//   5. keep the old slug (fallback)
//
// A slug is considered "mismatched" when the slugified name shares NO >=3-char
// token with the current id. That's the same test as the audit in the previous
// pass, which identified 36,028 mismatches across the dataset.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_JS = path.join(ROOT, 'site', 'data.js');
const OUT_REPO = path.join(__dirname, 'slug-aliases.json');

const slugify = s => String(s || '')
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-+|-+$/g, '');

function loadListings() {
  const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
  const d = JSON.parse(src);
  return { data: d, listings: d.listings || [] };
}

function isMismatch(l) {
  if (!l.id || !l.n) return false;
  const expected = slugify(l.n);
  const idTokens = new Set(l.id.split('-'));
  const expectedTokens = expected.split('-').filter(t => t.length >= 3);
  if (expectedTokens.length < 2) return false;
  const overlap = expectedTokens.filter(t => idTokens.has(t)).length;
  return overlap === 0;
}

function main() {
  const { listings } = loadListings();

  // First pass: every current slug (whether it stays or not) is "taken".
  // We'll free up the old slug slot only if the listing takes a different new slug.
  const taken = new Set(listings.map(l => l.id));

  // Reserve all mismatch slots first so we don't accidentally collide with
  // a non-mismatched listing that already owns a clean slug.
  const aliases = {};        // oldSlug -> newSlug
  const report = { kept: 0, renamed: 0, byTier: { premium: 0, select: 0, free: 0 }, collisionsResolvedWith: { city: 0, cityState: 0, cityStateZip: 0, keptOld: 0 } };

  for (const l of listings) {
    if (!isMismatch(l)) { report.kept++; continue; }

    const tier = (l.prem || l.tier === 'premium') ? 'premium' : (l.tier === 'select' ? 'select' : 'free');
    const base = slugify(l.n);
    if (!base) { report.kept++; continue; }

    const candidates = [
      base,
      base + (l.c ? '-' + slugify(l.c) : ''),
      base + (l.c ? '-' + slugify(l.c) : '') + (l.s ? '-' + String(l.s).toLowerCase() : ''),
      base + (l.c ? '-' + slugify(l.c) : '') + (l.s ? '-' + String(l.s).toLowerCase() : '') + (l.z ? '-' + String(l.z).replace(/[^0-9]/g, '') : ''),
    ].filter((v, i, a) => v && a.indexOf(v) === i);

    let picked = null;
    let pickedLevel = -1;
    for (let i = 0; i < candidates.length; i++) {
      if (!taken.has(candidates[i])) { picked = candidates[i]; pickedLevel = i; break; }
    }

    if (!picked) {
      // All four candidates collide with other listings. Keep the old slug.
      report.collisionsResolvedWith.keptOld++;
      continue;
    }

    // Record alias and update "taken" set.
    aliases[l.id] = picked;
    taken.delete(l.id);
    taken.add(picked);

    report.renamed++;
    report.byTier[tier]++;
    if (pickedLevel === 0) { /* no collision */ }
    else if (pickedLevel === 1) report.collisionsResolvedWith.city++;
    else if (pickedLevel === 2) report.collisionsResolvedWith.cityState++;
    else if (pickedLevel === 3) report.collisionsResolvedWith.cityStateZip++;
  }

  fs.writeFileSync(OUT_REPO, JSON.stringify(aliases, null, 0));

  console.log('Slug alias build complete.');
  console.log('  listings total:', listings.length);
  console.log('  kept as-is:    ', report.kept);
  console.log('  renamed:       ', report.renamed, '(premium ' + report.byTier.premium + ', select ' + report.byTier.select + ', free ' + report.byTier.free + ')');
  console.log('  collision resolution:');
  console.log('    name only (no collision):   ', report.renamed - report.collisionsResolvedWith.city - report.collisionsResolvedWith.cityState - report.collisionsResolvedWith.cityStateZip);
  console.log('    name+city:                  ', report.collisionsResolvedWith.city);
  console.log('    name+city+state:            ', report.collisionsResolvedWith.cityState);
  console.log('    name+city+state+zip:        ', report.collisionsResolvedWith.cityStateZip);
  console.log('    kept old (all cands taken): ', report.collisionsResolvedWith.keptOld);
  console.log('  wrote:', OUT_REPO);
}

if (require.main === module) main();
module.exports = { slugify };
