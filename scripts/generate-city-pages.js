// Generates a /city/<state-slug>/<city-slug>/ page per entry in source-data/cities.json.
// Called from scripts/build.js. Reads listing data from site/data.js and merges
// per-city researched content from source-data/cities.json. Design tokens match
// site/index.html exactly (ink/teal/navy/gold, Inter).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const TYPES = { rec: 'Recreational', med: 'Medical', hemp: 'Hemp & CBD' };

// A handful of stock Unsplash photos used as rotating storefront placeholders.
// All are hot-linkable, royalty-free under the Unsplash License, and not
// specific to any real dispensary. The gallery index is derived from the
// listing id so the same shop always gets the same photo.
const PHOTO_IDS = [
  'photo-1603909223429-69bb7101f420',
  'photo-1536819114556-1e10f967fb61',
  'photo-1589140915708-dd3c76263a4d',
  'photo-1584473457493-17c4c24290c5',
  'photo-1603909223358-9a06a5c75c53',
  'photo-1598662779094-110c2bad80b5',
  'photo-1603386329225-868f9b1ee6c9',
  'photo-1616690002677-eaf66165e7e9',
  'photo-1587049352846-4a222e784d38',
  'photo-1605600659908-0ef719419d41',
  'photo-1585751119414-ef2636f8aede',
  'photo-1599373553348-c16a65282b7e',
];
function photoFor(id) {
  let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `https://images.unsplash.com/${PHOTO_IDS[h % PHOTO_IDS.length]}?w=600&h=430&fit=crop`;
}

function heroImage(stateCode) {
  // Use neutral regional skyline/landscape photos (Unsplash).
  const byState = {
    MA: 'https://images.unsplash.com/photo-1501979376754-f88b8e1e3c81?w=1200&h=630&fit=crop',
    NJ: 'https://images.unsplash.com/photo-1582550739613-88c23f23c3bb?w=1200&h=630&fit=crop',
    CO: 'https://images.unsplash.com/photo-1571974599782-87624638275e?w=1200&h=630&fit=crop',
    NY: 'https://images.unsplash.com/photo-1496442226666-8d4d0e62e6e9?w=1200&h=630&fit=crop',
    CA: 'https://images.unsplash.com/photo-1501594907352-04cda38ebc29?w=1200&h=630&fit=crop',
  };
  return byState[stateCode] || 'https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=1200&h=630&fit=crop';
}

// ------------ TEMPLATE ------------
// The large HTML template below uses the same tokens/components as the Denver
// city page (which shipped as /city/denver/). We deduplicate layout so every
// city reads as one publication.
function render(city, listings, stateMeta) {
  const total = listings.length;
  const cats = ['rec', 'med', 'hemp'];
  const counts = Object.fromEntries(cats.map(c => [c, listings.filter(l => l.cats.includes(c)).length]));
  const stateLegal = stateMeta.st; // 'rec'|'med'|'hemp'

  const taxTotal = (() => {
    // Sum numeric percents that appear in city.taxLines for a quick headline.
    let sum = 0;
    for (const t of city.taxLines || []) {
      const m = String(t).match(/(\d+(?:\.\d+)?)\s*%/);
      if (m) sum += parseFloat(m[1]);
    }
    return sum;
  })();

  const neighborhoodsJson = JSON.stringify(city.neighborhoods || []);
  const shopsJson = JSON.stringify(listings.map(l => ({
    id: l.id,
    n: l.n,
    a: `${l.a}, ${l.c}, ${l.s}${l.z ? ' ' + l.z : ''}`,
    cats: l.cats.map(c => TYPES[c]).join(' · '),
    tag: l.cats[0] === 'med' ? 'Medical' : (l.cats.length > 1 ? 'Rec + Med' : 'Adult-use'),
    src: l.src || city.sourceTag || '',
    pic: photoFor(l.id),
    hood: '', // populated client-side by address keyword matching
  })));

  const canonical = `https://www.dispensary.reviews/city/${slug(stateMeta.n)}/${city.slug}/`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(city.city)} Dispensary Guide 2027 — ${esc(stateMeta.n)} · Dispensary.Reviews</title>
<meta name="description" content="Independent ${esc(city.city)}, ${esc(stateMeta.n)} dispensary guide: ${total} licensed stores, local legalization timeline, neighborhood atlas and license verification. Researched December 2026.">
<meta name="keywords" content="${esc(city.city)} dispensary, ${esc(city.city)} cannabis, ${esc(city.city)} marijuana, ${esc(stateMeta.n)} cannabis guide, ${esc(city.city)} recreational marijuana, ${esc(city.city)} dispensaries 2027">
<meta name="theme-color" content="#026873">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(city.city)} Dispensary Guide 2027 — ${esc(stateMeta.n)}">
<meta property="og:description" content="${esc(city.tagline || city.intro.slice(0, 160))}">
<meta property="og:image" content="${heroImage(city.state)}">
<meta property="og:url" content="${canonical}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23026873'/%3E%3Cpath d='M16 7l2.4 4.9 5.4.8-3.9 3.8.9 5.4L16 19.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z' fill='%23FFBE0B'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://images.unsplash.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/city/_shared/city.css">
<script type="application/ld+json">
${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'Article',
  headline: `${city.city} Dispensary Guide 2027`,
  description: `Independent ${city.city}, ${stateMeta.n} dispensary guide covering ${total} licensed stores and local law.`,
  datePublished: '2026-12-03',
  dateModified: '2026-12-03',
  author: { '@type': 'Organization', name: 'Dispensary.Reviews' },
  publisher: { '@type': 'Organization', name: 'Dispensary.Reviews', logo: { '@type': 'ImageObject', url: 'https://www.dispensary.reviews/img/u_owner.jpg' } },
  mainEntityOfPage: canonical,
  image: heroImage(city.state),
  about: { '@type': 'City', name: city.city, containedInPlace: { '@type': 'State', name: stateMeta.n } },
})}
</script>
<script type="application/ld+json">
${JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.dispensary.reviews/' },
    { '@type': 'ListItem', position: 2, name: stateMeta.n, item: `https://www.dispensary.reviews/state/${city.state.toLowerCase()}/` },
    { '@type': 'ListItem', position: 3, name: city.city, item: canonical },
  ],
})}
</script>
</head>
<body>
<div class="progress" id="progress"></div>

