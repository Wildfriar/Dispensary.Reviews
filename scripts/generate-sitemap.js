#!/usr/bin/env node
/**
 * Build a sitemap index + child sitemaps for dispensary.reviews.
 *
 *   site/sitemap.xml                → sitemap index
 *   site/sitemap-core.xml           → homepage, SPA sections, states, types,
 *                                     city/trail guide pages
 *   site/sitemap-dispensaries-N.xml → chunked dispensary detail URLs
 *                                     (25,000 URLs per chunk)
 *
 * Google accepts up to 50,000 URLs per sitemap and 50 MB uncompressed;
 * 25k chunks keep files well under both limits.
 */
const fs = require('fs');
const path = require('path');

const SITE = 'https://dispensary.reviews';
const ROOT = path.join(__dirname, '..');
const SITE_DIR = path.join(ROOT, 'site');
// Prefer dist/ (post-build output) when it exists so sitemaps land where they
// are actually served from; fall back to site/ during ad-hoc runs.
const OUT_DIR = fs.existsSync(path.join(ROOT, 'dist', 'index.html'))
  ? path.join(ROOT, 'dist')
  : SITE_DIR;
// No <lastmod>: the build date is not when a page changed, and Google ignores
// the field once it proves unreliable. Add it back only from a real change date.
const CHUNK_SIZE = 25000;

// 1. Load listings from the pre-built data.js (window.__DATA = {...}).
global.window = {};
require(path.join(SITE_DIR, 'data.js'));
// data-hemp.js is the lazy chunk that holds the 39,824 hemp/CBD shops. Load
// it here so the sitemap considers hemp URLs alongside the licensed ones.
try { require(path.join(SITE_DIR, 'data-hemp.js')); } catch (e) { /* no hemp chunk; fall through */ }
const D = global.window.__DATA;
if (global.window.__HEMP && Array.isArray(global.window.__HEMP) && D && Array.isArray(D.listings)) {
  D.listings = D.listings.concat(global.window.__HEMP);
}
if (!D || !Array.isArray(D.listings)) {
  console.error('data.js did not expose window.__DATA.listings — build it first.');
  process.exit(1);
}

// 2. Enumerate on-disk pretty-URL folders that have an index.html.
function slugsWithIndex(rel) {
  const p = path.join(OUT_DIR, rel);
  if (!fs.existsSync(p)) return [];
  return fs
    .readdirSync(p, { withFileTypes: true })
    .filter(
      (d) => d.isDirectory() && fs.existsSync(path.join(p, d.name, 'index.html')),
    )
    .map((d) => d.name)
    .sort();
}
// Walk a hub (/guides/ or /trails/) and collect every nested folder that has
// an index.html, returning paths relative to the hub.
function walkHub(rel) {
  const root = path.join(OUT_DIR, rel);
  if (!fs.existsSync(root)) return [];
  const out = [];
  (function walk(dir, prefix) {
    if (fs.existsSync(path.join(dir, 'index.html'))) out.push(prefix);
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(dir, e.name), prefix + e.name + '/');
    }
  })(root, '');
  return out;
}
const cities = slugsWithIndex('city');
const trails = slugsWithIndex('trail');
const stateDirs = slugsWithIndex('state');
const guideHub = walkHub('guides');
const trailHub = walkHub('trails');

function isNoindex(rel) {
  const p = path.join(OUT_DIR, rel, 'index.html');
  return fs.existsSync(p) && /<meta name="robots" content="noindex/i.test(fs.readFileSync(p, 'utf8').slice(0, 20000));
}

// 3. Build the core URL set.
const core = [];
function push(loc, { changefreq = 'weekly', priority = '0.7' } = {}) {
  core.push({ loc: SITE + loc, changefreq, priority });
}

