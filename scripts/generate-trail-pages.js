// Generates /trail/<slug>/index.html for each curated Cannabis Trail —
// a driving / walking tour through 6-8 top dispensaries in a given city.
// Reads site/data.js for listings; hand-curated city picks defined here.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const SITE = 'https://dispensary.reviews';
const TYPES = { rec: 'Recreational', med: 'Medical', hemp: 'Hemp & CBD' };
const STATE_SLUG = {
  CO: 'colorado', MA: 'massachusetts', IL: 'illinois', OR: 'oregon',
  WA: 'washington', NV: 'nevada', NY: 'new-york', NJ: 'new-jersey',
  FL: 'florida', AZ: 'arizona', MI: 'michigan', CA: 'california',
};

// Each trail: slug, city, state code, nickname, intro, and a hero-image stock id.
// Picks are made from top rated / most visible dispensaries in that city.
const TRAILS = [
  {
    slug: 'denver', city: 'Denver', state: 'CO',
    nickname: 'Mile High Trail',
    intro: "Denver is where the modern legal cannabis industry was born — adult-use retail opened on January 1, 2014, two decades after Colorado voters legalized medical. This trail routes you through the city's most storied storefronts, from the dense LoHi / Broadway corridor north and south of downtown to Federal Boulevard and Colfax.",
    img: 'denver-trail-map',
    imgExt: 'svg',
    pickCity: ['Denver'],
  },
  {
    slug: 'boston', city: 'Boston', state: 'MA',
    nickname: 'Freedom Trail (of a different kind)',
    intro: "Massachusetts opened adult-use sales in late 2018, and Boston's first store — Pure Oasis, one of the commission's inaugural economic-empowerment licensees — opened in Dorchester in March 2020. This trail follows the city's recreational cluster from downtown and the Financial District out through Back Bay, East Boston and Jamaica Plain.",
    img: 's2',
    pickCity: ['Boston', 'Brookline', 'Cambridge', 'Somerville'],
  },
  {
    slug: 'chicago', city: 'Chicago', state: 'IL',
    nickname: 'Second City Trail',
    intro: "Illinois flipped the switch on adult-use cannabis on January 1, 2020 — Chicago's licensed shops spread from the Loop up the Milwaukee / Clark / Halsted corridors, with a dense cluster running from Lakeview down through the West Loop. Several of Illinois's largest multi-state operators got their start on these blocks.",
    img: 's3',
    pickCity: ['Chicago', 'Evanston', 'Oak Park'],
  },
  {
    slug: 'portland', city: 'Portland', state: 'OR',
    nickname: 'Rose City Trail',
    intro: "Portland sits at the center of what many consider the most mature legal cannabis market in the U.S. — Oregon began medical sales in 1998 and adult-use in 2015, and the city's retail density runs from the Pearl District and Hawthorne over to Division and Alberta. Prices here are the lowest in the country.",
    img: 's5',
    pickCity: ['Portland'],
  },
];

function pickStops(data, trail) {
  const cityMatch = new Set(trail.pickCity.map(c => c.toLowerCase()));
  const candidates = data.listings.filter(l =>
    l.s === trail.state && cityMatch.has(l.c.toLowerCase())
  );
  // Sort premium first, then Select, then alphabetical.
  candidates.sort((a, b) =>
    (b.prem || 0) - (a.prem || 0) ||
    (b.sel || 0)  - (a.sel || 0)  ||
    a.n.localeCompare(b.n)
  );
  return candidates.slice(0, 8);
}

