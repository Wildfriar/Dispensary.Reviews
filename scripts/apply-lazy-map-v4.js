#!/usr/bin/env node
// Final pass: wrap the whole <script> block that contains L.map('<id>')
// when no other pattern matched. Converts const/let → var for safety when
// the body is re-executed inside _init().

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
  const idM = html.match(/L\.map\('([a-zA-Z0-9_-]+)'/);
  if (!idM) return { skipped: true };
  const mapId = idM[1];
  const mapPos = html.indexOf(`L.map('${mapId}'`);

  // Find the preceding `<script>` (NOT `<script src=` or `<script type=`)
  const openRe = /<script>\s*/g;
  let scriptOpen = -1, scriptOpenEnd = -1;
  let m;
  while ((m = openRe.exec(html)) !== null) {
    if (m.index > mapPos) break;
    scriptOpen = m.index;
    scriptOpenEnd = m.index + m[0].length;
  }
  if (scriptOpen < 0) return { skipped: true, reason: 'no-open' };
  const scriptClose = html.indexOf('</script>', mapPos);
  if (scriptClose < 0) return { skipped: true, reason: 'no-close' };

  const body = html.slice(scriptOpenEnd, scriptClose);
  const bodyFixed = body.replace(/\bconst\s+/g, 'var ').replace(/\blet\s+/g, 'var ');
  const opener = `\n${MARKER}(function(){var _el=document.getElementById('${mapId}');if(!_el)return;var _done=false;function _init(){if(_done)return;if(typeof L==='undefined'){window.addEventListener('load',_init);return;}_done=true;\n`;
  const closer = `\n}if('IntersectionObserver'in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){_init();o.disconnect();}},{rootMargin:'300px'}).observe(_el);}else{window.addEventListener('load',_init);}})();\n`;

  html = html.slice(0, scriptOpenEnd) + opener + bodyFixed + closer + html.slice(scriptClose);
  fs.writeFileSync(filePath, html);
  return { changed: true, mapId };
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
    if (/L\.map\(/.test(fs.readFileSync(f, 'utf8')) && !fs.readFileSync(f, 'utf8').includes(MARKER)) unmatched.push(f);
  }
}
console.log(`Changed: ${changed}, skipped: ${skipped}, errors: ${errors}`);
if (unmatched.length) {
  console.log(`Still unmatched (${unmatched.length}):`);
  unmatched.forEach(f => console.log('  ' + path.relative(ROOT, f)));
}
