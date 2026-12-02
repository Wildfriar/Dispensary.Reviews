// Massachusetts Cannabis Control Commission — licensed dispensary importer.
//
// Source: https://masscannabiscontrol.com/open-data/data-catalog/
//         resource l_licenses_all_details_public.json  (~940 licenses, all types)
//
// We keep only licenses that are (a) Active, (b) have commenced operations,
// (c) are either a Marijuana Retailer (adult-use) or a Medical Marijuana
// Treatment Center. Everything else (cultivators, labs, couriers, etc.) is
// not a storefront and doesn't belong in a shopper-facing directory.
//
// Each kept license is emitted as one line in source-data/verified.txt format:
//   MA|<cat>|<name>|<street>|<city>|<zip>|masscannabiscontrol.com
//
// This script is run from scripts/build-all-states.js (or on its own):
//   node scripts/import/ma.js

const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SRC = 'https://masscannabiscontrol.com/resource/l_licenses_all_details_public.json';
const RAW = path.join(__dirname, '..', '..', 'source-data', 'raw', 'ma', 'l_licenses_all_details_public.json');
const BRANDS_FILE = path.join(__dirname, '..', '..', 'source-data', 'brands', 'ma.json');

// LLC → DBA map. The CCC publishes the licensed legal entity (an LLC / Inc.
// that shoppers would never recognize); the DBA is what the sign over the
// door actually says. We only remap where the DBA is publicly confirmed;
// everything else falls through with its legal name, and the Claim flow lets
// owners correct their own listing.
function loadBrandMap() {
  try {
    const raw = JSON.parse(fs.readFileSync(BRANDS_FILE, 'utf8'));
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k.startsWith('_')) continue;
      out[k.toLowerCase()] = v;
    }
    return out;
  } catch { return {}; }
}
const BRAND_MAP = loadBrandMap();
function applyBrand(name) {
  if (!name) return name;
  return BRAND_MAP[name.toLowerCase()] || name;
}

// Downloads via curl so it picks up HTTPS_PROXY and the CA bundle like every
// other outbound call in this environment. --refetch forces a fresh pull.
async function fetchJson(url, dest, { refetch = false } = {}) {
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  if (refetch || !fs.existsSync(dest)) {
    execFileSync('curl', ['-sS', '-o', dest, '--max-time', '60', url], { stdio: 'inherit' });
  }
  const raw = fs.readFileSync(dest, 'utf8').replace(/^﻿/, '');
  return JSON.parse(raw);
}

// Title-case a string the CCC publishes in ALL CAPS, respecting common
// street-name tokens and directionals.
function titleCase(s) {
  if (!s) return '';
  const SMALL = new Set(['of', 'the', 'and', 'in', 'on', 'at', 'to', 'de']);
  const UPPER = new Set(['US', 'MA', 'NE', 'NW', 'SE', 'SW', 'N', 'S', 'E', 'W', 'LLC', 'INC', 'LLP', 'PLC', 'PO']);
  return s.trim().toLowerCase().split(/\s+/).map((w, i, arr) => {
    const up = w.toUpperCase();
    if (UPPER.has(up)) return up;
    // US-123, Rt 1A, IN state abbreviation after street number -> keep tokens like '2a' as '2A'
    if (/^\d+[a-z]$/i.test(w)) return w.toUpperCase();
    if (/^[nsew]\.?$/i.test(w)) return up.replace(/\.$/, '');
    if (i !== 0 && i !== arr.length - 1 && SMALL.has(w)) return w;
    return w.replace(/^\p{L}/u, c => c.toUpperCase());
  }).join(' ').replace(/\s+/g, ' ');
}

// Clean up business-name specific cases: trim trailing ", LLC"/"Inc"/"Corp" from DBAs
// where the prefix is the real brand. We leave them as-is for now — the Claim
// flow lets owners set a DBA. But we at least title-case.
function cleanName(n) {
  if (!n) return '';
  // Preserve dotted acronyms like "I.N.S.A." from being lower-cased by the
  // generic titleCase splitter. Uppercase any 2+ word where every character
  // is a single letter followed by a period (e.g. "I.N.S.A.").
  let out = titleCase(n);
  out = out.replace(/\b(?:[a-z]\.){2,}[a-z]?\.?/gi, m => m.toUpperCase());
  // Normalize entity suffixes without creating double periods.
  // The \.? consumes any existing trailing period so we can rewrite cleanly.
  return out
    .replace(/\bLlc\.?/gi, 'LLC')
    .replace(/\bLlp\.?/gi, 'LLP')
    .replace(/\bInc\.?/gi, 'Inc.')
    .replace(/\bCorp\.?/gi, 'Corp.')
    .replace(/\bCo\.?(?=,|$|\s)/gi, 'Co.')
    .replace(/\s+/g, ' ')
    .trim();
}

