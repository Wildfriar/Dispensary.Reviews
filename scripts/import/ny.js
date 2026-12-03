// New York Office of Cannabis Management — licensed dispensary importer.
// Source: Socrata dataset jskf-tt3q on data.ny.gov ("Current OCM Licenses").
// Filter: active adult-use and medical retail dispensaries.
//
// NY data already includes a DBA field — no brand mapping needed.
// Run:  node scripts/import/ny.js

const fs = require('fs');
const path = require('path');
const { fetchSocrata, titleCase, cleanEntity, cleanAddress, cleanZip, cleanPhone, cleanWebsite, dedupe, writeImported } = require('./_socrata');

const SRC_HOST = 'data.ny.gov';
const SRC_RESOURCE = 'jskf-tt3q';
const RAW = path.join(__dirname, '..', '..', 'source-data', 'raw', 'ny', 'jskf-tt3q.json');
const OUT = path.join(__dirname, '..', '..', 'source-data', 'imported');

function categoryFor(lic) {
  const t = (lic.license_type || '').toLowerCase();
  const cats = new Set();
  // Adult-use retail: regular dispensary + conditional dispensary.
  if (/retail dispensary/.test(t)) cats.add('R');
  // NY Registered Organizations are medical retail; some ROs also have an
  // adult-use dispensary license (separate row, handled above).
  if (/^registered organization$/.test(t) || /registered organization dispensary/.test(t)) cats.add('M');
  // Skip cultivator / processor / distributor / microbusiness (mixed vertical).
  if (!cats.size) return null;
  return [...cats].join('');
}

function toRow(lic) {
  if (lic.license_status !== 'Active' && lic.license_status_code !== 'LICACT') return null;
  if (lic.operational_status && lic.operational_status !== 'Active') return null;
  const cat = categoryFor(lic);
  if (!cat) return null;
  // Prefer DBA; fall back to entity_name.
  const name = titleCase(lic.dba || lic.entity_name || '').trim() || cleanEntity(lic.entity_name || '');
  const street = cleanAddress(lic.address_line_1 || '');
  const city = titleCase(lic.city || '');
  const zip = cleanZip(lic.zip_code);
  if (!name || !street || !city) return null;
  return { cat, name, street, city, zip, ph: '', web: '' };
}

async function main() {
  console.log('Downloading NY OCM licenses …');
  const d = fetchSocrata({ host: SRC_HOST, resource: SRC_RESOURCE, out: RAW, limit: 10000 });
  console.log(`  ${d.length} total license rows`);
  const rows = d.map(toRow).filter(Boolean);
  console.log(`  ${rows.length} active, operational retail rows`);
  const merged = dedupe(rows);
  console.log(`  ${merged.length} unique storefronts after merge`);
  const r = writeImported({ stateAbbr: 'NY', rows: merged, source: 'data.ny.gov', outDir: OUT });
  console.log(`  wrote ${r.file} and ${r.extrasFile}`);
}

if (require.main === module) main().catch(e => { console.error(e); process.exit(1); });
module.exports = { main };
