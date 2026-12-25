// Region-based hub pages for City Guidebooks and Cannabis Trails.
// Flow: Home → Region → State → City.
const fs = require('fs');
const path = require('path');
const { REGIONS, STATE_STYLE } = require('./region-config.js');
const CITY_COORDS = require('./city-coords.js');
const topo = require('us-atlas/states-10m.json');
const { feature } = require('topojson-client');
const { geoMercator, geoPath } = require('d3-geo');

const ANSI = { '01':'AL','02':'AK','04':'AZ','05':'AR','06':'CA','08':'CO','09':'CT','10':'DE','11':'DC','12':'FL','13':'GA','15':'HI','16':'ID','17':'IL','18':'IN','19':'IA','20':'KS','21':'KY','22':'LA','23':'ME','24':'MD','25':'MA','26':'MI','27':'MN','28':'MS','29':'MO','30':'MT','31':'NE','32':'NV','33':'NH','34':'NJ','35':'NM','36':'NY','37':'NC','38':'ND','39':'OH','40':'OK','41':'OR','42':'PA','44':'RI','45':'SC','46':'SD','47':'TN','48':'TX','49':'UT','50':'VT','51':'VA','53':'WA','54':'WV','55':'WI','56':'WY' };
const STATE_FEATURES = {};
(() => {
  const fc = feature(topo, topo.objects.states);
  for (const f of fc.features) {
    const code = ANSI[String(f.id).padStart(2,'0')];
    if (code) STATE_FEATURES[code] = f;
  }
})();
const PROJ_CACHE = {};
function stateProjection(code, W=200, H=160) {
  const key = `${code}_${W}x${H}`;
  if (PROJ_CACHE[key]) return PROJ_CACHE[key];
  const f = STATE_FEATURES[code];
  if (!f) return null;
  const proj = geoMercator().fitSize([W-16, H-16], f);
  const t = proj.translate();
  proj.translate([t[0]+8, t[1]+8]);
  PROJ_CACHE[key] = { proj, feature: f };
  return PROJ_CACHE[key];
}
const REGION_SVG_CACHE = {};
function regionOutlineSvg(stateCodes, inkColor) {
  const key = stateCodes.join(',') + '|' + inkColor;
  if (REGION_SVG_CACHE[key]) return REGION_SVG_CACHE[key];
  const feats = stateCodes.map(c => STATE_FEATURES[c]).filter(Boolean);
  if (!feats.length) return '';
  const W = 400, H = 208;
  const fc = { type: 'FeatureCollection', features: feats };
  const proj = geoMercator().fitSize([W - 24, H - 24], fc);
  const t = proj.translate();
  proj.translate([t[0] + 12, t[1] + 12]);
  const paths = feats.map(f => `<path d="${geoPath(proj)(f)}"/>`).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" fill="none" stroke="${inkColor}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">${paths}</svg>`;
  REGION_SVG_CACHE[key] = svg;
  return svg;
}
function cityTileSvg(stateCode, cityLatLon, inkColor) {
  const W=200, H=160;
  const sp = stateProjection(stateCode, W, H);
  if (!sp) return '';
  const pathStr = geoPath(sp.proj)(sp.feature);
  let pin = '';
  if (cityLatLon) {
    const xy = sp.proj([cityLatLon[1], cityLatLon[0]]);
    if (xy && isFinite(xy[0]) && isFinite(xy[1])) {
      const [x,y] = xy;
      // Teardrop pin, large enough to read at tile scale, always visible (no inherited opacity).
      // Pin color flips so it's always high contrast on the tile (yellow on dark tiles, navy on gold tiles).
      const dark = inkColor && inkColor.toLowerCase()==='#ffffff';
      const pinFill = dark ? '#FFBE0B' : '#023E73';
      const pinStroke = dark ? '#1a1300' : '#ffffff';
      const dotFill = dark ? '#1a1300' : '#ffffff';
      pin = `<g opacity="1" style="opacity:1"><path d="M${x} ${y-12} c-5.4 0 -9 3.6 -9 8.4 0 6.4 9 14 9 14 s9 -7.6 9 -14 c0 -4.8 -3.6 -8.4 -9 -8.4 z" fill="${pinFill}" stroke="${pinStroke}" stroke-width="1.8"/><circle cx="${x}" cy="${(y-3.6).toFixed(1)}" r="3" fill="${dotFill}"/></g>`;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" fill="none" stroke="${inkColor}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${pathStr}"/>${pin}</svg>`;
}

const HAVE_GUIDE = { CO: ['denver'] };
const HAVE_TRAIL = { CO: ['denver'], OR: ['portland'], WA: ['seattle'], MA: ['boston'], CA: ['san-francisco','los-angeles'], NY: ['new-york'], LA: ['new-orleans'], IL: ['chicago'], NV: ['las-vegas'], MI: ['detroit'], AZ: ['phoenix'], DC: ['washington'], MD: ['baltimore'], PA: ['philadelphia'], MN: ['minneapolis'], MO: ['st-louis'], FL: ['miami'], OH: ['columbus'], NM: ['albuquerque'], GA: ['atlanta']};

const CITIES_BY_STATE = {
  AL:['birmingham','montgomery','mobile','huntsville'],
  AK:['anchorage','fairbanks','juneau'],
  AZ:['phoenix','tucson','sedona','mesa','scottsdale','flagstaff'],
  AR:['little-rock','fayetteville'],
  CA:['los-angeles','san-francisco','san-diego','oakland','sacramento','palm-springs','santa-barbara','napa','monterey','lake-tahoe','san-jose'],
  CO:['denver','boulder','colorado-springs','fort-collins','aspen','vail','breckenridge','estes-park'],
  CT:['hartford','stamford','mystic','new-haven','bridgeport','waterbury'],
  DC:['washington'],
  DE:['wilmington','dover'],
  FL:['miami','key-west','orlando','tampa','jacksonville','tallahassee'],
  GA:['atlanta','savannah','augusta'],
  HI:['honolulu','lahaina','hilo'],
  ID:['boise','coeur-dalene'],
  IL:['chicago','springfield','peoria','rockford'],
  IN:['indianapolis','fort-wayne','bloomington'],
  IA:['des-moines','cedar-rapids'],
  KS:['wichita','kansas-city','topeka'],
  KY:['louisville','lexington'],
  LA:['new-orleans','baton-rouge','shreveport'],
  ME:['portland','bar-harbor','bangor','augusta'],
  MD:['baltimore','annapolis'],
  MA:['boston','cambridge','worcester','provincetown','lenox','salem','springfield'],
  MI:['detroit','grand-rapids','ann-arbor','traverse-city','lansing'],
  MN:['minneapolis','saint-paul','duluth'],
  MS:['jackson','biloxi'],
  MO:['saint-louis','kansas-city','springfield'],
  MT:['billings','missoula','bozeman','helena'],
  NE:['omaha','lincoln'],
  NV:['las-vegas','reno','henderson'],
  NH:['manchester','concord','portsmouth'],
  NJ:['newark','jersey-city','atlantic-city','cape-may','trenton'],
  NM:['albuquerque','santa-fe','las-cruces'],
  NY:['new-york','buffalo','rochester','albany','niagara-falls','lake-placid','woodstock','syracuse'],
  NC:['charlotte','raleigh','asheville','durham'],
  ND:['fargo','bismarck'],
  OH:['columbus','cleveland','cincinnati','toledo'],
  OK:['oklahoma-city','tulsa'],
  OR:['portland','eugene','bend','hood-river','astoria','salem'],
  PA:['philadelphia','pittsburgh','lancaster','harrisburg'],
  RI:['providence','newport'],
  SC:['charleston','myrtle-beach','columbia','greenville'],
  SD:['sioux-falls','rapid-city'],
  TN:['nashville','memphis','knoxville','chattanooga'],
  TX:['austin','houston','dallas','san-antonio','el-paso'],
  UT:['salt-lake-city','park-city','moab'],
  VT:['burlington','stowe','montpelier'],
  VA:['richmond','williamsburg','virginia-beach','norfolk','arlington'],
  WA:['seattle','spokane','tacoma','leavenworth','olympia'],
  WV:['charleston','huntington'],
  WI:['milwaukee','madison','green-bay'],
  WY:['cheyenne','jackson','casper'],
};

// The 108 Annual Guide cities planned for the publication series.
// Cities in this set render as "Planned — launching 2027" (not generic "Coming soon").
// When a Guide actually ships, its slug moves into HAVE_GUIDE above.
// State-scoped so overlapping slugs (portland OR vs ME, springfield IL vs MA vs MO) resolve cleanly.
const PLANNED_GUIDE = new Set([
  // Top-market multi-cities (37)
  'CO:denver','CO:boulder','CO:colorado-springs','CO:fort-collins','CO:aspen',
  'CA:los-angeles','CA:san-francisco','CA:san-diego','CA:oakland','CA:sacramento',
  'MA:boston','MA:cambridge','MA:worcester',
  'MI:detroit','MI:grand-rapids','MI:ann-arbor',
  'NY:new-york','NY:buffalo','NY:rochester','NY:albany',
  'NJ:newark','NJ:jersey-city','NJ:atlantic-city',
  'IL:chicago','IL:springfield',
  'WA:seattle','WA:spokane','WA:tacoma',
  'OR:portland','OR:eugene','OR:bend',
  'NV:las-vegas','NV:reno',
  'AZ:phoenix','AZ:tucson',
  'MO:saint-louis','MO:kansas-city',
  // State anchors (39)
  'AL:birmingham','AK:anchorage','AR:little-rock','CT:hartford','DE:wilmington','DC:washington',
  'FL:miami','GA:atlanta','HI:honolulu','ID:boise','IN:indianapolis','IA:des-moines',
  'KS:wichita','KY:louisville','LA:new-orleans','ME:portland','MD:baltimore','MN:minneapolis','MS:jackson',
  'MT:billings','NE:omaha','NH:manchester','NM:albuquerque','NC:charlotte','ND:fargo',
  'OH:columbus','OK:oklahoma-city','PA:philadelphia','RI:providence','SC:charleston',
  'SD:sioux-falls','TN:nashville','TX:austin','UT:salt-lake-city','VT:burlington','VA:richmond',
  'WV:charleston','WI:milwaukee','WY:cheyenne',
  // Tourist round 1 (27)
  'CO:vail','CO:breckenridge','CO:estes-park',
  'CA:palm-springs','CA:santa-barbara','CA:napa','CA:monterey','CA:lake-tahoe',
  'UT:park-city','UT:moab',
  'MA:provincetown','MA:lenox','MA:salem',
  'NY:niagara-falls','NY:lake-placid','NY:woodstock',
  'OR:astoria','OR:hood-river',
  'NJ:cape-may','CT:mystic','RI:newport','VT:stowe','ME:bar-harbor','HI:lahaina',
  'AZ:sedona','WA:leavenworth','MI:traverse-city',
  // Tourist round 2 (5)
  'GA:savannah','FL:key-west','VA:williamsburg','PA:lancaster','SC:myrtle-beach',
]);

const titleCase = s => s.split('-').map(w=>w[0].toUpperCase()+w.slice(1)).join(' ');

const HEAD = (title, desc, canonical, breadcrumbs) => `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<meta name="theme-color" content="#026873"><link rel="canonical" href="${canonical}">
${breadcrumbs ? `<script type="application/ld+json">${JSON.stringify({'@context':'https://schema.org','@type':'BreadcrumbList','itemListElement':breadcrumbs.map((b,i)=>({'@type':'ListItem','position':i+1,name:b.name,item:b.url}))})}</script>` : ''}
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
.wrap{max-width:1320px;margin:0 auto;padding:0 24px}
.breadcrumb{font-size:13px;color:var(--gray7);margin:28px 0 14px}.breadcrumb a{color:var(--gray7);text-decoration:none}.breadcrumb a:hover{color:var(--teal);text-decoration:underline}
.kick{font:600 12px Inter;color:var(--teal);letter-spacing:.14em;text-transform:uppercase;margin:0 0 6px}
h1{font:800 clamp(34px,4.4vw,52px)/1.05 Inter;margin:0 0 14px;color:var(--ink);letter-spacing:-.02em}
.lede{font:500 17px/1.5 Inter;color:var(--gray7);max-width:760px;margin:0 0 36px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:16px;margin:0 0 60px}
.st{position:relative;aspect-ratio:1000/420;border-radius:clamp(14px,2.4vw,25px);overflow:hidden;color:#fff;text-decoration:none;box-shadow:0 5px 12px #172c231c;container-type:inline-size;transition:transform .15s,box-shadow .15s;display:flex;flex-direction:column;justify-content:center;align-items:flex-start;padding:5.5% 6%}
.st:hover{transform:translateY(-2px);box-shadow:0 12px 26px rgba(0,0,0,.18)}
.st .bg{position:absolute;inset:0;background:linear-gradient(140deg,var(--a),var(--b))}
.st .outline{position:absolute;inset:0;z-index:1;display:grid;place-items:center;opacity:.55;padding:4% 3% 4% 42%}
.st .outline g[opacity="1"]{opacity:1!important}
.st .outline svg{width:100%;height:100%;max-height:100%}
.st .photo{position:absolute;inset:0;background-size:cover;background-position:center;z-index:0}
.st .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.04) 40%,rgba(0,0,0,.65) 100%);z-index:1}
.st .name{position:relative;font:800 7.3cqw/.95 Inter;letter-spacing:-.025em;white-space:nowrap;color:var(--ink);z-index:2}
.st .sub{position:relative;margin-top:1.4cqw;font:500 3.1cqw Inter;color:var(--ink);opacity:.9;z-index:2}
.st .cta{position:relative;margin-top:2.6cqw;font:700 2.9cqw Inter;color:var(--ink);z-index:2}
.st .badge{position:relative;align-self:flex-start;margin-bottom:2.2cqw;background:#fff;color:#1a1a1a;font:700 2.1cqw Inter;letter-spacing:.08em;text-transform:uppercase;padding:.55cqw 1.2cqw;border-radius:999px;z-index:3}
.st.photo-tile .name,.st.photo-tile .sub,.st.photo-tile .cta{color:#fff}
.st.soon{cursor:default;opacity:.72}
.st.soon:hover{transform:none;box-shadow:0 5px 12px #172c231c}
.st .badge-soon{background:#fff;color:#555}
.st.soon .cta{opacity:.6}
/* Region (no state outline) tiles on hub pages */
.rt{position:relative;aspect-ratio:1000/520;border-radius:22px;overflow:hidden;text-decoration:none;display:block;background:var(--teal);transition:transform .15s,box-shadow .15s;container-type:inline-size}
.rt:hover{transform:translateY(-2px);box-shadow:0 12px 26px rgba(0,0,0,.18)}
.rt.photo{background-size:cover;background-position:center}
.rt .shade{position:absolute;inset:0;background:linear-gradient(180deg,rgba(0,0,0,.08) 40%,rgba(0,0,0,.72) 100%)}
.rt .inner{position:relative;z-index:2;padding:22px 24px;height:100%;display:flex;flex-direction:column;justify-content:space-between;color:#fff}
.rt h3{margin:0;font:800 clamp(22px,3.6cqw,34px)/1.05 Inter;color:#fff;letter-spacing:-.015em}
.rt small{display:block;font:500 clamp(13px,1.6cqw,15px) Inter;color:rgba(255,255,255,.9);margin-top:4px}
.rt .arr{align-self:flex-end;font:700 clamp(12px,1.5cqw,14px) Inter;color:#fff;opacity:.95}
.rt .pill{position:absolute;top:14px;right:14px;background:rgba(255,255,255,.9);color:var(--ink);font:700 10px Inter;letter-spacing:.1em;text-transform:uppercase;padding:4px 9px;border-radius:999px;z-index:3}
.rt .routline{position:absolute;inset:0;z-index:1;display:grid;place-items:end;padding:5% 4% 6% 42%;opacity:.5;pointer-events:none}
.rt .routline svg{width:100%;height:100%;max-height:100%}
.foot{border-top:1px solid var(--line);padding:30px 24px;text-align:center;color:var(--gray7);font-size:13px;background:#fafafa;margin-top:60px}
.foot a{color:var(--gray7);text-decoration:none;margin:0 10px}
@media(max-width:760px){
 .top{padding:12px 16px}.logo{font:700 16px Inter}.logo svg{width:26px;height:26px}.logo small{font-size:8.5px;letter-spacing:.42em}
 .nav{gap:14px;font-size:12.5px}
 .wrap{padding:0 16px}
 .breadcrumb{margin:18px 0 10px;font-size:12px}
 h1{font-size:30px;line-height:1.1}
 .lede{font-size:15px;margin:0 0 24px}
 .grid{grid-template-columns:1fr;gap:12px;margin:0 0 40px}
 .st{aspect-ratio:1000/520}
 .rt{aspect-ratio:1000/680}
 .rt .inner{padding:16px 18px}
 .foot{padding:22px 16px;margin-top:40px;font-size:12px}
}
</style></head><body>
<header class="top"><a href="/" class="logo"><svg viewBox="0 0 64 64"><rect y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg><span><small>DISPENSARY</small>REVIEWS</span></a>
<nav class="nav"><a href="/#explore">Explore</a><a href="/#state-laws">Laws</a><a href="/#for-dispensaries">For Dispensaries</a></nav></header>`;

const FOOT = `<footer class="foot"><p><a href="/">Dispensary.Reviews</a> &bull; <a href="/legal/terms/">Terms</a> &bull; <a href="/legal/privacy/">Privacy</a></p><p>&copy; 2027 Mystic Ventures, LLC &bull; Adult readers 21+</p></footer></body></html>`;

// Region hero photos live on the site's Cloudinary account. f_auto,q_auto lets
// Cloudinary transcode odd source formats (.jxl, .avif) to whatever the browser
// supports and compress them; w_1000 is plenty for a retina card. Falls back to
// a local /img/regions/<slug> file if a slug isn't mapped.
const REGION_CLOUD = {
  'new-england':'v1797424359/New_England.jpg','mid-atlantic':'v1797424361/Mid_Atlanic.jpg',
  'southeast':'v1797424361/South_East.webp','florida-gulf-coast':'v1797424358/Florida_Gulf_Coast.jpg',
  'midwest-great-lakes':'v1797424361/Midwest_Great_Lakes.jpg','great-plains':'v1797424358/Great_Plains.jpg',
  'southwest':'v1797424358/Southwest.jpg','rocky-mountains':'v1797424358/Rocky_Mountains.avif',
  'pacific-northwest':'v1797424359/Pacific_Northwest.jxl','california-coast':'v1797424366/California_Coast.jpg',
  'alaska-hawaii':'v1797369409/WhatsApp_Image_2026-12-16_at_2.14.12_AM.jpg'
};
const REGION_CLOUD_BASE = 'https://res.cloudinary.com/ubydg0t9/image/upload/f_auto,q_auto,w_1000/';
function regionImg(rootDir, slug){
  if (REGION_CLOUD[slug]) return REGION_CLOUD_BASE + REGION_CLOUD[slug];
  for (const ext of ['webp','jpg','png']) {
    if (fs.existsSync(path.join(rootDir,'site','img','regions',`${slug}.${ext}`))) return `/img/regions/${slug}.${ext}`;
  }
  return null;
}
function stateTileImg(rootDir, code){
  for (const ext of ['jpg','png','webp']) {
    if (fs.existsSync(path.join(rootDir,'site','img','state-tiles',`${code}.${ext}`))) return `/img/state-tiles/${code}.${ext}`;
  }
  return null;
}
function loadStateSvg(rootDir, code){
  const p = path.join(rootDir,'site','img','states',`${code}.svg`);
  if (!fs.existsSync(p)) return '';
  const s = fs.readFileSync(p,'utf8');
  // Inline as-is; set stroke to currentColor so it inherits tile ink color.
  return s.replace(/stroke="#fff"/g,'stroke="currentColor"');
}

function render(outDir, D) {
  const rootDir = path.join(__dirname,'..');
  const stateName = {}; for (const s of D.states) stateName[s.c] = s.n;
  let count = 0;

  // Which pages are actually PUBLISHED = the committed site/city/<slug>/ (guides)
  // and site/trail/<slug>/ (trails) pages. Deriving availability from disk means
  // region cards flip from "Coming Soon" to "Click to Read" automatically as new
  // guides/trails ship, with no hand-maintained list. A few card slugs differ
  // from the published slug.
  // Cities whose names repeat across states get a state-suffixed folder (site/city/<alias>/, site/trail/<alias>/).
  // CITY_ALIAS is defined at module scope (bottom of file) so build.js can share it.
  const readPublished = (dir) => {
    const set = new Set();
    try {
      for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
        if (d.isDirectory() && fs.existsSync(path.join(dir, d.name, 'index.html'))) set.add(d.name);
      }
    } catch (e) { /* nothing committed on disk */ }
    return set;
  };
  const published = {
    guides: readPublished(path.join(rootDir, 'site', 'city')),
    trails: readPublished(path.join(rootDir, 'site', 'trail')),
  };
  // Returns the published slug to link to, or null if not published yet.
  const cityTarget = (flow, code, citySlug) => {
    const t = CITY_ALIAS[`${code}:${citySlug}`] || citySlug;
    return published[flow].has(t) ? t : null;
  };
  const haveFor = (flow) => Object.fromEntries(Object.entries(CITIES_BY_STATE).map(([code, cs]) => [code, cs.filter(c => cityTarget(flow, code, c))]));
  const HAVE_BY_FLOW = { guides: haveFor('guides'), trails: haveFor('trails') };

  // Also emit per-region outline SVGs as static files so the homepage SPA
  // and anything else can <img>-reference them without inlining markup.
  const outlineDir = path.join(outDir, 'img', 'region-outlines');
  fs.mkdirSync(outlineDir, { recursive: true });
  for (const [slug, r] of Object.entries(REGIONS)) {
    fs.writeFileSync(path.join(outlineDir, `${slug}.svg`), regionOutlineSvg(r.states, '#ffffff'));
  }

  for (const flow of ['guides','trails']) {
    const flowLabel = flow==='guides' ? 'City Guidebooks' : 'Cannabis Trails';
    const have = HAVE_BY_FLOW[flow];

    // Root hub page listing all regions
    const hubTiles = Object.entries(REGIONS).map(([slug,r])=>{
      const img = regionImg(rootDir, slug);
      const style = img ? `background-image:url(${img})` : `background:#026873`;
      const nStates = r.states.length;
      const outline = img ? '' : `<span class="routline">${regionOutlineSvg(r.states, '#ffffff')}</span>`;
      return `<a class="rt${img?' photo':''}" style="${style}" href="/${flow}/${slug}/"><span class="pill">${nStates} state${nStates!==1?'s':''}</span>${img?'<span class="shade"></span>':''}${outline}<div class="inner"><div><h3>${r.name}</h3><small>${r.tagline}</small></div><span class="arr">Explore &rsaquo;</span></div></a>`;
    }).join('');
    const hubHtml = HEAD(`${flowLabel} by Region | Dispensary.Reviews`,
      `Browse Dispensary.Reviews' annual ${flowLabel.toLowerCase()} by U.S. region, then by state, then by city — covering every major cannabis market nationwide.`,
      `https://dispensary.reviews/${flow}/`,
      [{name:'Home',url:'https://dispensary.reviews/'},{name:flowLabel,url:`https://dispensary.reviews/${flow}/`}]) +
      `<div class="wrap"><p class="breadcrumb"><a href="/">Home</a> &rsaquo; ${flowLabel}</p>
      <p class="kick">Explore by Region</p><h1>${flowLabel}</h1>
      <p class="lede">Choose a U.S. region, then drill into a state and a city.</p>
      <div class="grid">${hubTiles}</div></div>${FOOT}`;
    const hubDir = path.join(outDir, flow);
    fs.mkdirSync(hubDir, { recursive: true });
    fs.writeFileSync(path.join(hubDir, 'index.html'), hubHtml);
    count++;

    // Region pages — state tiles (gradient + state outline, or photo override)
    for (const [rSlug,r] of Object.entries(REGIONS)) {
      // States with published guides/trails first, then the rest (original order within each group).
      const stateTiles = [...r.states].sort((x,y)=>((have[y]||[]).length>0?1:0)-((have[x]||[]).length>0?1:0)).map(code=>{
        const name = stateName[code] || code;
        const nCities = (CITIES_BY_STATE[code]||[]).length;
        const haveN = (have[code]||[]).length;
        const sub = nCities>0 ? `${nCities} cities covered` : 'City directory';
        const badge = haveN>0 ? `<span class="badge">${haveN} ${flow==='guides'?'guide':'trail'}${haveN>1?'s':''}</span>` : '';
        const photo = stateTileImg(rootDir, code);
        const style = STATE_STYLE[code] || ['#026873','#005560','#ffffff'];
        const [a,b,ink] = style;
        if (photo) {
          return `<a class="st photo-tile" href="/${flow}/${rSlug}/${code.toLowerCase()}/"><span class="photo" style="background-image:url(${photo})"></span><span class="shade"></span>${badge}<div class="name">${name}</div><div class="sub">${sub}</div><div class="cta">View cities &rsaquo;</div></a>`;
        }
        const svg = loadStateSvg(rootDir, code);
        return `<a class="st" href="/${flow}/${rSlug}/${code.toLowerCase()}/" style="--a:${a};--b:${b};--ink:${ink}"><span class="bg"></span>${svg?`<span class="outline" style="color:${ink}">${svg}</span>`:''}${badge}<div class="name">${name}</div><div class="sub">${sub}</div><div class="cta">View cities &rsaquo;</div></a>`;
      }).join('');
      const regionHtml = HEAD(`${r.name} ${flowLabel} | Dispensary.Reviews`,
        `${r.name} cannabis ${flowLabel.toLowerCase()} by state. ${r.tagline} Browse every published city guide, plus upcoming editions across the region.`,
        `https://dispensary.reviews/${flow}/${rSlug}/`,
        [{name:'Home',url:'https://dispensary.reviews/'},{name:flowLabel,url:`https://dispensary.reviews/${flow}/`},{name:r.name,url:`https://dispensary.reviews/${flow}/${rSlug}/`}]) +
        `<div class="wrap"><p class="breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/${flow}/">${flowLabel}</a> &rsaquo; ${r.name}</p>
        <p class="kick">Choose a State</p><h1>${r.name} &mdash; ${flowLabel}</h1>
        <p class="lede">${r.tagline}</p>
        <div class="grid">${stateTiles}</div></div>${FOOT}`;
      const rDir = path.join(outDir, flow, rSlug);
      fs.mkdirSync(rDir, { recursive: true });
      fs.writeFileSync(path.join(rDir, 'index.html'), regionHtml);
      count++;

      // State pages — city tiles
      for (const code of r.states) {
        const name = stateName[code] || code;
        const cities = CITIES_BY_STATE[code] || [];
        const haveList = have[code] || [];
        const style = STATE_STYLE[code] || ['#026873','#005560','#ffffff'];
        const [a,b,ink] = style;
        const cityCoords = CITY_COORDS[code] || {};
        // Published ("Available") cities first, then Coming soon; original order kept within each group.
        const cityTiles = [...cities].sort((x,y)=>(cityTarget(flow,code,y)?1:0)-(cityTarget(flow,code,x)?1:0)).map(citySlug=>{
          const target = cityTarget(flow, code, citySlug);
          const cName = titleCase(citySlug);
          const coord = cityCoords[citySlug] || null;
          const svg = cityTileSvg(code, coord, ink);
          const outline = svg ? `<span class="outline" style="color:${ink}">${svg}</span>` : '';
          const sub = flow==='guides' ? 'Annual City Guidebook' : 'Cannabis Trail';
          if (target) {
            // Published: a real, clickable "Click to Read" card.
            const href = flow==='guides' ? `/city/${target}/` : `/trail/${target}/`;
            return `<a class="st" href="${href}" style="--a:${a};--b:${b};--ink:${ink}"><span class="bg"></span>${outline}<span class="badge">Available</span><div class="name">${cName}</div><div class="sub">${sub}</div><div class="cta">Click to Read &rsaquo;</div></a>`;
          }
          // Not yet published: a non-clickable "Coming Soon" card (rendered as a
          // <div>, not a link, so there's nothing to click through to).
          return `<div class="st soon" style="--a:${a};--b:${b};--ink:${ink}"><span class="bg"></span>${outline}<span class="badge badge-soon">Coming Soon</span><div class="name">${cName}</div><div class="sub">${sub}</div><div class="cta">Coming soon</div></div>`;
        }).join('') || `<p style="color:var(--gray7)">No cities tracked yet in ${name}. Check back soon.</p>`;
        const stateHtml = HEAD(`${name} ${flowLabel} | Dispensary.Reviews`,
          `Browse ${name} cannabis ${flowLabel.toLowerCase()} by city${haveList.length>0?`, ${haveList.length} published today`:''}. Districts, regulations, licensed retailers, and travel notes for every major market.`,
          `https://dispensary.reviews/${flow}/${rSlug}/${code.toLowerCase()}/`,
          [{name:'Home',url:'https://dispensary.reviews/'},{name:flowLabel,url:`https://dispensary.reviews/${flow}/`},{name:r.name,url:`https://dispensary.reviews/${flow}/${rSlug}/`},{name:name,url:`https://dispensary.reviews/${flow}/${rSlug}/${code.toLowerCase()}/`}]) +
          `<div class="wrap"><p class="breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/${flow}/">${flowLabel}</a> &rsaquo; <a href="/${flow}/${rSlug}/">${r.name}</a> &rsaquo; ${name}</p>
          <p class="kick">${name}</p><h1>${name} ${flow==='guides'?'City Guidebooks':'Cannabis Trails'}</h1>
          <p class="lede">${haveList.length>0?`${haveList.length} published ${flow==='guides'?'guide':'trail'}${haveList.length>1?'s':''}, plus upcoming editions.`:'Upcoming editions in development.'}</p>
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

// Cities whose names repeat across states get a state-suffixed folder.
const CITY_ALIAS = { 'ME:portland': 'portland-me', 'MO:saint-louis': 'st-louis',
  'GA:augusta': 'augusta-ga', 'ME:augusta': 'augusta-me',
  'IL:springfield': 'springfield-il', 'MA:springfield': 'springfield-ma', 'MO:springfield': 'springfield-mo',
  'KS:kansas-city': 'kansas-city-ks', 'MO:kansas-city': 'kansas-city-mo',
  'SC:charleston': 'charleston-sc', 'WV:charleston': 'charleston-wv',
  'MA:salem': 'salem-ma', 'OR:salem': 'salem-or' };

module.exports = { render, REGIONS, HAVE_GUIDE, HAVE_TRAIL, CITIES_BY_STATE, CITY_ALIAS };