// "3 BROADWAY" -> "3 Broadway". ZIP left as-is (5-digit).
function cleanStreet(s) { return titleCase((s || '').replace(/\s+/g, ' ')); }
function cleanCity(s)   { return titleCase((s || '').trim()); }
function cleanZip(z)    { return (z || '').trim().slice(0, 5); }

function categoryFor(lic) {
  // MA has two classes of storefront: Adult-Use retailers (rec) and medical-use
  // Treatment Centers (medical). A couple of retailers also hold MTC licenses;
  // those surface as two separate rows here, which is correct — same location,
  // two licenses.
  if (lic.LICENSE_TYPE === 'Marijuana Retailer')              return 'R';
  if (lic.LICENSE_TYPE === 'Medical Marijuana Treatment Center') return 'M';
  if (lic.LICENSE_TYPE === 'Marijuana Microbusiness' && /Retail/i.test(lic.INDUSTRY)) return 'R';
  return null;
}

function toRow(lic) {
  const cat = categoryFor(lic);
  if (!cat) return null;
  if (lic.LICENSE_STATUS_CATEGORY !== 'Active') return null;
  if (lic.COMMENCE_OPS !== 'Yes') return null;
  const name   = applyBrand(cleanName(lic.BUSINESS_NAME));
  // The CCC splits address line 1 from line 2 (Unit, Suite, etc). Rejoin
  // them so "489 Main Street, Unit A" survives intact for downstream matching.
  const a1 = lic.ESTABLISHMENT_ADDRESS_1 || '';
  const a2 = (lic.ESTABLISHMENT_ADDRESS_2 || '').trim();
  const street = cleanStreet(a2 ? `${a1}, ${a2}` : a1);
  const city   = cleanCity(lic.ESTABLISHMENT_CITY);
  const zip    = cleanZip(lic.ESTABLISHMENT_ZIP);
  if (!name || !street || !city) return null;
  return `MA|${cat}|${name}|${street}|${city}|${zip}|masscannabiscontrol.com`;
}

async function main() {
  console.log('Downloading MA CCC licensees …');
  const d = await fetchJson(SRC, RAW);
  console.log(`  ${d.length} total licenses`);

  // One row per license. If a single site holds both a Retailer (R) and
  // an MTC (M) license, we keep both — downstream dedupe collapses them.
  const rows = d.map(toRow).filter(Boolean);
  console.log(`  ${rows.length} active, commenced retailer/MTC rows`);

  // Collapse duplicates by (name + street + city), merging categories.
  // Example: "Insa Inc." at 122 Winsor St Haverhill may hold both R and M.
  const seen = new Map();
  for (const r of rows) {
    const [, cat, name, street, city, zip] = r.split('|');
    const key = [name, street, city].join('|').toLowerCase();
    const prev = seen.get(key);
    if (prev) {
      // Merge categories
      const cats = new Set((prev.cat + cat).split(''));
      prev.cat = [...cats].join('');
    } else {
      seen.set(key, { cat, name, street, city, zip });
    }
  }
  const merged = [...seen.values()].map(r => `MA|${r.cat}|${r.name}|${r.street}|${r.city}|${r.zip}|masscannabiscontrol.com`);
  console.log(`  ${merged.length} unique storefronts after merge`);

  // Write a per-state file. The main generator (scripts/generate-data.js)
  // reads source-data/verified.txt. We merge into that below.
  const outFile = path.join(__dirname, '..', '..', 'source-data', 'imported', 'ma.txt');
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, '# Massachusetts — imported from masscannabiscontrol.com, ' + new Date().toISOString().slice(0, 10) + '\n' + merged.join('\n') + '\n');
  console.log(`  wrote ${outFile}`);

  return merged;
}

if (require.main === module) {
  main().catch(e => { console.error(e); process.exit(1); });
}

module.exports = { main };
