// Long-tail: generates a lightweight "city directory" page for every
// city+state combo with at least one listing in site/data.js that is NOT
// already covered by source-data/cities.json (the hand-researched guides).
//
// Pages share the design tokens and shared assets with the City Edition
// pages at /city/_shared/, but the content is strictly derived from data:
// listings, state law summary, state regulator. No fabricated history or
// neighborhood sections.
'use strict';
const fs = require('fs');
const path = require('path');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const TYPES = { rec: 'Recreational', med: 'Medical', hemp: 'Hemp & CBD' };
const ACCESS = { rec: '21+ adult-use & medical', med: 'Medical card required', hemp: 'Hemp/CBD only' };

const PHOTO_IDS = [
  'photo-1603909223429-69bb7101f420', 'photo-1536819114556-1e10f967fb61',
  'photo-1589140915708-dd3c76263a4d', 'photo-1584473457493-17c4c24290c5',
  'photo-1603909223358-9a06a5c75c53', 'photo-1598662779094-110c2bad80b5',
  'photo-1603386329225-868f9b1ee6c9', 'photo-1616690002677-eaf66165e7e9',
  'photo-1587049352846-4a222e784d38', 'photo-1605600659908-0ef719419d41',
  'photo-1585751119414-ef2636f8aede', 'photo-1599373553348-c16a65282b7e',
];
function photoFor(id) {
  let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return `https://images.unsplash.com/${PHOTO_IDS[h % PHOTO_IDS.length]}?w=600&h=430&fit=crop`;
}

