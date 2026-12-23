#!/usr/bin/env node
// Pre-render /dispensaries/<xx>/[<type>/] static pages so Google can index them.
// Each file is a self-contained SEO shell with the state intro paragraph, then
// boots the SPA on the client so the page becomes fully interactive after load.
//
// Catch-all rewrites don't fire on this Vercel deployment, so the only
// reliable way to serve a given URL is as a real file on disk.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SPA = path.join(ROOT, 'site', 'index.html');
const OUT_ROOT = path.join(ROOT, 'dist', 'dispensaries');

const html = fs.readFileSync(SPA, 'utf8');

// Extract the STATE_INTRO literal and eval it.
const m = html.match(/const STATE_INTRO=(\{[\s\S]*?\n\});\n/);
if (!m) {
  console.error('[state-pages] STATE_INTRO literal not found in site/index.html');
  process.exit(1);
}
let STATE_INTRO;
try {
  // eslint-disable-next-line no-new-func
  STATE_INTRO = new Function('return ' + m[1] + ';')();
} catch (e) {
  console.error('[state-pages] failed to parse STATE_INTRO:', e.message);
  process.exit(1);
}

// Extract the states array (c, n, st, note) from site/data.js so we cover every
// state Dispensary.Reviews ships, not just the ones with intros. States without
// a hand-written intro get a minimal generic block so the URL still returns 200.
const dataJs = fs.readFileSync(path.join(ROOT, 'site', 'data.js'), 'utf8');
const dm = dataJs.match(/window\.__DATA=(\{[\s\S]*\});?\s*$/);
if (!dm) {
  console.error('[state-pages] window.__DATA not found in site/data.js');
  process.exit(1);
}
let DATA;
try {
  DATA = JSON.parse(dm[1]);
} catch (e) {
  console.error('[state-pages] failed to parse window.__DATA:', e.message);
  process.exit(1);
}
const STATES = DATA.states || [];
if (STATES.length < 50) {
  console.error('[state-pages] states array looks truncated:', STATES.length);
  process.exit(1);
}

const TYPES = [
  { slug: '',             label: '' },
  { slug: 'recreational', label: 'Recreational' },
  { slug: 'medical',      label: 'Medical' },
  { slug: 'hemp',         label: 'Hemp &amp; CBD' },
];

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function titleFor(state, typeLabel) {
  // Keep titles under ~60 chars so Google doesn't truncate with an ellipsis.
  if (typeLabel) return `${typeLabel} Dispensaries in ${state.n} | Dispensary.Reviews`;
  return `${state.n} Cannabis Dispensaries | Dispensary.Reviews`;
}
function descFor(state, typeLabel) {
  // Aim for ~140–165 chars — Google's sweet spot before truncation.
  if (typeLabel) {
    return `Find ${typeLabel.toLowerCase()} cannabis dispensaries in ${state.n}. Verified from the state regulator's active-license roster — hours, menus, phone numbers, and reviews.`;
  }
  return `Find licensed cannabis dispensaries in ${state.n}. Verified from the state regulator's active-license roster — hours, menus, phone numbers, and reviews.`;
}
function h1For(state, typeLabel) {
  if (typeLabel) return `${typeLabel} Dispensaries in ${state.n}`;
  return `Cannabis Dispensaries in ${state.n}`;
}

function renderIntro(state) {
  const intro = STATE_INTRO[state.c];
  if (intro) {
    return `<section class="sintro"><h2>${esc(intro.h)}</h2>${intro.p.map(p => `<p>${esc(p)}</p>`).join('')}</section>`;
  }
  // Fallback for states without a hand-written intro.
  const status = state.st === 'rec' ? 'adult-use (recreational) and medical' : state.st === 'med' ? 'medical cannabis' : 'hemp and CBD';
  return `<section class="sintro"><h2>Cannabis in ${esc(state.n)} at a glance</h2>`
    + `<p>${esc(state.n)} currently permits ${status} sales under state law${state.note ? `. ${esc(state.note)}` : '.'}</p>`
    + `<p>Use the map and listings below to find a licensed dispensary near you.</p></section>`;
}

