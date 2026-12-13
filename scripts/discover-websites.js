#!/usr/bin/env node
// For rows still on a placeholder AND with no website, searches DuckDuckGo for
// the dispensary's own site, filters out directories/social, then pulls
// og:image from the discovered site. Writes back both `website` and
// `featuredImage` columns.

const fs = require('fs');
const { URL } = require('url');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  return i >= 0 ? process.argv[i + 1] : def;
}

const FILE = arg('file', 'leafly-dispensaries-us-2026-12-06+images.csv');
const CACHE = FILE + '.discover-cache.json';
const PROGRESS = FILE + '.discover-progress.log';
const CONCURRENCY = Number(arg('concurrency', 3));
const TIMEOUT = Number(arg('timeout', 15000));
const LIMIT = Number(arg('limit', 0));

const CHROME = {
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
  'accept-language': 'en-US,en;q=0.9',
};

// Domains that are directories/social/maps — NOT the dispensary's own site.
const SKIP_DOMAINS = new Set([
  'leafly.com','www.leafly.com',
  'weedmaps.com','www.weedmaps.com',
  'yelp.com','www.yelp.com','m.yelp.com',
  'facebook.com','www.facebook.com','m.facebook.com','business.facebook.com',
  'instagram.com','www.instagram.com',
  'twitter.com','x.com','www.twitter.com','www.x.com',
  'tiktok.com','www.tiktok.com',
  'linkedin.com','www.linkedin.com',
  'google.com','www.google.com','maps.google.com','goo.gl',
  'bing.com','www.bing.com',
  'duckduckgo.com','www.duckduckgo.com','html.duckduckgo.com',
  'youtube.com','www.youtube.com','m.youtube.com',
  'pinterest.com','www.pinterest.com',
  'nextdoor.com','www.nextdoor.com',
  'bbb.org','www.bbb.org',
  'mapquest.com','www.mapquest.com',
  'yellowpages.com','www.yellowpages.com',
  'indeed.com','www.indeed.com','glassdoor.com','www.glassdoor.com',
  'cannabis.ca.gov','marijuana.ca.gov',
  'reddit.com','www.reddit.com','old.reddit.com',
  'wikipedia.org','en.wikipedia.org',
  'allbud.com','www.allbud.com',
  'mjbizdaily.com','www.mjbizdaily.com',
  'cannabisnow.com','www.cannabisnow.com',
]);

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
      redirect: 'follow', signal: ctl.signal,
      headers: { ...CHROME, ...(extraHeaders || {}) },
    });
    if (!res.ok) return null;
    const reader = res.body.getReader();
    const chunks = []; let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value); total += value.length;
      if (total > 512 * 1024) { try { reader.cancel(); } catch {} break; }
    }
    return { text: Buffer.concat(chunks).toString('utf8'), finalUrl: res.url };
  } catch { return null; }
  finally { clearTimeout(t); }
}

function extractOg(html, baseUrl) {
  if (!html) return null;
  const head = html.slice(0, 200 * 1024);
  const metaRe = /<meta\b[^>]*>/gi;
  const metas = []; let m;
  while ((m = metaRe.exec(head))) metas.push(m[0]);
  const prop = (tag) => {
    const p = /(?:property|name)\s*=\s*["']([^"']+)["']/i.exec(tag);
    const c = /content\s*=\s*["']([^"']*)["']/i.exec(tag);
    return p && c ? [p[1].toLowerCase(), c[1]] : null;
  };
  const picks = { 'og:image:secure_url': null, 'og:image': null, 'twitter:image': null };
  for (const t of metas) {
    const pc = prop(t); if (!pc) continue;
    if (pc[0] in picks && !picks[pc[0]]) picks[pc[0]] = pc[1];
  }
  let src = picks['og:image:secure_url'] || picks['og:image'] || picks['twitter:image'];
  if (!src) {
    const imgRe = /<img\b[^>]*\bsrc\s*=\s*["']([^"']+)["'][^>]*>/i;
    const im = imgRe.exec(head);
    if (im && !/\.(svg|gif)(\?|$)/i.test(im[1]) && !/sprite|pixel|icon|placeholder/i.test(im[1])) src = im[1];
  }
  if (!src) return null;
  try { return new URL(src, baseUrl).toString(); } catch { return null; }
}

function unwrapDdgUrl(href) {
  // DDG rewrites result links to //duckduckgo.com/l/?uddg=<encoded>&rut=...
  try {
    const u = href.startsWith('//') ? 'https:' + href : href;
    const url = new URL(u);
    if (url.hostname.endsWith('duckduckgo.com') && url.pathname === '/l/') {
      const uddg = url.searchParams.get('uddg');
      if (uddg) return decodeURIComponent(uddg);
    }
    return href;
  } catch { return href; }
}

