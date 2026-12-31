#!/usr/bin/env node
// Serve the full SPA at /dispensaries/<xx>/[<type>/] with per-state <title>,
// <meta description>, <link rel="canonical">, OG tags, and JSON-LD swapped
// into the head. The SPA's pathToHash() already routes these URLs to its
// explore view and its results() renderer already injects the state intro
// paragraph for Google (same intro users see once the SPA mounts).
//
// Why a full SPA copy per state URL instead of a slim shell + redirect?
//  - No flash/redirect; the page the user lands on IS the explore view.
//  - The URL stays `/dispensaries/<xx>/` for bookmarking and sharing.
//  - Google still reads the per-state title/description/canonical from the
//    initial HTML (no reliance on client-side updateSeo()).
//
// Catch-all rewrites don't fire on this Vercel deployment, so every state
// URL still needs to exist as a real file on disk.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SPA_FILE = path.join(ROOT, 'dist', 'index.html');
const OUT_ROOT = path.join(ROOT, 'dist', 'dispensaries');

if (!fs.existsSync(SPA_FILE)) {
  console.error('[state-pages] dist/index.html not found — run scripts/build.js first');
  process.exit(1);
}
// The shell's WebPage and Dataset nodes describe the homepage, so state pages
// keep only the site-wide Organization and WebSite nodes.
const SPA_HTML = fs.readFileSync(SPA_FILE, 'utf8').replace(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/, (all, json) => {
  const ld = JSON.parse(json);
  ld['@graph'] = ld['@graph'].filter(n => n['@type'] === 'Organization' || n['@type'] === 'WebSite');
  return `<script type="application/ld+json">${JSON.stringify(ld)}</script>`;
});

// Pull the states array from site/data.js (c, n, st, note).
const dataJs = fs.readFileSync(path.join(ROOT, 'site', 'data.js'), 'utf8');
const dm = dataJs.match(/window\.__DATA=(\{[\s\S]*\});?\s*$/);
if (!dm) {
  console.error('[state-pages] window.__DATA not found in site/data.js');
  process.exit(1);
}
const DATA = JSON.parse(dm[1]);
const STATES = DATA.states || [];
if (STATES.length < 50) {
  console.error('[state-pages] states array looks truncated:', STATES.length);
  process.exit(1);
}

// Listings that go into the static HTML of each state page. Only listings the
// page handler serves as indexable are linked (same list the sitemap uses).
const INDEXABLE = new Set(JSON.parse(fs.readFileSync(path.join(__dirname, 'indexable-listing-ids.json'), 'utf8')));
const hempWin = {};
new Function('window', fs.readFileSync(path.join(ROOT, 'site', 'data-hemp.js'), 'utf8'))(hempWin);
const byState = {};
const bucket = c => (byState[c] = byState[c] || { licensed: [], hemp: [] });
for (const l of DATA.listings) if (INDEXABLE.has(l.id)) bucket(l.s).licensed.push(l);
for (const l of hempWin.__HEMP || []) if (l.id && l.c && l.s) bucket(l.s).hemp.push(l);

// The verified per-state intro copy lives in the SPA; reuse it as is.
const introSrc = SPA_HTML.match(/const STATE_INTRO=(\{[\s\S]*?\n\});/);
if (!introSrc) {
  console.error('[state-pages] STATE_INTRO not found in dist/index.html');
  process.exit(1);
}
const STATE_INTRO = new Function('return ' + introSrc[1])();

const APP_PLACEHOLDER = /<main id="app">[\s\S]*?<\/main>/;
if (!APP_PLACEHOLDER.test(SPA_HTML)) {
  console.error('[state-pages] <main id="app"> not found in dist/index.html');
  process.exit(1);
}
const MAX_LINKS = 1000;

// Take one listing per city in turn so a capped list still covers every city.
function spread(cities, max) {
  const out = new Map();
  let n = 0;
  for (let i = 0, more = true; more && n < max; i++) {
    more = false;
    for (const [city, list] of cities) {
      if (i >= list.length || n >= max) continue;
      if (!out.has(city)) out.set(city, []);
      out.get(city).push(list[i]);
      n++;
      more = true;
    }
  }
  return out;
}

