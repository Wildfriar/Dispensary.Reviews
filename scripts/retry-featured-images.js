#!/usr/bin/env node
// Second-pass image resolver. Reads the augmented CSV, finds every row whose
// featuredImageSource = 'placeholder', and tries HARD to find a real image:
//
//   Pass A) Retry website with a full Chrome UA + referer + longer timeout
//   Pass B) Retry leaflyUrl with a full Chrome UA + referer + longer timeout
//   Pass C) Leafly API JSON (edge.leafly.com) by slug → photo url
//   Pass D) Varied Unsplash placeholder keyed on state (final guarantee)
//
// Writes back to the same CSV in place, keeping cache sidecars so reruns skip
// already-resolved URLs.

const fs = require('fs');
const path = require('path');
const { URL } = require('url');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const FILE = arg('file', 'leafly-dispensaries-us-2026-12-06+images.csv');
const CACHE = FILE + '.retry-cache.json';
const PROGRESS = FILE + '.retry-progress.log';
const CONCURRENCY = Number(arg('concurrency', 8)); // gentler to avoid 429/403
const TIMEOUT = Number(arg('timeout', 20000));
const LIMIT = Number(arg('limit', 0));

// Varied placeholders keyed by state (so sheet isn't all one image).
const STATE_PLACEHOLDERS = {
  default: 'https://images.unsplash.com/photo-1603909223429-69bb7101f420?w=1200&q=80',
  california: 'https://images.unsplash.com/photo-1536819114556-1e10f967fb61?w=1200&q=80',
  colorado: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=1200&q=80',
  oregon: 'https://images.unsplash.com/photo-1504277018389-3d6e47f50f17?w=1200&q=80',
  washington: 'https://images.unsplash.com/photo-1587740908075-9e245311f49b?w=1200&q=80',
  nevada: 'https://images.unsplash.com/photo-1560999448-1168d8b0e7f1?w=1200&q=80',
  arizona: 'https://images.unsplash.com/photo-1603386329225-868f9b1ee6c9?w=1200&q=80',
  michigan: 'https://images.unsplash.com/photo-1586864387789-628af9feed72?w=1200&q=80',
  illinois: 'https://images.unsplash.com/photo-1560999448-1168d8b0e7f1?w=1200&q=80',
  massachusetts: 'https://images.unsplash.com/photo-1603386329225-868f9b1ee6c9?w=1200&q=80',
  'new-york': 'https://images.unsplash.com/photo-1603386329225-868f9b1ee6c9?w=1200&q=80',
  'new-jersey': 'https://images.unsplash.com/photo-1603386329225-868f9b1ee6c9?w=1200&q=80',
  maryland: 'https://images.unsplash.com/photo-1536819114556-1e10f967fb61?w=1200&q=80',
  maine: 'https://images.unsplash.com/photo-1504277018389-3d6e47f50f17?w=1200&q=80',
  ohio: 'https://images.unsplash.com/photo-1586864387789-628af9feed72?w=1200&q=80',
  missouri: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=1200&q=80',
  'new-mexico': 'https://images.unsplash.com/photo-1603386329225-868f9b1ee6c9?w=1200&q=80',
};

const CHROME = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
  'accept-encoding': 'gzip, deflate, br',
  'upgrade-insecure-requests': '1',
  'sec-fetch-dest': 'document',
  'sec-fetch-mode': 'navigate',
  'sec-fetch-site': 'none',
  'sec-fetch-user': '?1',
  'cache-control': 'max-age=0',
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
      if (total > 768 * 1024) { try { reader.cancel(); } catch {} break; }
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch { return null; }
  finally { clearTimeout(t); }
}

async function fetchJson(url, extraHeaders) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), TIMEOUT);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: ctl.signal,
      headers: { ...CHROME, 'accept': 'application/json', ...(extraHeaders || {}) },
    });
    if (!res.ok) return null;
    return await res.json();
  } catch { return null; }
  finally { clearTimeout(t); }
}

