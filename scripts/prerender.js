// Pre-renders a lightweight SEO-friendly HTML page for every dispensary
// listing at /dispensary/<slug>/index.html, and a state page for every
// U.S. state at /state/<code>/index.html. Each page carries a canonical
// pretty URL, per-page JSON-LD, the full listing content as crawlable
// HTML, the top nav/footer, and a prominent "Open on interactive map"
// button that takes the viewer into the SPA at the matching #d-<id>
// route. These static pages are what Google / Bing / AI crawlers index;
// the SPA at / is what humans actually use after they click through.
const fs = require('fs');
const path = require('path');

const SITE = 'https://dispensary.reviews';
const TYPES = { rec: 'Recreational', med: 'Medical', hemp: 'Hemp & CBD' };
const LEGAL = {
  rec: 'Recreational (adult-use) and medical sales legal',
  med: 'Medical use only',
  hemp: 'Hemp / CBD only',
};

// Deterministic storefront stock image (mirrors site/index.html's stock()).
const hh = x => { let h = 7; for (const c of x) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };
function stockImg(l) {
  if (l.img) return 'img/' + l.img + '.jpg';
  const h = hh(l.id);
  const n = l.cats.includes('hemp') && l.cats.length === 1
    ? 'h' + (1 + h % 8)
    : (h % 3 === 0 ? 'p' + (1 + h % 8) : 's' + (1 + h % 10));
  return 'img/' + n + '.jpg';
}

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const money = n => '$' + n.toFixed(2).replace(/\.00$/, '');

function slugOf(l) { return l.id; }

// Shared head: brand meta + fonts + the one tiny stylesheet below.
function head({ title, desc, canonical, ogImg, jsonLd, robots }) {
  const img = ogImg || (SITE + '/img/u_phone.jpg');
  const robotsMeta = robots || 'index, follow, max-image-preview:large, max-snippet:-1';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robotsMeta}">