async function ddgSearch(query, cache) {
  const key = 'ddg:' + query;
  if (key in cache) return cache[key] || null;
  const url = 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query);
  const r = await fetchText(url, { 'referer': 'https://duckduckgo.com/' });
  if (!r || !r.text) { cache[key] = ''; return null; }

  // Each result is <a class="result__a" href="...">
  const linkRe = /<a[^>]*class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"/gi;
  let m;
  while ((m = linkRe.exec(r.text))) {
    const raw = m[1];
    const real = unwrapDdgUrl(raw);
    try {
      const u = new URL(real);
      const host = u.hostname.toLowerCase();
      if (SKIP_DOMAINS.has(host)) continue;
      // Skip common blog/news subdomains
      if (/\b(blog|news|wiki)\./.test(host)) continue;
      // Looks like a legit dispensary site
      cache[key] = real;
      return real;
    } catch { continue; }
  }
  cache[key] = '';
  return null;
}

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); }

async function main() {
  const text = fs.readFileSync(FILE, 'utf8');
  const rows = parseCsv(text);
  const header = rows[0];
  const data = rows.slice(1).filter(r => r.length === header.length);
  const nameIdx = header.indexOf('name');
  const cityIdx = header.indexOf('city');
  const stateIdx = header.indexOf('state');
  const webIdx = header.indexOf('website');
  const srcIdx = header.indexOf('featuredImageSource');
  const imgIdx = header.indexOf('featuredImage');
  if (webIdx < 0) throw new Error('no website column');

  const cache = fs.existsSync(CACHE) ? JSON.parse(fs.readFileSync(CACHE, 'utf8')) : {};

  const targets = [];
  for (let i = 0; i < data.length; i++) {
    const src = String(data[i][srcIdx] || '');
    const hasWeb = !!(data[i][webIdx] || '').trim();
    if (src.startsWith('placeholder') && !hasWeb) targets.push(i);
  }
  const total = LIMIT > 0 ? Math.min(targets.length, LIMIT) : targets.length;
  console.log(`[discover] targets=${targets.length} will-process=${total} concurrency=${CONCURRENCY}`);

  let done = 0, foundSite = 0, foundImg = 0;
  const t0 = Date.now(); let lastFlush = t0;
  const flush = () => fs.writeFileSync(CACHE, JSON.stringify(cache));

  let idx = 0;
  async function worker() {
    while (true) {
      const k = idx++; if (k >= total) return;
      const i = targets[k];
      const r = data[i];
      const name = (r[nameIdx] || '').trim();
      const city = (r[cityIdx] || '').trim();
      const state = (r[stateIdx] || '').trim();
      const query = `"${name}" ${city} ${state} dispensary`;

      const site = await ddgSearch(query, cache);
      if (site) {
        foundSite++;
        r[webIdx] = site;
        // Fetch og:image from the discovered site
        const fetched = await fetchText(site, { 'referer': 'https://duckduckgo.com/' });
        let img = fetched ? extractOg(fetched.text, fetched.finalUrl || site) : null;
        let source = 'discovered';
        if (!img) {
          // Fall back to Google favicon of the discovered domain
          try {
            const host = new URL(site).hostname;
            img = `https://www.google.com/s2/favicons?domain=${host}&sz=256`;
            source = 'discovered-favicon';
          } catch {}
        }
        if (img) {
          r[imgIdx] = img;
          r[srcIdx] = source;
          foundImg++;
        }
      }

      done++;
      if (Date.now() - lastFlush > 5000) { flush(); lastFlush = Date.now(); }
      if (done % 25 === 0) {
        const rate = done / ((Date.now() - t0) / 1000);
        const eta = ((total - done) / rate).toFixed(0);
        const msg = `[discover] ${done}/${total} sites=${foundSite} imgs=${foundImg} rate=${rate.toFixed(2)}/s eta=${eta}s`;
        console.log(msg);
        fs.appendFileSync(PROGRESS, msg + '\n');
      }
      // Gentle pacing — DDG rate-limits
      await new Promise(res => setTimeout(res, 300));
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  flush();

  const outLines = [header.map(csvField).join(',')];
  for (const r of data) outLines.push(r.map(csvField).join(','));
  fs.writeFileSync(FILE, outLines.join('\n'));
  const final = `[discover] DONE processed=${done} sites=${foundSite} imgs=${foundImg}`;
  console.log(final);
  fs.appendFileSync(PROGRESS, final + '\n');
}

main().catch(e => { console.error(e); process.exit(1); });
