// Builds the static site: copies site/ into dist/ and generates SEO files.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const src = path.join(root, 'site');
const out = path.join(root, 'dist');
const SITE = 'https://www.dispensary.reviews';

// Before cloning the site into dist, re-run the POS menu-slug matchers so
// source-data/{dutchie,jane}-resolved.json are current for generate-data.js to pick up.
try { require('./match-dutchie.js').run(); } catch (e) { console.warn('dutchie matcher skipped:', e.message); }
try { require('./match-jane.js').run(); } catch (e) { console.warn('jane matcher skipped:', e.message); }

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });

for (const f of ['index.html', 'data.js', 'map.js']) {
  if (!fs.existsSync(path.join(out, f))) {
    console.error(`Build failed: missing ${f}`);
    process.exit(1);
  }
}

// GitHub Pages: skip Jekyll processing; SPA fallback for 404s.
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.copyFileSync(path.join(out, 'index.html'), path.join(out, '404.html'));

// ---- SEO artifacts: robots.txt, sitemap.xml, llms.txt, llms-full.txt ----
const ctx = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(src, 'data.js'), 'utf8'), ctx);
const D = ctx.window.__DATA;
const TYPES = { rec: 'Recreational', med: 'Medical', hemp: 'Hemp & CBD' };

// Pre-render static per-listing and per-state HTML pages at pretty URLs
// (dist/dispensary/<slug>/index.html, dist/state/<code>/index.html) so
// search engines and AI crawlers index real paths, not SPA hash fragments.
const prerender = require('./prerender.js');
const { listingN, stateN } = prerender.render(out, D);
console.log(`Pre-rendered: ${listingN} dispensary pages, ${stateN} state pages`);

const trails = require('./generate-trail-pages.js');
const { count: trailN } = trails.render(out, D);
console.log(`Generated ${trailN} Cannabis Trail pages`);

// City guides (/city/<state>/<city>/) — one page per entry in source-data/cities.json
const cityPages = require('./generate-city-pages.js');
const builtCities = cityPages.main(out, D);
console.log(`City guides: ${builtCities.length} pages`);

// Long-tail: lightweight city directory pages for every remaining city+state
// combo that has at least one listing and is not covered by cities.json.
const cityDir = require('./generate-city-directory-pages.js');
const builtCityDirs = cityDir.main(out, D);
console.log(`City directory pages: ${builtCityDirs.length} pages`);

// Hub index at /city/ that lists every city grouped by state with filter.
const cityIndex = require('./generate-city-index.js');
const builtCityIndex = cityIndex.main(out, D);
console.log(`City index hub: ${builtCityIndex.count} cities listed`);

// Region hubs for City Guidebooks and Cannabis Trails (Home → Region → State → City).
const regionPages = require('./generate-region-pages.js');
const regionBuilt = regionPages.render(out, D);
console.log(`Region hub pages: ${regionBuilt.count} pages across ${regionBuilt.regions} regions`);

// Per-state Cannabis Law pages with FAQPage schema (LLM-citation bait).
const lawPages = require('./generate-law-pages.js');
const lawBuilt = lawPages.render(out, D);
console.log(`Law pages: ${lawBuilt.count} (1 index + per-state)`);

// Strain glossary with DefinedTerm + Article schema.
const strainPages = require('./generate-strain-pages.js');
const strainBuilt = strainPages.render(out);
console.log(`Strain pages: ${strainBuilt.count} (1 index + ${strainBuilt.strains} strains)`);

// Deals board (operator-submitted weekly offers). Backend is Supabase-backed;
// dark until SUPABASE_URL is set. Form + loader are static and ready to fire.
const dealsPage = require('./generate-deals-page.js');
dealsPage.render(out);
console.log('Deals board: /deals/ built');