function extractImage(html, baseUrl) {
  if (!html) return null;
  const head = html.slice(0, Math.min(html.length, 300 * 1024));
  const metaRe = /<meta\b[^>]*>/gi;
  const metas = []; let m;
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
  if (!src) {
    const ldRe = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
    let ldM;
    while ((ldM = ldRe.exec(html))) {
      const imgM = /"image"\s*:\s*(?:"([^"]+)"|\[\s*"([^"]+)")/.exec(ldM[1]);
      if (imgM) { src = imgM[1] || imgM[2]; break; }
    }
  }
  if (!src) {
    const lr = /<link\b[^>]*rel=["']image_src["'][^>]*href=["']([^"']+)["']/i.exec(head);
    if (lr) src = lr[1];
  }
  if (!src) {
    const imgRe = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/gi;
    while ((m = imgRe.exec(head))) {
      const s = m[1];
      if (/\.(svg|gif)(\?|$)/i.test(s)) continue;
      if (/sprite|pixel|icon|logo|placeholder|avatar/i.test(s)) continue;
      src = s; break;
    }
  }
  if (!src) return null;
  try { return new URL(src, baseUrl).toString(); } catch { return null; }
}

async function resolveWebsite(url, cache) {
  if (!url) return null;
  const key = 'W:' + url;
  if (key in cache) return cache[key] || null;
  const tryUrl = url.startsWith('http') ? url : 'https://' + url.replace(/^\/+/, '');
  let host = ''; try { host = new URL(tryUrl).hostname; } catch {}
  const html = await fetchText(tryUrl, { 'referer': 'https://www.google.com/', 'host': host || undefined });
  const img = html ? extractImage(html, tryUrl) : null;
  cache[key] = img || '';
  return img;
}

async function resolveLeafly(leaflyUrl, cache) {
  if (!leaflyUrl) return null;
  const key = 'L:' + leaflyUrl;
  if (key in cache) return cache[key] || null;
  const html = await fetchText(leaflyUrl, { 'referer': 'https://www.leafly.com/' });
  const img = html ? extractImage(html, leaflyUrl) : null;
  cache[key] = img || '';
  return img;
}

async function resolveLeaflyApi(slug, cache) {
  if (!slug) return null;
  const key = 'A:' + slug;
  if (key in cache) return cache[key] || null;
  const u = `https://consumer-api.leafly.com/api/dispensaries/v1/${encodeURIComponent(slug)}`;
  const j = await fetchJson(u, { 'referer': 'https://www.leafly.com/', 'origin': 'https://www.leafly.com' });
  let img = null;
  if (j) {
    img = j.photo || j.heroPhoto || j.photos?.[0]?.url || j.photos?.[0] || null;
    if (!img && j.dispensary) img = j.dispensary.photo || j.dispensary.photos?.[0]?.url || null;
  }
  cache[key] = img || '';
  return img;
}

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

async function main() {
  const text = fs.readFileSync(FILE, 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const data = rows.slice(1).filter(r => r.length === header.length);
  const slugIdx = header.indexOf('slug');
  const stateIdx = header.indexOf('state');
  const webIdx = header.indexOf('website');
  const leaflyIdx = header.indexOf('leaflyUrl');
  const imgIdx = header.indexOf('featuredImage');
  const srcIdx = header.indexOf('featuredImageSource');
  if (imgIdx < 0 || srcIdx < 0) throw new Error('missing featuredImage columns');

  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

  const targets = [];
  for (let i = 0; i < data.length; i++) {
    if (data[i][srcIdx] === 'placeholder') targets.push(i);
  }
  const total = LIMIT > 0 ? Math.min(targets.length, LIMIT) : targets.length;
  console.log(`[retry] placeholders=${targets.length} will-process=${total} concurrency=${CONCURRENCY}`);

  let done = 0, okA = 0, okB = 0, okC = 0, stillPlaceholder = 0;
  const t0 = Date.now(); let lastFlush = t0;
  const flush = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

  let idx = 0;
  async function worker() {
    while (true) {
      const k = idx++; if (k >= total) return;
      const i = targets[k];
      const r = data[i];
      const website = (r[webIdx] || '').trim();
      const leafly = leaflyIdx >= 0 ? (r[leaflyIdx] || '').trim() : '';
      const slug = slugIdx >= 0 ? (r[slugIdx] || '').trim() : '';
      const state = stateIdx >= 0 ? slugify(r[stateIdx]) : '';

      let img = null, source = '';
      if (website) { img = await resolveWebsite(website, cache); if (img) { source = 'website-retry'; okA++; } }
      if (!img && leafly) { img = await resolveLeafly(leafly, cache); if (img) { source = 'leafly-retry'; okB++; } }
      if (!img && slug)   { img = await resolveLeaflyApi(slug, cache); if (img) { source = 'leafly-api'; okC++; } }
      if (!img) {
        img = STATE_PLACEHOLDERS[state] || STATE_PLACEHOLDERS.default;
        source = 'placeholder-' + (state || 'default');
        stillPlaceholder++;
      }
      r[imgIdx] = img;
      r[srcIdx] = source;

      done++;
      if (Date.now() - lastFlush > 5000) { flush(); lastFlush = Date.now(); }
      if (done % 50 === 0) {
        const rate = done / ((Date.now() - t0) / 1000);
        const eta = ((total - done) / rate).toFixed(0);
        const msg = `[retry] ${done}/${total} web=${okA} leafly=${okB} api=${okC} still=${stillPlaceholder} rate=${rate.toFixed(1)}/s eta=${eta}s`;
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
  const final = `[retry] DONE processed=${done} web=${okA} leafly=${okB} api=${okC} placeholder=${stillPlaceholder}`;
  console.log(final);
  fs.appendFileSync(PROGRESS, final + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
