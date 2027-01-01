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

for (const f of ['index.html', 'data.js']) {
  if (!fs.existsSync(path.join(out, f))) {
    console.error(`Build failed: missing ${f}`);
    process.exit(1);
  }
}

// GitHub Pages: skip Jekyll processing; SPA fallback for 404s.
fs.writeFileSync(path.join(out, '.nojekyll'), '');
fs.writeFileSync(path.join(out, '404.html'), fs.readFileSync(path.join(out, 'index.html'), 'utf8')
  .replace(/<meta name="robots"[^>]*>\s*/ig, '').replace(/<\/title>/i, '</title>\n<meta name="robots" content="noindex,follow">'));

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
`
  // A crawler that has its own group ignores the * group, so the private-path
  // exclusions are repeated in every named group.
  .replace(/(User-agent: (?!\*)[^\r\n]+\r?\nAllow: \/\r?\n)/g, '$1Disallow: /checkout\nDisallow: /admin/\nDisallow: /dashboard/\nDisallow: /auth/\nDisallow: /api/\n'));

// sitemap.xml + chunked child sitemaps are written by scripts/generate-sitemap.js
// after the build finishes so the generator can enumerate the final dist/ tree.
const today = new Date().toISOString().slice(0, 10);

// ai-catalog.json: counts follow the data and the pages on disk.
{
  const f = path.join(out, 'ai-catalog.json');
  const cat = JSON.parse(fs.readFileSync(f, 'utf8'));
  const n = k => D.listings.filter(l => l.cats.includes(k)).length;
  const w = {}; new Function('window', fs.readFileSync(path.join(out, 'data-hemp.js'), 'utf8'))(w);
  const hemp = (w.__HEMP || []).length, lic = D.listings.filter(l => !l.cats.includes('hemp')).length;
  const dirs = k => fs.readdirSync(path.join(__dirname, '..', 'site', k)).filter(x => fs.existsSync(path.join(__dirname, '..', 'site', k, x, 'index.html'))).length;
  for (const t of cat.content_types) {
    if (t.type === 'directory_listing') { t.count = lic + hemp; t.subtypes = { recreational_dispensary: n('rec'), medical_dispensary: n('med'), hemp_smoke_or_vape_shop: hemp }; }
    if (t.type === 'city_guide') t.count = dirs('city');
    if (t.type === 'cannabis_trail') t.count = dirs('trail');
  }
  fs.writeFileSync(f, JSON.stringify(cat, null, 2) + '\n');
}

// llms.txt — short AI-crawler summary. https://llmstxt.org
// Enumerate city guides and cannabis trails from disk so this file is a true
// index of every top-level editorial surface AI engines can cite.
const cityGuides = fs.readdirSync(path.join(__dirname, '..', 'site', 'city'))
  .filter(n => !n.startsWith('_') && !n.endsWith('.html') &&
               fs.existsSync(path.join(__dirname, '..', 'site', 'city', n, 'index.html')) &&
               fs.statSync(path.join(__dirname, '..', 'site', 'city', n)).isDirectory() &&
               !['alaska','massachusetts','nebraska','new-jersey','oregon','south-dakota'].includes(n))
  .sort();
const cannabisTrails = fs.readdirSync(path.join(__dirname, '..', 'site', 'trail'))
  .filter(n => !n.startsWith('_') && !n.endsWith('.html') &&
               fs.existsSync(path.join(__dirname, '..', 'site', 'trail', n, 'index.html')) &&
               fs.statSync(path.join(__dirname, '..', 'site', 'trail', n)).isDirectory())
  .sort();
const titleCase = s => s.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');

fs.writeFileSync(path.join(out, 'llms.txt'),
`# Dispensary.Reviews

> Dispensary.Reviews is a national directory of recreational and medical cannabis dispensaries and hemp/CBD shops across all 50 U.S. states, with a map-forward interface and verified Select profiles.

## About

Listings are compiled from public business listings and licensing records. Confirm a store’s license with the state regulator before you visit. For every state we show which categories are legal — recreational (adult-use), medical, or hemp-derived CBD — plus a plain-language summary of state cannabis laws. Searching is free for shoppers; dispensaries can claim their listing for free and upgrade to Select (verified profile, phone, products, amenities) or Premium (Featured placement).

## Catalog size

- ${D.listings.length.toLocaleString()} dispensary and hemp/CBD retailer listings across ${D.states.length} U.S. states
- ${cityGuides.length} annual city cannabis guides at /city/<slug>/
- ${cannabisTrails.length} cannabis trail travel companions at /trail/<slug>/