function renderPage(state, typeSlug, typeLabel) {
  const canonical = `https://dispensary.reviews/dispensaries/${state.c.toLowerCase()}/${typeSlug ? typeSlug + '/' : ''}`;
  const title = titleFor(state, typeLabel.replace('&amp;', '&'));
  const desc  = descFor(state, typeLabel.replace('&amp;', '&'));
  const h1    = h1For(state, typeLabel);
  const intro = renderIntro(state);
  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    'itemListElement': [
      { '@type': 'ListItem', 'position': 1, 'name': 'Dispensary.Reviews', 'item': 'https://dispensary.reviews/' },
      { '@type': 'ListItem', 'position': 2, 'name': `${state.n} Dispensaries`, 'item': `https://dispensary.reviews/dispensaries/${state.c.toLowerCase()}/` },
      ...(typeLabel ? [{ '@type': 'ListItem', 'position': 3, 'name': `${typeLabel.replace('&amp;', '&')} Dispensaries in ${state.n}`, 'item': canonical }] : []),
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

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${canonical}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="Dispensary.Reviews">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico">
<link rel="preload" href="/data.js" as="script">
<script type="application/ld+json">${JSON.stringify(webpageLd)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>
<style>
body{margin:0;font-family:Inter,system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#1a1f2e;background:#fafbfc}
.wrap{max-width:1092px;margin:0 auto;padding:24px 20px}
.crumbs{font-size:13px;color:#5a6472;margin-bottom:10px}
.crumbs a{color:#2d6a4f;text-decoration:none}
.crumbs a:hover{text-decoration:underline}
h1{font-size:30px;line-height:1.2;margin:4px 0 6px;color:#0f1a2e}
.lede{font-size:15px;color:#4a5566;margin:0 0 22px;max-width:760px}
.sintro{margin:0 0 28px;padding:20px 22px;background:#fff;border:1px solid #e5e7eb;border-radius:12px;max-width:820px}
.sintro h2{font-size:19px;margin:0 0 10px;color:#0f1a2e}
.sintro p{font-size:14.5px;line-height:1.6;color:#2a3342;margin:0 0 12px}
.sintro p:last-child{margin-bottom:0}
.cta{display:inline-block;margin:0 0 24px;padding:11px 18px;background:#2d6a4f;color:#fff;text-decoration:none;border-radius:8px;font-weight:600;font-size:14.5px}
.cta:hover{background:#245a41}
.nojs{background:#fff3cd;border:1px solid #ffe69c;padding:12px 16px;border-radius:8px;color:#664d03;font-size:14px;margin-top:16px}
.nojs a{color:#2d6a4f}
@media (max-width:640px){h1{font-size:24px}.sintro{padding:16px 18px}}
</style>
</head>
<body>
<div class="wrap">
<nav class="crumbs" aria-label="Breadcrumb">
<a href="/">Home</a> › <a href="/dispensaries/${state.c.toLowerCase()}/">${esc(state.n)}</a>${typeLabel ? ' › ' + typeLabel : ''}
</nav>
<h1>${h1}</h1>
<p class="lede">${esc(desc)}</p>
${intro}
<a class="cta" href="/#explore-${state.c.toLowerCase()}${typeSlug ? '-' + typeSlug : ''}">Browse ${state.n}${typeLabel ? ' ' + typeLabel : ''} listings →</a>
<noscript><div class="nojs">Enable JavaScript and visit the live map at <a href="/">dispensary.reviews</a> to browse ${esc(state.n)} listings.</div></noscript>
</div>
</body>
</html>`;
}

let written = 0;
for (const state of STATES) {
  const code = state.c.toLowerCase();
  for (const t of TYPES) {
    const dir = t.slug ? path.join(OUT_ROOT, code, t.slug) : path.join(OUT_ROOT, code);
    fs.mkdirSync(dir, { recursive: true });
    const outPath = path.join(dir, 'index.html');
    fs.writeFileSync(outPath, renderPage(state, t.slug, t.label));
    written++;
  }
}
console.log('[state-pages] wrote ' + written + ' files across ' + STATES.length + ' states');
