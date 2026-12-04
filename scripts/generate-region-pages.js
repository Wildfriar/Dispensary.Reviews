// Generates region-based hub pages for City Guidebooks and Cannabis Trails.
// Flow: Home → Region → State → City.
//   /guides/<region>/        → state tiles
//   /guides/<region>/<state>/ → city tiles (existing hand-crafted guide OR "Coming soon")
//   /trails/<region>/        → state tiles
//   /trails/<region>/<state>/ → city tiles (existing hand-crafted trail OR "Coming soon")

const fs = require('fs');
const path = require('path');

// Regions follow the Sobriety Select taxonomy.
const REGIONS = {
  'new-england':       { name: 'New England',       color: '#026873', states: ['CT','ME','MA','NH','RI','VT'],                              tagline: 'Boston, Providence, Burlington & the six-state corner.' },
  'mid-atlantic':      { name: 'Mid-Atlantic',      color: '#FFBE0B', states: ['DE','DC','MD','NJ','NY','PA','VA','WV'],                     tagline: 'New York, Philadelphia, Washington D.C. & the Atlantic cities.' },
  'southeast':         { name: 'Southeast',         color: '#023E73', states: ['AL','FL','GA','KY','MS','NC','SC','TN'],                     tagline: 'Miami, Atlanta, Nashville & the Gulf and Atlantic South.' },
  'southwest':         { name: 'Southwest',         color: '#333121', states: ['AR','LA','OK','TX'],                                         tagline: 'Austin, Dallas, Houston, New Orleans & the Gulf Coast.' },
  'midwest':           { name: 'Midwest',           color: '#026873', states: ['IL','IN','MI','OH','WI'],                                    tagline: 'Chicago, Detroit, Cleveland & the Great Lakes cities.' },
  'great-plains':      { name: 'Great Plains',      color: '#FFBE0B', states: ['IA','KS','MN','MO','NE','ND','SD'],                          tagline: 'Minneapolis, Kansas City, St. Louis & the heartland.' },
  'mountain-west':     { name: 'Mountain West',     color: '#023E73', states: ['AZ','CO','ID','MT','NM','NV','UT','WY'],                     tagline: 'Denver, Phoenix, Las Vegas, Salt Lake & the Rockies.' },
  'pacific-northwest': { name: 'Pacific Northwest', color: '#333121', states: ['OR','WA'],                                                   tagline: 'Portland, Seattle, the Cascades & the coast.' },
  'west-coast':        { name: 'West Coast',        color: '#026873', states: ['CA'],                                                        tagline: 'Los Angeles, San Francisco, San Diego, Oakland & more.' },
  'non-contiguous':    { name: 'Non-Contiguous',    color: '#FFBE0B', states: ['AK','HI'],                                                   tagline: 'Alaska and Hawaiʻi.' },
};

// Cities that have hand-crafted Guide or Trail content.
// Add entries as new cities ship.
const HAVE_GUIDE = { CO: ['denver'] };
const HAVE_TRAIL = { CO: ['denver'] };

// Hero city list per state (keeps tiles meaningful even where we have no page yet).
const CITIES_BY_STATE = {
  AL: ['birmingham','montgomery','mobile','huntsville'],
  AK: ['anchorage','fairbanks','juneau'],
  AZ: ['phoenix','tucson','mesa','scottsdale','flagstaff'],
  AR: ['little-rock','fayetteville'],
  CA: ['los-angeles','san-francisco','san-diego','oakland','sacramento','san-jose'],
  CO: ['denver','boulder','colorado-springs','fort-collins','aspen'],
  CT: ['hartford','stamford','new-haven','bridgeport','waterbury'],
  DE: ['wilmington','dover'],
  DC: ['washington'],
  FL: ['miami','orlando','tampa','jacksonville','tallahassee'],
  GA: ['atlanta','savannah','augusta'],
  HI: ['honolulu','hilo'],
  ID: ['boise','coeur-dalene'],
  IL: ['chicago','springfield','peoria','rockford'],
  IN: ['indianapolis','fort-wayne','bloomington'],
  IA: ['des-moines','cedar-rapids'],
  KS: ['wichita','kansas-city','topeka'],
  KY: ['louisville','lexington'],
  LA: ['new-orleans','baton-rouge','shreveport'],
  ME: ['portland','bangor','augusta'],
  MD: ['baltimore','annapolis'],
  MA: ['boston','cambridge','worcester','springfield'],
  MI: ['detroit','grand-rapids','ann-arbor','lansing'],
  MN: ['minneapolis','saint-paul','duluth'],
  MS: ['jackson','biloxi'],
  MO: ['saint-louis','kansas-city','springfield'],
  MT: ['billings','missoula','bozeman','helena'],
  NE: ['omaha','lincoln'],
  NV: ['las-vegas','reno','henderson'],
  NH: ['manchester','concord','portsmouth'],
  NJ: ['newark','jersey-city','atlantic-city','trenton'],
  NM: ['albuquerque','santa-fe','las-cruces'],
  NY: ['new-york','buffalo','rochester','albany','syracuse'],
  NC: ['charlotte','raleigh','asheville','durham'],
  ND: ['fargo','bismarck'],
  OH: ['columbus','cleveland','cincinnati','toledo'],
  OK: ['oklahoma-city','tulsa'],
  OR: ['portland','eugene','salem','bend'],
  PA: ['philadelphia','pittsburgh','harrisburg'],
  RI: ['providence','newport'],
  SC: ['charleston','columbia','greenville'],
  SD: ['sioux-falls','rapid-city'],
  TN: ['nashville','memphis','knoxville','chattanooga'],
  TX: ['austin','houston','dallas','san-antonio','el-paso'],
  UT: ['salt-lake-city','park-city'],
  VT: ['burlington','montpelier'],
  VA: ['richmond','virginia-beach','norfolk','arlington'],
  WA: ['seattle','spokane','tacoma','olympia'],
  WV: ['charleston','huntington'],
  WI: ['milwaukee','madison','green-bay'],
  WY: ['cheyenne','jackson','casper'],
};