push('/', { changefreq: 'daily', priority: '1.0' });
push('/explore/', { changefreq: 'daily', priority: '0.9' });
push('/updates/', { changefreq: 'daily', priority: '0.7' });
push('/quiz/', { changefreq: 'monthly', priority: '0.6' });
push('/faqs/', { changefreq: 'monthly', priority: '0.6' });
push('/state-laws/', { changefreq: 'weekly', priority: '0.7' });
push('/how-it-works/', { changefreq: 'monthly', priority: '0.6' });
push('/for-dispensaries/', { changefreq: 'monthly', priority: '0.7' });
push('/licensed-dispensaries-by-state/', { changefreq: 'monthly', priority: '0.7' });
push('/about/', { changefreq: 'monthly', priority: '0.4' });
push('/legal/privacy/', { changefreq: 'yearly', priority: '0.3' });
push('/legal/terms/', { changefreq: 'yearly', priority: '0.3' });

// Category pages
for (const t of ['rec', 'med', 'hemp']) {
  push(`/type/${t}/`, { changefreq: 'weekly', priority: '0.7' });
}

// SPA state directory pages (50 states) — primary URL is /dispensaries/<xx>/
// plus the three type-filtered variants per state (recreational, medical, hemp)
// so Google can surface the most specific page for each intent.
for (const s of D.states) {
  const code = s.c.toLowerCase();
  push(`/dispensaries/${code}/`, { changefreq: 'weekly', priority: '0.7' });
  for (const t of ['recreational', 'medical', 'hemp']) {
    // Skip type pages with no stores; generate-state-pages.js marks them noindex.
    if (isNoindex(`dispensaries/${code}/${t}`)) continue;
    push(`/dispensaries/${code}/${t}/`, { changefreq: 'weekly', priority: '0.6' });
  }
  // Per-state HowTo guide — rich-result step cards for "how to buy" queries.
  push(`/guides/${code}/how-to-buy/`, { changefreq: 'monthly', priority: '0.6' });
}
// Washington DC is not in D.states (50 states) but has its own how-to-buy page.
if (!D.states.some(s => s.c === 'DC')) push('/guides/dc/how-to-buy/', { changefreq: 'monthly', priority: '0.6' });

// /state/<code>/, /laws/<code>/ and /explore/<code>/ now 301 to
// /dispensaries/<code>/; don't list redirect targets in the sitemap
// (waste crawl budget, signals dupe).

// City hub index + hand-researched city guides
if (cities.length) push('/city/', { changefreq: 'weekly', priority: '0.9' });
for (const c of cities) push(`/city/${c}/`, { changefreq: 'weekly', priority: '0.8' });
for (const c of trails) push(`/trail/${c}/`, { changefreq: 'weekly', priority: '0.8' });

// Prerendered guidebook / trail hub pages
for (const p of guideHub) push(`/guides/${p}`, { changefreq: 'monthly', priority: '0.6' });
for (const p of trailHub) push(`/trails/${p}`, { changefreq: 'monthly', priority: '0.6' });

// 4. Dispensary detail URLs. Premium/select tiers get higher priority.
// Thin Free listings (basic address, no phone/desc/hours/web) are kept OUT of
// the sitemap to protect the whole domain from the thin-content signal Google
// applies to directory sites. Pages still render and are reachable from
// internal links; the SSR handler also emits <meta robots="noindex,follow">
// for the same listings.
// Slugs the listing page serves as indexable, written by
// scripts/generate-data-from-mongo.js. Free listings carry no phone, website
// or hours in data.js, so without this list the rule below cannot see that a
// free listing is indexable and leaves it out.
let INDEXABLE_IDS = new Set();
try { INDEXABLE_IDS = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'indexable-listing-ids.json'), 'utf8'))); } catch (e) { /* list not generated yet */ }
const HEMP_IDS = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'hemp-evidence-ids.json'), 'utf8')));
function isThickForSitemap(l) {
  if (INDEXABLE_IDS.has(l.id)) return true;
  const tier = (l.prem ? 'premium' : (l.tier || 'free'));
  if (tier === 'premium' || tier === 'select') return true;
  // Hemp/CBD pages receive ~500 words of state-varying SSR'd educational
  // content via hempBodyHtml() + an SSR'd related-dispensaries block —
  // enough unique content to warrant indexing. Require a real city + state
  // so Google isn't shown a stub.
  // Imported smoke and vape shops with no sign of selling hemp are left out:
  // the pages stay up, but tens of thousands of near-identical URLs hold back
  // crawling of the rest of the site.
  if (l.cats && l.cats.length === 1 && l.cats[0] === 'hemp') return !!(l.c && l.s) && (HEMP_IDS.has(l.id) || !!l.a);
  const hasPhone = !!l.ph;
  const hasDesc = !!(l.desc && l.desc.length >= 60);
  const hasHours = !!(l.hw && Object.keys(l.hw).length >= 3);
  const hasWeb = !!l.web;
  return hasPhone && (hasDesc || hasHours || hasWeb);
}