function page(trail, stops) {
  const title = `${trail.city} Cannabis Trail — Dispensary.Reviews`;
  const desc = `A curated trail through ${stops.length} top-rated dispensaries in ${trail.city}, ${trail.state}. ${trail.nickname}.`;
  const canonical = `${SITE}/trail/${trail.slug}/`;
  const ogImg = `${SITE}/img/${trail.img}.${trail.imgExt || 'jpg'}`;

  const stopCards = stops.map((l, i) => `
    <article class="stop">
      <div class="num">${i + 1}</div>
      <div class="info">
        <h3><a href="${SITE}/dispensary/${l.id}/">${esc(l.n)}</a>${l.prem ? ' <span class="pill p">Premium</span>' : l.sel ? ' <span class="pill s">Select ✓</span>' : ''}</h3>
        <p class="addr">${esc(l.a)}, ${esc(l.c)}, ${esc(l.s)}${l.z ? ' ' + esc(l.z) : ''}</p>
        <p class="meta">${l.cats.map(c => TYPES[c]).join(' · ')}${l.ph ? ' · <a href="tel:' + l.ph.replace(/\D/g, '') + '">' + esc(l.ph) + '</a>' : ''}</p>
        ${l.desc ? `<p class="desc">${esc(l.desc.slice(0, 220))}${l.desc.length > 220 ? '…' : ''}</p>` : ''}
      </div>
    </article>
  `).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:image" content="${ogImg}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23FFBE0B'/%3E%3Cpath d='M26 10 14 22 8 16l2-2 4 4L24 8z' fill='%23fff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">
${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'TouristTrip',
  name: `${trail.city} Cannabis Trail`,
  description: desc,
  url: canonical,
  image: ogImg,
  touristType: 'Cannabis Shoppers',
  itinerary: {
    '@type': 'ItemList',
    itemListElement: stops.map((l, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Place',
        name: l.n,
        address: {
          '@type': 'PostalAddress',
          streetAddress: l.a,
          addressLocality: l.c,
          addressRegion: l.s,
          ...(l.z ? { postalCode: l.z } : {}),
          addressCountry: 'US',
        },
        url: `${SITE}/dispensary/${l.id}/`,
      },
    })),
  },
})}
</script>
<style>
:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}
*{box-sizing:border-box}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.6 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--teal);text-decoration:none}a:hover{text-decoration:underline}
.top{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;z-index:10}
.logo{display:flex;align-items:center;gap:10px;font:700 20px Inter;color:var(--ink);text-decoration:none}
.logo svg{width:32px;height:32px}
.logo small{display:block;font:500 9.5px Inter;letter-spacing:.53em;color:var(--gray7)}
.wrap{max-width:900px;margin:0 auto;padding:40px 24px 72px}
.breadcrumb{font-size:13px;color:var(--gray7);margin:0 0 16px}
.breadcrumb a{color:var(--gray7)}
.hero{background:linear-gradient(135deg,#eaf3f1,#dfeeeb);border-radius:20px;padding:48px 32px;text-align:center;margin:0 0 32px;background-image:linear-gradient(180deg,rgba(255,255,255,.5) 0%,rgba(255,255,255,.9) 100%),url('${esc(ogImg)}');background-size:cover;background-position:center}
.kick{display:inline-flex;align-items:center;gap:6px;background:var(--gold);color:#fff;font:700 11px Inter;letter-spacing:.14em;text-transform:uppercase;padding:5px 11px;border-radius:999px;margin-bottom:12px}
h1{font:800 clamp(34px,4.6vw,52px)/1.1 Inter;margin:0 0 12px;color:var(--ink);letter-spacing:-.02em}
.sub{font:500 16px/1.5 Inter;color:var(--gray7);max-width:600px;margin:0 auto}
.intro{font-size:17px;line-height:1.7;margin:28px 0 36px;color:var(--ink)}
.trail-stops{display:flex;flex-direction:column;gap:18px}
.stop{display:flex;gap:18px;background:#fff;border:1px solid var(--line);border-radius:16px;padding:20px 22px}
.stop .num{flex-shrink:0;width:42px;height:42px;background:var(--teal);color:#fff;border-radius:50%;display:grid;place-items:center;font:700 18px Inter}
.stop .info{flex:1}
.stop h3{margin:0 0 4px;font:700 18px Inter;color:var(--ink)}
.stop h3 a{color:inherit;text-decoration:none}
.stop h3 a:hover{color:var(--teal)}
.stop .addr{color:var(--ink);font-size:14px;margin:0 0 4px}
.stop .meta{color:var(--gray7);font-size:13px;margin:0 0 8px}
.stop .desc{color:var(--ink);font-size:14px;margin:0;line-height:1.6}
.pill{display:inline-block;padding:3px 9px;border-radius:999px;font:700 10px Inter;vertical-align:middle;margin-left:4px}
.pill.p{background:var(--gold);color:#fff}
.pill.s{background:var(--teal);color:#fff}
.cta{text-align:center;margin:40px 0 0;padding:24px;background:#f6f7f5;border-radius:14px;color:var(--gray7);font-size:14px}
.cta a{color:var(--teal);font-weight:600}
.foot{border-top:1px solid var(--line);margin-top:60px;padding:28px 24px;text-align:center;color:var(--gray7);font-size:13px}
.foot a{color:var(--gray7);margin:0 8px}
@media(max-width:700px){.hero{padding:36px 20px}.stop{flex-direction:column;gap:12px}.stop .num{width:36px;height:36px;font-size:16px}}
</style>
</head>
<body>
<header class="top">
<a href="${SITE}/" class="logo">
<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="0" y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00" stroke-width="1"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg>
<span><small>DISPENSARY</small>REVIEWS</span>
</a>
</header>
<main class="wrap">
<p class="breadcrumb"><a href="${SITE}/">Home</a> &rsaquo; <a href="${SITE}/#home">Cannabis Trails</a> &rsaquo; ${esc(trail.city)}</p>
<section class="hero">
<span class="kick">Cannabis Trail</span>
<h1>${esc(trail.city)} Cannabis Trail</h1>
<p class="sub"><em>${esc(trail.nickname)}</em></p>
</section>
<p class="intro">${esc(trail.intro)}</p>
<div class="trail-stops">
${stopCards}
</div>
<div class="cta">
Want a different route? <a href="${SITE}/dispensaries/${trail.state.toLowerCase()}/">Browse all ${esc(trail.city)} dispensaries</a> or <a href="${SITE}/#quiz">take the Dispensary Match Quiz</a>.
</div>
</main>
<footer class="foot">
<p>&copy; ${new Date().getFullYear()} Dispensary.Reviews &middot; <a href="${SITE}/legal/terms/">Terms</a> &middot; <a href="${SITE}/legal/privacy/">Privacy</a> &middot; <a href="${SITE}/">Home</a></p>
<p style="max-width:720px;margin:14px auto 0">For adults 21+ and registered patients. Trails are editorial suggestions, not endorsements. Confirm hours and inventory with each dispensary before visiting.</p>
</footer>
</body>
</html>`;
}

function render(out, data) {
  let n = 0;
  const SRC_TRAIL = require('path').join(__dirname, '..', 'site', 'trail');
  for (const trail of TRAILS) {
    // Skip trails that have a hand-crafted page in site/trail/<slug>/index.html
    // (the build.js copy step already placed it into dist/).
    if (require('fs').existsSync(require('path').join(SRC_TRAIL, trail.slug, 'index.html'))) {
      console.log(`  Skip ${trail.slug} (hand-crafted page in site/trail/${trail.slug}/)`);
      continue;
    }
    const stops = pickStops(data, trail);
    if (!stops.length) { console.warn(`  Skip ${trail.slug} (no stops)`); continue; }
    const dir = path.join(out, 'trail', trail.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), page(trail, stops));
    n++;
  }
  return { count: n, trails: TRAILS };
}

module.exports = { render, TRAILS };