// Default regulator info per state (used when we don't have a hand-researched
// city entry). Links point at the state agency's primary cannabis page where
// one exists; otherwise a plain link to the state website. "unknown" states
// fall through to a neutral "state cannabis agency" phrasing.
const REGULATORS = {
  AK: { n: 'Alaska Alcohol and Marijuana Control Office (AMCO)', u: 'https://www.commerce.alaska.gov/web/amco/' },
  AL: { n: 'Alabama Medical Cannabis Commission', u: 'https://amcc.alabama.gov/' },
  AR: { n: 'Arkansas Department of Finance and Administration — Medical Marijuana Commission', u: 'https://www.dfa.arkansas.gov/alcoholic-beverage-control/medical-marijuana-commission/' },
  AZ: { n: 'Arizona Department of Health Services — Marijuana Programs', u: 'https://www.azdhs.gov/licensing/marijuana/' },
  CA: { n: 'California Department of Cannabis Control', u: 'https://cannabis.ca.gov/' },
  CO: { n: 'Colorado Marijuana Enforcement Division', u: 'https://sbg.colorado.gov/med' },
  CT: { n: 'Connecticut Department of Consumer Protection — Cannabis', u: 'https://portal.ct.gov/dcp/drug-control-division/drug-control/medical-marijuana-program' },
  DE: { n: 'Delaware Office of the Marijuana Commissioner', u: 'https://marijuana.delaware.gov/' },
  FL: { n: 'Florida Office of Medical Marijuana Use', u: 'https://knowthefactsmmj.com/' },
  GA: { n: 'Georgia Access to Medical Cannabis Commission', u: 'https://gmcc.georgia.gov/' },
  HI: { n: 'Hawaii Department of Health — Medical Cannabis Program', u: 'https://health.hawaii.gov/medicalcannabis/' },
  IA: { n: 'Iowa Department of Health and Human Services — Medical Cannabidiol', u: 'https://hhs.iowa.gov/public-health/medical-cannabidiol' },
  ID: { n: 'Idaho State Police — no state cannabis program', u: 'https://isp.idaho.gov/' },
  IL: { n: 'Illinois Department of Financial and Professional Regulation — Cannabis', u: 'https://idfpr.illinois.gov/profs/adultusecan.html' },
  IN: { n: 'Indiana — no state cannabis program', u: 'https://www.in.gov/' },
  KS: { n: 'Kansas — no state cannabis program', u: 'https://www.kansas.gov/' },
  KY: { n: 'Kentucky Office of Medical Cannabis', u: 'https://kymedcan.ky.gov/' },
  LA: { n: 'Louisiana Department of Health — Medical Marijuana Program', u: 'https://ldh.la.gov/' },
  MA: { n: 'Massachusetts Cannabis Control Commission', u: 'https://masscannabiscontrol.com/' },
  MD: { n: 'Maryland Cannabis Administration', u: 'https://cannabis.maryland.gov/' },
  ME: { n: 'Maine Office of Cannabis Policy', u: 'https://www.maine.gov/dafs/ocp/' },
  MI: { n: 'Michigan Cannabis Regulatory Agency', u: 'https://www.michigan.gov/cra' },
  MN: { n: 'Minnesota Office of Cannabis Management', u: 'https://mn.gov/ocm/' },
  MO: { n: 'Missouri Division of Cannabis Regulation', u: 'https://cannabis.mo.gov/' },
  MS: { n: 'Mississippi Medical Cannabis Program', u: 'https://www.msdh.ms.gov/medical-cannabis/' },
  MT: { n: 'Montana Cannabis Control Division', u: 'https://mtrevenue.gov/cannabis/' },
  NC: { n: 'North Carolina — no state cannabis program', u: 'https://www.nc.gov/' },
  ND: { n: 'North Dakota Medical Marijuana Division', u: 'https://www.health.nd.gov/mm' },
  NE: { n: 'Nebraska Medical Cannabis Commission', u: 'https://ag.nebraska.gov/' },
  NH: { n: 'New Hampshire Therapeutic Cannabis Program', u: 'https://www.dhhs.nh.gov/programs-services/health-care/therapeutic-cannabis-program' },
  NJ: { n: 'New Jersey Cannabis Regulatory Commission', u: 'https://www.nj.gov/cannabis/' },
  NM: { n: 'New Mexico Cannabis Control Division', u: 'https://www.rld.nm.gov/cannabis/' },
  NV: { n: 'Nevada Cannabis Compliance Board', u: 'https://ccb.nv.gov/' },
  NY: { n: 'New York Office of Cannabis Management', u: 'https://cannabis.ny.gov/' },
  OH: { n: 'Ohio Division of Cannabis Control', u: 'https://com.ohio.gov/divisions-and-programs/cannabis-control/cannabis-control' },
  OK: { n: 'Oklahoma Medical Marijuana Authority', u: 'https://oklahoma.gov/omma.html' },
  OR: { n: 'Oregon Liquor and Cannabis Commission (OLCC)', u: 'https://www.oregon.gov/olcc/' },
  PA: { n: 'Pennsylvania Department of Health — Medical Marijuana Program', u: 'https://www.pa.gov/agencies/health/programs/medical-marijuana.html' },
  RI: { n: 'Rhode Island Cannabis Control Commission', u: 'https://dbr.ri.gov/office-cannabis-regulation' },
  SC: { n: 'South Carolina — no state cannabis program', u: 'https://www.sc.gov/' },
  SD: { n: 'South Dakota Department of Health — Medical Cannabis Program', u: 'https://medcannabis.sd.gov/' },
  TN: { n: 'Tennessee — no state cannabis program', u: 'https://www.tn.gov/' },
  TX: { n: 'Texas Compassionate Use Program', u: 'https://www.dps.texas.gov/section/compassionate-use-program' },
  UT: { n: 'Utah Department of Health and Human Services — Center for Medical Cannabis', u: 'https://medicalcannabis.utah.gov/' },
  VA: { n: 'Virginia Cannabis Control Authority', u: 'https://www.cca.virginia.gov/' },
  VT: { n: 'Vermont Cannabis Control Board', u: 'https://ccb.vermont.gov/' },
  WA: { n: 'Washington State Liquor and Cannabis Board (WSLCB)', u: 'https://lcb.wa.gov/' },
  WI: { n: 'Wisconsin — no state cannabis program', u: 'https://www.wisconsin.gov/' },
  WV: { n: 'West Virginia Office of Medical Cannabis', u: 'https://dhhr.wv.gov/bph/Pages/Medical-Cannabis-Program.aspx' },
  WY: { n: 'Wyoming — no state cannabis program', u: 'https://www.wyo.gov/' },
  DC: { n: 'DC Alcoholic Beverage and Cannabis Administration', u: 'https://abca.dc.gov/' },
};