// robots.txt — open to standard crawlers plus the major LLM / AI crawlers.
fs.writeFileSync(path.join(out, 'robots.txt'),
`# Dispensary.Reviews — robots.txt
User-agent: *
Allow: /
Disallow: /checkout
Crawl-delay: 1

# Search engines
User-agent: Googlebot
Allow: /

User-agent: Bingbot
Allow: /

User-agent: DuckDuckBot
Allow: /

# LLM / AI assistants and generative search engines
User-agent: GPTBot
Allow: /

User-agent: OAI-SearchBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Claude-Web
Allow: /

User-agent: anthropic-ai
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: Perplexity-User
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: Applebot
Allow: /

User-agent: Applebot-Extended
Allow: /

User-agent: CCBot
Allow: /

User-agent: Bytespider
Allow: /

User-agent: Amazonbot
Allow: /

User-agent: Meta-ExternalAgent
Allow: /

User-agent: cohere-ai
Allow: /

User-agent: YouBot
Allow: /

Sitemap: ${SITE}/sitemap.xml
Host: www.dispensary.reviews
`);

// sitemap.xml — the root, every state explore page, every Select listing.
const today = new Date().toISOString().slice(0, 10);
const urls = [
  { loc: SITE + '/', prio: '1.0', freq: 'daily' },
  { loc: SITE + '/#explore', prio: '0.9', freq: 'daily' },
  { loc: SITE + '/#quiz', prio: '0.7', freq: 'monthly' },
  { loc: SITE + '/#state-laws', prio: '0.8', freq: 'weekly' },
  { loc: SITE + '/#how-it-works', prio: '0.6', freq: 'monthly' },
  { loc: SITE + '/#faqs', prio: '0.7', freq: 'monthly' },
  { loc: SITE + '/#about', prio: '0.5', freq: 'yearly' },
  { loc: SITE + '/#for-dispensaries', prio: '0.6', freq: 'monthly' },
  { loc: SITE + '/legal/terms/', prio: '0.3', freq: 'yearly' },
  { loc: SITE + '/legal/privacy/', prio: '0.3', freq: 'yearly' },
  // Pretty URLs for every state — served by the pre-rendered pages
  // at dist/state/<code>/index.html. These are what Google indexes.
  ...D.states.map(s => ({ loc: SITE + '/state/' + s.c.toLowerCase() + '/', prio: '0.8', freq: 'weekly' })),
  // Pretty URLs for every listing — served by the pre-rendered pages
  // at dist/dispensary/<slug>/index.html.
  ...D.listings.map(l => ({ loc: SITE + '/dispensary/' + l.id + '/', prio: l.prem ? '0.9' : l.sel ? '0.7' : '0.5', freq: 'weekly' })),
  // City index hub + hand-researched city guides at pretty URLs
  { loc: SITE + '/city/', prio: '0.9', freq: 'weekly' },
  { loc: SITE + '/city/denver/', prio: '0.8', freq: 'monthly' },
  ...builtCities.map(c => ({ loc: SITE + c.url, prio: '0.75', freq: 'monthly' })),
  // Long-tail lightweight city directory pages
  ...builtCityDirs.map(c => ({ loc: SITE + c.url, prio: '0.5', freq: 'monthly' })),
];
fs.writeFileSync(path.join(out, 'sitemap.xml'),
  '<?xml version="1.0" encoding="UTF-8"?>\n' +
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
  urls.map(u => `<url><loc>${u.loc}</loc><lastmod>${today}</lastmod><changefreq>${u.freq}</changefreq><priority>${u.prio}</priority></url>`).join('\n') +
  '\n</urlset>\n');