<meta name="theme-color" content="#026873">
<link rel="canonical" href="${esc(canonical)}">
<meta property="og:type" content="article">
<meta property="og:site_name" content="Dispensary.Reviews">
<meta property="og:url" content="${esc(canonical)}">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${esc(img)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(img)}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23FFBE0B'/%3E%3Cpath d='M26 10 14 22 8 16l2-2 4 4L24 8z' fill='%23fff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.5 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--teal);text-decoration:none}
a:hover{text-decoration:underline}
.top{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;z-index:10}
.logo{display:flex;align-items:center;gap:10px;font:700 22px Inter;color:var(--ink)}
.logo svg{width:36px;height:36px}
.logo small{display:block;font:500 10.5px Inter;letter-spacing:.53em;color:var(--gray7)}
.nav{display:flex;gap:24px;font:500 15px Inter}
.nav a{color:var(--ink)}
.wrap{max-width:1140px;margin:0 auto;padding:40px 24px}
.breadcrumb{font-size:13px;color:var(--gray7);margin:0 0 20px}
.breadcrumb a{color:var(--gray7)}
.hero{display:grid;grid-template-columns:1.2fr 1fr;gap:32px;align-items:center;margin:0 0 40px}
.hero img{width:100%;aspect-ratio:1.6;object-fit:cover;border-radius:16px}
h1{font:700 40px/1.1 Inter;margin:0 0 8px;color:var(--ink);text-wrap:balance}
h2{font:700 24px/1.2 Inter;margin:36px 0 12px;color:var(--ink)}
.badges{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0}
.pill{display:inline-flex;align-items:center;gap:4px;padding:5px 12px;border-radius:999px;font:600 12px Inter}
.pill.r{background:#f3e8e8;color:#8b2c2c}
.pill.m{background:#dce8ff;color:#1e3a8a}
.pill.h{background:#dcfce7;color:#15803d}
.pill.p{background:var(--gold);color:#fff}
.pill.s{background:var(--teal);color:#fff}
.meta{color:var(--gray7);font-size:15px;line-height:1.6;margin:8px 0}
.meta b{color:var(--ink)}
.cta{display:flex;flex-wrap:wrap;gap:10px;margin:18px 0 6px}
.btn{display:inline-flex;align-items:center;gap:8px;padding:12px 22px;border-radius:10px;font:600 15px Inter;cursor:pointer;border:0}
.btn-tl{background:var(--teal);color:#fff}
.btn-gd{background:var(--gold);color:#fff}
.btn-ot{background:#fff;color:var(--ink);border:1.5px solid var(--line)}
.lede{font-size:17px;line-height:1.55;color:var(--ink);margin:0 0 16px}
.grid3{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:12px 0 0}
.card{border:1px solid var(--line);border-radius:12px;padding:14px 16px;font:500 14px Inter;color:var(--ink);background:#fafafa}
.state{background:#f6f7f5;border-radius:16px;padding:24px;margin:28px 0}
.state h3{margin:0 0 8px;font:700 18px Inter}
.foot{border-top:1px solid var(--line);margin-top:60px;padding:30px 24px;text-align:center;color:var(--gray7);font-size:13px}
.foot a{color:var(--gray7);margin:0 10px}
@media(max-width:800px){.hero{grid-template-columns:1fr;gap:16px}h1{font-size:28px}.grid3{grid-template-columns:1fr 1fr}.top{padding:12px 16px}.nav{display:none}}
</style>
${jsonLd || ''}
</head>`;
}

function topNav() {
  return `<header class="top">
<a href="${SITE}/" class="logo">
<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="0" y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00" stroke-width="1"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg>
<span><small>DISPENSARY</small>REVIEWS</span>
</a>
<nav class="nav"><a href="${SITE}/#explore">Explore</a><a href="${SITE}/#state-laws">Laws</a><a href="${SITE}/#for-dispensaries">For Dispensaries</a></nav>
</header>`;
}

function footer() {
  return `<footer class="foot">
<p>&copy; ${new Date().getFullYear()} Dispensary.Reviews &middot; <a href="${SITE}/#about">About</a> &middot; <a href="${SITE}/#faqs">FAQs</a> &middot; <a href="${SITE}/#state-laws">Cannabis Laws by State</a></p>
<p style="max-width:720px;margin:14px auto 0">For adults 21+ and registered patients. Listings are compiled from public records and may change; confirm details with the dispensary before visiting. Cannabis remains federally illegal outside state-legal programs.</p>
</footer>`;
}

function pillsFor(l) {
  const parts = l.cats.map(c => `<span class="pill ${c[0]}">${TYPES[c]}</span>`);
  if (l.prem) parts.push('<span class="pill p">Premium</span>');
  else if (l.sel) parts.push('<span class="pill s">Select ✓</span>');
  return `<div class="badges">${parts.join('')}</div>`;
}

function listingLdFor(l, state) {
  const slug = slugOf(l);
  const store = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    additionalType: 'https://schema.org/LocalBusiness',
    '@id': `${SITE}/dispensary/${slug}/`,
    name: `${l.n} — ${l.c}, ${l.s}`,
    description: l.desc || `${l.n} is a licensed ${l.cats.map(c => TYPES[c]).join(' / ')} retailer in ${l.c}, ${state.n}.`,
    url: `${SITE}/dispensary/${slug}/`,
    image: `${SITE}/${stockImg(l)}`,
    address: {
      '@type': 'PostalAddress',
      streetAddress: l.a,
      addressLocality: l.c,
      addressRegion: l.s,
      addressCountry: 'US',
      ...(l.z ? { postalCode: l.z } : {}),
    },
    areaServed: { '@type': 'State', name: state.n },
    knowsAbout: l.cats.map(c => TYPES[c]),
    keywords: `${l.cats.map(c => TYPES[c]).join(', ')}, cannabis dispensary, ${state.n} dispensary`,
    priceRange: '$$',
    isAccessibleForFree: false,
    smokingAllowed: false,
  };
  if (l.ph) store.telephone = l.ph;
  if (l.hrs) store.openingHours = l.hrs;
  if (l.pay) store.paymentAccepted = l.pay.join(', ');
  if (l.web) store.sameAs = [l.web.startsWith('http') ? l.web : 'https://' + l.web];
  if (l.x != null && l.y != null) store.geo = { '@type': 'GeoCoordinates', latitude: l.y, longitude: l.x };
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: state.n, item: `${SITE}/state/${l.s.toLowerCase()}/` },
      { '@type': 'ListItem', position: 3, name: l.n, item: `${SITE}/dispensary/${slug}/` },
    ],
  };
  return `<script type="application/ld+json">${JSON.stringify(store)}</script><script type="application/ld+json">${JSON.stringify(breadcrumb)}</script>`;
}

const { enrichmentBlocks, shouldIndex } = require('./listing-enrichment.js');

// Set by render(); lets listingPage access full dataset for nearest-neighbor
let _allListings = [];

function listingPage(l, state) {
  const img = stockImg(l);
  const typesLabel = l.cats.map(c => TYPES[c]).join(' · ');
  const title = `${l.n} — ${l.c}, ${state.n} Dispensary | Dispensary.Reviews`;
  const descBase = l.desc || `${l.n} is a licensed ${typesLabel.toLowerCase()} retailer in ${l.c}, ${state.n}.`;
  const desc = descBase.length > 158 ? descBase.slice(0, 157) + '…' : descBase;
  const canonical = `${SITE}/dispensary/${slugOf(l)}/`;
  const ogImg = SITE + '/' + img;
  const breadcrumb = `<p class="breadcrumb"><a href="${SITE}/">Home</a> &rsaquo; <a href="${SITE}/state/${l.s.toLowerCase()}/">${state.n}</a> &rsaquo; ${esc(l.n)}</p>`;

  const callBtn = l.ph ? `<a class="btn btn-tl" href="tel:${l.ph.replace(/\D/g, '')}">📞 Call ${esc(l.ph)}</a>` : '';
  const webBtn = l.web ? `<a class="btn btn-ot" href="${esc(l.web.startsWith('http') ? l.web : 'https://' + l.web)}" rel="noopener" target="_blank">Visit website</a>` : '';
  const dutchieBtn = l.dutchie
    ? `<a class="btn btn-gd" href="https://dutchie.com/dispensary/${esc(l.dutchie)}" rel="noopener" target="_blank">Shop menu on Dutchie</a>`
    : l.dutchie_hint
    ? `<a class="btn btn-ot" href="https://dutchie.com/dispensary/${esc(l.dutchie_hint)}" rel="noopener" target="_blank">Shop menu on Dutchie →</a>`
    : '';
  const janeBtn = l.jane
    ? `<a class="btn btn-gd" href="https://www.iheartjane.com/stores/${esc(l.jane)}" rel="noopener" target="_blank">Shop menu on Jane</a>`
    : l.jane_hint
    ? `<a class="btn btn-ot" href="https://www.iheartjane.com/stores/${esc(l.jane_hint)}" rel="noopener" target="_blank">Shop menu on Jane →</a>`
    : '';
  const mapBtn = `<a class="btn btn-gd" href="${SITE}/#d-${l.id}">See on the interactive map →</a>`;
  const dealBanner = l.deal ? `<div style="background:linear-gradient(90deg,#fff8e1,#fff);border:1.5px solid #FFBE0B;border-radius:14px;padding:14px 18px;margin:0 0 24px;display:flex;align-items:center;gap:14px"><span style="background:#FFBE0B;color:#fff;font:700 11px Inter;padding:5px 11px;border-radius:999px;letter-spacing:.04em;text-transform:uppercase">Today's deal</span><b>${esc(l.deal)}</b></div>` : '';

  const products = (l.prod || []).length ? `<h2>Products &amp; menu</h2><div class="grid3">${l.prod.map(x => `<div class="card">${esc(x)}</div>`).join('')}</div>` : '';
  const amenities = (l.am || []).length ? `<h2>Amenities</h2><div class="grid3">${l.am.map(x => `<div class="card">${esc(x)}</div>`).join('')}</div>` : '';
  const payment = (l.pay || []).length ? `<h2>Payment accepted</h2><div class="grid3">${l.pay.map(x => `<div class="card">${esc(x)}</div>`).join('')}</div>` : '';
  const hours = l.hrs ? `<p class="meta"><b>Hours:</b> ${esc(l.hrs)}</p>` : '';

  const robots = shouldIndex(l)
    ? 'index, follow, max-image-preview:large, max-snippet:-1'
    : 'noindex, follow';
  return head({ title, desc, canonical, ogImg, jsonLd: listingLdFor(l, state), robots }) + `
<body>
${topNav()}
<main class="wrap">
${breadcrumb}
<section class="hero">
<img src="${SITE}/${img}" alt="${esc(l.n)} storefront in ${esc(l.c)}, ${esc(state.n)}">
<div>
<h1>${esc(l.n)}</h1>
${pillsFor(l)}
<p class="meta"><b>${esc(l.a)}</b>, ${esc(l.c)}, ${esc(l.s)}${l.z ? ' ' + esc(l.z) : ''}</p>
<p class="meta"><b>Dispensary type:</b> ${esc(typesLabel)}</p>
${hours}
<div class="cta">${callBtn}${dutchieBtn}${janeBtn}${webBtn}${mapBtn}</div>
<p class="meta" style="font-size:13px;margin-top:10px">Source: ${esc(l.src)}</p>
</div>
</section>
${dealBanner}
${l.desc ? `<p class="lede">${esc(l.desc)}</p>` : `<p class="lede">${esc(descBase)}</p>`}
${products}
${amenities}
${payment}
${enrichmentBlocks(l, state, _allListings, TYPES, LEGAL)}
${(l.dutchie || l.jane) ? (() => {
  const d = !!l.dutchie;
  const src = d ? 'Dutchie' : 'Jane';
  const iframeSrc = d
    ? `https://dutchie.com/embedded-menu/${esc(l.dutchie)}`
    : `https://www.iheartjane.com/stores/${esc(l.jane)}?embedded=true`;
  const openHref = d
    ? `https://dutchie.com/dispensary/${esc(l.dutchie)}`
    : `https://www.iheartjane.com/stores/${esc(l.jane)}`;
  return `<section style="margin-top:28px">
<h2 style="font:700 24px Inter;margin:0 0 6px">Live menu &amp; deals</h2>
<p style="color:#555;font-size:14px;margin:0 0 10px">Current stock, prices and promotional offers via ${src}.</p>
<div style="position:relative;width:100%;aspect-ratio:3/4;max-height:900px;border-radius:14px;overflow:hidden;border:1px solid var(--line);background:#fafafa"><iframe src="${iframeSrc}" loading="lazy" allow="payment" title="${esc(l.n)} menu" style="position:absolute;inset:0;width:100%;height:100%;border:0"></iframe></div>
<p style="font-size:12px;color:#555;margin-top:8px"><a href="${openHref}" target="_blank" rel="noopener">Open full menu on ${src} →</a></p>
<p style="font-size:11.5px;color:#777;margin-top:6px;line-height:1.5"><b>Menu &amp; promotional terms provided by the dispensary via ${src}.</b> Dispensary.Reviews does not verify pricing, availability, discount terms, product testing or compliance with state and local law. Prices, deals and inventory change frequently; confirm all terms at the register before purchase. Not an offer or advertisement from Dispensary.Reviews.</p>
</section>`;
})() : ''}
<section class="state">
<h3>About ${esc(state.n)} cannabis law</h3>
<p>${esc(LEGAL[state.st] || 'State cannabis law applies.')}${state.note ? ' ' + esc(state.note) : ''}</p>
<p style="margin-top:12px"><a class="btn btn-ot" href="${SITE}/state/${l.s.toLowerCase()}/">See all ${esc(state.n)} dispensaries →</a></p>
</section>
</main>
${footer()}
</body>
</html>`;
}

function statePage(state, listings) {
  const stateLs = listings.filter(l => l.s === state.c);
  if (!stateLs.length) return null;
  stateLs.sort((a, b) => (b.prem || 0) - (a.prem || 0) || (b.sel || 0) - (a.sel || 0) || a.n.localeCompare(b.n));
  const title = `${state.n} Cannabis Dispensaries — ${stateLs.length} licensed retailers | Dispensary.Reviews`;
  const desc = `Browse ${stateLs.length} licensed cannabis dispensaries in ${state.n} — recreational, medical and hemp retailers. ${LEGAL[state.st] || ''}`.slice(0, 158);
  const canonical = `${SITE}/state/${state.c.toLowerCase()}/`;

  const itemList = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `Licensed cannabis dispensaries in ${state.n}`,
    numberOfItems: stateLs.length,
    itemListElement: stateLs.map((l, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      url: `${SITE}/dispensary/${slugOf(l)}/`,
      name: `${l.n} — ${l.c}, ${l.s}`,
    })),
  };
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: state.n, item: `${SITE}/state/${state.c.toLowerCase()}/` },
    ],
  };
  const webpage = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    '@id': `${SITE}/state/${state.c.toLowerCase()}/#page`,
    name: `${state.n} Cannabis Dispensaries`,
    description: `Directory of ${stateLs.length} licensed cannabis dispensaries in ${state.n}.`,
    url: `${SITE}/state/${state.c.toLowerCase()}/`,
    isPartOf: { '@type': 'WebSite', name: 'Dispensary.Reviews', url: SITE },
    about: { '@type': 'State', name: state.n },
  };
  const jsonLd = `<script type="application/ld+json">${JSON.stringify(itemList)}</script><script type="application/ld+json">${JSON.stringify(breadcrumb)}</script><script type="application/ld+json">${JSON.stringify(webpage)}</script>`;

  return head({ title, desc, canonical, jsonLd }) + `
<body>
${topNav()}
<main class="wrap">
<p class="breadcrumb"><a href="${SITE}/">Home</a> &rsaquo; ${esc(state.n)}</p>
<h1>${esc(state.n)} Cannabis Dispensaries</h1>
<p class="meta">${stateLs.length} licensed ${stateLs.length === 1 ? 'dispensary' : 'dispensaries'}. ${esc(LEGAL[state.st] || '')}${state.note ? ' ' + esc(state.note) : ''}</p>
<div class="cta"><a class="btn btn-gd" href="${SITE}/#explore-${state.c.toLowerCase()}">See on the interactive map →</a></div>
<h2>All dispensaries in ${esc(state.n)}</h2>
<div style="display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:14px;margin-top:14px">
${stateLs.map(l => `<a href="${SITE}/dispensary/${slugOf(l)}/" style="display:block;border:1px solid var(--line);border-radius:12px;padding:16px;color:inherit;background:#fff">
<div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><b style="color:var(--ink);font-size:16px">${esc(l.n)}</b>${l.prem ? '<span class="pill p">Premium</span>' : l.sel ? '<span class="pill s">Select ✓</span>' : ''}</div>
<div style="color:var(--gray7);font-size:13px;margin-top:6px">${esc(l.a)}, ${esc(l.c)}</div>
<div style="color:var(--gray7);font-size:12px;margin-top:4px">${l.cats.map(c => TYPES[c]).join(' · ')}</div>
</a>`).join('')}
</div>
</main>
${footer()}
</body>
</html>`;
}

function render(out, data) {
  _allListings = data.listings;
  let listingN = 0, stateN = 0;
  for (const state of data.states) {
    const sl = statePage(state, data.listings);
    if (!sl) continue;
    const dir = path.join(out, 'state', state.c.toLowerCase());
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), sl);
    stateN++;
  }
  const stateMap = Object.fromEntries(data.states.map(s => [s.c, s]));
  // Only pre-render listings that need their own SEO page: claimed/upgraded
  // tiers (l.sel) and the top-rated free listings. All others are reachable
  // through the SPA's #d-<slug> hash route and /api/dispensary — no static
  // page needed and it keeps dist/ under Vercel Hobby's deployment limit.
  const SEO_RATING_MIN = 4.5;
  const SEO_REVIEW_MIN = 25;
  const needsPage = (l) => l.sel || (Number(l.r || 0) >= SEO_RATING_MIN && Number(l.rc || 0) >= SEO_REVIEW_MIN);
  for (const l of data.listings) {
    if (!needsPage(l)) continue;
    const state = stateMap[l.s];
    if (!state) continue;
    const dir = path.join(out, 'dispensary', slugOf(l));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), listingPage(l, state));
    listingN++;
  }
  return { listingN, stateN };
}

module.exports = { render, slugOf };
