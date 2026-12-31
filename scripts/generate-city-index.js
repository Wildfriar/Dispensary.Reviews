// Builds a single /city/ hub page that lists every city+state combo with
// a listing, grouped by state and alphabetized. Marks the 60 pages that
// have a hand-researched City Edition with a gold check.
'use strict';
const fs = require('fs');
const path = require('path');

const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

function main(distRoot, data) {
  // Count listings per city+state.
  const cityCounts = new Map();
  for (const l of data.listings) {
    const k = `${l.s}|${l.c}`;
    cityCounts.set(k, (cityCounts.get(k) || 0) + 1);
  }

  // Identify hand-researched City Editions (plus hand-built Denver).
  const researched = new Set(['CO|Denver']);
  const denverSlugState = 'colorado';
  const researchedSlugs = new Map(); // key -> {stateSlug, citySlug}
  researchedSlugs.set('CO|Denver', { stateSlug: '', citySlug: 'denver' });
  try {
    const research = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'source-data', 'cities.json'), 'utf8'));
    const stateMap = Object.fromEntries(data.states.map(s => [s.c, s]));
    for (const c of research.cities) {
      const k = `${c.state}|${c.city}`;
      researched.add(k);
      researchedSlugs.set(k, { stateSlug: slug(stateMap[c.state].n), citySlug: c.slug });
    }
  } catch (e) { /* ignore */ }

  // Link a city only to a page that exists in this build: the full guide when
  // there is one, else its short page. Other cities are listed without a link.
  const { CITY_ALIAS, CITIES_BY_STATE } = require('./generate-region-pages.js');
  const has = u => fs.existsSync(path.join(distRoot, u, 'index.html'));
  const cityUrlFor = (sc, stateName, city) => {
    const c = slug(city);
    const guide = CITY_ALIAS[`${sc}:${c}`] || c;
    if (((CITIES_BY_STATE[sc] || []).includes(c) || (CITIES_BY_STATE[sc] || []).includes(guide)) && has(`/city/${guide}/`)) return `/city/${guide}/`;
    const short = `/city/${slug(stateName)}/${c}/`;
    return has(short) ? short : '';
  };

  // Build grouped entries.
  const stateMap = Object.fromEntries(data.states.map(s => [s.c, s]));
  const grouped = new Map();
  for (const [k, count] of cityCounts) {
    const [sc, city] = k.split('|');
    const state = stateMap[sc];
    if (!state) continue;
    if (!grouped.has(sc)) grouped.set(sc, { state, cities: [] });
    const r = researchedSlugs.get(k);
    const cityUrl = cityUrlFor(sc, state.n, city)
      || (r && has(`/city/${r.stateSlug}/${r.citySlug}/`) ? `/city/${r.stateSlug}/${r.citySlug}/` : '');
    grouped.get(sc).cities.push({ city, count, url: cityUrl, researched: researched.has(k) });
  }
  for (const g of grouped.values()) g.cities.sort((a, b) => a.city.localeCompare(b.city));

  const states = [...grouped.values()].sort((a, b) => a.state.n.localeCompare(b.state.n));

  const totalCities = cityCounts.size;
  const totalResearched = researched.size;

  const html = render(states, totalCities, totalResearched);
  const dir = path.join(distRoot, 'city');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), html);
  return { url: '/city/', count: totalCities };
}

