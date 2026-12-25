#!/usr/bin/env node
// Build a Google-ready disavow.txt from a CSV export of referring
// domains. Works with three common export formats:
//
//   1. Google Search Console: Links → External links → Top linking
//      sites → Export CSV (columns: "Site", "Linking pages", "Linked
//      pages"). Set --source=gsc.
//
//   2. Ahrefs: Site Explorer → Backlinks → Referring Domains → Export
//      CSV. Set --source=ahrefs (expects column "Domain" or "Referring
//      Page URL").
//
//   3. Ubersuggest: Backlinks → Export CSV (expects columns "Domain",
//      "Anchor Text", "Source URL"). Set --source=ubersuggest.
//
// Flags each row as spam using the heuristics documented in
// disavow.txt comments, then writes a merged disavow.txt that also
// preserves any manually-added confirmed entries from disavow.txt.
//
// Usage:
//   node scripts/seo/build-disavow.js \
//     --input ~/Downloads/gsc-top-linking-sites.csv \
//     --source gsc \
//     --out scripts/seo/disavow.txt
//
//   Then review the diff, upload scripts/seo/disavow.txt to GSC.

const fs = require('fs');
const path = require('path');

// Cheap CLI parse — no dep needed.
const args = Object.fromEntries(process.argv.slice(2).reduce((acc, cur, i, a) => {
  if (cur.startsWith('--')) acc.push([cur.slice(2), a[i + 1]]);
  return acc;
}, []));

if (!args.input) {
  console.error('Usage: node scripts/seo/build-disavow.js --input <csv> --source gsc|ahrefs [--out scripts/seo/disavow.txt]');
  process.exit(1);
}

const src = (args.source || 'gsc').toLowerCase();
const outPath = args.out || path.join(__dirname, 'disavow.txt');

// Red flags — any one match is reason to disavow the domain.
const SPAM_ANCHOR_PATTERNS = [
  /buy\s*backlink/i,
  /\bpbn\b/i,
  /premium\s+network/i,
  /rank\s+(first|top)/i,
  /seo\s+service/i,
  /\bbacklinks?\s+(service|cheap|order|package)/i,
  /\$\s?\d+\s*(per|for)\s*(link|month)/i,
  /dofollow\s+backlinks?/i,
  /da\s*\d+\s*pa\s*\d+/i,
];

const SPAM_DOMAIN_PATTERNS = [
  /\.(shop|xyz|top|click|site|online|buzz)$/i,
  /pbn|linkfarm|seotool|backlink/i,
];

// Referring-URL patterns used by cheap PBN campaigns. The /all/<n>/1.html
// shape was seen in a Dec 2026 attack: ~80 unrelated-topic blogs all
// pointing from the same path template with the same anchor.
const SPAM_URL_PATTERNS = [
  /\/all\/\d+\/\d+\.html?$/i,
];

function looksSpammy(domain, anchor = '', refUrl = '') {
  if (SPAM_DOMAIN_PATTERNS.some((p) => p.test(domain))) return true;
  if (anchor && SPAM_ANCHOR_PATTERNS.some((p) => p.test(anchor))) return true;
  if (refUrl && SPAM_URL_PATTERNS.some((p) => p.test(refUrl))) return true;
  return false;
}

// Minimal CSV parser (handles quoted fields with commas).
function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { inQ = false; }
      else { field += c; }
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c !== '\r') { field += c; }
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function hostOf(urlOrHost) {
  try {
    if (urlOrHost.includes('://')) return new URL(urlOrHost).hostname.replace(/^www\./, '');
    return urlOrHost.replace(/^https?:\/\//, '').replace(/^www\./, '').split('/')[0];
  } catch {
    return urlOrHost.toLowerCase();
  }
}

const csv = fs.readFileSync(args.input, 'utf8');
const rows = parseCsv(csv);
const header = rows[0].map((h) => h.toLowerCase().trim());

let domainCol = -1, anchorCol = -1, urlCol = -1;
if (src === 'gsc') {
  domainCol = header.findIndex((h) => h === 'site' || h === 'domain');
} else if (src === 'ahrefs') {
  domainCol = header.findIndex((h) => h === 'domain' || h === 'referring page url' || h === 'referring domain');
  anchorCol = header.findIndex((h) => h === 'anchor' || h === 'anchor text');
  urlCol = header.findIndex((h) => h === 'referring page url' || h === 'source url' || h === 'url');
} else if (src === 'ubersuggest') {
  domainCol = header.findIndex((h) => h === 'domain' || h === 'source domain' || h === 'referring domain');
  anchorCol = header.findIndex((h) => h === 'anchor' || h === 'anchor text');
  urlCol = header.findIndex((h) => h === 'source url' || h === 'source page' || h === 'url');
}
if (domainCol < 0) {
  console.error('Could not find domain column. Header:', header.join(' | '));
  process.exit(2);
}

const flagged = new Set();
const seen = new Set();
for (const r of rows.slice(1)) {
  const raw = (r[domainCol] || '').trim();
  if (!raw) continue;
  const host = hostOf(raw);
  if (seen.has(host)) continue;
  seen.add(host);
  const anchor = anchorCol >= 0 ? (r[anchorCol] || '') : '';
  const refUrl = urlCol >= 0 ? (r[urlCol] || '') : '';
  if (looksSpammy(host, anchor, refUrl)) flagged.add(host);
}

// Preserve existing manual entries from the current disavow.txt. Strip
// any "domain:" prefix on the way in so merge/dedupe is scheme-agnostic.
let existing = new Set();
if (fs.existsSync(outPath)) {
  for (const line of fs.readFileSync(outPath, 'utf8').split('\n')) {
    const t = line.trim();
    if (!t || t.startsWith('#')) continue;
    existing.add(t.replace(/^domain:/i, ''));
  }
}

// Google's disavow tool rejects bare hostnames — every domain-level
// entry needs the "domain:" prefix.
const merged = [...new Set([...existing, ...flagged])]
  .sort()
  .map((h) => (h.includes('://') ? h : `domain:${h}`));

const header_md = `# Dispensary.Reviews — Google Disavow File
# Auto-generated ${new Date().toISOString().slice(0, 10)} by scripts/seo/build-disavow.js
# Source CSV: ${args.input} (format: ${src})
# Flagged ${flagged.size} new / preserved ${existing.size} manual → ${merged.length} total
#
# Review the diff before uploading. Upload at:
# https://search.google.com/search-console/disavow-links
`;

fs.writeFileSync(outPath, header_md + '\n' + merged.join('\n') + '\n');
console.log(`Wrote ${outPath}`);
console.log(`  flagged (auto): ${flagged.size}`);
console.log(`  preserved (manual): ${existing.size}`);
console.log(`  total entries: ${merged.length}`);
