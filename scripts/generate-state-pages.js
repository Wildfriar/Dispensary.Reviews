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
const SPA_HTML = fs.readFileSync(SPA_FILE, 'utf8');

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
function descFor(state, typeLabel) {
  if (typeLabel) {
    return `Find ${typeLabel.toLowerCase()} cannabis dispensaries in ${state.n}. Verified from the state regulator's active-license roster — hours, menus, phone numbers, and reviews.`;
  }
  return `Find licensed cannabis dispensaries in ${state.n}. Verified from the state regulator's active-license roster — hours, menus, phone numbers, and reviews.`;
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
    '@type': 'WebPage',
    'name': title,
    'description': desc,
    'url': canonical,
    'inLanguage': 'en-US',
    'isPartOf': { '@type': 'WebSite', 'name': 'Dispensary.Reviews', 'url': 'https://dispensary.reviews/' },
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
