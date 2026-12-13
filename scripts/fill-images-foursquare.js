#!/usr/bin/env node
// Fills remaining placeholder rows with real Foursquare Places photos.
//   For each row still on a placeholder:
//     1) Places Search: query=name, ll=lat,lon, radius=500m
//     2) Take first result's fsq_place_id
//     3) Places Photos: fetch photos, build URL = prefix + "original" + suffix
//     4) Overwrite featuredImage + featuredImageSource = 'foursquare'
//
// SERVICE_KEY is read from env FSQ_KEY — NEVER hard-coded in the file.

const fs = require('fs');
const path = require('path');

const KEY = process.env.FSQ_KEY;
if (!KEY) { console.error('FSQ_KEY env var required'); process.exit(1); }

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const FILE = arg('file', 'leafly-dispensaries-us-2026-12-06+images.csv');
const CACHE = FILE + '.fsq-cache.json';
const PROGRESS = FILE + '.fsq-progress.log';
const CONCURRENCY = Number(arg('concurrency', 6));
const TIMEOUT = Number(arg('timeout', 15000));
const LIMIT = Number(arg('limit', 0));

const API_BASE = 'https://places-api.foursquare.com';
const API_VERSION = '2025-06-17';

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', inQ = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') { inQ = false; }
      else field += c;
    } else {
      if (c === '"') inQ = true;
      else if (c === ',') { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c === '\r') { /* skip */ }
      else field += c;
    }
  }
  if (field.length || row.length) { row.push(field); rows.push(row); }
  return rows;
}
function csvField(v) {
  if (v == null) return '';
  const s = String(v);
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

async function apiGet(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      signal: ctl.signal,
      headers: {
        'Authorization': `Bearer ${KEY}`,
        'accept': 'application/json',
        'X-Places-Api-Version': API_VERSION,
      },
    });
    if (!res.ok) {
      if (res.status === 429) { await new Promise(r => setTimeout(r, 1500)); }
      return { ok: false, status: res.status };
    }
    return { ok: true, json: await res.json() };
  } catch (e) { return { ok: false, err: String(e) }; }
  finally { clearTimeout(t); }
}

async function findPhoto(name, lat, lon, cache) {
  const key = `${name}|${lat}|${lon}`;
  if (key in cache) return cache[key] || null;
  if (!name || !lat || !lon) { cache[key] = ''; return null; }

  const q = encodeURIComponent(name);
  const ll = `${lat},${lon}`;
  const searchUrl = `${API_BASE}/places/search?query=${q}&ll=${ll}&radius=500&limit=1`;
  const s = await apiGet(searchUrl);
  if (!s.ok || !s.json?.results?.length) { cache[key] = ''; return null; }
  const place = s.json.results[0];
  const fsqId = place.fsq_place_id || place.fsq_id;
  if (!fsqId) { cache[key] = ''; return null; }

  const photosUrl = `${API_BASE}/places/${encodeURIComponent(fsqId)}/photos?limit=1`;
  const p = await apiGet(photosUrl);
  if (!p.ok || !Array.isArray(p.json) || !p.json.length) { cache[key] = ''; return null; }
  const photo = p.json[0];
  const url = photo.prefix && photo.suffix ? `${photo.prefix}original${photo.suffix}` : null;
  cache[key] = url || '';
  return url;
}

async function main() {
  const text = fs.readFileSync(FILE, 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const data = rows.slice(1).filter(r => r.length === header.length);
  const nameIdx = header.indexOf('name');
  const latIdx = header.indexOf('lat');
  const lonIdx = header.indexOf('lon');
  const srcIdx = header.indexOf('featuredImageSource');
  const imgIdx = header.indexOf('featuredImage');
  if (imgIdx < 0 || srcIdx < 0) throw new Error('missing featuredImage columns');

  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

  const targets = [];
  for (let i = 0; i < data.length; i++) {
    const src = String(data[i][srcIdx] || '');
    if (src.startsWith('placeholder') || src === 'google-favicon') targets.push(i);
  }
  const total = LIMIT > 0 ? Math.min(targets.length, LIMIT) : targets.length;
  console.log(`[fsq] targets=${targets.length} will-process=${total} concurrency=${CONCURRENCY}`);

  let done = 0, ok = 0, miss = 0;
  const t0 = Date.now(); let lastFlush = t0;
  const flush = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

  let idx = 0;
  async function worker() {
    while (true) {
      const k = idx++; if (k >= total) return;
      const i = targets[k];
      const r = data[i];
      const name = r[nameIdx] || '';
      const lat = r[latIdx] || '';
      const lon = r[lonIdx] || '';

      const img = await findPhoto(name, lat, lon, cache);
      if (img) { r[imgIdx] = img; r[srcIdx] = 'foursquare'; ok++; } else { miss++; }

      done++;
      if (Date.now() - lastFlush > 5000) { flush(); lastFlush = Date.now(); }
      if (done % 50 === 0) {
        const rate = done / ((Date.now() - t0) / 1000);
        const eta = ((total - done) / rate).toFixed(0);
        const msg = `[fsq] ${done}/${total} ok=${ok} miss=${miss} rate=${rate.toFixed(1)}/s eta=${eta}s`;
        console.log(msg);
        fs.appendFileSync(PROGRESS, msg + '\n');
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  flush();

  const outLines = [header.map(csvField).join(',')];
  for (const r of data) outLines.push(r.map(csvField).join(','));
  fs.writeFileSync(FILE, outLines.join('\n'));
  const final = `[fsq] DONE processed=${done} ok=${ok} miss=${miss}`;
  console.log(final);
  fs.appendFileSync(PROGRESS, final + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
