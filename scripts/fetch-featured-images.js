#!/usr/bin/env node
// Reads the Leafly CSV, produces an augmented CSV with a `featuredImage`
// column populated for EVERY row via a waterfall:
//   1) website → og:image / twitter:image / first <img>
//   2) leaflyUrl → same extractors (Leafly listing pages reliably ship og:image)
//   3) generic cannabis placeholder (Unsplash public URL) so no row is empty
//
// Cache is per-URL in a sidecar JSON so the run is resumable. Progress is
// appended to a .progress.log file so you can tail it while running.
//
// Usage:
//   node scripts/fetch-featured-images.js \
//     --in "leafly-dispensaries-us-2026-12-06 (1).csv" \
//     --out "leafly-dispensaries-us-2026-12-06+images.csv" \
//     [--concurrency 24] [--timeout 12000] [--limit N]

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const IN = arg('in', 'leafly-dispensaries-us-2026-12-06 (1).csv');
const OUT = arg('out', 'leafly-dispensaries-us-2026-12-06+images.csv');
const CACHE = OUT + '.cache.json';
const PROGRESS = OUT + '.progress.log';
const CONCURRENCY = Number(arg('concurrency', 24));
const TIMEOUT = Number(arg('timeout', 12000));
const LIMIT = Number(arg('limit', 0));

const PLACEHOLDER = 'https://images.unsplash.com/photo-1603909223429-69bb7101f420?w=1200&q=80';

// --- tiny CSV parse/stringify (handles quoted fields with commas + "" escapes)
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

async function fetchText(url) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctl.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 (compatible; DispensaryReviewsBot/1.0; +https://dispensary.reviews)',
        'accept': 'text/html,application/xhtml+xml',
        'accept-language': 'en-US,en;q=0.9',
      },
    });
    if (!res.ok) return null;
    const ct = res.headers.get('content-type') || '';
    if (!ct.includes('html')) return null;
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

function extractImage(html, baseUrl) {
  if (!html) return null;
  const head = html.slice(0, Math.min(html.length, 200 * 1024));
  const metaRe = /<meta\b[^>]*>/gi;
  const metas = [];
  let m;
  while ((m = metaRe.exec(head))) metas.push(m[0]);
  const prop = (tag) => {
    const p = /(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i.exec(tag);
    const c = /content\s*=\s*["']([^"']*)["']/i.exec(tag);
    return p && c ? [p[1].toLowerCase(), c[1]] : null;
  };
  const picks = {
    'og:image:secure_url': null, 'og:image:url': null, 'og:image': null,
    'twitter:image': null, 'twitter:image:src': null, 'image': null,
  };
  for (const t of metas) {
    const pc = prop(t); if (!pc) continue;
    if (pc[0] in picks && !picks[pc[0]]) picks[pc[0]] = pc[1];
  }
  let src = picks['og:image:secure_url'] || picks['og:image:url'] || picks['og:image']
         || picks['twitter:image'] || picks['twitter:image:src'] || picks['image'];
  // JSON-LD image fallback
  if (!src) {
    const ld = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
    if (ld) {
      const imgM = /"image"\s*:\s*(?:"([^"]+)"|\[\s*"([^"]+)")/.exec(ld[1]);
      if (imgM) src = imgM[1] || imgM[2];
    }
  }
  // <link rel="image_src">
  if (!src) {
    const lr = /<link\b[^>]*rel=["']image_src["'][^>]*href=["']([^"']+)["']/i.exec(head);
    if (lr) src = lr[1];
  }
  // first reasonable <img>
  if (!src) {
    const imgRe = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    while ((m = imgRe.exec(head))) {
      const s = m[1];
      if (/\.(svg|gif)(\?|$)/i.test(s)) continue;
      if (/sprite|pixel|icon|logo|placeholder/i.test(s)) continue;
      src = s; break;
    }
  }
  if (!src) return null;
  try { return new URL(src, baseUrl).toString(); } catch { return null; }
}

async function resolveFromUrl(url, cache) {
  if (!url) return null;
  if (url in cache) return cache[url] || null;
  const tryUrl = url.startsWith('http') ? url : 'https://' + url.replace(/^\/+/, '');
  let html = await fetchText(tryUrl);
  if (!html && tryUrl.startsWith('http://')) html = await fetchText(tryUrl.replace('http://', 'https://'));
  const img = html ? extractImage(html, tryUrl) : null;
  cache[url] = img || '';
  return img;
}

async function main() {
  const inPath = path.resolve(IN);
  const outPath = path.resolve(OUT);
  const text = fs.readFileSync(inPath, 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const data = rows.slice(1).filter(r => r.length === header.length);
  const webIdx = header.indexOf('website');
  const leaflyIdx = header.indexOf('leaflyUrl');
  if (webIdx < 0) throw new Error('no "website" column');

  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

  // Build task list: one entry per row, keyed by row index.
  const total = LIMIT > 0 ? Math.min(data.length, LIMIT) : data.length;
  const results = new Array(data.length).fill(null);

  let done = 0, okWeb = 0, okLeafly = 0, usedPlaceholder = 0;
  const t0 = Date.now(); let lastFlush = t0;
  const flush = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

  let idx = 0;
  async function worker() {
    while (true) {
      const i = idx++; if (i >= total) return;
      const r = data[i];
      const website = (r[webIdx] || '').trim();
      const leafly  = leaflyIdx >= 0 ? (r[leaflyIdx] || '').trim() : '';

      let img = null, source = '';
      if (website) { img = await resolveFromUrl(website, cache); if (img) { source = 'website'; okWeb++; } }
      if (!img && leafly) { img = await resolveFromUrl(leafly, cache); if (img) { source = 'leafly'; okLeafly++; } }
      if (!img) { img = PLACEHOLDER; source = 'placeholder'; usedPlaceholder++; }
      results[i] = { img, source };

      done++;
      if (Date.now() - lastFlush > 5000) { flush(); lastFlush = Date.now(); }
      if (done % 100 === 0) {
        const rate = done / ((Date.now() - t0) / 1000);
        const eta = ((total - done) / rate).toFixed(0);
        const msg = `[images] ${done}/${total} web=${okWeb} leafly=${okLeafly} placeholder=${usedPlaceholder} rate=${rate.toFixed(1)}/s eta=${eta}s`;
        console.log(msg);
        fs.appendFileSync(PROGRESS, msg + '\n');
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  flush();

  // Write augmented CSV (every row gets an image)
  const outHeader = [...header, 'featuredImage', 'featuredImageSource'];
  const outLines = [outHeader.map(csvField).join(',')];
  for (let i = 0; i < data.length; i++) {
    const r = data[i];
    const info = results[i] || { img: PLACEHOLDER, source: 'placeholder' };
    outLines.push([...r, info.img, info.source].map(csvField).join(','));
  }
  fs.writeFileSync(outPath, outLines.join('\n'));
  const final = `[images] DONE rows=${data.length} web=${okWeb} leafly=${okLeafly} placeholder=${usedPlaceholder} → ${outPath}`;
  console.log(final);
  fs.appendFileSync(PROGRESS, final + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
