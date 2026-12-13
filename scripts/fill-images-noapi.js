#!/usr/bin/env node
// No-API-key waterfall for rows still on a generic placeholder.
// For each such row, tries in order:
//   1) Weedmaps dispensary page by slug  → og:image (real storefront)
//   2) Weedmaps search by name+city      → first result → og:image
//   3) Dutchie dispensary page by slug   → og:image
//   4) Clearbit Logo API for the website → real brand logo (free, no key)
//   5) Google s2 favicons at 256px       → always-works final fallback
//
// Writes back to the same CSV. Cache sidecar for resumability.

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const FILE = arg('file', 'leafly-dispensaries-us-2026-12-06+images.csv');
const CACHE = FILE + '.noapi-cache.json';
const PROGRESS = FILE + '.noapi-progress.log';
const CONCURRENCY = Number(arg('concurrency', 10));
const TIMEOUT = Number(arg('timeout', 15000));
const LIMIT = Number(arg('limit', 0));

const CHROME = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
  'accept-encoding': 'gzip, deflate, br',
  'upgrade-insecure-requests': '1',
};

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

async function fetchText(url, extraHeaders) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctl.signal,
      headers: { ...CHROME, ...(extraHeaders || {}) },
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('html') && !ct.includes('text')) return null;
    const reader = res.body.getReader();
    const chunks = []; let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); total += value.length;
      if (total > 512 * 1024) { try { reader.cancel(); } catch {} break; }
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch { return null; }
  finally { clearTimeout(t); }
}

async function headOk(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: ctl.signal, headers: CHROME });
    if (!res.ok) return false;
    const ct = res.headers.get('content-type') || '';
    return ct.startsWith('image/');
  } catch { return false; }
  finally { clearTimeout(t); }
}

