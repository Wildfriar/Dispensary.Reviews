#!/usr/bin/env node
// Generate one static HTML page per premium/select listing at
// site/dispensary/<id>/index.html. Each page carries LocalBusiness and
// BreadcrumbList JSON-LD derived from the listing record in site/data.js,
// a Leaflet map at the listing's lat/lng, and links back to the city Guide
// and state explore page. Also emits site/sitemap.xml covering homepage,
// 44 cities, 44 trails, and every pre-rendered dispensary page, and
// site/robots.txt pointing at the sitemap.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const OUT = path.join(SITE, 'dispensary');
const ORIGIN = 'https://dispensary.reviews';

// Read data.js
const raw = fs.readFileSync(path.join(SITE, 'data.js'), 'utf8')
  .replace(/^window\.__DATA\s*=\s*/, '')
  .replace(/;\s*$/, '');
const DATA = JSON.parse(raw);
const STATES = Object.fromEntries(DATA.states.map(s => [s.c, s.n]));

const TYPE_LABEL = { rec: 'Recreational', med: 'Medical', hemp: 'Hemp/CBD' };
const DOW = [['mon','Mon'],['tue','Tue'],['wed','Wed'],['thu','Thu'],['fri','Fri'],['sat','Sat'],['sun','Sun']];

function esc(s) {
  return String(s || '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function jsonEsc(s) { return String(s || '').replace(/</g,'\\u003c'); }

function hoursSpec(hw) {
  if (!hw) return [];
  const map = { mon:'Monday', tue:'Tuesday', wed:'Wednesday', thu:'Thursday', fri:'Friday', sat:'Saturday', sun:'Sunday' };
  const out = [];
  for (const [k, day] of DOW) {
    const v = hw[k]; if (!v) continue;
    const [open, close] = v.split('-');
    out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: map[k], opens: open, closes: close });
  }
  return out;
}

