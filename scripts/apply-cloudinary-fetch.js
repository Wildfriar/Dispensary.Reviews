#!/usr/bin/env node
// Rewrite static <img src="/img/...">/<img src="img/..."> in city/trail pages
// to Cloudinary fetch URLs so Cloudinary serves auto-webp/avif/quality from the
// origin. No upload needed — Cloudinary fetches on first request and caches.

const fs = require('fs');
const path = require('path');

const CLD = 'https://res.cloudinary.com/ubydg0t9/image/fetch/f_auto,q_auto,w_1200/https://dispensary.reviews/';

let n = 0;
function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name === 'index.html') {
      let h = fs.readFileSync(p, 'utf8');
      const b = h;
      h = h.replace(
        /(<img[^>]+src=")(\/?img\/(?!og\/)[^"]+\.(?:jpg|jpeg|png|webp))"/g,
        (m, pre, ref) => pre + CLD + ref.replace(/^\//, '') + '"'
      );
      if (h !== b) { fs.writeFileSync(p, h); n++; }
    }
  }
}
walk(path.join(__dirname, '..', 'site', 'city'));
walk(path.join(__dirname, '..', 'site', 'trail'));
console.log('Rewrote img src in', n, 'pages');
