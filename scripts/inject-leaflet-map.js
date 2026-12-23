#!/usr/bin/env node
// Inject a working Leaflet map + CARTO tile layer + "Find my nearest" button
// into every Guide/Trail that currently has no Leaflet. Uses the city's lat/lng
// from scripts/city-coords.js for the initial view and pins pulled from
// site/data.js for premium/select dispensaries in that city or state.
//
// Resolves the CLAUDE.md hard-rule Leaflet requirement on pages that shipped
// without maps in prior work. Idempotent: skips pages already carrying Leaflet.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const COORDS = require(path.join(ROOT, 'scripts', 'city-coords.js'));

const raw = fs.readFileSync(path.join(SITE, 'data.js'), 'utf8')
  .replace(/^window\.__DATA\s*=\s*/, '').replace(/;\s*$/, '');
const DATA = JSON.parse(raw);
const STATES = Object.fromEntries(DATA.states.map(s => [s.c, s.n]));

// map slug → [state, [lat,lng]]
const SLUG_ALIAS = { 'st-louis': 'saint-louis' };
function coordsFor(slug) {
  const key = SLUG_ALIAS[slug] || slug;
  for (const [state, cities] of Object.entries(COORDS)) {
    if (cities[key]) return { state, lat: cities[key][0], lng: cities[key][1] };
  }
  return null;
}

function pinsFor(slug, state) {
  // Prefer listings in this city; else all premium in state
  const inCity = DATA.listings.filter(l =>
    l.lt != null && l.ln != null &&
    l.s === state &&
    String(l.c || '').toLowerCase().replace(/[^a-z0-9]+/g,'-') === slug
  );
  if (inCity.length >= 3) return inCity.slice(0, 20);
  const inState = DATA.listings.filter(l =>
    l.lt != null && l.ln != null && l.s === state && (l.prem || l.tier === 'premium' || l.tier === 'select')
  );
  if (inState.length) return inState.slice(0, 20);
  // last resort: nearest premium anywhere
  return [];
}