// llms.txt — short AI-crawler summary. https://llmstxt.org
fs.writeFileSync(path.join(out, 'llms.txt'),
`# Dispensary.Reviews

> Dispensary.Reviews is a national directory of **licensed** recreational, medical and hemp cannabis dispensaries across all 50 U.S. states, with a map-forward interface and verified Select profiles.

## About

Dispensary.Reviews lists only dispensaries licensed by state regulators. For every state we show which categories are legal — recreational (adult-use), medical, or hemp-derived CBD — plus a plain-language summary of state cannabis laws. Searching is free for shoppers; dispensaries can claim their listing for free and upgrade to Select (verified profile, phone, products, amenities) or Premium (Featured placement).

## Directory

- [Home — find dispensaries by state and type](${SITE}/)
- [Explore all dispensaries on an interactive map](${SITE}/#explore)
- [Explore by state](${SITE}/#state-laws)
- [Dispensary Match Quiz](${SITE}/#quiz)
- [Cannabis laws by state](${SITE}/#state-laws)
- [How Dispensary.Reviews works](${SITE}/#how-it-works)
- [Frequently asked questions](${SITE}/#faqs)
- [About Dispensary.Reviews](${SITE}/#about)
- [Plans & pricing for dispensaries](${SITE}/#for-dispensaries)

## State pages

${D.states.map(s => `- [${s.n} dispensaries (${s.st})](${SITE}/state/${s.c.toLowerCase()}/)`).join('\n')}

## Full data

For a complete machine-readable listing of every dispensary in the directory, see [llms-full.txt](${SITE}/llms-full.txt).
`);

// llms-full.txt — the entire directory in a dense, LLM-friendly plain-text format.
const legalName = st => ({ rec: 'recreational (adult-use) and medical sales legal', med: 'medical only', hemp: 'hemp/CBD only' }[st] || 'status unknown');
const lines = [
  '# Dispensary.Reviews — Full Directory',
  '',
  `> Last updated: ${today}. ${D.listings.length} listings across ${D.states.length} U.S. states.`,
  '',
  '## How to read this file',
  '',
  'Each listing is one block with the dispensary name, address, categories (Recreational / Medical / Hemp), phone when known, hours when known, and the source used to verify it. A ★ marks a Select (verified) listing; a ★★ marks a Premium (Featured) listing. Blocks are grouped by state.',
  '',
];
for (const state of [...D.states].sort((a, b) => a.n.localeCompare(b.n))) {
  const stLs = D.listings.filter(l => l.s === state.c);
  if (!stLs.length) continue;
  lines.push(`## ${state.n} (${state.c})`);
  lines.push('');
  lines.push(`**Legal status:** ${legalName(state.st)}. ${state.note || ''}`.trim());
  lines.push('');
  stLs.sort((a, b) => (b.prem || 0) - (a.prem || 0) || (b.sel || 0) - (a.sel || 0) || a.n.localeCompare(b.n));
  for (const l of stLs) {
    const star = l.prem ? ' ★★ Premium' : l.sel ? ' ★ Select' : '';
    lines.push(`### ${l.n} — ${l.c}, ${l.s}${star}`);
    lines.push(`- URL: ${SITE}/dispensary/${l.id}/`);
    lines.push(`- Address: ${l.a}, ${l.c}, ${l.s}${l.z ? ' ' + l.z : ''}`);
    lines.push(`- Categories: ${l.cats.map(c => TYPES[c]).join(', ')}`);
    if (l.ph) lines.push(`- Phone: ${l.ph}`);
    if (l.hrs) lines.push(`- Hours: ${l.hrs}`);
    if (l.web) lines.push(`- Website: ${l.web}`);
    if (l.prod && l.prod.length) lines.push(`- Products: ${l.prod.join(', ')}`);
    if (l.am && l.am.length) lines.push(`- Amenities: ${l.am.join(', ')}`);
    if (l.pay && l.pay.length) lines.push(`- Payment: ${l.pay.join(', ')}`);
    if (l.desc) lines.push(`- About: ${l.desc}`);
    lines.push(`- Source: ${l.src}`);
    lines.push('');
  }
}
fs.writeFileSync(path.join(out, 'llms-full.txt'), lines.join('\n'));

// Report
let files = 0, bytes = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else { files++; bytes += fs.statSync(p).size; }
  }
})(out);
console.log(`Built dist/ — ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
console.log(`SEO: robots.txt, sitemap.xml (${urls.length} urls), llms.txt, llms-full.txt`);