function extractOg(html, baseUrl) {
  if (!html) return null;
  const head = html.slice(0, 200 * 1024);
  const m = /<meta\b[^>]*(?:property|name)\s*=\s*["'](og:image(?::secure_url|:url)?|twitter:image(?::src)?)["'][^>]*content\s*=\s*["']([^"']+)["']/i.exec(head)
         || /<meta\b[^>]*content\s*=\s*["']([^"']+)["'][^>]*(?:property|name)\s*=\s*["'](og:image(?::secure_url|:url)?|twitter:image(?::src)?)["']/i.exec(head);
  const src = m ? (m[2] && m[2].startsWith('http') ? m[2] : m[1]) : null;
  if (!src) return null;
  try { return new URL(src, baseUrl).toString(); } catch { return null; }
}

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

async function weedmapsBySlug(slug, cache) {
  if (!slug) return null;
  const key = 'wm-slug:' + slug;
  if (key in cache) return cache[key] || null;
  const url = `https://weedmaps.com/dispensaries/${encodeURIComponent(slug)}`;
  const html = await fetchText(url, { 'referer': 'https://weedmaps.com/' });
  const img = html ? extractOg(html, url) : null;
  cache[key] = img || '';
  return img;
}

async function weedmapsSearch(name, city, cache) {
  if (!name) return null;
  const key = 'wm-search:' + slugify(name) + '|' + slugify(city);
  if (key in cache) return cache[key] || null;
  const q = encodeURIComponent(`${name} ${city || ''}`.trim());
  const searchUrl = `https://weedmaps.com/search?q=${q}`;
  const html = await fetchText(searchUrl, { 'referer': 'https://weedmaps.com/' });
  if (!html) { cache[key] = ''; return null; }
  const m = /href="(\/dispensaries\/[a-z0-9-]+)"/i.exec(html);
  if (!m) { cache[key] = ''; return null; }
  const full = 'https://weedmaps.com' + m[1];
  const html2 = await fetchText(full, { 'referer': searchUrl });
  const img = html2 ? extractOg(html2, full) : null;
  cache[key] = img || '';
  return img;
}

async function dutchieBySlug(slug, cache) {
  if (!slug) return null;
  const key = 'dutchie:' + slug;
  if (key in cache) return cache[key] || null;
  const url = `https://dutchie.com/dispensary/${encodeURIComponent(slug)}`;
  const html = await fetchText(url, { 'referer': 'https://dutchie.com/' });
  const img = html ? extractOg(html, url) : null;
  cache[key] = img || '';
  return img;
}

async function clearbitLogo(website, cache) {
  if (!website) return null;
  let host; try { host = new URL(website.startsWith('http') ? website : 'https://' + website).hostname.replace(/^www\./, ''); } catch { return null; }
  const key = 'clearbit:' + host;
  if (key in cache) return cache[key] || null;
  const url = `https://logo.clearbit.com/${host}`;
  const ok = await headOk(url);
  cache[key] = ok ? url : '';
  return ok ? url : null;
}

function googleFavicon(website) {
  if (!website) return null;
  let host; try { host = new URL(website.startsWith('http') ? website : 'https://' + website).hostname; } catch { return null; }
  return `https://www.google.com/s2/favicons?domain=${host}&sz=256`;
}

async function main() {
  const text = fs.readFileSync(FILE, 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const data = rows.slice(1).filter(r => r.length === header.length);
  const slugIdx = header.indexOf('slug');
  const nameIdx = header.indexOf('name');
  const cityIdx = header.indexOf('city');
  const webIdx = header.indexOf('website');
  const imgIdx = header.indexOf('featuredImage');
  const srcIdx = header.indexOf('featuredImageSource');
  if (imgIdx < 0 || srcIdx < 0) throw new Error('missing featuredImage columns');

  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

  const targets = [];
  for (let i = 0; i < data.length; i++) {
    if (String(data[i][srcIdx]).startsWith('placeholder')) targets.push(i);
  }
  const total = LIMIT > 0 ? Math.min(targets.length, LIMIT) : targets.length;
  console.log(`[noapi] still-placeholder=${targets.length} will-process=${total} concurrency=${CONCURRENCY}`);

  let done = 0, wmSlug = 0, wmSearch = 0, dutchie = 0, cb = 0, favicon = 0;
  const t0 = Date.now(); let lastFlush = t0;
  const flush = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

  let idx = 0;
  async function worker() {
    while (true) {
      const k = idx++; if (k >= total) return;
      const i = targets[k];
      const r = data[i];
      const slug = slugIdx >= 0 ? (r[slugIdx] || '').trim() : '';
      const name = nameIdx >= 0 ? (r[nameIdx] || '').trim() : '';
      const city = cityIdx >= 0 ? (r[cityIdx] || '').trim() : '';
      const web = webIdx >= 0 ? (r[webIdx] || '').trim() : '';

      let img = null, source = '';
      img = await weedmapsBySlug(slug, cache);                 if (img) { source = 'weedmaps-slug'; wmSlug++; }
      if (!img) { img = await weedmapsSearch(name, city, cache); if (img) { source = 'weedmaps-search'; wmSearch++; } }
      if (!img) { img = await dutchieBySlug(slug, cache);       if (img) { source = 'dutchie-slug'; dutchie++; } }
      if (!img && web) { img = await clearbitLogo(web, cache);  if (img) { source = 'clearbit-logo'; cb++; } }
      if (!img && web) { img = googleFavicon(web);              if (img) { source = 'google-favicon'; favicon++; } }

      if (img) { r[imgIdx] = img; r[srcIdx] = source; }

      done++;
      if (Date.now() - lastFlush > 5000) { flush(); lastFlush = Date.now(); }
      if (done % 50 === 0) {
        const rate = done / ((Date.now() - t0) / 1000);
        const eta = ((total - done) / rate).toFixed(0);
        const msg = `[noapi] ${done}/${total} wm-slug=${wmSlug} wm-search=${wmSearch} dutchie=${dutchie} clearbit=${cb} favicon=${favicon} rate=${rate.toFixed(1)}/s eta=${eta}s`;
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
  const final = `[noapi] DONE processed=${done} wm-slug=${wmSlug} wm-search=${wmSearch} dutchie=${dutchie} clearbit=${cb} favicon=${favicon}`;
  console.log(final);
  fs.appendFileSync(PROGRESS, final + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
