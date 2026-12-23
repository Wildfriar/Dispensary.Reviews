#!/usr/bin/env node
// Scan dist/ for meta-title/meta-description quality issues.
const fs = require('fs');
const path = require('path');

function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.isFile() && p.endsWith('index.html')) out.push(p);
  }
  return out;
}

const files = walk(path.resolve(__dirname, '..', 'dist'));
const results = [];
for (const f of files) {
  const s = fs.readFileSync(f, 'utf8');
  const titleM = s.match(/<title[^>]*>([^<]*)<\/title>/i);
  const descM  = s.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i);
  const canoM  = s.match(/<link[^>]+rel=["']canonical["'][^>]+href=["']([^"']*)["']/i);
  const title = titleM ? titleM[1].trim() : '';
  const desc  = descM ? descM[1].trim() : '';
  const canon = canoM ? canoM[1].trim() : '';
  const rel = f.replace(/\\/g, '/').split('/dist/')[1];
  results.push({ rel, title, desc, canon });
}

// 1. Duplicate titles
const byTitle = {};
for (const r of results) {
  if (!r.title) continue;
  (byTitle[r.title] = byTitle[r.title] || []).push(r.rel);
}
const dupTitles = Object.entries(byTitle).filter(([_, v]) => v.length > 1);

// 2. Missing / empty
const missingTitle = results.filter(r => !r.title);
const missingDesc  = results.filter(r => !r.desc && !r.rel.startsWith('admin/') && !r.rel.startsWith('auth/') && !r.rel.startsWith('dashboard/'));
const missingCanon = results.filter(r => !r.canon && !r.rel.startsWith('admin/') && !r.rel.startsWith('auth/') && !r.rel.startsWith('dashboard/'));

// 3. Length issues
const shortTitle = results.filter(r => r.title && r.title.length < 30);
const longTitle  = results.filter(r => r.title && r.title.length > 65);
const shortDesc  = results.filter(r => r.desc && r.desc.length < 70);
const longDesc   = results.filter(r => r.desc && r.desc.length > 170);

console.log('Total pages scanned :', results.length);
console.log('Duplicate titles    :', dupTitles.length, '(groups covering', dupTitles.reduce((a, [, v]) => a + v.length, 0), 'pages)');
console.log('Missing title       :', missingTitle.length);
console.log('Missing description :', missingDesc.length, '(public pages only)');
console.log('Missing canonical   :', missingCanon.length, '(public pages only)');
console.log('Title < 30 chars    :', shortTitle.length);
console.log('Title > 65 chars    :', longTitle.length);
console.log('Desc < 70 chars     :', shortDesc.length);
console.log('Desc > 170 chars    :', longDesc.length);

if (dupTitles.length) {
  console.log('\n-- Duplicate-title groups (first 10) --');
  for (const [t, pages] of dupTitles.slice(0, 10)) {
    console.log('  "' + t.slice(0, 80) + '" ×' + pages.length);
    for (const p of pages.slice(0, 3)) console.log('    ·', p);
    if (pages.length > 3) console.log('    · (' + (pages.length - 3) + ' more)');
  }
}

if (longTitle.length) {
  console.log('\n-- Titles over 65 chars (first 8) --');
  for (const r of longTitle.slice(0, 8)) console.log('  [' + r.title.length + ']', r.title, '  ← ' + r.rel);
}

if (shortTitle.length) {
  console.log('\n-- Titles under 30 chars (first 8) --');
  for (const r of shortTitle.slice(0, 8)) console.log('  [' + r.title.length + ']', r.title, '  ← ' + r.rel);
}

if (missingCanon.length) {
  console.log('\n-- Public pages missing canonical --');
  for (const r of missingCanon) console.log('  ·', r.rel);
}