<header class="top">
 <div class="wrap hbar">
  <a href="/" class="logo" aria-label="Dispensary.Reviews home"><span class="sm">DISPENSARY</span><span class="bg">REVIEWS<svg viewBox="0 0 64 64" aria-hidden="true"><rect x="0" y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00" stroke-width="1"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg></span></a>
  <nav class="main" aria-label="Main">
   <div class="nv"><a href="/#how-it-works">How It Works</a></div>
   <div class="nv"><a href="/#explore">Explore</a></div>
   <div class="nv"><a href="/#state-laws">Laws</a></div>
   <div class="nv"><a href="/#faqs">FAQs</a></div>
   <div class="nv"><a href="/#for-dispensaries">For Dispensaries</a></div>
   <div class="nv"><a href="/#about">About</a></div>
   <div class="nv"><a href="/#quiz">Quiz</a></div>
  </nav>
  <form class="hsearch" action="/" onsubmit="location.href='/#search';return false" role="search"><input placeholder="Search dispensaries..." aria-label="Search dispensaries"><button aria-label="Search"><svg viewBox="0 0 24 24" fill="none" stroke="#333121" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg></button></form>
  <button class="burger" aria-label="Menu"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#333121" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
 </div>
</header>

<main>
<div class="container">
 <div class="crumb">
  <a href="/">Home</a>
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2l4 4-4 4"/></svg>
  <a href="/#explore-${stateMeta.c.toLowerCase()}">${esc(stateMeta.n)}</a>
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2l4 4-4 4"/></svg>
  <span>${esc(city.city)}</span>
 </div>
</div>

<section class="container">
 <div class="hero">
  <div class="kick">● City Guide · ${esc(stateMeta.n)}</div>
  <h1 class="reveal">${esc(city.city)} <em>Dispensary Guide</em></h1>
  <p class="lede reveal d1">${esc(city.tagline || city.intro.split('.')[0] + '.')}</p>
  <div class="meta-row reveal d2">
   <span><b>Researched</b> December 2026</span>
   <span><b>Jurisdiction</b> ${esc(city.city)}, ${esc(stateMeta.n)}</span>
   <span><b>Listings</b> ${total} verified</span>
   <span><b>Access</b> ${stateLegal === 'rec' ? '21+ adult-use & medical' : stateLegal === 'med' ? 'Medical card required' : 'Hemp/CBD only'}</span>
  </div>
  <div class="ms-art reveal d3">
   <div class="sun"></div><div class="cloud c1"></div><div class="cloud c2"></div>
   <div class="mtn">
    <svg viewBox="0 0 1200 320" preserveAspectRatio="none">
     <path d="M0 240 L140 120 L220 170 L320 70 L420 160 L520 100 L640 180 L740 90 L860 200 L960 130 L1080 210 L1200 150 L1200 320 L0 320 Z" fill="#a8cfc8"/>
     <path d="M0 260 L120 200 L250 230 L380 180 L520 230 L680 170 L820 240 L960 190 L1100 240 L1200 210 L1200 320 L0 320 Z" fill="#7bb0a9"/>
     <path d="M0 290 L160 260 L340 280 L520 250 L720 290 L900 260 L1100 290 L1200 270 L1200 320 L0 320 Z" fill="#026873"/>
     <g fill="#023E73">
      <rect x="520" y="200" width="42" height="90"/><rect x="570" y="220" width="30" height="70"/>
      <rect x="605" y="175" width="50" height="115"/><rect x="660" y="205" width="36" height="85"/>
      <rect x="700" y="235" width="30" height="55"/>
     </g>
    </svg>
   </div>
  </div>
 </div>

 <div class="stats">
  <div class="stat reveal"><p class="n" data-count="${total}" data-dec="0">0</p><p class="l">Licensed stores covered</p><p class="d">Source: ${esc(city.sourceTag || 'state regulator')}</p></div>
  <div class="stat reveal d1"><p class="n" data-count="${counts.rec}" data-dec="0">0</p><p class="l">Adult-use (21+)</p><p class="d">Recreational licenses</p></div>
  <div class="stat reveal d2"><p class="n" data-count="${counts.med}" data-dec="0">0</p><p class="l">Medical</p><p class="d">Patient-card required</p></div>
  <div class="stat reveal d3"><p class="n" data-count="${city.legalizedYear}" data-dec="0">0</p><p class="l">${esc(stateMeta.n)} legalized</p><p class="d">First retail: ${esc(city.firstSaleYear || '—')}</p></div>
 </div>
