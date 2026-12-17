// Builds the static site: copies site/ into dist/ and generates SEO files.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const root = path.join(__dirname, '..');
const src = path.join(root, 'site');
const out = path.join(root, 'dist');
const SITE = 'https://dispensary.reviews';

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

// Long-tail: lightweight city directory pages were previously pre-rendered
// for every city+state combo (~3,300 pages). To keep dist/ under Vercel
// Hobby's deployment limit they're now served through the SPA at /city/
// and the API; set BUILD_CITY_DIR=1 to opt back in for a larger host.
let builtCityDirs = [];
if (process.env.BUILD_CITY_DIR) {
  const cityDir = require('./generate-city-directory-pages.js');
  builtCityDirs = cityDir.main(out, D);
  console.log(`City directory pages: ${builtCityDirs.length} pages`);
} else {
  console.log('City directory pages: skipped (set BUILD_CITY_DIR=1 to generate)');
}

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
Disallow: /admin/
Disallow: /dashboard/
Disallow: /auth/
Disallow: /api/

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

User-agent: Claude-SearchBot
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
`);

// sitemap.xml — the root, every state explore page, every Select listing.
const today = new Date().toISOString().slice(0, 10);
const urls = [
  { loc: SITE + '/', prio: '1.0', freq: 'daily' },
  { loc: SITE + '/legal/terms/', prio: '0.3', freq: 'yearly' },
  { loc: SITE + '/legal/privacy/', prio: '0.3', freq: 'yearly' },
  // Pretty URLs for every state — served by the pre-rendered pages
  // at dist/state/<code>/index.html. These are what Google indexes.
  ...D.states.map(s => ({ loc: SITE + '/state/' + s.c.toLowerCase() + '/', prio: '0.8', freq: 'weekly' })),
  // Every listing gets a pretty URL in the sitemap; Vercel rewrites
  // /dispensary/<slug>/ to /index.html for the ones without a pre-rendered
  // static page, and the SPA + /api/dispensary render the detail view.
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
- [Browse dispensaries by city](${SITE}/city/)
- [Cannabis laws by state](${SITE}/laws/)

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

// ---- Cache-busting ----
// data.js / payment-config.js / spa-auth.js etc. are served with a one-year
// `immutable` Cache-Control (see vercel.json), so without this a browser keeps
// the old copy forever after a deploy. Stamp every first-party .js/.css
// reference in the built HTML with ?v=<build id>; a new deploy = a new URL =
// an automatic cache miss, no manual history-clearing. Absolute URLs (CDN,
// unpkg) are skipped because the pattern forbids ':'. Refs that already carry a
// query (?, #) are left alone.
const BUILD_ID = (process.env.VERCEL_GIT_COMMIT_SHA || '').slice(0, 8) || Date.now().toString(36);
let versioned = 0;
(function bust(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) bust(p);
    else if (e.name.endsWith('.html')) {
      const html = fs.readFileSync(p, 'utf8');
      const next = html.replace(/\b(src|href)="(\/?[^":?#]+\.(?:js|css|mjs))"/g,
        (m, attr, ref) => `${attr}="${ref}?v=${BUILD_ID}"`);
      if (next !== html) { fs.writeFileSync(p, next); versioned++; }
    }
  }
})(out);
console.log(`Cache-bust: stamped asset refs in ${versioned} HTML file${versioned === 1 ? '' : 's'} (build ${BUILD_ID})`);

// Inject the Google Maps key from env into every HTML page that opts in with
// the <!--GMAPS_KEY--> placeholder, exposing it as window.GMAPS_KEY. Runs
// LAST so prerendered + generated pages all get it. If the env var is unset
// (local dev without a key), the tag collapses to empty and Street View just
// stays hidden — site still works.
const GKEY = process.env.GOOGLE_MAPS_KEY || '';
const gkeyTag = GKEY ? `<script>window.GMAPS_KEY=${JSON.stringify(GKEY)};</script>` : '';
let keyed = 0;
(function injectKey(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) injectKey(p);
    else if (e.name.endsWith('.html')) {
      const html = fs.readFileSync(p, 'utf8');
      if (html.includes('<!--GMAPS_KEY-->')) {
        fs.writeFileSync(p, html.replace('<!--GMAPS_KEY-->', gkeyTag));
        keyed++;
      }
    }
  }
})(out);
console.log(`Google Maps key injected into ${keyed} page${keyed === 1 ? '' : 's'}${GKEY ? '' : ' (env GOOGLE_MAPS_KEY empty — Street View disabled)'}`);

// ---- Shared layout normalization across every City Guide + Cannabis Trail ----
// Every section's content uses the full content-column width (same left/right
// spacing as the hero / first section) — no artificial reading-measure cap, so
// body sentences fill the line instead of wrapping early with a right-hand gutter.
// This injection keeps ONLY the cross-cutting equal-height rule: grid children
// (timeline events, card grids, dispensary-profile cards) share the tallest card's
// height so rows align at the bottom. (Grid stretch is the default; declared here
// for safety and to cover any flex context across the two layout generations.)
// Appended at build time, scoped to /city/** and /trail/**; source bytes, parity
// checks and section counts are unaffected. Fully reversible — delete this block.
const LAYOUT_STD = '<style id="dr-layout-std">' +
  // Unify horizontal spacing. These pages mix section containers: some sections sit
  // inside <div class="wrap"> (1140px), some are bare <section> at body level (were
  // full-bleed, edge to edge), some wrap their own content, and colored bands are
  // full-bleed with an inner .narrow. Normalize ALL of them to the SAME centered
  // 1140px content column (matching .wrap / the hero), so every section shares the
  // same left/right spacing. (box-sizing:border-box is set globally, so 1140 − 48
  // padding = 1092 content everywhere.)
  // 1) Bare body-level sections -> behave like .wrap (centered 1140, 24px gutters).
  'body>.sec,body>.split{max-width:1140px;margin-left:auto;margin-right:auto;padding-left:24px;padding-right:24px}' +
  // 2) A .wrap nested INSIDE a section must not double up — its parent now controls width.
  '.sec>.wrap{max-width:none;padding-left:0;padding-right:0}' +
  // 3) The narrow reading column (section-level and band-inner) matches the wrap width.
  '.narrow{max-width:1140px}' +
  // Equal-height cards: grid children share the tallest card's height so rows align.
  '.timeline,.cards,.profs{align-items:stretch}' +
  '.timeline>.tev,.cards>.card,.profs>.prof{height:100%}' +
  '</style>';
let spaced = 0;
(function standardize(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) standardize(p);
    else if (e.name.endsWith('.html')) {
      const rel = path.relative(out, p).split(path.sep).join('/');
      if (!/^(city|trail)\//.test(rel)) continue;
      const html = fs.readFileSync(p, 'utf8');
      if (html.includes('id="dr-layout-std"') || !html.includes('</head>')) continue;
      fs.writeFileSync(p, html.replace('</head>', LAYOUT_STD + '</head>'));
      spaced++;
    }
  }
})(out);
console.log(`Layout normalization: equal-height rules on ${spaced} guide/trail page${spaced === 1 ? '' : 's'}`);