## Directory

- [Home — find dispensaries by state and type](${SITE}/)
- [Browse all city guides](${SITE}/city/)
- [Browse all cannabis trails](${SITE}/trails/)
- [Cannabis laws by state](${SITE}/state-laws/)
- [Licensed dispensaries by state, with sources](${SITE}/licensed-dispensaries-by-state/)

## State pages

${D.states.map(s => `- [${s.n} dispensaries (${s.st})](${SITE}/dispensaries/${s.c.toLowerCase()}/)`).join('\n')}

## How to buy, by state

${D.states.map(s => `- [How to buy cannabis in ${s.n}](${SITE}/guides/${s.c.toLowerCase()}/how-to-buy/)`).join('\n')}

## City cannabis guides (${cityGuides.length})

${cityGuides.map(s => `- [${titleCase(s)} cannabis guide](${SITE}/city/${s}/)`).join('\n')}

## Cannabis trails (${cannabisTrails.length})

${cannabisTrails.map(s => `- [${titleCase(s)} cannabis trail](${SITE}/trail/${s}/)`).join('\n')}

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
  'Each listing is one block with the dispensary name, address, categories (Recreational / Medical / Hemp), phone when known, hours when known, and its source where one is recorded. A ★ marks a Select (verified) listing; a ★★ marks a Premium (Featured) listing. Blocks are grouped by state.',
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
    lines.push(`- Address: ${[l.a, l.c, l.s + (l.z ? ' ' + l.z : '')].filter(Boolean).join(', ')}`);
    lines.push(`- Categories: ${l.cats.map(c => TYPES[c]).join(', ') || 'Not confirmed'}`);
    if (l.ph) lines.push(`- Phone: ${l.ph}`);
    if (l.hrs) lines.push(`- Hours: ${l.hrs}`);
    if (l.web) lines.push(`- Website: ${l.web}`);
    if (l.prod && l.prod.length) lines.push(`- Products: ${l.prod.join(', ')}`);
    if (l.am && l.am.length) lines.push(`- Amenities: ${l.am.join(', ')}`);
    if (l.pay && l.pay.length) lines.push(`- Payment: ${l.pay.join(', ')}`);
    if (l.desc) lines.push(`- About: ${l.desc}`);
    if (l.src) lines.push(`- Source: ${l.src}`);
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
console.log(`SEO: robots.txt, llms.txt, llms-full.txt (sitemap is generated separately after the build)`);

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
  // Unify horizontal spacing across both layout generations. These pages mix section
  // containers at varying nesting depth: a section may be a direct <body> child or sit
  // inside one or even two <div class="wrap">; colored bands may be full-bleed at body
  // level OR nested inside a .wrap; and the reading column (.narrow) appears at several
  // depths. Any padded ancestor stacks, so text landed on three different left edges
  // (134 / 158 / 182 px at 1440). The model below forces ONE 1140-centered column
  // (1140 − 48 = 1092 content, box-sizing:border-box is global) by giving the 24px
  // gutter to exactly the OUTERMOST block and collapsing everything nested below it.
  // This is an override layer sitting on top of two hand-authored CSS generations, some
  // of whose own selectors (e.g. newer-gen `.sec.narrow{padding:52px 0}`, specificity
  // 0,0,2,0) out-rank a plain `body>.sec`. The horizontal gutter / width declarations
  // below therefore carry !important so the one-column model wins everywhere; vertical
  // padding, colors and the two-column splits' internals are left untouched.
  // A) The single gutter + centered 1140 column: the outermost block of each section,
  //    a direct child of <body> — a .wrap, a bare .sec, or a two-column .split.
  'body>.wrap,body>.sec,body>.split{max-width:1140px!important;margin-left:auto!important;margin-right:auto!important;padding-left:24px!important;padding-right:24px!important}' +
  // B) Full-bleed body-level bands keep their edge-to-edge background; the gutter moves
  //    to the band's inner block so its text aligns to the SAME column as everything else.
  'body>.band{max-width:none!important;margin-left:0!important;margin-right:0!important;padding-left:0!important;padding-right:0!important}' +
  'body>.band>.narrow,body>.band>.wrap,body>.band#trail-map>div{max-width:1140px!important;margin-left:auto!important;margin-right:auto!important;padding-left:24px!important;padding-right:24px!important}' +
  // C) Any wrap / narrow / sec / band nested BELOW the outermost gutter adds no further
  //    horizontal space and fills its parent — so double-nested wraps, inner reading
  //    columns and bands-inside-a-wrap never double- or triple-indent the text.
  //    (Band selectors target only depths BELOW the band's direct child, so they never
  //    cancel rule B's gutter on a body-level band's own inner .narrow / .wrap.)
  'body>.wrap .wrap,body>.wrap .narrow,body>.wrap .sec,body>.wrap .band,body>.sec .narrow,body>.sec .wrap,body>.split .wrap,body>.split .narrow,body>.band>.wrap .narrow,body>.band>.narrow .narrow{max-width:none!important;margin-left:0!important;margin-right:0!important;padding-left:0!important;padding-right:0!important}' +
  // E) A third primitive (billings, wilmington) puts the column in a .wrap nested one
  //    level inside a body-level <section> (plain, .band or .band-gold) at 1180px/28px
  //    (guide) or 1100px (trail) — rules A/B/C miss it because the .wrap is not a direct
  //    body child. Normalize that inner column to the standard 1140/24. (More specific
  //    B/C rules keep winning on the other generations, e.g. Denver map body>.sec>.wrap.)
  'body>section>.wrap{max-width:1140px!important;margin-left:auto!important;margin-right:auto!important;padding-left:24px!important;padding-right:24px!important}' +
  // F) Content fills the column — no sub-column reading cap that leaves a right-hand
  //    gutter. .lede intro lines are capped at 720px (540 on billings/wilmington) and
  //    some content boxes carry an inline max-width:720px (e.g. the pre-trip checklist
  //    card); both left-align and strand ~370px of white on the right. Let them fill the
  //    1092px column like the hero. (Grid CELLS keep their width — they have no such cap.)
  '.lede,.sub{max-width:none!important}' +
  '[style*="max-width:720px"],[style*="max-width: 720px"]{max-width:none!important}' +
  // Equal-height cards: grid children share the tallest card's height so rows align.
  '.timeline,.cards,.profs{align-items:stretch}' +
  '.timeline>.tev,.cards>.card,.profs>.prof{height:100%}' +
  // D) Vertical rhythm. Every .sec / .band carries a 56px bottom margin. Between two
  //    full-bleed same-color bands (e.g. Denver History + Deep Dive, both #eef6f7) that
  //    margin is a strip of white PAGE background between two colored blocks — it reads
  //    as a glitch. Collapse the gap so consecutive bands sit flush, and tighten the
  //    inter-section gap overall so the page breathes without large white voids.
  'body>.sec,body>.band{margin-bottom:34px}' +
  //    Flush ANY band immediately followed by a band — at any nesting depth and across
  //    both color-class conventions (.band / .band.gold / .band-gold) — so two full-bleed
  //    color blocks never show a white page stripe between them (covers Denver History+
  //    Deep Dive, billings band->band-gold, the nested new-haven trail bands).
  '.band:has(+.band),.band:has(+.band-gold),.band-gold:has(+.band),.band-gold:has(+.band-gold){margin-bottom:0!important}' +
  // G) Phones: nothing may be wider than the screen. Walking-distance strips drop their 164px
  //    side margins, long URLs wrap, and wide bar charts scroll inside their own box.
  '@media(max-width:700px){.itin>div:not(.row),.itin .hop,.itin .row+div{margin-left:0!important;margin-right:0!important}.itin,.itin .row{grid-template-columns:minmax(0,1fr)!important}.card p,.card a,.card h3,.card b,p>a,p>b,li>a,dd{overflow-wrap:anywhere}table *{overflow-wrap:normal!important}.card{min-width:0}p,li{overflow-wrap:break-word}.chart{overflow-x:auto}.chart:has(.bar-l) .bars{min-width:660px}}' +
  '</style>';