</section>

<!-- INTRO -->
<section class="container sec" id="about">
 <p class="kick reveal">About this guide</p>
 <h2 class="reveal d1">${esc(city.city)}'s regulated cannabis retail, in context</h2>
 <p class="lede reveal d2">${esc(city.intro)}</p>
 <div class="rgrid2 reveal d3">
  <div class="rcol">
   <h3>State regulator</h3>
   <p><a class="link" href="${esc(city.regulatorUrl)}" target="_blank" rel="noopener">${esc(city.regulator)}</a></p>
   <p class="small">${esc(city.regulatorNote || '')}</p>
  </div>
  <div class="rcol">
   <h3>Taxes you pay at the counter</h3>
   <ul class="plain">${(city.taxLines || []).map(t => `<li>${esc(t)}</li>`).join('')}</ul>
   ${taxTotal > 0 ? `<p class="small">Approximate combined baseline: ${taxTotal.toFixed(2)}% plus any per-ounce excise.</p>` : ''}
  </div>
 </div>
</section>

<!-- NEIGHBORHOODS -->
${(city.neighborhoods && city.neighborhoods.length) ? `
<section class="container sec" id="neighborhoods">
 <p class="kick reveal">City Atlas</p>
 <h2 class="reveal d1">Where ${esc(city.city)}'s dispensaries cluster</h2>
 <p class="lede reveal d2">Published commercial corridors with licensed storefront activity. Tap any neighborhood to filter the directory below.</p>
 <div class="hoods reveal d3" id="hoods">
  ${city.neighborhoods.map((h, i) => `<button class="hood" data-h="${esc(h.name)}"><b>${esc(h.name)}</b><span>${esc(h.note)}</span></button>`).join('')}
 </div>
</section>` : ''}

<!-- DIRECTORY -->
<section class="container sec" id="dispensaries">
 <p class="kick reveal">Retail Directory</p>
 <h2 class="reveal d1">${total} licensed ${esc(city.city)} dispensaries</h2>
 <p class="lede reveal d2">Compiled from state regulator records. No stars, no paid rankings. Search by name or filter by category — the full directory sits inside the interactive state map.</p>
 <div class="toolbar reveal d3">
  <button class="chip on" data-f="all">All ${total}</button>
  <button class="chip" data-f="rec">Recreational (${counts.rec})</button>
  <button class="chip" data-f="med">Medical (${counts.med})</button>
  <span style="flex:1"></span>
  <input type="search" id="dsearch" placeholder="Search by name or street..." aria-label="Search dispensaries">
 </div>
 <div class="dgrid" id="dgrid"></div>
 <p class="mnote" style="margin-top:14px">Source: ${esc(city.sourceTag || 'state regulator public records')}. License status and premises details should be verified against the regulator before you rely on them.</p>
</section>

<!-- REVIEW RUBRIC (shared) -->
<section class="container sec" id="rubric">
 <p class="kick reveal">Review Standards</p>
 <h2 class="reveal d1">How we evaluate a dispensary</h2>
 <p class="lede reveal d2">A 100-point editorial rubric with clear evidence requirements. A license check is a threshold — not evidence of exceptional service.</p>
 <div class="rubric reveal d3">
  <table>
   <thead><tr><th>Dimension</th><th>Points</th><th>Evidence required</th></tr></thead>
   <tbody>
    <tr><td><b>Licensing &amp; compliance</b></td><td class="pts">25</td><td>Current state and local licenses; published enforcement or recall information where relevant.</td></tr>
    <tr><td><b>Consumer information</b></td><td class="pts">20</td><td>Transparent product labeling, policies and accurate business information.</td></tr>
    <tr><td><b>Service &amp; education</b></td><td class="pts">20</td><td>Firsthand observation of staff explanations and customer interactions.</td></tr>
    <tr><td><b>Accessibility &amp; environment</b></td><td class="pts">15</td><td>Documented physical access and observed premises conditions.</td></tr>
    <tr><td><b>Price transparency</b></td><td class="pts">10</td><td>Comparable, dated information on pricing, taxes and fees.</td></tr>
    <tr><td><b>Community &amp; accountability</b></td><td class="pts">10</td><td>Documented practices, complaint handling and substantiated community activity.</td></tr>
   </tbody>
  </table>
 </div>
</section>

<!-- VERIFY -->
<section class="container sec" id="verify">
 <p class="kick reveal">Consumer Reference</p>
 <h2 class="reveal d1">Verify a license, not a logo</h2>
 <p class="lede reveal d2">The ${esc(city.regulator)} is the primary source. Four steps between a brand name and a confirmed, currently authorized premises.</p>
 <div class="verify">
  <div class="vstep reveal"><h3>Find the exact premises</h3><p>Record the public-facing name and complete address. Search the regulator's licensee list by address — a brand may operate multiple premises through different legal entities.</p></div>
  <div class="vstep reveal d1"><h3>Read license &amp; status</h3><p>A map marker is not proof of current authority. Check type, status, expiration and the address it applies to.</p></div>
  <div class="vstep reveal d2"><h3>Cross-check jurisdiction</h3><p>Confirm the premises is inside ${esc(city.city)} proper and not a neighboring municipality that uses a shared mailing address.</p></div>
  <div class="vstep reveal d3"><h3>Look for notices</h3><p>Public health departments publish cannabis recall and consumer protection notices. For a recall, compare the notice's identifying information with the product packaging — a brand name alone may not be enough.</p></div>
 </div>