const title = s => s.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join(' ');

function regionForState(code){
  for (const [slug,r] of Object.entries(REGIONS)) if (r.states.includes(code)) return slug;
  return null;
}

const HEAD = (title, desc, canonical, themeColor='#026873') => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<meta name="author" content="Dispensary.Reviews"><meta name="theme-color" content="${themeColor}">
<link rel="canonical" href="${canonical}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23FFBE0B'/%3E%3Cpath d='M26 10 14 22 8 16l2-2 4 4L24 8z' fill='%23fff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<style>
:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}
*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 Inter,system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--teal)}img{max-width:100%;display:block}
.top{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;z-index:10}
.logo{display:flex;align-items:center;gap:10px;font:700 20px Inter;color:var(--ink);text-decoration:none}
.logo svg{width:32px;height:32px}.logo small{display:block;font:500 9.5px Inter;letter-spacing:.53em;color:var(--gray7)}
.nav{display:flex;gap:22px;font:500 14px Inter}.nav a{color:var(--ink);text-decoration:none}.nav a:hover{color:var(--teal)}
.wrap{max-width:1200px;margin:0 auto;padding:0 24px}
.breadcrumb{font-size:13px;color:var(--gray7);margin:28px 0 14px}.breadcrumb a{color:var(--gray7);text-decoration:none}.breadcrumb a:hover{color:var(--teal);text-decoration:underline}
.kick{font:600 12px Inter;color:var(--teal);letter-spacing:.14em;text-transform:uppercase;margin:0 0 6px}
h1{font:800 clamp(36px,4.5vw,56px)/1.05 Inter;margin:0 0 14px;color:var(--ink);letter-spacing:-.02em}
.lede{font:500 18px/1.5 Inter;color:var(--gray7);max-width:760px;margin:0 0 40px}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:18px;margin:0 0 60px}
.tile{background:var(--teal);border-radius:18px;padding:28px 24px;min-height:160px;display:flex;flex-direction:column;justify-content:space-between;color:#fff;text-decoration:none;transition:transform .15s,box-shadow .15s;position:relative;overflow:hidden}
.tile:hover{transform:translateY(-2px);box-shadow:0 10px 30px rgba(0,0,0,.12)}
.tile h3{margin:0;font:700 22px Inter;color:#fff;letter-spacing:-.01em;position:relative;z-index:1}
.tile small{display:block;font:500 13px Inter;color:rgba(255,255,255,.8);margin-top:4px;position:relative;z-index:1}
.tile .arrow{align-self:flex-end;font:600 13px Inter;color:#fff;opacity:.85;position:relative;z-index:1}
.tile .st{position:absolute;inset:auto 0 0 0;width:70%;max-height:70%;opacity:.25;right:12px;bottom:12px;margin-left:auto}
.tile .st img,.tile .st svg{width:100%;height:100%}
.tile.photo{background-position:center;background-size:cover;min-height:220px;padding:0;overflow:hidden}
.tile.photo .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.05) 40%,rgba(0,0,0,.72) 100%)}
.tile.photo .inner{position:relative;z-index:2;padding:28px 24px;min-height:220px;display:flex;flex-direction:column;justify-content:space-between;color:#fff}
.tile.photo h3,.tile.photo small,.tile.photo .arrow{color:#fff}
.tile.photo small{color:rgba(255,255,255,.9)}
.tile.photo .n{position:absolute;top:14px;right:14px;background:rgba(255,255,255,.95);color:var(--ink);font:700 10px Inter;letter-spacing:.1em;text-transform:uppercase;padding:4px 9px;border-radius:999px;z-index:3}
.tile.gold{background:var(--gold);color:#1a1300}.tile.gold h3,.tile.gold .arrow{color:#1a1300}.tile.gold small{color:rgba(26,19,0,.7)}
.tile.navy{background:var(--navy)}.tile.ink{background:var(--ink)}
.tile.soon{background:#fff;color:var(--ink);border:1px dashed var(--line)}
.tile.soon h3{color:var(--ink)}.tile.soon small{color:var(--gray7)}.tile.soon .arrow{color:var(--gray7)}
.tile.soon .badge{position:absolute;top:14px;right:14px;background:var(--line);color:var(--gray7);font:700 10px Inter;letter-spacing:.1em;text-transform:uppercase;padding:4px 9px;border-radius:999px}
.tile .n{position:absolute;top:14px;right:14px;background:rgba(255,255,255,.2);color:#fff;font:700 11px Inter;letter-spacing:.08em;text-transform:uppercase;padding:4px 9px;border-radius:999px}
.tile.gold .n{background:rgba(26,19,0,.15);color:#1a1300}
.foot{border-top:1px solid var(--line);padding:30px 24px;text-align:center;color:var(--gray7);font-size:13px;background:#fafafa;margin-top:60px}
.foot a{color:var(--gray7);text-decoration:none;margin:0 10px}
</style></head><body>
<header class="top"><a href="/" class="logo"><svg viewBox="0 0 64 64"><rect y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg><span><small>DISPENSARY</small>REVIEWS</span></a>
<nav class="nav"><a href="/#explore">Explore</a><a href="/#state-laws">Laws</a><a href="/#for-dispensaries">For Dispensaries</a></nav></header>`;

const FOOT = `<footer class="foot"><p><a href="/">Dispensary.Reviews</a> &bull; <a href="/legal/terms/">Terms</a> &bull; <a href="/legal/privacy/">Privacy</a></p><p>&copy; 2027 Mystic Ventures, LLC &bull; Adult readers 21+</p></footer></body></html>`;

function render(outDir, D) {
  const stateName = {};
  for (const s of D.states) stateName[s.c] = s.n;

  let count = 0;

  for (const flow of ['guides','trails']) {
    const flowLabel = flow==='guides' ? 'City Guidebooks' : 'Cannabis Trails';
    const have = flow==='guides' ? HAVE_GUIDE : HAVE_TRAIL;

    // Root hub /guides/ or /trails/
    const hubTiles = Object.entries(REGIONS).map(([slug,r],i)=>{
      const cls = ['','gold','navy','ink'][i % 4];
      const stateCount = r.states.length;
      return `<a class="tile ${cls}" href="/${flow}/${slug}/"><span class="n">${stateCount} states</span><div><h3>${r.name}</h3><small>${r.tagline}</small></div><span class="arrow">Explore &rsaquo;</span></a>`;
    }).join('');
    const hubHtml = HEAD(
      `${flowLabel} by Region | Dispensary.Reviews`,
      `Browse ${flowLabel.toLowerCase()} by U.S. region, then by state, then by city.`,
      `https://www.dispensary.reviews/${flow}/`) +
    `<div class="wrap"><p class="breadcrumb"><a href="/">Home</a> &rsaquo; ${flowLabel}</p>
    <p class="kick">Explore by Region</p><h1>${flowLabel}</h1>
    <p class="lede">Choose a U.S. region, then drill down to a state and a city.</p>
    <div class="grid">${hubTiles}</div></div>${FOOT}`;
    const hubDir = path.join(outDir, flow);
    fs.mkdirSync(hubDir, { recursive: true });
    fs.writeFileSync(path.join(hubDir, 'index.html'), hubHtml);
    count++;

    // Region pages
    for (const [rSlug,r] of Object.entries(REGIONS)) {
      const stateTiles = r.states.map((code,i)=>{
        const cls = ['','gold','navy','ink'][i % 4];
        const name = stateName[code] || code;
        const nCities = (CITIES_BY_STATE[code]||[]).length;
        const haveN = (have[code]||[]).length;
        const badge = haveN>0 ? `<span class="n">${haveN} ${flow==='guides'?'guide':'trail'}${haveN>1?'s':''}</span>` : '';
        const photoRel = path.join('site','img','state-tiles',`${code}.jpg`);
        const hasPhoto = fs.existsSync(path.join(__dirname,'..',photoRel));
        if (hasPhoto) {
          return `<a class="tile photo" href="/${flow}/${rSlug}/${code.toLowerCase()}/" style="background-image:url(/img/state-tiles/${code}.jpg)">${badge?badge.replace('class="n"','class="n"'):''}<span class="shade"></span><div class="inner"><div><h3>${name}</h3><small>${nCities} cit${nCities===1?'y':'ies'} covered</small></div><span class="arrow">View cities &rsaquo;</span></div></a>`;
        }
        const stPath = `/img/states/${code}.svg`;
        return `<a class="tile ${cls}" href="/${flow}/${rSlug}/${code.toLowerCase()}/">${badge}<div><h3>${name}</h3><small>${nCities} cit${nCities===1?'y':'ies'} covered</small></div><span class="arrow">View cities &rsaquo;</span><span class="st"><img src="${stPath}" alt="" aria-hidden="true"></span></a>`;
      }).join('');
      const regionHtml = HEAD(
        `${r.name} ${flowLabel} | Dispensary.Reviews`,
        `${r.name} region ${flowLabel.toLowerCase()} by state. ${r.tagline}`,
        `https://www.dispensary.reviews/${flow}/${rSlug}/`,
        r.color) +
      `<div class="wrap"><p class="breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/${flow}/">${flowLabel}</a> &rsaquo; ${r.name}</p>
      <p class="kick">Choose a State</p><h1>${r.name} &mdash; ${flowLabel}</h1>
      <p class="lede">${r.tagline}</p>
      <div class="grid">${stateTiles}</div></div>${FOOT}`;
      const rDir = path.join(outDir, flow, rSlug);
      fs.mkdirSync(rDir, { recursive: true });
      fs.writeFileSync(path.join(rDir, 'index.html'), regionHtml);
      count++;

      // State pages
      for (const code of r.states) {
        const name = stateName[code] || code;
        const cities = CITIES_BY_STATE[code] || [];
        const haveList = have[code] || [];
        const cityTiles = cities.map((citySlug,i)=>{
          const cls = ['','gold','navy','ink'][i % 4];
          const has = haveList.includes(citySlug);
          const cName = title(citySlug);
          if (has) {
            const href = flow==='guides' ? `/city/${citySlug}/` : `/trail/${citySlug}/`;
            return `<a class="tile ${cls}" href="${href}"><span class="n">Available</span><div><h3>${cName}</h3><small>${flow==='guides'?'Annual City Guidebook':'Cannabis Trail'}</small></div><span class="arrow">Open &rsaquo;</span></a>`;
          }
          return `<a class="tile soon" href="#"><span class="badge">Coming soon</span><div><h3>${cName}</h3><small>${flow==='guides'?'Guide in development':'Trail in development'}</small></div><span class="arrow">&nbsp;</span></a>`;
        }).join('') || `<p style="color:var(--gray7)">No cities tracked yet in ${name}. Check back soon.</p>`;
        const stateHtml = HEAD(
          `${name} ${flowLabel} | Dispensary.Reviews`,
          `${name} ${flowLabel.toLowerCase()} by city. ${haveList.length>0?`${haveList.length} available today.`:'More coming soon.'}`,
          `https://www.dispensary.reviews/${flow}/${rSlug}/${code.toLowerCase()}/`,
          r.color) +
        `<div class="wrap"><p class="breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/${flow}/">${flowLabel}</a> &rsaquo; <a href="/${flow}/${rSlug}/">${r.name}</a> &rsaquo; ${name}</p>
        <p class="kick">${name}</p><h1>${name} ${flow==='guides'?'City Guidebooks':'Cannabis Trails'}</h1>
        <p class="lede">${haveList.length>0 ? `${haveList.length} published ${flow==='guides'?'guide':'trail'}${haveList.length>1?'s':''}, plus upcoming editions.` : 'Upcoming editions in development.'}</p>
        <div class="grid">${cityTiles}</div></div>${FOOT}`;
        const sDir = path.join(outDir, flow, rSlug, code.toLowerCase());
        fs.mkdirSync(sDir, { recursive: true });
        fs.writeFileSync(path.join(sDir, 'index.html'), stateHtml);
        count++;
      }
    }
  }
  return { count, regions: Object.keys(REGIONS).length };
}

module.exports = { render, REGIONS, HAVE_GUIDE, HAVE_TRAIL };