// Older Guides use the .chart markup but never got its CSS, so the sales chart showed as bare text.
const CHART_STD = '<style id="dr-chart-std">' +
  '.chart{background:#fff;border:1px solid #e5e7eb;border-radius:14px;padding:22px 24px;margin:14px 0 0}' +
  '.chart .row{display:grid;grid-template-columns:86px 1fr 90px;align-items:center;gap:14px;padding:6px 0}' +
  '.chart .row .yr{font:700 13px Inter;color:#333121}' +
  '.chart .row .bar{background:#eef6f7;border-radius:6px;height:16px;overflow:hidden}' +
  '.chart .row .bar span{display:block;height:100%;background:#81b2b2;border-radius:6px}' +
  '.chart .row.lt .bar span{background:#026873}' +
  '.chart .row .amt{text-align:right;font:700 13.5px Inter;color:#026873}' +
  '.chart-note{font-size:12.5px;color:#374151;margin:12px 0 0}' +
  '@media(max-width:700px){.chart .row{grid-template-columns:72px 1fr 64px;gap:10px}}' +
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
      const bareChart = html.includes('class="chart"') && !/\.chart[ ,{]/.test(html);
      fs.writeFileSync(p, html.replace('</head>', LAYOUT_STD + (bareChart ? CHART_STD : '') + '</head>'));
      spaced++;
    }
  }
})(out);
console.log(`Layout normalization: equal-height rules on ${spaced} guide/trail page${spaced === 1 ? '' : 's'}`);