function pageHTML(l) {
  const stateName = STATES[l.s] || l.s;
  const typeStr = (l.cats || []).map(c => TYPE_LABEL[c] || c).join(' and ');
  const addr = `${l.a}, ${l.c}, ${l.s}${l.z ? ' ' + l.z : ''}`;
  const title = `${l.n} — ${l.c}, ${stateName} ${typeStr} Dispensary | Dispensary.Reviews`;
  const descBase = l.desc ? String(l.desc).replace(/\s+/g, ' ').trim().slice(0, 155) : `Visit ${l.n} in ${l.c}, ${stateName}. Licensed ${typeStr.toLowerCase()} retailer${l.r ? ` rated ${l.r}/5 across ${l.rc || 0} reviews` : ''}. Verified on Dispensary.Reviews.`;
  const url = `${ORIGIN}/dispensary/${encodeURIComponent(l.id)}/`;
  const ogImage = `${ORIGIN}/img/og/${(l.s || 'default').toLowerCase()}-guide.png`;

  const localBusiness = {
    '@context': 'https://schema.org',
    '@type': 'CannabisStore',
    '@id': url,
    name: l.n,
    url: url,
    description: descBase,
    address: {
      '@type': 'PostalAddress',
      streetAddress: l.a,
      addressLocality: l.c,
      addressRegion: l.s,
      postalCode: l.z || undefined,
      addressCountry: 'US'
    },
    telephone: l.ph || undefined,
    image: ogImage,
  };
  if (l.lt != null && l.ln != null) {
    localBusiness.geo = { '@type': 'GeoCoordinates', latitude: l.lt, longitude: l.ln };
  }
  if (l.web) localBusiness.sameAs = [l.web];
  if (l.r && l.rc) {
    localBusiness.aggregateRating = { '@type': 'AggregateRating', ratingValue: l.r, reviewCount: l.rc, bestRating: 5, worstRating: 1 };
  }
  if (l.pay && l.pay.length) localBusiness.paymentAccepted = l.pay.join(', ');
  if (l.am && l.am.length) {
    localBusiness.amenityFeature = l.am.map(a => ({ '@type': 'LocationFeatureSpecification', name: a }));
  }
  const opens = hoursSpec(l.hw);
  if (opens.length) localBusiness.openingHoursSpecification = opens;

  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: ORIGIN + '/' },
      { '@type': 'ListItem', position: 2, name: stateName, item: `${ORIGIN}/#explore-${l.s.toLowerCase()}` },
      { '@type': 'ListItem', position: 3, name: l.n, item: url }
    ]
  };

  const amenitiesHtml = (l.am || []).map(a => `<li>${esc(a)}</li>`).join('');
  const paymentHtml = (l.pay || []).map(p => `<li>${esc(p)}</li>`).join('');
  const hoursHtml = DOW.filter(([k]) => l.hw && l.hw[k]).map(([k, lab]) => {
    const v = l.hw[k]; const [o, c] = v.split('-');
    return `<tr><th>${lab}</th><td>${esc(o)} – ${esc(c)}</td></tr>`;
  }).join('') || `<tr><td colspan="2">Hours vary. Confirm via ${l.web ? `<a href="${esc(l.web)}" rel="nofollow noopener">dispensary website</a>` : 'the dispensary'}.</td></tr>`;
  const hasMap = l.lt != null && l.ln != null;
  const tierLabel = l.tier === 'premium' ? 'Verified Pro' : 'Select';
  const ratingHtml = (l.r && l.rc)
    ? `<span class="rating">★ ${l.r.toFixed(1)} <small>(${l.rc} reviews)</small></span>`
    : '';

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(descBase)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<link rel="canonical" href="${url}">
<meta property="og:type" content="business.business">
<meta property="og:site_name" content="Dispensary.Reviews">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(l.n)} — ${esc(l.c)}, ${esc(stateName)}">
<meta property="og:description" content="${esc(descBase)}">
<meta property="og:image" content="${ogImage}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${ogImage}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23026873'/%3E%3Cpath d='M16 6l2 6h6l-5 4 2 6-5-4-5 4 2-6-5-4h6z' fill='%23fff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
${hasMap ? '<link rel="preconnect" href="https://unpkg.com" crossorigin>\n<link rel="preconnect" href="https://a.basemaps.cartocdn.com" crossorigin>' : ''}
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
${hasMap ? '<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">' : ''}
<script type="application/ld+json">${jsonEsc(JSON.stringify(localBusiness))}</script>
<script type="application/ld+json">${jsonEsc(JSON.stringify(breadcrumb))}</script>
<style>
:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--line:#e5e7eb;--muted:#6b7280}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 Inter,system-ui,sans-serif}
a{color:var(--teal)}a:hover{text-decoration:underline}img{max-width:100%;display:block}
header.site{background:var(--teal);color:#fff;padding:14px 20px}
header.site a{color:#fff;font-weight:700;text-decoration:none;font-size:18px}
header.site a span{color:var(--gold)}
nav.crumb{padding:12px 20px;background:#fafafa;border-bottom:1px solid var(--line);font-size:14px;color:var(--muted)}
nav.crumb a{color:var(--muted)}
main{max-width:1092px;margin:0 auto;padding:40px 20px}
.hero{background:linear-gradient(135deg,var(--teal) 0%,var(--navy) 100%);color:#fff;padding:48px 36px;border-radius:14px;margin-bottom:32px}
.tier{display:inline-block;background:var(--gold);color:#333;font-size:12px;font-weight:700;padding:4px 10px;border-radius:12px;letter-spacing:.5px;text-transform:uppercase;margin-bottom:16px}
.hero h1{font-size:42px;line-height:1.1;margin:0 0 12px;letter-spacing:-.5px}
.hero .meta{font-size:17px;opacity:.95;margin-bottom:8px}
.hero .meta a{color:var(--gold);font-weight:600}
.rating{display:inline-block;background:rgba(255,255,255,.15);padding:6px 12px;border-radius:999px;margin-top:8px;font-weight:600}
.rating small{opacity:.8;font-weight:400}
.cta{margin-top:24px;display:flex;flex-wrap:wrap;gap:12px}
.btn{display:inline-block;padding:12px 22px;border-radius:8px;font-weight:600;text-decoration:none}
.btn-p{background:var(--gold);color:#333}
.btn-s{background:rgba(255,255,255,.12);color:#fff;border:1px solid rgba(255,255,255,.4)}
.grid{display:grid;gap:28px;grid-template-columns:1fr;margin-bottom:32px}
@media(min-width:720px){.grid{grid-template-columns:1fr 1fr}}
.card{background:#fafafa;border:1px solid var(--line);border-radius:12px;padding:24px}
.card h2{margin:0 0 14px;font-size:20px;color:var(--teal)}
.card ul{margin:0;padding-left:20px}.card li{margin-bottom:6px}
table.hrs{width:100%;border-collapse:collapse}
table.hrs th{text-align:left;padding:6px 8px;color:var(--muted);font-weight:600;width:80px}
table.hrs td{padding:6px 8px}
#dmap{height:380px;border-radius:12px;border:1px solid var(--line);margin-bottom:32px}
.verify{background:#f0fafa;border-left:4px solid var(--teal);padding:16px 20px;border-radius:0 8px 8px 0;margin-bottom:28px;font-size:14px;color:var(--muted)}
.verify b{color:var(--ink)}
footer{margin-top:60px;padding:28px 20px;text-align:center;color:var(--muted);font-size:13px;border-top:1px solid var(--line)}
footer a{color:var(--teal)}
</style>
</head>
<body>
<header class="site"><a href="/">Dispensary<span>.</span>Reviews</a></header>
<nav class="crumb"><a href="/">Home</a> › <a href="/#explore-${esc(l.s.toLowerCase())}">${esc(stateName)}</a> › ${esc(l.n)}</nav>
<main>
<div class="hero">
  <span class="tier">${tierLabel}</span>
  <h1>${esc(l.n)}</h1>
  <div class="meta">${esc(addr)}</div>
  <div class="meta">${esc(typeStr)} dispensary${l.ph ? ' · <a href="tel:' + esc(l.ph.replace(/[^0-9+]/g,'')) + '">' + esc(l.ph) + '</a>' : ''}</div>
  ${ratingHtml}
  <div class="cta">
    ${l.web ? `<a class="btn btn-p" href="${esc(l.web)}" rel="nofollow noopener" target="_blank">Visit Website</a>` : ''}
    ${l.ph ? `<a class="btn btn-s" href="tel:${esc(l.ph.replace(/[^0-9+]/g,''))}">Call</a>` : ''}
    <a class="btn btn-s" href="https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(addr)}" rel="nofollow noopener" target="_blank">Directions</a>
  </div>
</div>

${l.desc ? `<div class="verify"><b>About:</b> ${esc(l.desc)}</div>` : ''}

${hasMap ? '<div id="dmap" role="application" aria-label="' + esc(l.n) + ' on map"></div>' : ''}

<div class="grid">
  <div class="card">
    <h2>Hours</h2>
    <table class="hrs"><tbody>${hoursHtml}</tbody></table>
  </div>
  ${amenitiesHtml ? `<div class="card"><h2>Amenities</h2><ul>${amenitiesHtml}</ul></div>` : ''}
  ${paymentHtml ? `<div class="card"><h2>Payment Accepted</h2><ul>${paymentHtml}</ul></div>` : ''}
  <div class="card">
    <h2>Details</h2>
    <ul>
      <li><b>Category:</b> ${esc(typeStr)}</li>
      <li><b>City:</b> <a href="/city/${esc(l.c.toLowerCase().replace(/[^a-z0-9]+/g,'-'))}/">${esc(l.c)}, ${esc(stateName)}</a></li>
      ${l.z ? `<li><b>ZIP:</b> ${esc(l.z)}</li>` : ''}
      ${l.v ? `<li><b>Listing status:</b> Verified</li>` : ''}
    </ul>
  </div>
</div>

<div class="verify">
  <b>Source:</b> ${esc(l.src || 'Public business listings and the dispensary\u2019s own website.')}<br>
  Information verified as of December 2026. Confirm hours, products, and policies with the dispensary before visiting.
</div>

<p style="text-align:center;margin:40px 0 20px">
  <a href="/#explore-${esc(l.s.toLowerCase())}">Browse all ${esc(stateName)} dispensaries</a> ·
  <a href="/city/${esc(l.c.toLowerCase().replace(/[^a-z0-9]+/g,'-'))}/">${esc(l.c)} Dispensary Guide</a>
</p>
</main>
<footer>
  &copy; 2026 Mystic Ventures, LLC · <a href="/">Dispensary.Reviews</a> · <a href="/legal/privacy/">Privacy</a> · <a href="/legal/terms/">Terms</a>
</footer>
${hasMap ? `<script defer src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
document.addEventListener('DOMContentLoaded',function(){
  if(typeof L==='undefined'){setTimeout(arguments.callee,100);return;}
  var m=L.map('dmap',{scrollWheelZoom:false}).setView([${l.lt},${l.ln}],15);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap &copy; CARTO',maxZoom:19}).addTo(m);
  L.marker([${l.lt},${l.ln}]).addTo(m).bindPopup('<b>${jsonEsc(l.n).replace(/'/g,"\\'")}</b><br>${jsonEsc(addr).replace(/'/g,"\\'")}').openPopup();
});
</script>` : ''}
</body></html>`;
}

function slugCity(c) { return String(c || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }

function main() {
  if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });
  const premium = DATA.listings.filter(l => l.prem || l.tier === 'premium' || l.tier === 'select');
  let n = 0;
  for (const l of premium) {
    const dir = path.join(OUT, l.id);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), pageHTML(l));
    n++;
  }
  console.log(`Wrote ${n} dispensary pages`);

  // Sitemap: homepage + static pages + cities + trails + dispensary pages
  const cities = fs.readdirSync(path.join(SITE, 'city')).filter(s => fs.existsSync(path.join(SITE, 'city', s, 'index.html')));
  const trails = fs.readdirSync(path.join(SITE, 'trail')).filter(s => fs.existsSync(path.join(SITE, 'trail', s, 'index.html')));
  const today = new Date().toISOString().slice(0, 10);
  const urls = [
    { loc: ORIGIN + '/', priority: '1.0', changefreq: 'daily' },
    ...cities.map(s => ({ loc: `${ORIGIN}/city/${s}/`, priority: '0.9', changefreq: 'weekly' })),
    ...trails.map(s => ({ loc: `${ORIGIN}/trail/${s}/`, priority: '0.8', changefreq: 'weekly' })),
    ...premium.map(l => ({ loc: `${ORIGIN}/dispensary/${encodeURIComponent(l.id)}/`, priority: l.tier === 'premium' ? '0.8' : '0.6', changefreq: 'monthly' })),
  ];
  const sitemapXml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${u.loc}</loc><lastmod>${today}</lastmod><changefreq>${u.changefreq}</changefreq><priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`;
  fs.writeFileSync(path.join(SITE, 'sitemap.xml'), sitemapXml);
  console.log(`Wrote sitemap.xml with ${urls.length} URLs`);

  // robots.txt
  fs.writeFileSync(path.join(SITE, 'robots.txt'),
`User-agent: *
Allow: /
Disallow: /api/
Disallow: /admin/
Disallow: /dashboard/

Sitemap: ${ORIGIN}/sitemap.xml
`);
  console.log(`Wrote robots.txt`);
}
main();
