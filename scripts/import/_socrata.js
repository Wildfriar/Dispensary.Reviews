// Shared helpers for Socrata-powered state open-data importers.
// Every importer in scripts/import/<state>.js that pulls from a
// Socrata-style /resource/<id>.json endpoint can require this.
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

function fetchSocrata({ host, resource, out, limit = 10000, refetch = false }) {
  fs.mkdirSync(path.dirname(out), { recursive: true });
  if (refetch || !fs.existsSync(out)) {
    const url = `https://${host}/resource/${resource}.json?$limit=${limit}`;
    execFileSync('curl', ['-sS', '-L', '--max-time', '120', '-o', out,
      '-H', 'User-Agent: Mozilla/5.0', url], { stdio: 'inherit' });
  }
  return JSON.parse(fs.readFileSync(out, 'utf8'));
}

const SMALL = new Set(['of','the','and','in','on','at','to','de','for']);
const UPPER = new Set(['US','USA','LLC','INC','LLP','LP','PLC','PO','NE','NW','SE','SW','N','S','E','W','II','III','IV']);

function titleCase(s) {
  if (!s) return '';
  return s.toString().trim().toLowerCase().split(/\s+/).map((w, i, arr) => {
    const up = w.toUpperCase();
    if (UPPER.has(up)) return up;
    if (/^\d+[a-z]$/i.test(w)) return w.toUpperCase();
    if (/^[nsew]\.?$/i.test(w)) return up.replace(/\.$/, '');
    if (i !== 0 && i !== arr.length - 1 && SMALL.has(w)) return w;
    return w.replace(/^\p{L}/u, c => c.toUpperCase());
  }).join(' ').replace(/\s+/g, ' ');
}

function cleanEntity(n) {
  if (!n) return '';
  let out = titleCase(n).replace(/\b(?:[a-z]\.){2,}[a-z]?\.?/gi, m => m.toUpperCase());
  return out
    .replace(/\bLlc\.?/gi, 'LLC')
    .replace(/\bLlp\.?/gi, 'LLP')
    .replace(/\bInc\.?/gi, 'Inc.')
    .replace(/\bCorp\.?/gi, 'Corp.')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanAddress(s) { return titleCase((s || '').replace(/\s+/g, ' ')); }
function cleanZip(z)     { return String(z || '').trim().match(/\d{5}/)?.[0] || ''; }

// Format a phone like "2032867503" or "(203) 286-7503" consistently as
// "(203) 286-7503". Returns '' on anything that isn't 10 digits.
function cleanPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (d.length === 11 && d[0] === '1') return `(${d.slice(1,4)}) ${d.slice(4,7)}-${d.slice(7)}`;
  if (d.length === 10) return `(${d.slice(0,3)}) ${d.slice(3,6)}-${d.slice(6)}`;
  return '';
}

function cleanWebsite(w) {
  if (!w) return '';
  return String(w).trim().replace(/^https?:\/\//i, '').replace(/\/$/, '');
}

// Load a per-state brand map at source-data/brands/<state>.json
function loadBrandMap(state) {
  const file = path.join(__dirname, '..', '..', 'source-data', 'brands', `${state}.json`);
  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'));
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (k.startsWith('_')) continue;
      out[k.toLowerCase()] = v;
    }
    return out;
  } catch { return {}; }
}

// Merge rows by (name + street + city), concatenating the category letters
// so a storefront holding both R and M licenses collapses to a single "RM" row.
function dedupe(rows) {
  const seen = new Map();
  for (const r of rows) {
    const key = (r.name + '|' + r.street + '|' + r.city).toLowerCase();
    const prev = seen.get(key);
    if (prev) {
      const cats = new Set((prev.cat + r.cat).split(''));
      prev.cat = [...cats].join('');
      // Prefer first non-empty for phone / website / zip
      if (!prev.ph && r.ph) prev.ph = r.ph;
      if (!prev.web && r.web) prev.web = r.web;
      if (!prev.zip && r.zip) prev.zip = r.zip;
    } else {
      seen.set(key, { ...r });
    }
  }
  return [...seen.values()];
}

// Write verified.txt lines + sidecar extras JSON (ph/web).
function writeImported({ stateAbbr, rows, source, outDir, extrasKey }) {
  fs.mkdirSync(outDir, { recursive: true });
  const file = path.join(outDir, `${stateAbbr.toLowerCase()}.txt`);
  const lines = rows.map(r => `${stateAbbr}|${r.cat}|${r.name}|${r.street}|${r.city}|${r.zip}|${source}`);
  fs.writeFileSync(file, `# ${stateAbbr} — imported from ${source}, ${new Date().toISOString().slice(0, 10)}\n` + lines.join('\n') + '\n');
  const extrasFile = path.join(outDir, `${stateAbbr.toLowerCase()}-extras.json`);
  const extras = {};
  for (const r of rows) {
    const key = `${stateAbbr}|${r.name}|${r.street}|${r.city}`.toLowerCase();
    const e = {};
    if (r.ph)  e.ph = r.ph;
    if (r.web) e.web = r.web;
    if (Object.keys(e).length) extras[key] = e;
  }
  fs.writeFileSync(extrasFile, JSON.stringify(extras, null, 2));
  return { file, extrasFile, count: rows.length };
}

module.exports = {
  fetchSocrata, titleCase, cleanEntity, cleanAddress, cleanZip, cleanPhone,
  cleanWebsite, loadBrandMap, dedupe, writeImported,
};