// ---------- Related links + canonical host on city Guides and Trails ----------
// Build-time only; source pages are untouched. Two things:
// 1. Some older Guides carry https://www.dispensary.reviews in canonical / og:url / JSON-LD.
//    www redirects to the apex, so a www canonical points search engines at a redirect.
// 2. Most Guides and Trails had no link to their state directory, state how-to-buy page,
//    state guide/trail index or sibling cities. A small nav block before the footer adds
//    them and covers every future city automatically.
{
  const { REGIONS: RG, CITIES_BY_STATE: CBS, CITY_ALIAS: CA } = regionPages;
  const stName = { DC: 'Washington DC' }; for (const st of D.states) stName[st.c] = st.n;
  const regionOf = {}; for (const [rs, r] of Object.entries(RG)) for (const c of r.states) regionOf[c] = rs;
  const slugState = {}, slugLabel = {};
  const label = (c) => c.split('-').map(w => (w === 'st' || w === 'saint') && c !== 'saint-paul' ? 'St.' : w.charAt(0).toUpperCase() + w.slice(1)).join(' ');
  for (const [code, cs] of Object.entries(CBS)) for (const c of cs) {
    const t = CA[code + ':' + c] || c; slugState[t] = code; slugLabel[t] = label(c);
  }
  const has = (kind, slug) => fs.existsSync(path.join(out, kind, slug, 'index.html'));
  let related = 0, canon = 0, vendored = 0;
  // /vendor/* is served with a one-year immutable cache, so each script URL carries a hash of
  // its content; otherwise browsers keep running an old copy after the file changes.
  const ver = (rel) => { try { return require('crypto').createHash('sha1').update(fs.readFileSync(path.join(out, rel))).digest('hex').slice(0, 10); } catch (e) { return '0'; } };
  const HERO_V = ver('vendor/dr-heromap.js'), PINS_V = ver('vendor/leaflet/dr-pins.js');
  for (const kind of ['city', 'trail']) {
    const base = path.join(out, kind);
    if (!fs.existsSync(base)) continue;
    for (const slug of fs.readdirSync(base)) {
      const p = path.join(base, slug, 'index.html');
      if (!fs.existsSync(p)) continue;
      let html = fs.readFileSync(p, 'utf8');
      const before = html;
      if (html.includes('https://www.dispensary.reviews')) { html = html.split('https://www.dispensary.reviews').join('https://dispensary.reviews'); canon++; }
      // Hero map: fill the panel, drag/zoom, pin names on hover (site/vendor/dr-heromap.js).
      if (!html.includes('/vendor/dr-heromap.js') && html.includes('</body>')) {
        const k = html.lastIndexOf('</body>');
        html = html.slice(0, k) + '<script defer src="/vendor/dr-heromap.js?v=' + HERO_V + '"></script>' + html.slice(k);
      }
      // Serve Leaflet from this site instead of unpkg: one less third-party host that a
      // visitor's network can block or stall (the map stays blank when it does). The files
      // in site/vendor/leaflet are the unmodified 1.9.4 release; their SHA-256 matches the
      // integrity values the pages pin, which are dropped here because the copy is same-origin.
      if (html.includes('https://unpkg.com/leaflet@1.9.4/dist/')) {
        html = html.replace(/<(?:link|script)\b[^>]*https:\/\/unpkg\.com\/leaflet@1\.9\.4\/dist\/[^>]*>/g, (t) => t
          .replace('https://unpkg.com/leaflet@1.9.4/dist/', '/vendor/leaflet/')
          .replace(/\s+integrity="[^"]*"/, '').replace(/\s+crossorigin(="[^"]*")?/, ''));
        // Standard listing-page pins and hover labels (site/vendor/leaflet/dr-pins.js), loaded right after Leaflet.
        if (!html.includes('/vendor/leaflet/dr-pins.js')) html = html.replace(/(<script\b[^>]*\/vendor\/leaflet\/leaflet\.js[^>]*><\/script>)/, '$1<script defer src="/vendor/leaflet/dr-pins.js?v=' + PINS_V + '"></script>');
        vendored++;
      }
      const code = slugState[slug];
      if (code && !html.includes('id="dr-related"')) {
        const lc = code.toLowerCase(), sn = stName[code] || code, rg = regionOf[code];
        const city = slugLabel[slug];
        const links = [];
        if (kind === 'city' && has('trail', slug)) links.push(['/trail/' + slug + '/', city + ' Cannabis Trail']);
        if (kind === 'trail' && has('city', slug)) links.push(['/city/' + slug + '/', city + ' dispensary guide']);
        links.push(['/dispensaries/' + lc + '/', 'Licensed dispensaries in ' + sn]);
        links.push(['/guides/' + lc + '/how-to-buy/', 'How to buy cannabis in ' + sn]);
        if (rg) {
          links.push(['/guides/' + rg + '/' + lc + '/', sn + ' dispensary guides']);
          links.push(['/trails/' + rg + '/' + lc + '/', sn + ' cannabis trails']);
        }
        const sibs = (CBS[code] || []).map(c => CA[code + ':' + c] || c).filter(t => t !== slug && has(kind, t)).slice(0, 12)
          .map(t => ['/' + kind + '/' + t + '/', slugLabel[t] + (kind === 'city' ? ' dispensary guide' : ' Cannabis Trail')]);
        const link = (l) => '<a href="' + l[0] + '" style="color:#023E73;text-decoration:underline;font-weight:600;display:inline-block;padding:6px 0">' + l[1] + '</a>';
        const row = (ls) => '<p style="margin:8px 0 0;font-size:15px;display:flex;flex-wrap:wrap;gap:2px 24px">' + ls.map(link).join('') + '</p>';
        const block = '<nav id="dr-related" aria-label="More for ' + sn + '" style="background:#F4F7FA;border-top:1px solid #DCE4EC;padding:28px 24px;font-family:Inter,system-ui,sans-serif"><div style="max-width:1092px;margin:0 auto">' +
          '<h2 style="margin:0;font-size:18px;color:#012A4A">More for ' + sn + '</h2>' + row(links) +
          (sibs.length ? '<h2 style="margin:18px 0 0;font-size:18px;color:#012A4A">' + (kind === 'city' ? 'Other ' + sn + ' dispensary guides' : 'Other ' + sn + ' cannabis trails') + '</h2>' + row(sibs) : '') +
          '</div></nav>';
        const i = html.lastIndexOf('<footer');
        const j = i >= 0 ? i : html.lastIndexOf('</body>');
        if (j >= 0) { html = html.slice(0, j) + block + html.slice(j); related++; }
      }
      if (html !== before) fs.writeFileSync(p, html);
    }
  }
  console.log('Related-links block on ' + related + ' guide/trail pages; www host normalised on ' + canon + '; Leaflet served locally on ' + vendored);
}