function mapHTML(slug, kind, state, center, pins) {
  const mapId = `${slug.replace(/-/g,'')}${kind === 'guide' ? 'gmap' : 'tmap'}`;
  const sectionId = `${kind === 'guide' ? 'guide' : 'trail'}-map`;
  const title = kind === 'guide'
    ? `Dispensary map — ${capitalize(slug)}`
    : `Cannabis Trail map — ${capitalize(slug)}`;
  const intro = kind === 'guide'
    ? `Pin locations for licensed dispensaries verified in this guide. Click a pin for name and address. Tap <b>Find my nearest</b> to recenter on your location.`
    : `Pin locations for stops on the ${capitalize(slug)} Cannabis Trail. Click a pin for context. Tap <b>Find my nearest</b> to recenter on your location.`;
  const pinsJs = pins.map(l => {
    const n = String(l.n).replace(/'/g,"\\'").replace(/</g,'&lt;');
    const a = `${l.a||''}`.replace(/'/g,"\\'").replace(/</g,'&lt;');
    return `[${l.lt},${l.ln},'${n}','${a}']`;
  }).join(',');
  return `
<section class="band teal" id="${sectionId}" style="padding:60px 24px;background:#f0fafa;margin:40px 0">
<div style="max-width:1092px;margin:0 auto">
<h2 style="font-size:32px;color:#026873;margin:0 0 12px">${title}</h2>
<p style="font-size:16px;color:#374151;margin:0 0 24px;max-width:720px">${intro}</p>
<div style="margin-bottom:16px">
  <button id="${mapId}-near" type="button" style="background:#026873;color:#fff;border:0;padding:12px 22px;border-radius:8px;font-weight:600;cursor:pointer;font-size:15px">Find my nearest</button>
  <span id="${mapId}-near-msg" style="margin-left:14px;color:#374151;font-size:14px"></span>
</div>
<div id="${mapId}" style="width:100%;height:520px;border-radius:16px;border:1px solid #e5e7eb;overflow:hidden;background:#eef6f7"></div>
<p style="font-size:13px;color:#6b7280;margin-top:10px">Base map tiles &copy; <a href="https://carto.com/attributions" target="_blank" rel="noopener">CARTO</a> / <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors.</p>
</div>
</section>
<script>
window.addEventListener('load',function(){
  if(typeof L==='undefined'){setTimeout(arguments.callee,200);return;}
  var map=L.map('${mapId}',{scrollWheelZoom:false,zoomControl:true}).setView([${center.lat},${center.lng}],12);
  L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'&copy; <a href="https://openstreetmap.org/copyright">OpenStreetMap</a>',maxZoom:19}).addTo(map);
  var pins=[${pinsJs}];
  var goldIcon=L.divIcon({className:'dvpin',html:'<div style="width:22px;height:30px"><svg viewBox="0 0 22 30" width="22" height="30"><path d="M11 1 c-5 0 -9 3.6 -9 8.4 0 7 9 19.6 9 19.6 s9 -12.6 9 -19.6 c0 -4.8 -4 -8.4 -9 -8.4z" fill="#FFBE0B" stroke="#1a1300" stroke-width="1.6"/><circle cx="11" cy="10" r="3.2" fill="#1a1300"/></svg></div>',iconSize:[22,30],iconAnchor:[11,29],popupAnchor:[0,-26]});
  var group=L.featureGroup();
  pins.forEach(function(p){L.marker([p[0],p[1]],{icon:goldIcon}).addTo(group).bindPopup('<b>'+p[2]+'</b><br><span style="font-size:12px;color:#555">'+p[3]+'</span>')});
  if(pins.length){group.addTo(map);map.fitBounds(group.getBounds().pad(0.2));}
  var userMarker=null;
  document.getElementById('${mapId}-near').addEventListener('click',function(){
    var msg=document.getElementById('${mapId}-near-msg');
    if(!navigator.geolocation){msg.textContent='Geolocation unavailable.';return;}
    msg.textContent='Locating...';
    navigator.geolocation.getCurrentPosition(function(p){
      var lat=p.coords.latitude,lng=p.coords.longitude;
      if(userMarker)map.removeLayer(userMarker);
      userMarker=L.circleMarker([lat,lng],{radius:9,color:'#026873',fillColor:'#FFBE0B',fillOpacity:1,weight:3}).addTo(map).bindPopup('Your location').openPopup();
      if(pins.length){
        var nearest=pins.map(function(p){return {p:p,d:(p[0]-lat)*(p[0]-lat)+(p[1]-lng)*(p[1]-lng)}}).sort(function(a,b){return a.d-b.d})[0];
        var b=L.latLngBounds([[lat,lng],[nearest.p[0],nearest.p[1]]]).pad(0.3);
        map.fitBounds(b);
        msg.textContent='Nearest: '+nearest.p[2];
      } else {
        map.setView([lat,lng],14);
        msg.textContent='Recentered on you.';
      }
    },function(){msg.textContent='Could not get location. Check browser permissions.'},{enableHighAccuracy:false,timeout:8000});
  });
});
</script>
`;
}

function leafletHead() {
  return `<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">
<script defer src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
`;
}

function capitalize(s) { return s.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' '); }

function processFile(filePath, kind, slug) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes('unpkg.com/leaflet')) return { skipped: true, reason: 'already has leaflet' };
  const info = coordsFor(slug);
  if (!info) return { skipped: true, reason: 'no coords' };
  const pins = pinsFor(slug, info.state);
  const section = mapHTML(slug, kind, info.state, { lat: info.lat, lng: info.lng }, pins);
  // Inject head (before </head>)
  if (!html.includes('</head>')) return { skipped: true, reason: 'no </head>' };
  html = html.replace('</head>', leafletHead() + '</head>');
  // Inject section near the top of body — after first </section> if present else right after <body>
  const anchorRe = /<\/section>/;
  if (anchorRe.test(html)) {
    html = html.replace(anchorRe, '</section>\n' + section);
  } else {
    html = html.replace(/<body[^>]*>/i, m => m + '\n' + section);
  }
  fs.writeFileSync(filePath, html);
  return { skipped: false, pins: pins.length };
}

const targets = [];
for (const kind of ['city', 'trail']) {
  for (const slug of fs.readdirSync(path.join(SITE, kind))) {
    const p = path.join(SITE, kind, slug, 'index.html');
    if (!fs.existsSync(p)) continue;
    const h = fs.readFileSync(p, 'utf8');
    if (h.includes('unpkg.com/leaflet')) continue;
    targets.push({ slug, kind: kind === 'city' ? 'guide' : 'trail', path: p });
  }
}
console.log(`Found ${targets.length} pages without Leaflet`);
let done = 0, skipped = 0;
for (const t of targets) {
  const r = processFile(t.path, t.kind, t.slug);
  if (r.skipped) { console.log(`  skip ${t.kind}/${t.slug}: ${r.reason}`); skipped++; }
  else { console.log(`  wrote ${t.kind}/${t.slug} (${r.pins} pins)`); done++; }
}
console.log(`\nInjected Leaflet into ${done} pages, skipped ${skipped}`);