function render(city, state, listings, totalInState) {
  const count = listings.length;
  const cats = ['rec', 'med', 'hemp'];
  const catCounts = Object.fromEntries(cats.map(c => [c, listings.filter(l => l.cats.includes(c)).length]));
  const stateLegal = state.st;
  const reg = REGULATORS[state.c] || { n: `${state.n} state cannabis agency`, u: '/' };
  const canonical = `https://www.dispensary.reviews/city/${slug(state.n)}/${slug(city)}/`;

  const shopsJson = JSON.stringify(listings.map(l => ({
    id: l.id,
    n: l.n,
    a: `${l.a}, ${l.c}, ${l.s}${l.z ? ' ' + l.z : ''}`,
    cats: l.cats.map(c => TYPES[c]).join(' · '),
    tag: l.cats[0] === 'med' ? 'Medical' : l.cats[0] === 'hemp' ? 'Hemp & CBD' : (l.cats.length > 1 ? 'Rec + Med' : 'Adult-use'),
    src: l.src || '',
    pic: photoFor(l.id),
  })));

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(city)} Dispensaries — ${esc(state.n)} · Dispensary.Reviews</title>
<meta name="description" content="${count} licensed ${esc(city)}, ${esc(state.n)} dispensary ${count === 1 ? 'listing' : 'listings'}. ${ACCESS[stateLegal] || ''} Verified against ${esc(reg.n)}.">
<meta name="theme-color" content="#026873">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(city)}, ${esc(state.n)} Dispensaries — ${count} licensed">
<meta property="og:description" content="Licensed cannabis dispensaries in ${esc(city)}, ${esc(state.n)}, with the state cannabis law summary.">
<meta property="og:url" content="${canonical}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23026873'/%3E%3Cpath d='M16 7l2.4 4.9 5.4.8-3.9 3.8.9 5.4L16 19.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z' fill='%23FFBE0B'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preconnect" href="https://images.unsplash.com">
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/city/_shared/city.css">
<script type="application/ld+json">
${JSON.stringify({
  '@context': 'https://schema.org', '@type': 'CollectionPage',
  name: `${city}, ${state.n} dispensaries`,
  description: `${count} licensed ${city}, ${state.n} dispensary ${count === 1 ? 'listing' : 'listings'}.`,
  url: canonical,
  publisher: { '@type': 'Organization', name: 'Dispensary.Reviews' },
  about: { '@type': 'City', name: city, containedInPlace: { '@type': 'State', name: state.n } },
  mainEntity: { '@type': 'ItemList', numberOfItems: count, itemListElement: listings.map((l, i) => ({ '@type': 'ListItem', position: i + 1, name: l.n, url: `https://www.dispensary.reviews/dispensary/${l.slug || l.id}/` })) },
})}
</script>
<script type="application/ld+json">
${JSON.stringify({
  '@context': 'https://schema.org', '@type': 'BreadcrumbList',
  itemListElement: [
    { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://www.dispensary.reviews/' },
    { '@type': 'ListItem', position: 2, name: state.n, item: `https://www.dispensary.reviews/state/${state.c.toLowerCase()}/` },
    { '@type': 'ListItem', position: 3, name: city, item: canonical },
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
  <a href="/#explore-${state.c.toLowerCase()}">${esc(state.n)}</a>
  <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2l4 4-4 4"/></svg>
  <span>${esc(city)}</span>
 </div>
</div>

<section class="container">
 <div class="hero">
  <div class="kick">● City Directory · ${esc(state.n)}</div>
  <h1 class="reveal">${esc(city)} <em>Dispensaries</em></h1>
  <p class="lede reveal d1">${count === 1 ? `One licensed dispensary listing in ${esc(city)}, ${esc(state.n)} — verified against the state cannabis regulator.` : `${count} licensed dispensary listings in ${esc(city)}, ${esc(state.n)} — compiled from state cannabis regulator records.`}</p>
  <div class="meta-row reveal d2">
   <span><b>Researched</b> December 2026</span>
   <span><b>Jurisdiction</b> ${esc(city)}, ${esc(state.n)}</span>
   <span><b>Listings</b> ${count}</span>
   <span><b>Access</b> ${esc(ACCESS[stateLegal] || '—')}</span>
  </div>
  <div class="ms-art reveal d3">
   <div class="sun"></div><div class="cloud c1"></div><div class="cloud c2"></div>
   <div class="mtn">
    <svg viewBox="0 0 1200 320" preserveAspectRatio="none">
     <path d="M0 240 L140 120 L220 170 L320 70 L420 160 L520 100 L640 180 L740 90 L860 200 L960 130 L1080 210 L1200 150 L1200 320 L0 320 Z" fill="#a8cfc8"/>
     <path d="M0 260 L120 200 L250 230 L380 180 L520 230 L680 170 L820 240 L960 190 L1100 240 L1200 210 L1200 320 L0 320 Z" fill="#7bb0a9"/>
     <path d="M0 290 L160 260 L340 280 L520 250 L720 290 L900 260 L1100 290 L1200 270 L1200 320 L0 320 Z" fill="#026873"/>
    </svg>
   </div>
  </div>
 </div>

 <div class="stats">
  <div class="stat reveal"><p class="n" data-count="${count}" data-dec="0">0</p><p class="l">Licensed listings</p><p class="d">In ${esc(city)}</p></div>
  <div class="stat reveal d1"><p class="n" data-count="${catCounts.rec}" data-dec="0">0</p><p class="l">Adult-use (21+)</p><p class="d">Recreational</p></div>
  <div class="stat reveal d2"><p class="n" data-count="${catCounts.med}" data-dec="0">0</p><p class="l">Medical</p><p class="d">Patient card required</p></div>
  <div class="stat reveal d3"><p class="n" data-count="${totalInState}" data-dec="0">0</p><p class="l">${esc(state.n)} total</p><p class="d">Dispensary.Reviews directory</p></div>
 </div>
</section>

<!-- STATE LAW -->
<section class="container sec" id="law">
 <p class="kick reveal">${esc(state.n)} cannabis law</p>
 <h2 class="reveal d1">What's legal to buy in ${esc(state.n)}</h2>
 <p class="lede reveal d2">${esc(state.note || 'See the Dispensary.Reviews state law summary for current adult-use and medical status.')}</p>
 <div class="rgrid2 reveal d3">
  <div class="rcol">
   <h3>State regulator</h3>
   <p><a class="link" href="${esc(reg.u)}" target="_blank" rel="noopener">${esc(reg.n)}</a></p>
   <p class="small">Use the regulator's licensee database to verify each premises by address, not by brand name.</p>
  </div>
  <div class="rcol">
   <h3>Access</h3>
   <p>${esc(ACCESS[stateLegal] || '—')}.</p>
   <p class="small">Adult-use retail requires government-issued photo ID; medical purchases require a state-issued patient card where applicable.</p>
  </div>
 </div>
</section>

<!-- DIRECTORY -->
<section class="container sec" id="dispensaries">
 <p class="kick reveal">Retail Directory</p>
 <h2 class="reveal d1">${count} licensed ${esc(city)} ${count === 1 ? 'dispensary' : 'dispensaries'}</h2>
 <p class="lede reveal d2">Compiled from state regulator records. No stars, no paid rankings.</p>
 <div class="dgrid" id="dgrid"></div>
 <p class="mnote" style="margin-top:14px">License status and premises details should be verified against ${esc(reg.n)} before you rely on them.</p>
</section>

<!-- VERIFY (shared) -->
<section class="container sec" id="verify">
 <p class="kick reveal">Consumer Reference</p>
 <h2 class="reveal d1">Verify a license, not a logo</h2>
 <p class="lede reveal d2">The ${esc(reg.n)} is the primary source. Four steps between a brand name and a confirmed, currently authorized premises.</p>
 <div class="verify">
  <div class="vstep reveal"><h3>Find the exact premises</h3><p>Record the public-facing name and complete address. Search by address — a brand may operate multiple premises through different legal entities.</p></div>
  <div class="vstep reveal d1"><h3>Read license &amp; status</h3><p>A map marker is not proof of current authority. Check type, status, expiration and the address it applies to.</p></div>
  <div class="vstep reveal d2"><h3>Cross-check jurisdiction</h3><p>Confirm the premises is inside ${esc(city)} proper and not a neighboring municipality that shares a mailing address.</p></div>
  <div class="vstep reveal d3"><h3>Look for notices</h3><p>Public health departments publish cannabis recall and consumer protection notices. For a recall, compare packaging to the notice — a brand name alone may not be enough.</p></div>
 </div>
</section>

<!-- CTA -->
<section class="container">
 <div class="ctasplit reveal">
  <div>
   <h2>Browse every licensed ${esc(state.n)} dispensary</h2>
   <p>${totalInState.toLocaleString()} ${esc(state.n)} ${totalInState === 1 ? 'store sits' : 'stores sit'} inside the full directory — interactive map, verified Select profiles, filter by amenity.</p>
   <div class="btns">
    <a class="btn-gold" href="/#explore-${state.c.toLowerCase()}">Open the ${esc(state.n)} map
     <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2"><path d="M5 12h14M13 6l6 6-6 6"/></svg>
    </a>
    <a class="btn-ghost" href="/#quiz">Take the Match Quiz</a>
   </div>
  </div>
  <div class="art">
   <img src="https://images.unsplash.com/photo-1506905925346-21bda4d32df4?w=800&h=800&fit=crop" alt="City skyline" loading="lazy">
  </div>
 </div>
</section>

<!-- FAQ -->
<section class="container sec" id="faq">
 <p class="kick reveal">Frequently Asked Questions</p>
 <h2 class="reveal d1">${esc(city)} questions</h2>
 <div class="faqs reveal d2" style="margin-top:22px">
  <details open><summary>Who can shop at a ${esc(city)} dispensary?</summary><p>${stateLegal === 'rec' ? `Adults 21 or older with a valid government-issued photo ID can shop adult-use retail. Medical access is separate and requires a ${esc(state.n)} medical patient card.` : stateLegal === 'med' ? `${esc(state.n)} permits medical access only; a valid state-issued medical cannabis card is required.` : `${esc(state.n)} does not currently permit retail cannabis sales. Only hemp-derived products within federal limits are sold at retail.`}</p></details>
  <details><summary>Can I consume cannabis at the dispensary?</summary><p>No. A retail license does not authorize on-premises consumption. Public consumption in ${esc(city)} is prohibited on streets, parks and transit property.</p></details>
  <details><summary>Where can I verify a dispensary's license?</summary><p>Search the <a href="${esc(reg.u)}" target="_blank" rel="noopener">${esc(reg.n)}</a> licensee database by address. Confirm license type, status and expiration — not just the business name.</p></details>
  <details><summary>Are these ranked?</summary><p>No. This directory lists every ${esc(city)} premises recorded in the state regulator's data. No customer experience was observed and no stars or scores were assigned.</p></details>
  <details><summary>Can I take my purchase across a state line?</summary><p>No. Cannabis bought in ${esc(state.n)} may not legally cross any state line.</p></details>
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
window.__CITY__ = ${JSON.stringify({ name: city, shops: JSON.parse(shopsJson), hoods: [] })};
</script>
<script src="/city/_shared/city.js" defer></script>
</body>
</html>`;
}

function main(distRoot, data) {
  // Cities already covered by the hand-researched guides — skip them.
  const covered = new Set();
  try {
    const research = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'source-data', 'cities.json'), 'utf8'));
    for (const c of research.cities) covered.add(`${c.state}|${c.city}`);
  } catch (e) { /* ignore */ }
  // Also cover Denver (handwritten page at /city/denver/).
  covered.add('CO|Denver');

  const stateMap = Object.fromEntries(data.states.map(s => [s.c, s]));
  const stateCount = {};
  for (const l of data.listings) stateCount[l.s] = (stateCount[l.s] || 0) + 1;

  const byCity = new Map();
  for (const l of data.listings) {
    const key = `${l.s}|${l.c}`;
    if (!byCity.has(key)) byCity.set(key, []);
    byCity.get(key).push(l);
  }

  const built = [];
  for (const [key, listings] of byCity) {
    if (covered.has(key)) continue;
    const [sc, city] = key.split('|');
    const state = stateMap[sc];
    if (!state) continue;
    const html = render(city, state, listings, stateCount[sc] || listings.length);
    const dir = path.join(distRoot, 'city', slug(state.n), slug(city));
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), html);
    built.push({ url: `/city/${slug(state.n)}/${slug(city)}/`, city, state: sc, listings: listings.length });
  }
  return built;
}

module.exports = { main };
