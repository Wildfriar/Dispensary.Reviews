#!/usr/bin/env node
// Lazy-init remaining Leaflet maps (patterns B/C/D). Idempotent via marker.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const MARKER = '/* lazy-map-applied */';

// Pattern B: load-polling for L undefined (newlines inside)
const RE_B = /window\.addEventListener\('load',function\(\)\{\s*if\(typeof L===?'undefined'\)\{setTimeout\(arguments\.callee,200\);return;\}\s*/;
// Pattern C: IIFE with getElementById gate
const RE_C = /\(function\(\)\{\s*if\(!document\.getElementById\('([a-zA-Z0-9_-]+)'\)\)\s*return;\s*/;
// Pattern D: bare IIFE (no gate) — opens with `(function(){` then whitespace then `var map = L.map(`
const RE_D = /\(function\(\)\{\s*(?=var map\s*=\s*L\.map\(')/;

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) walk(p, out);
    else if (name === 'index.html') out.push(p);
  }
  return out;
}

function wrap(html, mapId, startIdx, matchLen) {
  // Replace opening wrapper with our init opener.
  const opener = `${MARKER}(function(){var _el=document.getElementById('${mapId}');if(!_el)return;var _done=false;function _init(){if(_done)return;if(typeof L==='undefined'){window.addEventListener('load',_init);return;}_done=true;`;
  html = html.slice(0, startIdx) + opener + html.slice(startIdx + matchLen);

  // Find the matching closing `});</script>` after our marker.
  const markerPos = html.indexOf(MARKER);
  const tail = html.slice(markerPos);
  const closeMatch = tail.match(/\}\)\(\);(\s*<\/script>)|\}\);(\s*<\/script>)/);
  if (!closeMatch) return null;
  const closeIdx = markerPos + tail.indexOf(closeMatch[0]);
  const scriptClose = closeMatch[1] || closeMatch[2];
  const after = html.slice(closeIdx + closeMatch[0].length);
  const before = html.slice(0, closeIdx);
  html = before +
    `}if('IntersectionObserver'in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){_init();o.disconnect();}},{rootMargin:'300px'}).observe(_el);}else{window.addEventListener('load',_init);}})();` +
    scriptClose + after;
  return html;
}

function processFile(filePath) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes(MARKER)) return { skipped: true };
  if (!/L\.map\(/.test(html)) return { skipped: true };

  const idM = html.match(/L\.map\('([a-zA-Z0-9_-]+)'/);
  if (!idM) return { skipped: true, reason: 'no-id' };
  const mapId = idM[1];

  let matched = false;
  for (const [name, re] of [['B', RE_B], ['C', RE_C], ['D', RE_D]]) {
    const m = html.match(re);
    if (!m) continue;
    const newHtml = wrap(html, mapId, m.index, m[0].length);
    if (!newHtml) {
      console.error(`  ! ${path.relative(ROOT, filePath)}: pattern ${name} matched but no close`);
      return { error: true };
    }
    html = newHtml;
    matched = name;
    break;
  }
  if (!matched) return { skipped: true, reason: 'no-pattern' };

  fs.writeFileSync(filePath, html);
  return { changed: true, mapId, pattern: matched };
}

const files = walk(SITE);
let changed = 0, skipped = 0, errors = 0;
const unmatched = [];
for (const f of files) {
  const r = processFile(f);
  if (r.error) { errors++; continue; }
  if (r.changed) changed++;
  else {
    skipped++;
    if (r.reason === 'no-pattern' && /L\.map\(/.test(fs.readFileSync(f, 'utf8'))) unmatched.push(f);
  }
}
console.log(`\nChanged: ${changed}, skipped: ${skipped}, errors: ${errors}`);
if (unmatched.length) {
  console.log(`\nUnmatched files (still have L.map but no pattern):`);
  unmatched.slice(0, 10).forEach(f => console.log('  ' + path.relative(ROOT, f)));
  console.log(`  ... (${unmatched.length} total)`);
}
