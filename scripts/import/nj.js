// New Jersey Cannabis Regulatory Commission — licensed dispensary importer.
//
// Source: New Jersey open-data portal, Socrata dataset p3ry-ipie
//         https://data.nj.gov/resource/p3ry-ipie.json
//
// The NJ dataset is a model for what directory data should look like: it
// publishes the DBA (not the LLC), a full address, a verified phone number,
// a website, a dispensary type, and lat/long per store. We take all of it.
//
// Run:  node scripts/import/nj.js

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SRC = 'https://data.nj.gov/resource/p3ry-ipie.json?$limit=5000';
const RAW = path.join(__dirname, '..', '..', 'source-data', 'raw', 'nj', 'p3ry-ipie.json');

async function fetchJson(url, dest, { refetch = false } = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (refetch || !fs.existsSync(dest)) {
    execFileSync('curl', ['-sS', '-L', '-o', dest, '--max-time', '60',
      '-H', 'User-Agent: Mozilla/5.0', url], { stdio: 'inherit' });
  }
  return JSON.parse(fs.readFileSync(dest, 'utf8'));
}

// "394 Communipaw Ave, Jersey City, NJ 07304, USA " -> { street, city, zip }
function splitAddress(desc) {
  if (!desc) return null;
  const parts = desc.trim().replace(/,\s*USA\s*$/i, '').split(',').map(s => s.trim());
  if (parts.length < 3) return null;
  // [street, city, "STATE ZIP"]
  const [street, city, stateZip] = [parts[0], parts.slice(1, -1).join(', '), parts[parts.length - 1]];
  const m = stateZip.match(/^([A-Z]{2})\s+(\d{5})/);
  if (!m) return null;
  return { street, city, state: m[1], zip: m[2] };
}

function categoryFor(type) {
  const t = (type || '').toLowerCase();
  // NJ currently uses "Recreational cannabis" and "Medicinal cannabis" labels.
  const cats = new Set();
  if (t.includes('recreational')) cats.add('R');
  if (t.includes('medic')) cats.add('M');
  if (!cats.size) return null;
  return [...cats].join('');
}

function cleanName(n) {
  if (!n) return '';
  return n.trim().replace(/\s+/g, ' ');
}

function cleanWebsite(w) {
  if (!w) return '';
  return w.replace(/^https?:\/\//, '').replace(/\/$/, '');
}

function toRow(r) {
  const cat = categoryFor(r.type);
  if (!cat) return null;
  const addr = splitAddress(r.address && r.address.description);
  if (!addr) return null;
  const name = cleanName(r.name);
  if (!name) return null;
  return {
    line: `NJ|${cat}|${name}|${addr.street}|${addr.city}|${addr.zip}|data.nj.gov`,
    extras: {
      ph: r.phone_number || '',
      web: cleanWebsite(r.website && r.website.url),
    },
  };
}

async function main() {
  console.log('Downloading NJ CRC dispensary list …');
  const d = await fetchJson(SRC, RAW);
  console.log(`  ${d.length} total records`);

  const rows = d.map(toRow).filter(Boolean);
  console.log(`  ${rows.length} usable rows`);

  // Dedupe by (name + street + city)
  const seen = new Map();
  for (const r of rows) {
    const [, cat, name, street, city, zip] = r.line.split('|');
    const key = (name + '|' + street + '|' + city).toLowerCase();
    const prev = seen.get(key);
    if (prev) {
      const cats = new Set((prev.cat + cat).split(''));
      prev.cat = [...cats].join('');
    } else {
      seen.set(key, { cat, name, street, city, zip, extras: r.extras });
    }
  }
  const merged = [...seen.values()];
  console.log(`  ${merged.length} unique storefronts after merge`);

  // Write verified.txt rows
  const outFile = path.join(__dirname, '..', '..', 'source-data', 'imported', 'nj.txt');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  const lines = merged.map(r => `NJ|${r.cat}|${r.name}|${r.street}|${r.city}|${r.zip}|data.nj.gov`);
  fs.writeFileSync(outFile, '# New Jersey — imported from data.nj.gov, ' + new Date().toISOString().slice(0, 10) + '\n' + lines.join('\n') + '\n');
  console.log(`  wrote ${outFile}`);

  // Write a sidecar JSON with per-listing extras (phone, website) so the
  // post-generator step can apply them to site/data.js without re-scraping.
  const extrasFile = path.join(__dirname, '..', '..', 'source-data', 'imported', 'nj-extras.json');
  const extras = Object.fromEntries(merged.map(r => [
    `NJ|${r.name}|${r.street}|${r.city}`.toLowerCase(),
    r.extras,
  ]));
  fs.writeFileSync(extrasFile, JSON.stringify(extras, null, 2));
  console.log(`  wrote ${extrasFile} (${Object.keys(extras).length} entries with phone/website)`);
}

if (require.main === module) {
  main().catch(e => { console.error(e); process.exit(1); });
}

module.exports = { main };
