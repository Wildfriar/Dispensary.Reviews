#!/usr/bin/env node
// Replace `<!-- CHROME:HEADER -->` and `<!-- CHROME:FOOTER -->` markers in every
// HTML file under the target root with the shared chrome HTML, so every static
// page carries the same header/mobile nav/footer as the homepage.

const fs = require('fs');
const path = require('path');
const { HEADER_HTML, FOOTER_HTML } = require('./chrome-partials.js');

const ROOT = process.argv[2] || path.join(__dirname, '..', 'dist');
let changed = 0, scanned = 0;

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    if (!p.endsWith('.html')) continue;
    scanned++;
    let html = fs.readFileSync(p, 'utf8');
    if (!html.includes('<!-- CHROME:HEADER -->') && !html.includes('<!-- CHROME:FOOTER -->')) continue;
    html = html.split('<!-- CHROME:HEADER -->').join(HEADER_HTML);
    html = html.split('<!-- CHROME:FOOTER -->').join(FOOTER_HTML);
    fs.writeFileSync(p, html);
    changed++;
  }
}

if (!fs.existsSync(ROOT)) {
  console.error(`inject-chrome: root not found: ${ROOT}`);
  process.exit(0);
}
walk(ROOT);
console.log(`inject-chrome: scanned ${scanned} HTML files, injected chrome into ${changed}`);
