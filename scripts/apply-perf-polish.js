#!/usr/bin/env node
// Apply performance polish to every city/trail HTML in site/:
//   1. Add <link rel="preconnect"> for unpkg + CARTO tile CDN (map pages).
//   2. Add defer to Leaflet <script src=...>.
//   3. Add loading="lazy" and decoding="async" to every <img ...> that
//      doesn't already carry a loading attr. Skip <img ...fetchpriority="high">
//      so the designer can keep the hero eager.
// Idempotent via a marker comment.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const MARKER = '<!-- perf-polish-applied -->';

const PRECONNECT_BLOCK = `
${MARKER}
<link rel="preconnect" href="https://unpkg.com" crossorigin>
<link rel="dns-prefetch" href="https://unpkg.com">
<link rel="preconnect" href="https://a.basemaps.cartocdn.com" crossorigin>
<link rel="dns-prefetch" href="https://basemaps.cartocdn.com">
`;

function processFile(filePath) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes(MARKER)) return { skipped: true };
  const hasLeaflet = /unpkg\.com\/leaflet/.test(html);
  let changed = false;

  // 1 + 2 only if the page uses Leaflet
  if (hasLeaflet) {
    const anchor = '<link href="https://fonts.googleapis.com';
    if (html.includes(anchor)) {
      html = html.replace(anchor, `${PRECONNECT_BLOCK}${anchor}`);
      changed = true;
    } else if (html.includes('</head>')) {
      html = html.replace('</head>', `${PRECONNECT_BLOCK}</head>`);
      changed = true;
    }
    html = html.replace(
      /<script\s+src="(https:\/\/unpkg\.com\/leaflet@[^"]+)"(?![^>]*defer)/g,
      '<script defer src="$1"'
    );
    changed = true;
  } else {
    // still drop the marker so we don't rescan next time
    if (html.includes('</head>')) {
      html = html.replace('</head>', `${MARKER}\n</head>`);
      changed = true;
    }
  }

  // 3. lazy + async-decode on <img> without loading attr and without fetchpriority=high
  html = html.replace(/<img\b([^>]*)>/g, (m, attrs) => {
    if (/\bloading\s*=/.test(attrs)) return m;
    if (/fetchpriority\s*=\s*["']?high/i.test(attrs)) return m;
    const extra = /\bdecoding\s*=/.test(attrs) ? ' loading="lazy"' : ' loading="lazy" decoding="async"';
    changed = true;
    return `<img${attrs}${extra}>`;
  });

  if (changed) fs.writeFileSync(filePath, html);
  return { skipped: false };
}

let n = 0, s = 0;
function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'index.html' || e.name === '404.html') {
      const r = processFile(p);
      if (r.skipped) s++; else n++;
    }
  }
}
walk(SITE);
console.log(`Perf polish applied to ${n} pages (${s} skipped — already applied)`);