</section>

<!-- LAWS -->
<section class="container sec" id="rules">
 <p class="kick reveal">The Law</p>
 <h2 class="reveal d1">Know the rules before a visit</h2>
 <p class="lede reveal d2">${esc(stateMeta.n)} and ${esc(city.city)} have distinct rules. This overview is not legal advice; check official sources before you travel.</p>
 <div class="rules">
  ${(city.localRules || []).map((r, i) => `<div class="rule reveal${i % 4 === 1 ? ' d1' : i % 4 === 2 ? ' d2' : i % 4 === 3 ? ' d3' : ''}"><div class="ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 8v4l3 2"/></svg></div><p>${esc(r)}</p></div>`).join('')}
 </div>
</section>

<!-- CTA -->
<section class="container">
 <div class="ctasplit reveal">
  <div>
   <h2>Browse every licensed ${esc(stateMeta.n)} dispensary</h2>
   <p>${total} ${esc(city.city)} stores sit inside the full ${esc(stateMeta.n)} directory — interactive map, verified Select profiles, filter by amenity.</p>
   <div class="btns">
    <a class="btn-gold" href="/#explore-${stateMeta.c.toLowerCase()}">Open the ${esc(stateMeta.n)} map
     <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
    </a>
    <a class="btn-ghost" href="/#quiz">Take the Match Quiz</a>
   </div>
  </div>
  <div class="art">
   <img src="${heroImage(city.state)}" alt="${esc(city.city)} skyline" loading="lazy">
  </div>
 </div>
</section>

<!-- FAQ -->
<section class="container sec" id="faq">
 <p class="kick reveal">Frequently Asked Questions</p>
 <h2 class="reveal d1">${esc(city.city)} questions</h2>
 <div class="faqs reveal d2" style="margin-top:22px">
  <details open><summary>Can anyone 21 or older walk into a ${esc(city.city)} dispensary?</summary><p>${stateLegal === 'rec' ? `Yes — adult-use retail access is limited to people 21 or older with a valid government-issued photo ID. Medical access is separate and requires a ${esc(stateMeta.n)} medical patient card.` : `No. ${esc(stateMeta.n)} does not permit adult-use retail; medical patients with a state-issued card can buy at licensed facilities.`}</p></details>
  <details><summary>Can I consume cannabis at the dispensary or nearby?</summary><p>No. A standard retail license does not authorize on-premises consumption. ${esc(city.city)} prohibits public consumption on streets, sidewalks, parks and transit property.</p></details>
  <details><summary>Can I take my purchase home across a state line?</summary><p>No. Cannabis bought in ${esc(stateMeta.n)} may not legally cross any state line, including into neighboring states that have also legalized.</p></details>
  <details><summary>Where can I verify a dispensary's license?</summary><p>Search the <a href="${esc(city.regulatorUrl)}" target="_blank" rel="noopener">${esc(city.regulator)}</a> licensee database by address. Confirm the license type, status and expiration — not just the business name.</p></details>
  <details><summary>Are the stores in this directory ranked?</summary><p>No. This directory lists every ${esc(city.city)} premises recorded in the state regulator's data. No customer experience was observed and no stars or scores were assigned.</p></details>
  <details><summary>Why aren't prices or menus shown here?</summary><p>They change daily. A static guide should not imply real-time accuracy. For live menus, visit a Select profile on the main directory.</p></details>
 </div>
</section>

</main>

<footer>
 <div class="container fbot">
  <div>© 2026 Dispensary.Reviews · Independent editorial publication · For adult readers 21+</div>
  <nav>
   <a href="/#about">About</a>
   <a href="/#faqs">FAQs</a>
   <a href="/#state-laws">State Laws</a>
   <a href="/legal/terms/">Terms</a>
   <a href="/legal/privacy/">Privacy</a>
  </nav>
 </div>
</footer>

<button class="toTop" id="toTop" aria-label="Back to top">
 <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 15l6-6 6 6"/></svg>
</button>

