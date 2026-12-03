// Washington State Liquor and Cannabis Board (LCB) — licensed dispensary importer.
// Source: Socrata dataset brpd-b6zd on data.wa.gov
//         ("Washington State Liquor and Cannabis Board (LCB) Cannabis Renewal").
//
// This dataset mixes cannabis producers, processors, and retailers. We keep
// ONLY retailers — privdesc01 or privdesc02 containing "Cannabis Retailer".
//
// Run:  node scripts/import/wa.js

const fs = require('fs');
const path = require('path');
const { titleCase, cleanAddress, cleanZip, cleanPhone, dedupe, writeImported } = require('./_socrata');

const RAW = path.join(__dirname, '..', '..', 'source-data', 'raw', 'wa', 'brpd-b6zd.json');
const OUT = path.join(__dirname, '..', '..', 'source-data', 'imported');

function isRetailer(r) {
  const p = ((r.privdesc01 || '') + '|' + (r.privdesc02 || '')).toLowerCase();
  // Includes "Cannabis Retailer" and "Social Equity Cannabis Retailer".
  // Excludes producers, processors, labs.
  return /cannabis retailer/.test(p);
}
function hasMedical(r) {
  const p = ((r.privdesc01 || '') + '|' + (r.privdesc02 || '')).toLowerCase();
  return /medical cannabis endorsement/.test(p);
}

function toRow(r) {
  if (!isRetailer(r)) return null;
  const name = titleCase(r.tradename || '');
  const street = cleanAddress(r.streetaddress || '');
  const city = titleCase(r.city || '');
  const zip = cleanZip(r.zipcode);
  if (!name || !street || !city) return null;
  return {
    cat: hasMedical(r) ? 'RM' : 'R',  // Medical Cannabis Endorsement adds M
    name, street, city, zip,
    ph: cleanPhone(r.dayphone || ''),
    web: '',
  };
}

async function main() {
  console.log('Loading WA LCB cannabis licenses …');
  const d = JSON.parse(fs.readFileSync(RAW, 'utf8'));
  console.log(`  ${d.length} total LCB renewal rows (producers + processors + retailers)`);
  const rows = d.map(toRow).filter(Boolean);
  console.log(`  ${rows.length} cannabis retailer rows`);
  const merged = dedupe(rows);
  console.log(`  ${merged.length} unique storefronts after merge`);
  const r = writeImported({ stateAbbr: 'WA', rows: merged, source: 'data.wa.gov', outDir: OUT });
  console.log(`  wrote ${r.file}`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { main };