function render(states, totalCities, totalResearched) {
  const withPage = states.reduce((n, g) => n + g.cities.filter(c => c.url).length, 0);
  const toc = states.map(g => `<a href="#st-${g.state.c}" class="tocpill">${esc(g.state.n)} <span>${g.cities.length}</span></a>`).join('');
  const groupsHtml = states.map(g => `
   <section class="stateblock" id="st-${g.state.c}" data-state="${esc(g.state.n.toLowerCase())}">
    <div class="stateheader">
     <h2>${esc(g.state.n)}</h2>
     <span class="stct">${g.cities.length} ${g.cities.length === 1 ? 'city' : 'cities'}</span>
     <a class="stlink" href="/dispensaries/${g.state.c.toLowerCase()}/">See ${esc(g.state.n)} dispensaries →</a>
    </div>
    <ul class="citylist">
     ${g.cities.map(c => `<li data-name="${esc(c.city.toLowerCase())}"><${c.url ? `a href="${c.url}"` : 'span class="nolink"'}><span class="cn">${esc(c.city)}${c.researched ? ' <svg class="vchk" viewBox="0 0 29 29" aria-label="City Edition"><rect x="1.4" y="2.1" width="24.9" height="24.9" rx="4" fill="#FFBE0B" stroke="#C98F00" stroke-width=".8"/><path d="M28.5 4.3 12.7 20.3 7 14.4l2.1-2 3.6 3.8L26.5 2.2z" fill="#fff"/></svg>' : ''}</span><span class="cc">${c.count}</span></${c.url ? 'a' : 'span'}></li>`).join('')}
    </ul>
   </section>`).join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>All Cities — Dispensary.Reviews</title>
<meta name="description" content="Every U.S. city with a licensed dispensary listing in the Dispensary.Reviews directory — ${totalCities} cities, with guides or store lists for ${withPage} of them.">
<meta name="theme-color" content="#026873">
<link rel="canonical" href="https://dispensary.reviews/city/">
<meta property="og:type" content="website">
<meta property="og:title" content="All Cities — Dispensary.Reviews">
<meta property="og:description" content="Every U.S. city with a licensed dispensary listing — ${totalCities} cities, with guides or store lists for ${withPage}.">
<meta property="og:url" content="https://dispensary.reviews/city/">
<meta name="twitter:card" content="summary">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23026873'/%3E%3Cpath d='M16 7l2.4 4.9 5.4.8-3.9 3.8.9 5.4L16 19.4l-4.8 2.5.9-5.4-3.9-3.8 5.4-.8z' fill='%23FFBE0B'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/city/_shared/city.css">
<style>
 .indexhero{background:linear-gradient(180deg,#eaf3f1 0%,#dfeeeb 60%,#fff 100%);border-radius:28px;margin:22px 0 10px;padding:56px clamp(24px,4vw,64px)}
 .indexhero .kick{display:inline-flex;align-items:center;gap:8px;background:rgba(2,104,115,.1);color:var(--teal);font:600 12px var(--inter);letter-spacing:.14em;padding:8px 16px;border-radius:999px;text-transform:uppercase}
 .indexhero h1{font:800 clamp(40px,5.6vw,72px)/1 var(--inter);color:var(--ink);margin:18px 0 10px;letter-spacing:-.02em;max-width:900px}
 .indexhero h1 em{font-style:normal;color:var(--teal)}
 .indexhero p{font:500 clamp(16px,1.3vw,19px)/1.5 var(--inter);color:var(--gray7);max-width:680px;margin:0}
 .legend{display:flex;flex-wrap:wrap;gap:8px 20px;margin-top:22px;font:500 13px var(--inter);color:var(--gray7)}
 .legend .vchk{width:16px;height:16px;vertical-align:middle;margin-right:4px}
 .srchbar{position:sticky;top:82px;z-index:40;background:#fff;padding:14px 0;border-bottom:1px solid var(--line);margin-bottom:24px}
 @media(max-width:760px){.srchbar{top:64px}}
 .srchin{position:relative;max-width:520px;margin:0 auto}
 .srchin input{width:100%;height:50px;border:1.6px solid var(--ink);border-radius:999px;padding:0 20px 0 50px;font:500 16px var(--inter);outline:0;transition:border-color .2s}
 .srchin input:focus{border-color:var(--teal)}
 .srchin svg{position:absolute;left:18px;top:50%;transform:translateY(-50%);width:20px;height:20px;color:var(--gray7)}
 .srchin .cnt{position:absolute;right:16px;top:50%;transform:translateY(-50%);font:600 12px var(--inter);color:var(--gray7);background:#eef6f7;padding:4px 10px;border-radius:999px}
 .toc{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 40px}
 .tocpill{display:inline-flex;align-items:center;gap:8px;background:#fff;border:1px solid var(--line);color:var(--ink);font:500 13px var(--inter);padding:9px 14px;border-radius:999px;transition:all .2s}
 .tocpill:hover{border-color:var(--teal);color:var(--teal);transform:translateY(-2px)}
 .tocpill span{font:700 11px var(--inter);background:rgba(2,104,115,.1);color:var(--teal);padding:2px 8px;border-radius:999px}
 .stateblock{padding:30px 0;border-top:1px solid var(--line)}
 .stateblock.hide{display:none}
 .stateheader{display:flex;align-items:baseline;gap:16px;margin:0 0 18px;flex-wrap:wrap}
 .stateheader h2{font:700 clamp(22px,2.4vw,30px) var(--inter);color:var(--ink);margin:0;letter-spacing:-.01em}
 .stct{font:600 12px var(--inter);color:var(--gray7);background:#f6f7f5;padding:4px 10px;border-radius:999px}
 .stlink{margin-left:auto;font:600 13px var(--inter);color:var(--teal);text-decoration:none}
 .stlink:hover{text-decoration:underline}
 .citylist{list-style:none;padding:0;margin:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:4px 16px}
 .citylist li a,.citylist li .nolink{display:flex;justify-content:space-between;align-items:center;padding:10px 14px;border-radius:10px;color:var(--ink);font:500 14px var(--inter);transition:background .15s,color .15s;gap:10px}
 .citylist li a:hover{background:#eef6f7;color:var(--teal)}
 .citylist li .cn{display:flex;align-items:center;gap:6px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
 .citylist li .vchk{width:14px;height:14px;flex:none}
 .citylist li .cc{font:600 11px var(--inter);color:var(--gray7);background:#f6f7f5;padding:2px 8px;border-radius:999px;flex:none}
 .citylist li.hide{display:none}
 .noresults{padding:60px 0;text-align:center;color:var(--gray7);font:500 15px var(--inter);display:none}
 .noresults.on{display:block}
</style>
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
   <div class="nv"><a href="/city/">Cities</a></div>
   <div class="nv"><a href="/#faqs">FAQs</a></div>
   <div class="nv"><a href="/for-dispensaries/">For Dispensaries</a></div>
   <div class="nv"><a href="/#quiz">Quiz</a></div>
  </nav>
  <form class="hsearch" action="/" onsubmit="location.href='/#search';return false" role="search"><input placeholder="Search dispensaries..." aria-label="Search dispensaries"><button aria-label="Search"><svg viewBox="0 0 24 24" fill="none" stroke="#333121" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg></button></form>
  <button class="burger" aria-label="Menu"><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#333121" stroke-width="2"><path d="M4 7h16M4 12h16M4 17h16"/></svg></button>
 </div>
</header>

<main>
<div class="container">
 <div class="crumb"><a href="/">Home</a><svg viewBox="0 0 12 12" fill="none" stroke="currentColor" stroke-width="1.5"><path d="M4 2l4 4-4 4"/></svg><span>All Cities</span></div>

 <section class="indexhero">
  <div class="kick">● City Index · ${states.length} States</div>
  <h1>${totalCities.toLocaleString()} Cities, <em>one directory</em></h1>
  <p>Every U.S. city with a licensed dispensary listing in the Dispensary.Reviews directory. Tap a state to jump, type to filter, or open a city page for its directory + local law summary.</p>
  <div class="legend">
   <span><svg class="vchk" viewBox="0 0 29 29"><rect x="1.4" y="2.1" width="24.9" height="24.9" rx="4" fill="#FFBE0B" stroke="#C98F00" stroke-width=".8"/><path d="M28.5 4.3 12.7 20.3 7 14.4l2.1-2 3.6 3.8L26.5 2.2z" fill="#fff"/></svg><b>${totalResearched}</b> City Edition guides</span>
   <span><b>${(totalCities - withPage).toLocaleString()}</b> cities listed without a page yet</span>
  </div>
 </section>

 <div class="srchbar">
  <div class="srchin">
   <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>
   <input id="qbox" type="search" placeholder="Filter by city or state..." aria-label="Filter cities" autocomplete="off">
   <span class="cnt" id="qcnt">${totalCities.toLocaleString()}</span>
  </div>
 </div>

 <nav class="toc" aria-label="Jump to state">${toc}</nav>

 <div id="cityindex">${groupsHtml}</div>
 <p class="noresults" id="noresults">No cities match that filter.</p>
</div>
</main>

<footer>
 <div class="container fbot">
  <div>© 2026 Dispensary.Reviews · Independent editorial publication · For adult readers 21+</div>
  <nav><a href="/#about">About</a><a href="/#faqs">FAQs</a><a href="/#state-laws">State Laws</a><a href="/legal/terms/">Terms</a><a href="/legal/privacy/">Privacy</a></nav>
 </div>
</footer>

<button class="toTop" id="toTop" aria-label="Back to top"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="M6 15l6-6 6 6"/></svg></button>

<script>
(function(){
 const q = document.getElementById('qbox');
 const cnt = document.getElementById('qcnt');
 const noRes = document.getElementById('noresults');
 const blocks = Array.from(document.querySelectorAll('.stateblock'));
 const items = Array.from(document.querySelectorAll('.citylist li'));
 q.addEventListener('input', () => {
  const v = q.value.trim().toLowerCase();
  let shown = 0;
  for (const b of blocks) {
   let any = false;
   const sv = b.dataset.state;
   const stateMatch = !v || sv.includes(v);
   for (const li of b.querySelectorAll('li')) {
    const match = !v || stateMatch || li.dataset.name.includes(v);
    li.classList.toggle('hide', !match);
    if (match) { any = true; shown++; }
   }
   b.classList.toggle('hide', !any);
  }
  cnt.textContent = shown.toLocaleString();
  noRes.classList.toggle('on', shown === 0);
 });
 // toTop + progress
 const pb=document.getElementById('progress'),tt=document.getElementById('toTop');
 addEventListener('scroll',()=>{const h=document.documentElement;pb.style.transform='scaleX('+(h.scrollTop/Math.max(1,h.scrollHeight-h.clientHeight))+')';tt.classList.toggle('on',h.scrollTop>600)},{passive:true});
 tt.addEventListener('click',()=>scrollTo({top:0,behavior:'smooth'}));
})();
</script>
</body>
</html>`;
}

module.exports = { main };