<script>
window.__CITY__ = ${JSON.stringify({ name: city.city, shops: JSON.parse(shopsJson), hoods: JSON.parse(neighborhoodsJson) })};
</script>
<script src="/city/_shared/city.js" defer></script>
</body>
</html>`;
}

function main(distRoot, data) {
  const cities = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'source-data', 'cities.json'), 'utf8')).cities;
  const stateMap = Object.fromEntries(data.states.map(s => [s.c, s]));

  // Write shared CSS + JS once.
  const sharedDir = path.join(distRoot, 'city', '_shared');
  fs.mkdirSync(sharedDir, { recursive: true });
  fs.writeFileSync(path.join(sharedDir, 'city.css'), SHARED_CSS);
  fs.writeFileSync(path.join(sharedDir, 'city.js'), SHARED_JS);

  const built = [];
  for (const c of cities) {
    const state = stateMap[c.state];
    if (!state) { console.warn(`[city-pages] skip ${c.city}: state ${c.state} not found`); continue; }
    const listings = data.listings.filter(l => l.s === c.state && l.c === c.city);
    if (!listings.length) { console.warn(`[city-pages] skip ${c.city}: no listings`); continue; }
    const html = render(c, listings, state);
    const dir = path.join(distRoot, 'city', slug(state.n), c.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    built.push({ url: `/city/${slug(state.n)}/${c.slug}/`, city: c.city, state: c.state, listings: listings.length });
  }
  return built;
}

// ------------ SHARED ASSETS ------------
const SHARED_CSS = `/* City-guide shared styles — tokens match site/index.html */
:root{color-scheme:light;--ink:#333121;--teal:#026873;--teal2:#196774;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb;--inter:'Inter',system-ui,sans-serif}
*{box-sizing:border-box;min-width:0}
html{scroll-behavior:smooth;scroll-padding-top:96px}
@media(max-width:760px){html{scroll-padding-top:76px}}
body{margin:0;background:#fff;color:var(--ink);font:16px/1.5 var(--inter);overflow-x:clip;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}
button{font:inherit;cursor:pointer;background:none;border:0;color:inherit}
img{display:block;max-width:100%}
.wrap{max-width:1440px;margin:0 auto;padding:0 clamp(16px,1.75vw,28px)}
.container{max-width:1160px;margin:0 auto;padding:0 clamp(16px,1.75vw,28px)}

header.top{background:#fff;position:sticky;top:0;z-index:50;box-shadow:0 4px 6px -1px rgba(0,0,0,.1),0 2px 4px -2px rgba(0,0,0,.1)}
.hbar{height:82px;display:flex;align-items:center;gap:20px}
.logo{display:flex;flex-direction:column;flex-shrink:0;line-height:1;color:var(--ink)}
.logo .sm{font:500 10.5px/1 var(--inter);letter-spacing:.53em;margin-bottom:4px;padding-left:2px}
.logo .bg{display:flex;align-items:flex-end;gap:5px;font:500 33px/.86 var(--inter);letter-spacing:-.005em}
.logo svg{width:31px;height:31px;margin-bottom:-1px}
nav.main{display:flex;align-items:center;gap:2px;margin-left:10px}
.nv>a{display:flex;align-items:center;gap:4px;padding:8px 12px;font:500 14px/20px var(--inter);color:var(--gray7);border-radius:6px;transition:color .2s}
.nv>a:hover{color:var(--teal)}
.hsearch{margin-left:auto;position:relative;width:260px}
.hsearch input{width:100%;border:2.4px solid var(--ink);border-radius:12px;padding:12px 48px 12px 24px;font:500 16px/1 var(--inter);color:var(--ink);background:transparent;outline:0}
.hsearch button{position:absolute;right:14px;top:50%;transform:translateY(-50%);width:22px;height:22px;padding:0}
.burger{display:none;margin-left:auto;width:44px;height:44px;align-items:center;justify-content:center}

.crumb{padding:18px 0 0;font:500 13px var(--inter);color:var(--gray7);display:flex;gap:8px;align-items:center;flex-wrap:wrap}
.crumb a{color:var(--teal)} .crumb a:hover{text-decoration:underline}
.crumb svg{width:10px;height:10px}

.hero{position:relative;overflow:hidden;background:linear-gradient(180deg,#eaf3f1 0%,#dfeeeb 60%,#fff 100%);border-radius:28px;margin:22px 0 10px;padding:56px clamp(24px,4vw,64px) 0}
.hero .kick{display:inline-flex;align-items:center;gap:8px;background:rgba(2,104,115,.1);color:var(--teal);font:600 12px var(--inter);letter-spacing:.14em;padding:8px 16px;border-radius:999px;text-transform:uppercase}
.hero h1{font:800 clamp(44px,6.5vw,88px)/1 var(--inter);color:var(--ink);margin:18px 0 10px;letter-spacing:-.02em;max-width:900px}
.hero h1 em{font-style:normal;color:var(--teal);display:block}
.hero p.lede{font:500 clamp(17px,1.4vw,21px)/1.5 var(--inter);color:var(--gray7);max-width:620px;margin:0 0 28px}
.hero .meta-row{display:flex;flex-wrap:wrap;gap:10px 22px;padding:18px 0 0;font:500 13px var(--inter);color:var(--gray7)}
.hero .meta-row b{color:var(--ink)}
.hero .ms-art{position:relative;margin-top:36px;height:320px}
.hero .mtn{position:absolute;bottom:0;left:0;right:0;height:100%;overflow:hidden;border-radius:20px 20px 0 0}
.hero .mtn svg{width:100%;height:100%;display:block}
.hero .sun{position:absolute;right:8%;top:10%;width:110px;height:110px;border-radius:50%;background:radial-gradient(circle at 35% 35%,#ffe28a,#ffbe0b);box-shadow:0 0 60px rgba(255,190,11,.4);animation:sunpulse 5s ease-in-out infinite}
@keyframes sunpulse{0%,100%{transform:scale(1)}50%{transform:scale(1.06)}}
.cloud{position:absolute;background:#fff;border-radius:999px;opacity:.85;filter:blur(1px);animation:float 24s linear infinite}
.cloud::before,.cloud::after{content:'';position:absolute;background:#fff;border-radius:50%}
.c1{width:120px;height:28px;top:16%;left:-150px;animation-duration:38s}
.c1::before{width:50px;height:50px;top:-22px;left:22px}
.c1::after{width:40px;height:40px;top:-14px;left:70px}
.c2{width:90px;height:22px;top:28%;left:-150px;animation-duration:48s;animation-delay:-14s;opacity:.7}
.c2::before{width:40px;height:40px;top:-18px;left:16px}
.c2::after{width:30px;height:30px;top:-10px;left:48px}
@keyframes float{from{transform:translateX(0)}to{transform:translateX(calc(100vw + 200px))}}

.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;margin:28px 0 46px}
.stat{background:#fff;border:1px solid var(--line);border-radius:18px;padding:22px 20px;transition:transform .3s,box-shadow .3s,border-color .3s}
.stat:hover{transform:translateY(-4px);box-shadow:0 10px 30px rgba(2,104,115,.1);border-color:var(--teal)}
.stat .n{font:700 clamp(28px,3vw,40px)/1 var(--inter);color:var(--teal);margin:0}
.stat .l{font:500 13px/1.4 var(--inter);color:var(--gray7);margin:8px 0 0}
.stat .d{font:500 11px/1.4 var(--inter);color:#9aa3a3;margin:4px 0 0}

.sec{padding:38px 0}
.sec .kick{font:600 12px var(--inter);letter-spacing:.14em;text-transform:uppercase;color:var(--teal);margin:0 0 10px}
.sec h2{font:700 clamp(28px,3.3vw,42px)/1.15 var(--inter);color:var(--ink);margin:0 0 10px;letter-spacing:-.01em}
.sec .lede{font:400 17px/1.55 var(--inter);color:var(--gray7);max-width:720px;margin:0 0 28px}

.rgrid2{display:grid;grid-template-columns:1fr 1fr;gap:22px;margin-top:10px}
.rcol{background:#f6f7f5;border-radius:18px;padding:22px 24px}
.rcol h3{font:700 16px var(--inter);color:var(--ink);margin:0 0 8px}
.rcol p{margin:0 0 6px;font:400 15px/1.55 var(--inter);color:var(--gray7)}
.rcol ul.plain{list-style:none;padding:0;margin:0}
.rcol ul.plain li{padding-left:20px;position:relative;font:400 14px/1.55 var(--inter);color:var(--gray7);margin:4px 0}
.rcol ul.plain li::before{content:'';position:absolute;left:0;top:10px;width:8px;height:2px;background:var(--teal)}
.rcol .small{font-size:12px;color:#8a8677;margin-top:8px}
.link{color:var(--teal);font-weight:600;text-decoration:underline;text-underline-offset:3px}

.hoods{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
.hood{text-align:left;background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px;cursor:pointer;transition:all .25s}
.hood:hover{border-color:var(--teal);transform:translateY(-2px);box-shadow:0 10px 24px rgba(0,0,0,.05)}
.hood.on{border-color:var(--teal);background:#eef6f7}
.hood b{display:block;font:700 15px var(--inter);color:var(--ink);margin-bottom:4px}
.hood span{font:400 13px/1.5 var(--inter);color:var(--gray7)}

.toolbar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:0 0 20px}
.chip{font:500 13px var(--inter);color:var(--gray7);background:#fff;border:1px solid var(--line);padding:9px 16px;border-radius:999px;cursor:pointer;transition:all .2s}
.chip:hover{border-color:var(--teal);color:var(--teal)}
.chip.on{background:var(--teal);color:#fff;border-color:var(--teal)}
#dsearch{border:1px solid var(--line);border-radius:999px;padding:9px 16px;font:500 13px var(--inter);outline:0;width:220px}
#dsearch:focus{border-color:var(--teal)}

.dgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px 18px}
.dcard{background:#fff;border:1px solid var(--line);border-radius:18px;overflow:hidden;transition:transform .35s,box-shadow .35s,border-color .35s;display:block;animation:fadeUp .5s both}
.dcard:hover{transform:translateY(-6px);box-shadow:0 18px 40px rgba(0,0,0,.08);border-color:var(--teal)}
.dcard .im{aspect-ratio:1.4;overflow:hidden;background:#dfeeeb;position:relative}
.dcard .im img{width:100%;height:100%;object-fit:cover;transition:transform .6s}
.dcard:hover .im img{transform:scale(1.07)}
.dcard .im .tag{position:absolute;top:12px;left:12px;background:#fff;color:var(--teal);font:600 11px var(--inter);padding:5px 10px;border-radius:999px}
.dcard .bd{padding:18px 18px 20px}
.dcard h3{font:700 17px/1.3 var(--inter);color:var(--ink);margin:0 0 6px}
.dcard .addr{font:400 13px/1.45 var(--inter);color:var(--gray7);margin:0 0 10px;display:flex;gap:6px;align-items:flex-start}
.dcard .addr svg{width:12px;height:12px;flex:none;margin-top:3px;color:var(--teal)}
.dcard .lic{font:500 12px var(--inter);color:#8a8677;border-top:1px dashed var(--line);padding-top:10px;margin:10px 0 0}
@keyframes fadeUp{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:none}}
.mnote{color:#8a8677;font-size:12px;line-height:1.5}

.rubric{overflow-x:auto;background:#fff;border:1px solid var(--line);border-radius:18px}
.rubric table{width:100%;border-collapse:collapse;font:500 14px var(--inter)}
.rubric th,.rubric td{text-align:left;padding:16px 18px;border-bottom:1px solid var(--line)}
.rubric thead{background:var(--teal);color:#fff}
.rubric th{font:600 13px var(--inter);letter-spacing:.04em;text-transform:uppercase}
.rubric td.pts{font:700 20px var(--inter);color:var(--teal);width:80px}
.rubric tr:last-child td{border-bottom:0}
.rubric tr:hover td{background:#f6f7f5}

.verify{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;counter-reset:vs}
.vstep{background:#f6f7f5;border-radius:16px;padding:22px;position:relative;transition:all .3s}
.vstep:hover{background:var(--teal);color:#fff}
.vstep:hover h3,.vstep:hover p{color:inherit}
.vstep::before{counter-increment:vs;content:counter(vs);position:absolute;top:16px;right:18px;font:800 36px var(--inter);color:rgba(2,104,115,.14);transition:color .3s}
.vstep:hover::before{color:rgba(255,255,255,.3)}
.vstep h3{font:700 16px var(--inter);color:var(--ink);margin:0 0 6px;transition:color .3s}
.vstep p{font:400 14px/1.55 var(--inter);color:var(--gray7);margin:0;transition:color .3s}

.rules{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:14px}
.rule{background:#fff;border:1px solid var(--line);border-radius:16px;padding:22px 20px;transition:all .3s;position:relative;overflow:hidden}
.rule::before{content:'';position:absolute;left:0;top:0;bottom:0;width:4px;background:var(--teal);transform:scaleY(0);transform-origin:top;transition:transform .3s}
.rule:hover::before{transform:scaleY(1)}
.rule:hover{transform:translateY(-3px);box-shadow:0 10px 30px rgba(0,0,0,.06)}
.rule .ic{display:inline-grid;place-items:center;width:40px;height:40px;background:rgba(2,104,115,.1);border-radius:10px;color:var(--teal);margin-bottom:12px}
.rule p{font:400 14px/1.55 var(--inter);color:var(--gray7);margin:0}

.faqs details{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px 22px;margin-bottom:10px;transition:border-color .2s}
.faqs details[open]{border-color:var(--teal)}
.faqs summary{font:600 16px var(--inter);color:var(--ink);cursor:pointer;list-style:none;display:flex;justify-content:space-between;align-items:center;gap:12px}
.faqs summary::-webkit-details-marker{display:none}
.faqs summary::after{content:'+';font:300 26px var(--inter);color:var(--teal);transition:transform .2s}
.faqs details[open] summary::after{transform:rotate(45deg)}
.faqs details p{font:400 15px/1.6 var(--inter);color:var(--gray7);margin:12px 0 0}

.ctasplit{position:relative;border-radius:24px;overflow:hidden;background:var(--navy);color:#fff;padding:48px clamp(24px,4vw,56px);display:grid;grid-template-columns:1.1fr 1fr;gap:28px;align-items:center;margin:40px 0}
.ctasplit::after{content:'';position:absolute;top:-80px;right:-80px;width:280px;height:280px;border-radius:50%;background:radial-gradient(circle,rgba(255,190,11,.3),transparent 70%);pointer-events:none}
.ctasplit h2{font:700 clamp(26px,3vw,36px)/1.2 var(--inter);margin:0 0 10px;letter-spacing:-.01em}
.ctasplit p{font:400 16px/1.6 var(--inter);opacity:.85;margin:0 0 20px}
.ctasplit .btns{display:flex;gap:10px;flex-wrap:wrap}
.btn-gold{background:var(--gold);color:#fff;border-radius:10px;font:600 15px var(--inter);padding:14px 22px;display:inline-flex;align-items:center;gap:8px;transition:transform .3s}
.btn-gold:hover{transform:translateY(-4px)}
.btn-ghost{background:transparent;border:1.5px solid rgba(255,255,255,.4);color:#fff;border-radius:10px;font:600 15px var(--inter);padding:13px 22px;transition:background .25s}
.btn-ghost:hover{background:rgba(255,255,255,.1)}
.ctasplit .art{aspect-ratio:1;border-radius:20px;overflow:hidden;position:relative;z-index:1}
.ctasplit .art img{width:100%;height:100%;object-fit:cover}

footer{border-top:1px solid var(--line);margin-top:60px;padding:30px 0}
.fbot{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:16px;font-size:12px;color:var(--gray7)}
.fbot nav{display:flex;gap:18px;flex-wrap:wrap}
.fbot a:hover{color:var(--teal)}

.reveal{opacity:0;transform:translateY(24px);transition:opacity .7s cubic-bezier(.2,.8,.2,1),transform .7s cubic-bezier(.2,.8,.2,1)}
.reveal.in{opacity:1;transform:none}
.reveal.d1{transition-delay:.08s}.reveal.d2{transition-delay:.16s}.reveal.d3{transition-delay:.24s}.reveal.d4{transition-delay:.32s}
.progress{position:fixed;top:0;left:0;right:0;height:3px;background:var(--gold);transform:scaleX(0);transform-origin:left;z-index:60;transition:transform .1s}
.toTop{position:fixed;right:22px;bottom:22px;width:48px;height:48px;border-radius:50%;background:var(--teal);color:#fff;display:grid;place-items:center;box-shadow:0 10px 24px rgba(2,104,115,.3);opacity:0;pointer-events:none;transition:all .25s;z-index:55}
.toTop.on{opacity:1;pointer-events:auto}
.toTop:hover{transform:translateY(-4px)}

@media(max-width:1023px){.verify{grid-template-columns:repeat(2,1fr)}.dgrid{grid-template-columns:repeat(2,minmax(0,1fr))}.rgrid2{grid-template-columns:1fr}.ctasplit{grid-template-columns:1fr}.ctasplit .art{max-height:280px;aspect-ratio:1.8}}
@media(max-width:760px){nav.main,.hsearch{display:none}.burger{display:flex}.hbar{height:64px}.logo .bg{font-size:26px}.logo svg{width:24px;height:24px}.hero{padding:36px 22px 0;border-radius:22px}.hero .ms-art{height:200px}.stats{grid-template-columns:repeat(2,1fr);gap:10px}.dgrid{grid-template-columns:1fr}.verify{grid-template-columns:1fr}}
@media(prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}.reveal{opacity:1;transform:none}}
`;

const SHARED_JS = `// Shared interactive behaviour for every /city/ page. Reads window.__CITY__.
(function(){
 const C = window.__CITY__ || {shops:[],hoods:[]};
 const grid = document.getElementById('dgrid');
 if(!grid) return;
 const esc = s => String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const PIN = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a7 7 0 0 0-7 7c0 5.2 7 13 7 13s7-7.8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z"/></svg>';
 let catFilter='all',hoodFilter='',q='';
 function match(s){
   if(catFilter==='rec' && !/Recreational/.test(s.cats)) return false;
   if(catFilter==='med' && !/Medical/.test(s.cats)) return false;
   if(q && !(s.n.toLowerCase().includes(q)||s.a.toLowerCase().includes(q))) return false;
   if(hoodFilter){
    const addr = s.a.toLowerCase();
    const hk = hoodFilter.toLowerCase();
    // Loose address keyword match against neighborhood name tokens
    const toks = hk.split(/[^a-z0-9]+/).filter(t=>t.length>3);
    if(!toks.some(t=>addr.includes(t))) return false;
   }
   return true;
 }
 function render(){
   const L = C.shops.filter(match);
   grid.innerHTML = L.length ? L.map((s,i)=>\`
     <a class="dcard" href="/#explore" style="animation-delay:\${i*0.03}s">
      <div class="im"><span class="tag">\${esc(s.tag)}</span><img loading="lazy" src="\${s.pic}" alt="\${esc(s.n)} storefront illustration"></div>
      <div class="bd">
       <h3>\${esc(s.n)}</h3>
       <p class="addr">\${PIN}<span>\${esc(s.a)}</span></p>
       <p class="lic">Source: \${esc(s.src)}</p>
      </div>
     </a>\`).join('') : '<p style="padding:40px;text-align:center;color:#777;grid-column:1/-1">No stores match this filter.</p>';
 }
 document.querySelectorAll('.chip').forEach(c=>c.addEventListener('click',()=>{
   document.querySelectorAll('.chip').forEach(x=>x.classList.remove('on'));
   c.classList.add('on'); catFilter=c.dataset.f; render();
 }));
 const hoods = document.getElementById('hoods');
 if(hoods) hoods.addEventListener('click',e=>{
   const b = e.target.closest('.hood'); if(!b) return;
   if(b.classList.contains('on')){ b.classList.remove('on'); hoodFilter=''; }
   else { hoods.querySelectorAll('.hood').forEach(x=>x.classList.remove('on')); b.classList.add('on'); hoodFilter=b.dataset.h; }
   render();
 });
 const ds = document.getElementById('dsearch');
 if(ds) ds.addEventListener('input',e=>{q=e.target.value.toLowerCase();render()});
 render();

 // Reveal-on-scroll
 const io = new IntersectionObserver(es=>{for(const e of es){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}}},{threshold:.12,rootMargin:'0px 0px -40px'});
 document.querySelectorAll('.reveal').forEach(el=>io.observe(el));

 // Stat counters
 const sio = new IntersectionObserver(es=>{for(const e of es){if(e.isIntersecting){
  const el=e.target.querySelector('.n'); if(!el) return;
  const target=parseFloat(el.dataset.count); const dec=el.dataset.dec!==undefined?parseInt(el.dataset.dec):(target>=10?(target>=100?1:2):2);
  const start=performance.now(),dur=1200;
  function step(t){const p=Math.min(1,(t-start)/dur);const v=target*(1-Math.pow(1-p,3));el.textContent=dec===0?Math.round(v):v.toFixed(dec);if(p<1)requestAnimationFrame(step)}
  requestAnimationFrame(step); sio.unobserve(e.target);
 }}},{threshold:.4});
 document.querySelectorAll('.stat').forEach(s=>sio.observe(s));

 // Progress + toTop
 const pb=document.getElementById('progress'),tt=document.getElementById('toTop');
 addEventListener('scroll',()=>{const h=document.documentElement;pb.style.transform='scaleX('+(h.scrollTop/Math.max(1,h.scrollHeight-h.clientHeight))+')';tt.classList.toggle('on',h.scrollTop>600)},{passive:true});
 tt.addEventListener('click',()=>scrollTo({top:0,behavior:'smooth'}));
})();
`;

module.exports = { main };
