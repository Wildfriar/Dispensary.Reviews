#!/usr/bin/env node
// Put the Google Tag Manager snippet on every public static page that lacks it.
//
// Until this ran, only the handful of pages with GTM hand-written into their
// source (homepage, pricing, checkout) were tracked: city Guides, Trails, state
// guide/trail indexes, laws, strains and state pages loaded no analytics at all.
// GTM container GTM-NLF2D736 is the single source of analytics for the site; it
// sends to the GA4 property configured inside the container.
//
// Runs last in `npm run build` so pages written by later generators are covered.

const fs = require('fs');
const path = require('path');
const { GTM_HEAD, GTM_NOSCRIPT } = require('./chrome-partials.js');

const ROOT = process.argv[2] || path.join(__dirname, '..', 'dist');
// Signed-in / internal areas and verification files are left untouched.
const SKIP = /^(admin|dashboard|auth|_)|^google[0-9a-f]+\.html$/;
let scanned = 0, added = 0, already = 0;

(function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) { walk(p); continue; }
    if (!p.endsWith('.html')) continue;
    const rel = path.relative(ROOT, p).split(path.sep).join('/');
    if (SKIP.test(rel)) continue;
    scanned++;
    let html = fs.readFileSync(p, 'utf8');
    if (html.includes('googletagmanager.com/gtm.js')) { already++; continue; }
    const head = html.match(/<head[^>]*>/i);
    if (!head) continue;
    html = html.replace(head[0], head[0] + '\n' + GTM_HEAD);
    if (!html.includes('googletagmanager.com/ns.html')) {
      const body = html.match(/<body[^>]*>/i);
      if (body) html = html.replace(body[0], body[0] + '\n' + GTM_NOSCRIPT);
    }
    fs.writeFileSync(p, html);
    added++;
  }
})(ROOT);
console.log(`inject-gtm: ${scanned} public pages, GTM added to ${added}, already present on ${already}`);