// Licensed stores first in their own file(s), hemp/CBD shops after, so Search
// Console reports indexing for each group separately.
const isHempOnly = (l) => !!(l.cats && l.cats.length === 1 && l.cats[0] === 'hemp');
const toUrls = (list) => list
  .filter((l) => l && l.id && isThickForSitemap(l))
  .map((l) => {
    const priority = l.prem || l.tier === 'premium' ? '0.9' : l.tier === 'select' ? '0.8' : '0.6';
    const changefreq = l.tier || l.prem ? 'weekly' : 'monthly';
    return {
      loc: `${SITE}/dispensary/${l.id}/`,
      changefreq,
      priority,
    };
  });
const dispGroups = [
  toUrls(D.listings.filter((l) => l && !isHempOnly(l))),
  toUrls(D.listings.filter((l) => l && isHempOnly(l))),
];
const dispUrls = dispGroups.flat();

// 5. Render helpers.
function urlEl(u) {
  return (
    `  <url><loc>${u.loc}</loc>` +
    `<changefreq>${u.changefreq}</changefreq>` +
    `<priority>${u.priority}</priority></url>`
  );
}
function urlset(urls) {
  return (
    '<?xml version="1.0" encoding="UTF-8"?>\n' +
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls.map(urlEl).join('\n') +
    '\n</urlset>\n'
  );
}

// 6. Clean up any stale dispensary chunks from a previous run so renames
//    don't leave orphans behind.
for (const dir of [SITE_DIR, OUT_DIR]) {
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) {
    if (/^sitemap-dispensaries-\d+\.xml$/.test(f)) {
      fs.unlinkSync(path.join(dir, f));
    }
  }
}

// 7. Write core sitemap.
fs.writeFileSync(path.join(OUT_DIR, 'sitemap-core.xml'), urlset(core));
console.log(`sitemap-core.xml: ${core.length} URLs`);

// 8. Write dispensary chunks.
const chunks = [];
for (const group of dispGroups) for (let i = 0; i < group.length; i += CHUNK_SIZE) {
  const name = `sitemap-dispensaries-${chunks.length + 1}.xml`;
  const slice = group.slice(i, i + CHUNK_SIZE);
  fs.writeFileSync(path.join(OUT_DIR, name), urlset(slice));
  chunks.push(name);
  console.log(`${name}: ${slice.length} URLs`);
}

// 9. Write sitemap index.
const index =
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  ['sitemap-core.xml', ...chunks]
    .map(
      (f) =>
        `  <sitemap><loc>${SITE}/${f}</loc></sitemap>`,
    )
    .join('\n') +
  '\n</sitemapindex>\n';
fs.writeFileSync(path.join(OUT_DIR, 'sitemap.xml'), index);
console.log(`sitemap.xml index: ${1 + chunks.length} child sitemaps`);

console.log(`\nTotal URLs: ${core.length + dispUrls.length}`);
console.log(`Output: ${OUT_DIR}`);