const TYPES = [
  { slug: '',             label: '' },
  { slug: 'recreational', label: 'Recreational' },
  { slug: 'medical',      label: 'Medical' },
  { slug: 'hemp',         label: 'Hemp & CBD' },
];

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function titleFor(state, typeLabel) {
  if (typeLabel) return `${typeLabel} Dispensaries in ${state.n} | Dispensary.Reviews`;
  return `${state.n} Cannabis Dispensaries | Dispensary.Reviews`;
}
// Keep in step with the state description in updateSeo() in site/index.html.
function descFor(state, typeLabel) {
  if (typeLabel) {
    if (typeLabel === 'Hemp & CBD') return `Browse hemp and CBD shops in ${state.n}, with addresses, maps and store details.`;
    return `Browse ${typeLabel.toLowerCase()} cannabis dispensaries in ${state.n}, with addresses, maps and store details.`;
  }
  return `Browse cannabis dispensaries in ${state.n}, with addresses, maps and store details.`;
}

// Build the extra <head> block we need to inject for each state: OG tags +
// JSON-LD. The <title>, <meta description>, and canonical are replaced
// in-place inside the existing SPA head.
function buildExtraHead(canonical, title, desc, state, typeLabel) {
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': [
      { '@type': 'ListItem', 'position': 1, 'name': 'Dispensary.Reviews', 'item': 'https://dispensary.reviews/' },
      { '@type': 'ListItem', 'position': 2, 'name': `${state.n} Dispensaries`, 'item': `https://dispensary.reviews/dispensaries/${state.c.toLowerCase()}/` },
      ...(typeLabel ? [{ '@type': 'ListItem', 'position': 3, 'name': `${typeLabel} Dispensaries in ${state.n}`, 'item': canonical }] : []),
    ],
  };
  const webpageLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': canonical + '#webpage',
    'name': title,
    'description': desc,
    'url': canonical,
    'inLanguage': 'en-US',
    'isPartOf': { '@id': 'https://dispensary.reviews/#site' },
  };
  return [
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${canonical}">`,
    `<meta property="og:type" content="website">`,
    `<meta property="og:site_name" content="Dispensary.Reviews">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<script type="application/ld+json" data-state-page>${JSON.stringify(webpageLd)}</script>`,
    `<script type="application/ld+json" data-state-page>${JSON.stringify(breadcrumbLd)}</script>`,
  ].join('\n');
}

// Static body: heading, intro and links to the state's listings grouped by
// city. The SPA replaces the contents of #app when it renders, so this is what
// crawlers and slow connections get before data.js has loaded.
function staticBody(state, typeSlug, typeLabel) {
  const b = byState[state.c] || { licensed: [], hemp: [] };
  const cat = { recreational: 'rec', medical: 'med' }[typeSlug];
  const list = typeSlug === 'hemp' ? b.hemp : cat ? b.licensed.filter(l => l.cats.includes(cat)) : b.licensed;
  const base = `/dispensaries/${state.c.toLowerCase()}/`;
  const cities = new Map();
  for (const l of [...list].sort((x, y) => (y.prem || 0) - (x.prem || 0) || x.n.localeCompare(y.n))) {
    const c = (l.c || 'Other').trim();
    if (!cities.has(c)) cities.set(c, []);
    cities.get(c).push(l);
  }
  const sorted = [...cities].sort((x, y) => x[0].localeCompare(y[0]));
  const shown = spread(sorted, MAX_LINKS);
  const heading = typeSlug === 'hemp' ? `Hemp & CBD Shops in ${state.n}` : typeLabel ? `${typeLabel} Dispensaries in ${state.n}` : `${state.n} Cannabis Dispensaries`;
  const intro = !typeSlug && STATE_INTRO[state.c];
  const nav = TYPES.filter(t => t.slug !== typeSlug)
    .map(t => `<a href="${base}${t.slug ? t.slug + '/' : ''}">${t.slug ? esc(t.label) : 'All dispensaries'}</a>`)
    .concat(`<a href="/guides/${state.c.toLowerCase()}/how-to-buy/">How to buy in ${esc(state.n)}</a>`).join(' &middot; ');
  const total = list.length;
  const count = !total ? `We have no listings of this type in ${esc(state.n)} yet.`
    : total > MAX_LINKS ? `Showing ${MAX_LINKS.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} listings, grouped by city.`
    : `${total.toLocaleString('en-US')} ${total === 1 ? 'listing' : 'listings'}, grouped by city.`;
  return '<main id="app"><div class="page">'
    + `<h1>${esc(heading)}</h1><p>${nav}</p>`
    + (state.note ? `<p>${esc(state.note)}</p>` : '')
    + (intro ? `<h2>${esc(intro.h)}</h2>` + intro.p.map(p => `<p>${esc(p)}</p>`).join('') : '')
    + `<p>${count}</p>`
    + `<details class="statelist" data-st="${state.c}" open style="max-width:1160px;margin:24px auto;padding:0 20px;content-visibility:auto"><summary style="cursor:pointer;font-weight:600">All ${esc(state.n)} listings by city</summary>`
    + [...shown].map(([city, ls]) => `<h3>${esc(city)}</h3><ul>` + ls.map(l => `<li><a href="/dispensary/${esc(l.id)}/">${esc(l.n)}</a></li>`).join('') + '</ul>').join('')
    + '</details></div></main>';
}

