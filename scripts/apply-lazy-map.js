#!/usr/bin/env node
// Lazy-init every Leaflet map on IntersectionObserver instead of window.load.
// Saves map init + tile fetches for users who never scroll to the map.
// Idempotent via marker.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const MARKER = '/* lazy-map-applied */';

const OLD_RE = /window\.addEventListener\('load',\s*function\(\)\{if\(typeof L===?'undefined'\)return;/;

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name === 'index.html') out.push(p);
  }
  return out;
}

function processFile(filePath) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes(MARKER)) return { skipped: true };
  if (!OLD_RE.test(html)) return { skipped: true, reason: 'no-map' };

  const idMatch = html.match(/L\.map\('([a-zA-Z0-9_-]+)'/);
  if (!idMatch) return { skipped: true, reason: 'no-id' };
  const mapId = idMatch[1];

  const replacement =
    `${MARKER}(function(){var _el=document.getElementById('${mapId}');if(!_el)return;var _done=false;function _init(){if(_done)return;if(typeof L==='undefined'){window.addEventListener('load',_init);return;}_done=true;`;

  html = html.replace(OLD_RE, replacement);

  // Close the IIFE: find the matching `});` that closed the original load handler.
  // The original was: window.addEventListener('load',function(){...});
  // After our replacement starts with (function(){...function _init(){...
  // We need to turn the trailing `});` into `}if('IntersectionObserver'in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){_init();o.disconnect();}},{rootMargin:'300px'}).observe(_el);}else{window.addEventListener('load',_init);}})();
  // The original closing `});` must be found. Since we only replaced the opening,
  // there is still a trailing `});` that originally closed addEventListener.
  // We locate the FIRST `});</script>` after our marker position.
  const markerPos = html.indexOf(MARKER);
  const tail = html.slice(markerPos);
  const closeMatch = tail.match(/\}\);(\s*<\/script>)/);
  if (!closeMatch) {
    console.error(`  ! ${filePath}: could not find matching close for load handler`);
    return { error: true };
  }
  const closeIdx = markerPos + tail.indexOf(closeMatch[0]);
  const after = html.slice(closeIdx + closeMatch[0].length);
  const before = html.slice(0, closeIdx);
  html = before +
    `}if('IntersectionObserver'in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){_init();o.disconnect();}},{rootMargin:'300px'}).observe(_el);}else{window.addEventListener('load',_init);}})();` +
    closeMatch[1] + after;

  fs.writeFileSync(filePath, html);
  return { changed: true, mapId };
}

const files = walk(SITE);
let changed = 0, skipped = 0, errors = 0;
for (const f of files) {
  const r = processFile(f);
  if (r.error) { errors++; continue; }
  if (r.changed) changed++;
  else skipped++;
}
console.log(`\nDone. Changed: ${changed}, skipped: ${skipped}, errors: ${errors}`);
