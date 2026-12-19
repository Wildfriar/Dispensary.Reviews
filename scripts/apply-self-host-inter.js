#!/usr/bin/env node
// Self-host Inter: replace Google Fonts with local /fonts/InterVariable.woff2.
// Idempotent via marker in <style>.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const MARKER = '/* self-host-inter */';
const FONT_FACE = `${MARKER}@font-face{font-family:'Inter';font-style:normal;font-weight:100 900;font-display:swap;src:url('/fonts/InterVariable.woff2') format('woff2-variations'),url('/fonts/InterVariable.woff2') format('woff2')}`;
const PRELOAD = `<link rel="preload" href="/fonts/InterVariable.woff2" as="font" type="font/woff2" crossorigin>`;

// Patterns to strip
const STRIP_RES = [
  /<link rel="preconnect" href="https:\/\/fonts\.googleapis\.com">\s*/g,
  /<link rel="preconnect" href="https:\/\/fonts\.gstatic\.com" crossorigin>\s*/g,
  /<link href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter[^"]+" rel="stylesheet">\s*/g,
  /<link rel="preload" as="style" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter[^"]+">\s*/g,
  /<link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter[^"]+" media="print" onload="this\.media='all'">\s*/g,
  /<noscript><link rel="stylesheet" href="https:\/\/fonts\.googleapis\.com\/css2\?family=Inter[^"]+"><\/noscript>\s*/g,
];

function walk(dir, out = []) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      if (name === 'fonts') continue;
      walk(p, out);
    } else if (name === 'index.html' || name.endsWith('.html')) out.push(p);
  }
  return out;
}

function processFile(filePath) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes(MARKER)) return { skipped: true, reason: 'already' };
  if (!/fonts\.googleapis\.com/.test(html) && !/Inter/i.test(html)) return { skipped: true, reason: 'no-inter' };

  let changed = false;

  // 1. Strip Google Fonts links
  for (const re of STRIP_RES) {
    if (re.test(html)) {
      html = html.replace(re, '');
      changed = true;
    }
  }

  // 2. Inject @font-face into first inline <style> block
  const styleRe = /<style>/;
  if (styleRe.test(html)) {
    html = html.replace(styleRe, `<style>${FONT_FACE}`);
    changed = true;
  } else {
    // No inline style? Add a minimal one in <head>
    if (html.includes('</head>')) {
      html = html.replace('</head>', `<style>${FONT_FACE}</style>\n</head>`);
      changed = true;
    }
  }

  // 3. Add preload hint for the font file (goes right before </head>)
  if (!html.includes(PRELOAD) && html.includes('</head>')) {
    html = html.replace('</head>', `${PRELOAD}\n</head>`);
    changed = true;
  }

  if (!changed) return { skipped: true, reason: 'no-change' };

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
