#!/usr/bin/env node
// Lazy-init pattern E: bare `<script>\nconst map = L.map(...)` with no wrapper.
// Also pattern F: DOMContentLoaded (dispensary pages).

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const MARKER = '/* lazy-map-applied */';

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
  if (!/L\.map\(/.test(html)) return { skipped: true };

  const idM = html.match(/L\.map\('([a-zA-Z0-9_-]+)'/);
  if (!idM) return { skipped: true, reason: 'no-id' };
  const mapId = idM[1];

  // Pattern E: find `<script>\s*const map\s*=\s*L.map('<id>'`
  const reE = new RegExp(`<script>(\\s*)const map\\s*=\\s*L\\.map\\('${mapId}'`);
  const mE = html.match(reE);
  if (mE) {
    // Find the matching `</script>` after the match.
    const startIdx = mE.index + '<script>'.length;
    const endIdx = html.indexOf('</script>', startIdx);
    if (endIdx < 0) return { error: true };
    const body = html.slice(startIdx, endIdx);
    const opener = `\n${MARKER}(function(){var _el=document.getElementById('${mapId}');if(!_el)return;var _done=false;function _init(){if(_done)return;if(typeof L==='undefined'){window.addEventListener('load',_init);return;}_done=true;\n`;
    const closer = `\n}if('IntersectionObserver'in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){_init();o.disconnect();}},{rootMargin:'300px'}).observe(_el);}else{window.addEventListener('load',_init);}})();\n`;
    // Convert `const map` and `const shops` etc to `var` — safer inside the function body re-eval
    const bodyFixed = body.replace(/\bconst\s+/g, 'var ');
    html = html.slice(0, startIdx) + opener + bodyFixed + closer + html.slice(endIdx);
    fs.writeFileSync(filePath, html);
    return { changed: true, mapId, pattern: 'E' };
  }

  // Pattern F: document.addEventListener('DOMContentLoaded',function(){
  const reF = /document\.addEventListener\('DOMContentLoaded',function\(\)\{\s*if\(typeof L===?'undefined'\)\{setTimeout\(arguments\.callee,100\);return;\}\s*/;
  const mF = html.match(reF);
  if (mF) {
    const opener = `${MARKER}(function(){var _el=document.getElementById('${mapId}');if(!_el)return;var _done=false;function _init(){if(_done)return;if(typeof L==='undefined'){window.addEventListener('load',_init);return;}_done=true;`;
    html = html.slice(0, mF.index) + opener + html.slice(mF.index + mF[0].length);
    const markerPos = html.indexOf(MARKER);
    const tail = html.slice(markerPos);
    const closeMatch = tail.match(/\}\);(\s*<\/script>)/);
    if (!closeMatch) return { error: true };
    const closeIdx = markerPos + tail.indexOf(closeMatch[0]);
    const after = html.slice(closeIdx + closeMatch[0].length);
    const before = html.slice(0, closeIdx);
    html = before +
      `}if('IntersectionObserver'in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){_init();o.disconnect();}},{rootMargin:'300px'}).observe(_el);}else{window.addEventListener('load',_init);}})();` +
      closeMatch[1] + after;
    fs.writeFileSync(filePath, html);
    return { changed: true, mapId, pattern: 'F' };
  }

  return { skipped: true, reason: 'no-pattern' };
}

const files = walk(SITE);
let changed = 0, skipped = 0, errors = 0;
const countsByPattern = {};
const unmatched = [];
for (const f of files) {
  const r = processFile(f);
  if (r.error) { errors++; continue; }
  if (r.changed) {
    changed++;
    countsByPattern[r.pattern] = (countsByPattern[r.pattern] || 0) + 1;
  } else {
    skipped++;
    if (r.reason === 'no-pattern' && /L\.map\(/.test(fs.readFileSync(f, 'utf8'))) unmatched.push(f);
  }
}
console.log(`Changed: ${changed}, skipped: ${skipped}, errors: ${errors}`);
console.log(`By pattern:`, countsByPattern);
if (unmatched.length) {
  console.log(`Unmatched (${unmatched.length}):`);
  unmatched.slice(0, 5).forEach(f => console.log('  ' + path.relative(ROOT, f)));
}
