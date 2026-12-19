#!/usr/bin/env node
// Make Leaflet CSS non-render-blocking via the preload-swap pattern.
// Idempotent via marker (the onload= attribute).

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');

// Match: <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="..." crossorigin="">
// Attribute order can vary; we handle the canonical form used across pages.
const RE = /<link rel="stylesheet" href="(https:\/\/unpkg\.com\/leaflet@[^"]+\.css)"(\s+integrity="[^"]+")?(\s+crossorigin="?[^"]*"?)?\s*>/g;

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (name === 'fonts') continue;
      walk(p, out);
    } else if (name.endsWith('.html')) out.push(p);
  }
  return out;
}

function processFile(filePath) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (!RE.test(html)) return { skipped: true };
  RE.lastIndex = 0;

  let changed = false;
  html = html.replace(RE, (m, href, integrity = '', cors = '') => {
    // Already swapped? (idempotency: look for onload on this line pattern)
    if (m.includes('onload=')) return m;
    changed = true;
    const integ = integrity || '';
    const crs = cors || '';
    return `<link rel="preload" as="style" href="${href}"${integ}${crs} onload="this.rel='stylesheet';this.onload=null">\n<noscript><link rel="stylesheet" href="${href}"${integ}${crs}></noscript>`;
  });

  if (!changed) return { skipped: true };
  fs.writeFileSync(filePath, html);
  return { changed: true };
}

const files = walk(SITE);
let changed = 0, skipped = 0;
for (const f of files) {
  const r = processFile(f);
  if (r.changed) changed++;
  else skipped++;
}
console.log(`Changed: ${changed}, skipped: ${skipped}`);