function renderStatePage(state, typeSlug, typeLabel) {
  const canonical = `https://dispensary.reviews/dispensaries/${state.c.toLowerCase()}/${typeSlug ? typeSlug + '/' : ''}`;
  const title = titleFor(state, typeLabel);
  const desc  = descFor(state, typeLabel);

  let html = SPA_HTML;

  // Replace <title>…</title> with per-state title.
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${esc(title)}</title>`);

  // Replace or insert <meta name="description" content="…">.
  if (/<meta[^>]+name=["']description["'][^>]*>/i.test(html)) {
    html = html.replace(/<meta[^>]+name=["']description["'][^>]*>/i, `<meta name="description" content="${esc(desc)}">`);
  } else {
    html = html.replace(/<\/title>/i, `</title>\n<meta name="description" content="${esc(desc)}">`);
  }

  // Replace or insert <link rel="canonical" href="…">.
  if (/<link[^>]+rel=["']canonical["'][^>]*>/i.test(html)) {
    html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${canonical}">`);
  } else {
    html = html.replace(/<\/title>/i, `</title>\n<link rel="canonical" href="${canonical}">`);
  }

  // Inject extra OG + JSON-LD just before </head>.
  const extraHead = buildExtraHead(canonical, title, desc, state, typeLabel);
  html = html.replace(/<\/head>/i, `${extraHead}\n</head>`);
  const body = staticBody(state, typeSlug, typeLabel);
  html = html.replace(APP_PLACEHOLDER, () => body);

  // A type page with no stores has nothing to rank; keep it out of the index.
  const b = byState[state.c] || { licensed: [], hemp: [] };
  const cat = { recreational: 'rec', medical: 'med' }[typeSlug];
  if (typeSlug && !(typeSlug === 'hemp' ? b.hemp : b.licensed.filter(l => l.cats.includes(cat))).length) {
    html = html.replace(/<meta name="robots"[^>]*>\s*/ig, '').replace(/<\/title>/i, '</title>\n<meta name="robots" content="noindex,follow">');
  }

  return html;
}

let written = 0;
for (const state of STATES) {
  const code = state.c.toLowerCase();
  for (const t of TYPES) {
    const dir = t.slug ? path.join(OUT_ROOT, code, t.slug) : path.join(OUT_ROOT, code);
    fs.mkdirSync(dir, { recursive: true });
    const outPath = path.join(dir, 'index.html');
    fs.writeFileSync(outPath, renderStatePage(state, t.slug, t.label));
    written++;
  }
}
console.log('[state-pages] wrote ' + written + ' full-SPA state pages across ' + STATES.length + ' states');
