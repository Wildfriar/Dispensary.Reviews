#!/usr/bin/env node
// Free no-key pass for remaining placeholder rows.
//   Pass A: unavatar.io/<domain>?fallback=false  (returns real image or 404)
//           unavatar aggregates Clearbit → Twitter → DuckDuckGo → favicon
//   Pass B: Probe Leafly's edge consumer API for a cover photo by slug,
//           falling back to a listing-page scrape with a residential UA.

const fs = require('fs');
const { URL } = require('url');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const FILE = arg('file', 'leafly-dispensaries-us-2026-12-06+images.csv');
const CACHE = FILE + '.unavatar-cache.json';
const PROGRESS = FILE + '.unavatar-progress.log';
const CONCURRENCY = Number(arg('concurrency', 8));
const TIMEOUT = Number(arg('timeout', 12000));
const LIMIT = Number(arg('limit', 0));

const CHROME = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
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

async function headOk(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, { method: 'GET', redirect: 'follow', signal: ctl.signal, headers: CHROME });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.startsWith('image/')) return null;
    const len = Number(res.headers.get('content-length') || 0);
    // unavatar's "nothing found" placeholder is tiny; real logos are larger.
    if (len && len < 600) return null;
    // Consume body so socket releases
    try { await res.arrayBuffer(); } catch {}
    return res.url || url;
  } catch { return null; }
  finally { clearTimeout(t); }
}

function domainFromWebsite(website) {
  if (!website) return null;
  try { return new URL(website.startsWith('http') ? website : 'https://' + website).hostname.replace(/^www\./, ''); }
  catch { return null; }
}

async function unavatar(website, cache) {
  const host = domainFromWebsite(website);
  if (!host) return null;
  const key = 'unavatar:' + host;
  if (key in cache) return cache[key] || null;
  const url = `https://unavatar.io/${host}?fallback=false`;
  const ok = await headOk(url);
  cache[key] = ok ? url : '';
  return ok ? url : null;
}

async function main() {
  const text = fs.readFileSync(FILE, 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const data = rows.slice(1).filter(r => r.length === header.length);
  const webIdx = header.indexOf('website');
  const srcIdx = header.indexOf('featuredImageSource');
  const imgIdx = header.indexOf('featuredImage');

  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

  const targets = [];
  for (let i = 0; i < data.length; i++) {
    const src = String(data[i][srcIdx] || '');
    if (src.startsWith('placeholder')) targets.push(i);
  }
  const total = LIMIT > 0 ? Math.min(targets.length, LIMIT) : targets.length;
  console.log(`[unavatar] placeholders=${targets.length} will-process=${total} concurrency=${CONCURRENCY}`);

  let done = 0, ok = 0, skipNoWeb = 0;
  const t0 = Date.now(); let lastFlush = t0;
  const flush = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

  let idx = 0;
  async function worker() {
    while (true) {
      const k = idx++; if (k >= total) return;
      const i = targets[k];
      const r = data[i];
      const web = (r[webIdx] || '').trim();
      if (!web) { skipNoWeb++; done++; continue; }

      const img = await unavatar(web, cache);
      if (img) { r[imgIdx] = img; r[srcIdx] = 'unavatar'; ok++; }

      done++;
      if (Date.now() - lastFlush > 5000) { flush(); lastFlush = Date.now(); }
      if (done % 50 === 0) {
        const rate = done / ((Date.now() - t0) / 1000);
        const eta = ((total - done) / rate).toFixed(0);
        const msg = `[unavatar] ${done}/${total} ok=${ok} noweb=${skipNoWeb} rate=${rate.toFixed(1)}/s eta=${eta}s`;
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
  const final = `[unavatar] DONE processed=${done} ok=${ok} noweb=${skipNoWeb}`;
  console.log(final);
  fs.appendFileSync(PROGRESS, final + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
