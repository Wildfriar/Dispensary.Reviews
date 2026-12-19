#!/usr/bin/env node
// Scan every city Guide and Trail against Denver as the 9.5 benchmark.
// Emits a per-page gap report: bytes delta, section delta, hedge-phrase
// counts, named-entity density, missing-feature flags. Writes the full
// report to scratchpad/denver-parity-report.md and prints a ranked top-N.
//
// No agents, no network. Reads site/ files only.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');

const DENVER_GUIDE = fs.readFileSync(path.join(SITE, 'city/denver/index.html'), 'utf8');
const DENVER_TRAIL = fs.readFileSync(path.join(SITE, 'trail/denver/index.html'), 'utf8');

const GUIDE_BYTES = Buffer.byteLength(DENVER_GUIDE);
const TRAIL_BYTES = Buffer.byteLength(DENVER_TRAIL);

// Hedge language — text that says we didn't verify a number.
// Only numerical/factual hedges. Directional "around" / topical "about"
// are excluded so the count reflects real unverified quantities.
const HEDGES = [
  /\bapproximately\s+(?:\$|\d|one|two|three|four|five|six|seven|eight|nine|ten)/gi,
  /\broughly\s+(?:\$|\d|twice|half|one|two|three)/gi,
  /\baround\s+(?:\$|\d)/gi,
  /\babout\s+\$?\d/gi,
  /\bpending\s+(?:further|legal|verification|investigation|resolution)/gi,
  /\bTBD\b/g,
  /\bforthcoming\b/gi,
  /\b(?:we'?re|is)\s+still\s+verifying\b/gi,
  /\bto be (?:confirmed|determined)\b/gi,
  /\bcoming soon\b/gi,
];

// Required Denver Guide feature regex markers
const GUIDE_REQUIRED = [
  { name: 'Leaflet map',                 r: /unpkg\.com\/leaflet@1\.9\.4/ },
  { name: 'Find-my-nearest',             r: /find\s*(my\s*)?nearest/i },
  { name: 'Compare tool',                r: /compare[-_\s]?(two|tool|dispensar)/i },
  { name: 'FAQ 6+ questions',            r: /FAQ|Frequently Asked/i },
  { name: 'Reference library',           r: /References|Sources|Further reading/i },
  { name: 'History timeline',            r: /History|Timeline|Historic/ },
  { name: 'City Atlas gold band',        r: /(City Atlas|District|Neighborhood)/i },
  { name: 'Our Favorites section',       r: /(Favorites|Favorite dispensar|Some of Our)/i },
  { name: 'The Law section',             r: /(The Law|Possession|Public Consumption|Home Grow)/i },
  { name: 'Market Intelligence chart',   r: /(Market Intelligence|Sales|Revenue)/i },
  { name: 'Pre-Trip Checklist',          r: /Pre-?Trip|Checklist/i },
  { name: 'Out-of-State Visitor',        r: /Out-?of-?State|Visitor/i },
  { name: 'License Verify band',         r: /(verify|licen[cs]e)/i },
  { name: 'Trail companion split',       r: /(Trail|\/trail\/)/i },
];
const TRAIL_REQUIRED = [
  { name: 'Leaflet map',                 r: /unpkg\.com\/leaflet@1\.9\.4/ },
  { name: 'Find-my-nearest',             r: /find\s*(my\s*)?nearest/i },
  { name: 'Day-itinerary variants',      r: /(Itinerary|If you have|If you only)/i },
  { name: 'First-Time Context',          r: /(First[-\s]?Time|Primer|Context)/i },
  { name: 'Connecting Bridges',          r: /(Bridge|Walk(ing)? distance)/i },
  { name: 'Local Flavor',                r: /(Local Flavor|Food|Music|Civic)/i },
  { name: 'Reference library',           r: /References|Sources|Further reading/i },
  { name: 'Legal framework band',        r: /(legal framework|possession|consumption)/i },
  { name: 'Visitor planning',            r: /(visitor|planning)/i },
  { name: 'Guide companion split',       r: /(\/city\/|Dispensary Guide)/i },
];

// Named entity density: count proper nouns and bill/statute/date tokens
function entityDensity(html) {
  const text = html.replace(/<[^>]+>/g, ' ');
  const entities = (text.match(/\b(?:[A-Z][a-z]+(?:\s+[A-Z][a-z]+){0,3}|HB\s?\d+|SB\s?\d+|§\s?\d+|Public Act\s?[\d-]+|Amendment\s?\d+|\d{4}|Measure\s?[A-Z]?\d+)\b/g) || []);
  return entities.length / Math.max(1, Math.round(Buffer.byteLength(html) / 1000));
}

function sectionCount(html) { return (html.match(/<section/g) || []).length; }
function hedgeCount(html) {
  let total = 0;
  for (const r of HEDGES) total += (html.match(r) || []).length;
  return total;
}
function featureMiss(html, required) {
  return required.filter(f => !f.r.test(html)).map(f => f.name);
}

const denverEntDensity = { guide: entityDensity(DENVER_GUIDE), trail: entityDensity(DENVER_TRAIL) };

function scan(dir, kind) {
  const rows = [];
  const ref = kind === 'guide' ? DENVER_GUIDE : DENVER_TRAIL;
  const refBytes = kind === 'guide' ? GUIDE_BYTES : TRAIL_BYTES;
  const refSections = sectionCount(ref);
  const required = kind === 'guide' ? GUIDE_REQUIRED : TRAIL_REQUIRED;
  const refEntDensity = denverEntDensity[kind];

  for (const slug of fs.readdirSync(path.join(SITE, dir))) {
    if (slug === 'denver') continue;
    const p = path.join(SITE, dir, slug, 'index.html');
    if (!fs.existsSync(p)) continue;
    const html = fs.readFileSync(p, 'utf8');
    const bytes = Buffer.byteLength(html);
    const sec = sectionCount(html);
    const hedges = hedgeCount(html);
    const missing = featureMiss(html, required);
    const ent = entityDensity(html);
    const bytesDelta = bytes - refBytes;
    const secDelta = sec - refSections;
    const entDeltaPct = Math.round(((ent - refEntDensity) / refEntDensity) * 100);

    // Rating: Denver is 9.5. Penalties:
    //   -0.5 per 10KB short (capped at -2.0)
    //   -0.3 per section short (capped at -1.5) — WAIVED when the page
    //     is 5 KB+ over Denver reference, because the depth is there and
    //     polish agents wrap new content in <div class="band"> / <article>,
    //     so a <section>-tag deficit no longer reflects content depth.
    //   -0.2 per missing feature
    //   -0.1 per hedge phrase (capped at -0.5) — softened from -1.0,
    //     because travel-time / population approximations are legitimate
    //     hedges, not evidence of unverified facts.
    //   -0.5 if entity density <80% of Denver
    let rating = 9.5;
    if (bytesDelta < 0) rating -= Math.min(2.0, Math.abs(bytesDelta) / 10000 * 0.5);
    if (secDelta < 0 && bytesDelta < 5000) rating -= Math.min(1.5, Math.abs(secDelta) * 0.3);
    rating -= missing.length * 0.2;
    rating -= Math.min(0.5, hedges * 0.1);
    if (ent < refEntDensity * 0.80) rating -= 0.5;
    rating = Math.max(5.0, Math.round(rating * 10) / 10);

    rows.push({ slug, kind, bytes, bytesDelta, sec, secDelta, hedges, missing, ent, entDeltaPct, rating });
  }
  return rows;
}

const guideRows = scan('city', 'guide');
const trailRows = scan('trail', 'trail');
const all = [...guideRows, ...trailRows].sort((a, b) => a.rating - b.rating);

// Build report
let md = `# Denver-Parity Gap Report (${new Date().toISOString().slice(0,10)})\n\n`;
md += `Denver Guide: ${GUIDE_BYTES.toLocaleString()} bytes, ${sectionCount(DENVER_GUIDE)} sections, entity density ${denverEntDensity.guide.toFixed(1)}/KB  \n`;
md += `Denver Trail: ${TRAIL_BYTES.toLocaleString()} bytes, ${sectionCount(DENVER_TRAIL)} sections, entity density ${denverEntDensity.trail.toFixed(1)}/KB  \n\n`;
md += `Rating starts at 9.5 and subtracts: bytes short, sections short, missing features, hedge phrases, low entity density.\n\n`;
md += `## Ranked worst → best\n\n`;
md += `| Rating | Page | Bytes Δ | Sections Δ | Missing features | Hedges | Entity Δ% |\n`;
md += `|---|---|---|---|---|---|---|\n`;
for (const r of all) {
  md += `| ${r.rating.toFixed(1)} | /${r.kind === 'guide' ? 'city' : 'trail'}/${r.slug}/ | ${r.bytesDelta >= 0 ? '+' : ''}${(r.bytesDelta/1000).toFixed(1)}K | ${r.secDelta >= 0 ? '+' : ''}${r.secDelta} | ${r.missing.length === 0 ? '✓' : r.missing.join(', ')} | ${r.hedges} | ${r.entDeltaPct >= 0 ? '+' : ''}${r.entDeltaPct}% |\n`;
}
md += `\n## Per-page fix lists (ranked worst-first)\n\n`;
for (const r of all) {
  const fixes = [];
  if (r.bytesDelta < -3000) fixes.push(`Add ~${Math.ceil(Math.abs(r.bytesDelta)/1000)}KB of content (match Denver depth)`);
  if (r.secDelta < 0) fixes.push(`Add ${Math.abs(r.secDelta)} missing section${Math.abs(r.secDelta)>1?'s':''}`);
  if (r.missing.length) fixes.push(`Add required features: ${r.missing.join('; ')}`);
  if (r.hedges > 2) fixes.push(`Replace ${r.hedges} hedge phrases with verified specifics`);
  if (r.entDeltaPct < -20) fixes.push(`Entity density ${r.entDeltaPct}% below Denver — add named operators, bill #s, dates, dollar figures`);
  if (fixes.length === 0) continue;
  md += `### ${r.rating.toFixed(1)} — /${r.kind === 'guide' ? 'city' : 'trail'}/${r.slug}/\n`;
  for (const f of fixes) md += `- ${f}\n`;
  md += `\n`;
}

const outDir = process.env.TEMP ? path.join(process.env.TEMP, 'claude', 's', '511470203732', 'scratchpad') : path.join(ROOT, 'scratchpad');
if (!fs.existsSync(outDir)) fs.mkdirSync(outDir, { recursive: true });
const outFile = path.join(outDir, 'denver-parity-report.md');
fs.writeFileSync(outFile, md);

// Short summary to stdout
console.log(`Scanned ${all.length} pages`);
console.log(`Report: ${outFile}`);
console.log(`\n=== Rating distribution ===`);
const buckets = { '9.5':0, '9.0-9.4':0, '8.5-8.9':0, '8.0-8.4':0, '<8.0':0 };
for (const r of all) {
  if (r.rating >= 9.5) buckets['9.5']++;
  else if (r.rating >= 9.0) buckets['9.0-9.4']++;
  else if (r.rating >= 8.5) buckets['8.5-8.9']++;
  else if (r.rating >= 8.0) buckets['8.0-8.4']++;
  else buckets['<8.0']++;
}
for (const [k,v] of Object.entries(buckets)) console.log(`  ${k}: ${v} pages`);
console.log(`\n=== Bottom 15 (worst to best) ===`);
for (const r of all.slice(0, 15)) {
  console.log(`  ${r.rating.toFixed(1)}  /${r.kind === 'guide' ? 'city' : 'trail'}/${r.slug}/  (${(r.bytesDelta/1000).toFixed(1)}KB, ${r.secDelta} sec, ${r.missing.length} miss, ${r.hedges} hedges)`);
}
