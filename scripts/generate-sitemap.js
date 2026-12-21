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
const SITE_DIR = path.join(__dirname, '..', 'site');
const TODAY = new Date().toISOString().slice(0, 10);
const CHUNK_SIZE = 25000;

// 1. Load listings from the pre-built data.js (window.__DATA = {...}).
global.window = {};
require(path.join(SITE_DIR, 'data.js'));
const D = global.window.__DATA;
if (!D || !Array.isArray(D.listings)) {
  console.error('data.js did not expose window.__DATA.listings — build it first.');
  process.exit(1);
}

// 2. Enumerate on-disk city/trail guide folders.
function dirsIn(rel) {
  const p = path.join(SITE_DIR, rel);
  if (!fs.existsSync(p)) return [];
  return fs
    .readdirSync(p, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}
const cities = dirsIn('city');
const trails = dirsIn('trail');

// 3. Build the core URL set.
const core = [];
function push(loc, { changefreq = 'weekly', priority = '0.7', lastmod = TODAY } = {}) {
  core.push({ loc: SITE + loc, changefreq, priority, lastmod });
}

push('/', { changefreq: 'daily', priority: '1.0' });
push('/explore/', { changefreq: 'daily', priority: '0.9' });
push('/quiz/', { changefreq: 'monthly', priority: '0.6' });
push('/faqs/', { changefreq: 'monthly', priority: '0.6' });
push('/state-laws/', { changefreq: 'weekly', priority: '0.7' });
push('/how-it-works/', { changefreq: 'monthly', priority: '0.6' });
push('/for-dispensaries/', { changefreq: 'monthly', priority: '0.7' });
push('/about/', { changefreq: 'monthly', priority: '0.4' });
push('/custom-quote/', { changefreq: 'monthly', priority: '0.4' });

// Category pages
for (const t of ['recreational', 'medical', 'hemp']) {
  push(`/type/${t}/`, { changefreq: 'weekly', priority: '0.7' });
}

// State explore pages (50 states)
for (const s of D.states) {
  push(`/explore/${s.c.toLowerCase()}/`, { changefreq: 'weekly', priority: '0.7' });
}

// Static city guide + cannabis trail pages
for (const c of cities) push(`/city/${c}/`, { changefreq: 'weekly', priority: '0.8' });
for (const c of trails) push(`/trail/${c}/`, { changefreq: 'weekly', priority: '0.8' });

// 4. Dispensary detail URLs. Premium/select tiers get higher priority.
const dispUrls = D.listings
  .filter((l) => l && l.id)
  .map((l) => {
    const priority = l.tier === 'premium' ? '0.9' : l.tier === 'select' ? '0.8' : '0.6';
    const changefreq = l.tier ? 'weekly' : 'monthly';
    return {
      loc: `${SITE}/dispensary/${l.id}/`,
      lastmod: TODAY,
      changefreq,
      priority,
    };
  });

// 5. Render helpers.
function urlEl(u) {
  return (
    `  <url><loc>${u.loc}</loc>` +
    `<lastmod>${u.lastmod}</lastmod>` +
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
for (const f of fs.readdirSync(SITE_DIR)) {
  if (/^sitemap-dispensaries-\d+\.xml$/.test(f)) {
    fs.unlinkSync(path.join(SITE_DIR, f));
  }
}

// 7. Write core sitemap.
fs.writeFileSync(path.join(SITE_DIR, 'sitemap-core.xml'), urlset(core));
console.log(`sitemap-core.xml: ${core.length} URLs`);

// 8. Write dispensary chunks.
const chunks = [];
for (let i = 0; i < dispUrls.length; i += CHUNK_SIZE) {
  const idx = Math.floor(i / CHUNK_SIZE) + 1;
  const name = `sitemap-dispensaries-${idx}.xml`;
  const slice = dispUrls.slice(i, i + CHUNK_SIZE);
  fs.writeFileSync(path.join(SITE_DIR, name), urlset(slice));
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
        `  <sitemap><loc>${SITE}/${f}</loc><lastmod>${TODAY}</lastmod></sitemap>`,
    )
    .join('\n') +
  '\n</sitemapindex>\n';
fs.writeFileSync(path.join(SITE_DIR, 'sitemap.xml'), index);
console.log(`sitemap.xml index: ${1 + chunks.length} child sitemaps`);

console.log(`\nTotal URLs: ${core.length + dispUrls.length}`);