// ---------- Mobile fixes for every static page (guides, trails, laws, strains, deals, states, legal, auth) ----------
// Measured at 390px wide: the city-guide compare dropdowns overflowed (~635px), the law/strain/deal
// headers' nav row overflowed (~520px), and nav/footer links were 15-17px tall tap targets.
const MOBILE_STD = '<style id="dr-mobile-std">@media(max-width:760px){' +
  '#compare-tool select{width:100%!important;max-width:100%!important;box-sizing:border-box}#compare-tool>div{flex-wrap:wrap}' +
  'select,input,textarea{max-width:100%}' +
  'header.top{flex-wrap:wrap;gap:6px 14px;padding:12px 16px!important}header.top .nav{flex-wrap:wrap;gap:0 16px}' +
  'header .nav a,header nav a,footer a,.foot a,.footer a{display:inline-block;padding:10px 0}' +
  'table{display:block;max-width:100%;overflow-x:auto}' +
  '}</style>';
let mobiled = 0;
(function mobilize(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { mobilize(p); continue; }
    if (!e.name.endsWith('.html')) continue;
    const rel = path.relative(out, p).split(path.sep).join('/');
    if (rel === 'index.html' || rel.startsWith('_')) continue; // the SPA carries its own mobile CSS
    const html = fs.readFileSync(p, 'utf8');
    if (html.includes('id="dr-mobile-std"') || !html.includes('</head>')) continue;
    fs.writeFileSync(p, html.replace('</head>', MOBILE_STD + '</head>'));
    mobiled++;
  }
})(out);
console.log(`Mobile fixes injected into ${mobiled} static page${mobiled === 1 ? '' : 's'}`);
