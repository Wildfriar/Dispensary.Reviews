// Oregon Liquor and Cannabis Commission (OLCC) — licensed dispensary importer.
// Source: Socrata dataset q32u-cmam on data.oregon.gov
//         ("OLCC Cannabis Business Licenses & Endorsements").
//
// OR mixes cultivators, processors, wholesalers, labs and retailers in one file.
// We keep ONLY active retailers (storefronts) — license_type = RETAILER.
//
// Run:  node scripts/import/or.js

const fs = require('fs');
const path = require('path');
const { fetchSocrata, titleCase, cleanEntity, cleanAddress, cleanZip, dedupe, writeImported } = require('./_socrata');

const RAW = path.join(__dirname, '..', '..', 'source-data', 'raw', 'or', 'q32u-cmam.json');
const OUT = path.join(__dirname, '..', '..', 'source-data', 'imported');

// "7200 SE JOHNSON CREEK BLVD PORTLAND OR  97206-9332" -> parts
function parseAddress(addr) {
  if (!addr) return null;
  // Strip trailing ZIP+4 extension, keep 5-digit ZIP.
  const m = addr.trim().match(/^(.+?)\s+([A-Za-z][A-Za-z .]+?)\s+OR\s+(\d{5})(?:-\d{4})?\s*$/i);
  if (!m) return null;
  return { street: m[1], city: m[2], zip: m[3] };
}

function toRow(r) {
  // Retailer-only. OR writes these as "RECREATIONAL RETAILER" and sometimes
  // other variants. Skip producers, processors, wholesalers, labs, hemp, etc.
  const t = (r.license_type || '').toUpperCase();
  if (!/RETAILER\b/.test(t)) return null;
  if (/WHOLESALER|PRODUCER|PROCESSOR|LABORATORY|LAB|HEMP|RESEARCH|PROMOTIONAL/.test(t)) return null;
  if ((r.license_status || '').toUpperCase() !== 'ACTIVE') return null;
  if (r.license_expired === 'Yes') return null;
  const addr = parseAddress(r.physical_address);
  if (!addr) return null;
  const name = titleCase(r.business_name || r.business_licenses || '');
  if (!name) return null;
  return {
    cat: 'R',                       // OR retail is adult-use (medical sales occur through adult-use retail)
    name,
    street: cleanAddress(addr.street),
    city: titleCase(addr.city),
    zip: addr.zip,
    ph: '',
    web: '',
  };
}

async function main() {
  console.log('Loading OR OLCC cannabis licenses …');
  const d = JSON.parse(fs.readFileSync(RAW, 'utf8'));
  console.log(`  ${d.length} total OLCC license rows (all types)`);
  // Count by license_type for visibility
  const by = {};
  for (const r of d) by[r.license_type] = (by[r.license_type] || 0) + 1;
  console.log('  License type breakdown:', by);
  const rows = d.map(toRow).filter(Boolean);
  console.log(`  ${rows.length} active retailer rows`);
  const merged = dedupe(rows);
  console.log(`  ${merged.length} unique storefronts after merge`);
  const r = writeImported({ stateAbbr: 'OR', rows: merged, source: 'data.oregon.gov', outDir: OUT });
  console.log(`  wrote ${r.file}`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { main };
