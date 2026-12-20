// Server-side rendered dispensary detail page.
// Vercel rewrites /dispensary/<slug>/ → /api/dispensary-page?slug=<slug>.
// Returns a self-contained HTML page with meta tags + JSON-LD so
// crawlers see full content, plus a link to the interactive SPA.
const { db } = require('./_db.js');

const SITE = 'https://dispensary.reviews';

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'Washington DC',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function notFound(res, slug) {
  res.statusCode = 404;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Dispensary not found | Dispensary.Reviews</title><meta name="robots" content="noindex"></head><body style="font:16px/1.6 system-ui;max-width:640px;margin:48px auto;padding:0 20px;color:#333"><h1>Dispensary not found</h1><p>We couldn't find a dispensary matching <code>${esc(slug)}</code>. It may have been removed or renamed.</p><p><a href="${SITE}/" style="color:#026873">← Back to directory</a></p></body></html>`);
}

function page(l, stateName, stateCode) {
  const title = `${l.name} — ${l.city}, ${stateName} Dispensary | Dispensary.Reviews`;
  const typesLabel = [l.isRecreational && 'recreational', l.isMedical && 'medical'].filter(Boolean).join(' / ') || 'cannabis';
  const descBase = l.description || `${l.name} is a licensed ${typesLabel} cannabis dispensary in ${l.city}, ${stateName}. View address, phone, hours, and products.`;
  const desc = descBase.length > 160 ? descBase.slice(0, 157) + '…' : descBase;
  const canonical = `${SITE}/dispensary/${encodeURIComponent(l.slug)}/`;
  // og:image is proxied/cached by social scrapers (Facebook, Twitter, Slack).
  // Only accept Cloudinary or the site's own fallback — never ship a user-
  // supplied URL that could point at an attacker-controlled host.
  const safeImg = (() => {
    if (!l.featuredImage) return null;
    try {
      const u = new URL(l.featuredImage);
      if (u.protocol !== 'https:') return null;
      if (u.host === 'res.cloudinary.com') return l.featuredImage;
    } catch {}
    return null;
  })();
  const ogImg = safeImg || `${SITE}/img/s7.jpg`;
  const addr = [l.address1, l.address2].filter(Boolean).join(', ');
  const fullAddr = `${addr}, ${l.city}, ${stateCode} ${l.zip || ''}`.trim();

  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'CannabisStore',
    '@id': canonical + '#place',
    name: l.name,
    url: l.website || canonical,
    telephone: l.phone || undefined,
    image: l.featuredImage || undefined,
    description: descBase,
    address: {
      '@type': 'PostalAddress',
      streetAddress: addr,
      addressLocality: l.city,
      addressRegion: stateCode,
      postalCode: l.zip || undefined,
      addressCountry: 'US',
    },
    geo: l.lat && l.lon ? { '@type': 'GeoCoordinates', latitude: l.lat, longitude: l.lon } : undefined,
    aggregateRating: l.rating && l.reviewCount ? {
      '@type': 'AggregateRating',
      ratingValue: l.rating,
      reviewCount: l.reviewCount,
    } : undefined,
    areaServed: { '@type': 'State', name: stateName },
  };

  const breadcrumbLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: stateName, item: `${SITE}/state/${stateCode.toLowerCase()}/` },
      { '@type': 'ListItem', position: 3, name: l.name, item: canonical },
    ],
  };

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="business.business">
<meta property="og:title" content="${esc(l.name)} — ${esc(l.city)}, ${esc(stateName)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(ogImg)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>
<style>
:root{--ink:#333121;--teal:#026873;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb;--bg:#f7f7f3}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif}
.top{background:#fff;border-bottom:1px solid var(--line);padding:14px 24px}
.top .wrap{max-width:1100px;margin:0 auto;display:flex;align-items:center;gap:20px}
.logo{font:800 18px Inter;color:var(--ink);text-decoration:none;letter-spacing:-.01em}
.top nav{margin-left:auto;display:flex;gap:16px}
.top nav a{color:var(--gray7);text-decoration:none;font:500 14px Inter}
.wrap{max-width:1100px;margin:0 auto;padding:28px 24px 60px}
.breadcrumb{font-size:13px;color:var(--gray7);margin:0 0 14px}
.breadcrumb a{color:var(--teal);text-decoration:none}
h1{font:700 32px/1.2 Inter;margin:0 0 6px}
.where{color:var(--gray7);font-size:15px;margin:0 0 20px}
.hero{display:grid;grid-template-columns:260px 1fr;gap:24px;background:#fff;border:1px solid var(--line);border-radius:14px;padding:24px;margin-bottom:24px}
.hero img{width:100%;height:220px;object-fit:cover;border-radius:10px;background:#eee}
.pill{display:inline-block;padding:4px 10px;background:#eef3f3;color:var(--teal);border-radius:999px;font:600 12px Inter;margin:0 6px 6px 0}
.rating{color:var(--gold);font-weight:700;margin:12px 0}
dl{display:grid;grid-template-columns:140px 1fr;gap:10px 16px;margin:16px 0}
dt{color:var(--gray7);font-size:13px;font-weight:600}
dd{margin:0;font-size:15px}
dd a{color:var(--teal);text-decoration:none}
.card{background:#fff;border:1px solid var(--line);border-radius:14px;padding:20px 24px;margin-bottom:16px}
.card h2{font:700 20px Inter;margin:0 0 10px}
.cta{display:inline-block;background:var(--teal);color:#fff;padding:12px 24px;border-radius:8px;font:600 14px Inter;text-decoration:none;margin-right:10px}
.cta.ghost{background:#fff;color:var(--teal);border:1px solid var(--teal)}
footer{background:#fff;border-top:1px solid var(--line);padding:24px;margin-top:40px;text-align:center;color:var(--gray7);font-size:13px}
footer a{color:var(--gray7);text-decoration:none;margin:0 10px}
@media (max-width:640px){.hero{grid-template-columns:1fr}.hero img{height:180px}dl{grid-template-columns:1fr}}
</style>
</head>
<body>
<header class="top"><div class="wrap">
<a href="${SITE}/" class="logo">Dispensary.Reviews</a>
<nav>
<a href="${SITE}/state/${stateCode.toLowerCase()}/">${esc(stateName)} dispensaries</a>
<a href="${SITE}/#explore">Explore</a>
<a href="${SITE}/#state-laws">Laws by state</a>
</nav>
</div></header>
<main class="wrap">
<p class="breadcrumb"><a href="${SITE}/">Home</a> › <a href="${SITE}/state/${stateCode.toLowerCase()}/">${esc(stateName)}</a> › ${esc(l.name)}</p>
<h1>${esc(l.name)}</h1>
<p class="where">${esc(l.city)}, ${esc(stateName)} · ${esc(typesLabel)} cannabis dispensary</p>
<div class="hero">
<img src="${esc(ogImg)}" alt="${esc(l.name)} storefront in ${esc(l.city)}, ${esc(stateName)}" loading="lazy">
<div>
${l.isRecreational ? '<span class="pill">Recreational</span>' : ''}
${l.isMedical ? '<span class="pill">Medical</span>' : ''}
${l.featureTier && l.featureTier !== 'info' ? `<span class="pill" style="background:#FFF5CC;color:#8a6500">${esc(l.featureTier)}</span>` : ''}
${l.rating ? `<div class="rating">★ ${l.rating} <span style="color:var(--gray7);font-weight:400">(${(l.reviewCount || 0).toLocaleString()} reviews)</span></div>` : ''}
<dl>
<dt>Address</dt><dd>${esc(fullAddr)}</dd>
${l.phone ? `<dt>Phone</dt><dd><a href="tel:${esc(String(l.phone).replace(/[^+\d]/g,''))}">${esc(l.phone)}</a></dd>` : ''}
${(() => {
  if (!l.website) return '';
  const raw = l.website.startsWith('http') ? l.website : 'https://' + l.website;
  try { const u = new URL(raw); if (u.protocol !== 'http:' && u.protocol !== 'https:') return ''; }
  catch { return ''; }
  return `<dt>Website</dt><dd><a href="${esc(raw)}" target="_blank" rel="noopener noreferrer nofollow">${esc(l.website)}</a></dd>`;
})()}
${l.hours ? `<dt>Hours</dt><dd>${esc(l.hours)}${l.hoursNote ? ' · ' + esc(l.hoursNote) : ''}</dd>` : ''}
</dl>
<p style="margin-top:20px"><a class="cta" href="${SITE}/#d-${esc(l._id)}">See on interactive map →</a> <a class="cta ghost" href="${SITE}/state/${stateCode.toLowerCase()}/">All ${esc(stateName)} dispensaries</a></p>
</div>
</div>
${l.description ? `<div class="card"><h2>About ${esc(l.name)}</h2><p>${esc(l.description)}</p></div>` : ''}
${(() => {
  const rows = [['Products', l.productCategories], ['Amenities', l.amenities], ['Payment accepted', l.paymentMethods]]
    .filter(([, v]) => Array.isArray(v) && v.length);
  if (!rows.length) return '';
  return `<div class="card"><h2>Products, amenities &amp; payment</h2>${rows.map(([k, v]) => `<p><b>${k}:</b> ${v.map(esc).join(', ')}</p>`).join('')}</div>`;
})()}
<div class="card">
<h2>Visiting this dispensary</h2>
<p>${esc(l.name)} is a licensed ${esc(typesLabel)} cannabis retailer in ${esc(l.city)}, ${esc(stateName)}. Call ahead to confirm hours, ID requirements and current menu availability before visiting. Cannabis remains federally illegal outside state-legal programs; purchases are limited to in-state sales.</p>
</div>
<div class="card">
<h2>Nearby & related</h2>
<p><a href="${SITE}/state/${stateCode.toLowerCase()}/">Browse all ${esc(stateName)} dispensaries →</a></p>
<p><a href="${SITE}/#state-laws">${esc(stateName)} cannabis laws →</a></p>
<p><a href="${SITE}/#explore">Explore the full interactive directory →</a></p>
</div>
</main>
<footer>
<p><a href="${SITE}/legal/privacy/">Privacy</a> · <a href="${SITE}/legal/terms/">Terms</a> · © 2026 Mystic Ventures, LLC</p>
<p style="max-width:720px;margin:14px auto 0;font-size:12px">For adults 21+ and registered patients. Listings are compiled from public records and may change; confirm details with the dispensary before visiting.</p>
</footer>
</body>
</html>`;
}

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');
    let slug = (url.searchParams.get('slug') || '').trim();
    if (!slug) {
      // Also allow /dispensary/<slug>/ directly in case the rewrite missed
      const m = (req.url || '').match(/\/dispensary\/([^/?#]+)/);
      slug = m ? decodeURIComponent(m[1]) : '';
    }
    if (!slug) return notFound(res, '');

    const d = await db();

    let listing;
    if (slug.startsWith('hemp-')) {
      // Hemp/CBD shop: look up by externalId in hemp_cbd_listings and adapt
      // the doc to the same shape page() expects.
      const externalId = slug.slice(5);
      const h = await d.collection('hemp_cbd_listings').findOne({ externalId });
      if (!h) return notFound(res, slug);
      listing = {
        _id: h._id,
        slug,
        name: h.name,
        city: h.city || '',
        state: (h.state || '').toUpperCase(),
        address1: h.address1 || '',
        zip: h.zip || '',
        phone: h.phone || '',
        website: h.website || '',
        description: h.description || '',
        isMedical: false,
        isRecreational: false,
        retailType: 'hemp_cbd',
        lat: h.lat,
        lon: h.lon,
        featuredImage: h.featuredImage || '',
        rating: h.rating,
        reviewCount: h.reviewCount,
        mainTag: 'Hemp & CBD',
        featureTier: h.featureTier || 'info',
      };
    } else {
      listing = await d.collection('listings').findOne({ slug });
      if (!listing) return notFound(res, slug);
    }

    // Apply approved edits overlay. listingId is the slug everywhere; the
    // previous _id.toString() lookup never matched any writer.
    const edit = await d.collection('listing_edits').findOne({ listingId: slug, status: 'approved' });
    const merged = edit ? { ...listing, ...edit.changes } : listing;
    merged._id = listing._id.toString();

    const stateCode = String(merged.state || '').toUpperCase();
    const stateName = STATE_NAMES[stateCode] || stateCode;

    res.statusCode = 200;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.setHeader('cache-control', 'public, max-age=0, s-maxage=3600, stale-while-revalidate=86400');
    res.end(page(merged, stateName, stateCode));
  } catch (e) {
    console.error('[dispensary-page]', e);
    res.statusCode = 500;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<h1>Something went wrong</h1><p>Please try again.</p>');
  }
};
