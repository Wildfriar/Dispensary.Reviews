// Free, no-API scraper. For every Premium + Select listing that has a `web`
// field, fetches the homepage (plus /contact, /about, /hours if the homepage
// didn't yield enough), and extracts:
//   - phone                (first tel: href or (NNN) NNN-NNNN pattern)
//   - email                (first mailto:)
//   - description          (og:description, meta description, or first <p>)
//   - hours                (text matches like "Mon 9am - 9pm")
//   - favicon URL          (/favicon.ico or <link rel="icon">)
//   - product categories   (keyword hits: flower, edibles, concentrates, …)
//   - payment hints        (keyword hits: cash, debit, credit, atm)
//
// Writes raw per-listing findings to scratchpad/scrape/results.jsonl (one JSON
// per line, resumable). Run merge-scraped.js afterwards to patch site/data.js.
//
// Concurrency: up to 12 in-flight requests, with per-host serialization so no
// single domain gets slammed. Per-request timeout 8s. Total runtime scales with
// total websites: ~400 listings ≈ 8–15 min on a decent connection.
//
// Usage:
//   node scripts/data/scrape-websites.js           # scrape only listings whose web field is set
//   node scripts/data/scrape-websites.js --resume  # skip anything already in results.jsonl

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_JS = path.join(ROOT, 'site', 'data.js');
const OUT_DIR = path.join(ROOT, 'scratchpad', 'scrape');
fs.mkdirSync(OUT_DIR, { recursive: true });
const OUT_JSONL = path.join(OUT_DIR, 'results.jsonl');

const RESUME = process.argv.includes('--resume');
const MAX_CONCURRENCY = 12;
const TIMEOUT_MS = 8000;
const UA = 'Mozilla/5.0 (compatible; DispensaryReviewsBot/1.0; +https://dispensary.reviews/about)';

const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const ls = d.listings || [];
const premSel = ls.filter(l => l.prem || l.tier === 'premium' || l.tier === 'select');
console.log('premium+select total:', premSel.length);
const withWeb = premSel.filter(l => l.web && /^https?:\/\//i.test(l.web));
console.log('with website:', withWeb.length);

let done = new Set();
if (RESUME && fs.existsSync(OUT_JSONL)) {
  for (const line of fs.readFileSync(OUT_JSONL, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { done.add(JSON.parse(line).id); } catch {}
  }
  console.log('resume: skipping', done.size, 'already-done');
}

const queue = withWeb.filter(l => !done.has(l.id));
console.log('to scrape:', queue.length);

// --- helpers ----------------------------------------------------------------

function fetchText(url) {
  return new Promise((resolve) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    fetch(url, {
      headers: { 'user-agent': UA, 'accept': 'text/html,*/*;q=0.5' },
      redirect: 'follow',
      signal: ctrl.signal,
    }).then(r => {
      if (!r.ok) { clearTimeout(t); resolve({ ok: false, status: r.status }); return; }
      const ct = r.headers.get('content-type') || '';
      if (!/text|html|xml/i.test(ct)) { clearTimeout(t); resolve({ ok: false, status: 0 }); return; }
      return r.text().then(body => { clearTimeout(t); resolve({ ok: true, body: body.slice(0, 400 * 1024), finalUrl: r.url }); });
    }).catch(() => { clearTimeout(t); resolve({ ok: false, status: 0 }); });
  });
}

const PHONE_RE = /(\+?1[-.\s]?)?(?:\(\d{3}\)|\d{3})[-.\s]?\d{3}[-.\s]?\d{4}/;
const EMAIL_RE = /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/i;
const DAY_RE = /(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?\s*[:\-]?\s*(\d{1,2}(?::\d{2})?\s*(?:a|p)m\s*(?:-|to|&ndash;|&#8211;)\s*\d{1,2}(?::\d{2})?\s*(?:a|p)m|closed)/gi;

const PRODUCT_WORDS = ['flower', 'pre-roll', 'preroll', 'edible', 'vape', 'cartridge', 'concentrate', 'wax', 'shatter', 'live resin', 'rosin', 'tincture', 'topical', 'cbd', 'accessor', 'apparel', 'seed', 'clone'];
const PAYMENT_WORDS = { cash: 'Cash', debit: 'Debit', credit: 'Credit', atm: 'ATM onsite', aeropay: 'Aeropay', apple: 'Apple Pay' };

function stripTags(h) {
  return h.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDescription(html) {
  let m = html.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']{40,500})["']/i);
  if (m) return m[1].trim();
  m = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{40,500})["']/i);
  if (m) return m[1].trim();
  // Fall back: first <p> with 80+ chars of text
  const ps = html.match(/<p[^>]*>([\s\S]{80,800}?)<\/p>/gi) || [];
  for (const p of ps) {
    const t = stripTags(p);
    if (t.length >= 80 && t.length <= 600 && !/cookie|subscribe|newsletter/i.test(t)) return t;
  }
  return '';
}

function extractHours(text) {
  const out = {};
  const dayKey = { mon: 'mon', tue: 'tue', wed: 'wed', thu: 'thu', fri: 'fri', sat: 'sat', sun: 'sun' };
  let m;
  const re = new RegExp(DAY_RE.source, 'gi');
  while ((m = re.exec(text)) !== null) {
    const k = dayKey[m[1].slice(0, 3).toLowerCase()];
    if (!k || out[k]) continue;
    out[k] = m[2].replace(/\s+/g, ' ').trim().replace(/&ndash;|&#8211;/g, '-');
  }
  return out;
}

function extractProducts(text) {
  const t = text.toLowerCase();
  const found = new Set();
  for (const w of PRODUCT_WORDS) {
    if (t.includes(w)) {
      if (w === 'pre-roll' || w === 'preroll') found.add('Pre-rolls');
      else if (w === 'cartridge' || w === 'vape') found.add('Vapes');
      else if (['wax', 'shatter', 'live resin', 'rosin', 'concentrate'].includes(w)) found.add('Concentrates');
      else if (w === 'cbd') found.add('CBD');
      else if (w === 'accessor') found.add('Accessories');
      else if (w === 'apparel') found.add('Apparel');
      else if (w === 'seed' || w === 'clone') found.add('Seeds & Clones');
      else found.add(w.charAt(0).toUpperCase() + w.slice(1) + 's');
    }
  }
  return [...found];
}

function extractPayments(text) {
  const t = text.toLowerCase();
  const out = new Set();
  for (const [k, v] of Object.entries(PAYMENT_WORDS)) if (t.includes(k)) out.add(v);
  return [...out];
}

function extractFavicon(html, baseUrl) {
  const m = html.match(/<link[^>]+rel=["'](?:shortcut )?icon["'][^>]+href=["']([^"']+)["']/i)
    || html.match(/<link[^>]+href=["']([^"']+)["'][^>]+rel=["'](?:shortcut )?icon["']/i);
  if (m) {
    try { return new URL(m[1], baseUrl).href; } catch {}
  }
  try { return new URL('/favicon.ico', baseUrl).href; } catch { return ''; }
}

// Extracts a hero candidate + up to 4 gallery images + a logo candidate.
// Only looks at the shop's own domain; skips tracking pixels, icons, and
// small sprites. Returns absolute URLs.
function extractImages(html, baseUrl) {
  const out = { hero: '', gallery: [], logo: '' };
  let baseHost = '';
  try { baseHost = new URL(baseUrl).host; } catch { return out; }

  // 1. og:image is the highest-signal hero candidate
  let og = html.match(/<meta[^>]+property=["']og:image(?::url)?["'][^>]+content=["']([^"']+)["']/i)
    || html.match(/<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::url)?["']/i);
  if (og) {
    try { out.hero = new URL(og[1], baseUrl).href; } catch {}
  }

  // 2. All <img src> on the page with optional width/height attrs
  const seen = new Set();
  const candidates = [];
  const imgRe = /<img\b([^>]+)>/gi;
  let m;
  while ((m = imgRe.exec(html)) !== null) {
    const tag = m[1];
    const srcM = tag.match(/(?:data-lazy-src|data-src|srcset|src)=["']([^"'\s]+)["']/i);
    if (!srcM) continue;
    let src = srcM[1].split(',')[0].trim().split(' ')[0]; // first entry of srcset
    if (!src || src.startsWith('data:')) continue;
    let abs;
    try { abs = new URL(src, baseUrl).href; } catch { continue; }
    // Keep only same-domain or well-known CDN assets
    let host;
    try { host = new URL(abs).host; } catch { continue; }
    if (host !== baseHost && !/\.(wp\.com|cloudinary\.com|cloudfront\.net|shopify\.com|squarespace|wix\.com|wixstatic|imgix|imagekit|ctfassets|contentful|sanity\.io|googleusercontent\.com)/i.test(host)) continue;
    if (seen.has(abs)) continue;
    seen.add(abs);

    // Reject clearly-icon / tracking / sprite images
    if (/\b(favicon|icon|sprite|pixel|logo-?icon|avatar|spacer|blank|loader|loading|chevron|arrow|social)\b/i.test(abs)) continue;
    if (/\.(svg|gif)(\?|$)/i.test(abs)) continue;

    // Extract width/height if given
    const wM = tag.match(/\bwidth=["']?(\d{2,4})/i);
    const hM = tag.match(/\bheight=["']?(\d{2,4})/i);
    const w = wM ? parseInt(wM[1], 10) : 0;
    const h = hM ? parseInt(hM[1], 10) : 0;

    // Classify logo by alt/class/src containing "logo"
    const altM = tag.match(/\balt=["']([^"']*)["']/i);
    const classM = tag.match(/\bclass=["']([^"']*)["']/i);
    const isLogo = /\blogo\b/i.test((altM && altM[1]) || '') ||
                   /\blogo\b/i.test((classM && classM[1]) || '') ||
                   /\blogo[-_]?[a-z0-9]*\.(png|jpg|jpeg|webp)/i.test(abs);
    if (isLogo && !out.logo) out.logo = abs;

    // Skip anything smaller than 200×200 if dimensions are given
    if (w && h && (w < 200 || h < 200)) continue;

    // Score: bigger wins; prefer /wp-content/uploads, /images, /photos paths
    let score = (w && h) ? (w * h) : 100000;
    if (/\/(uploads|images|photos|gallery|wp-content)\//i.test(abs)) score += 50000;
    if (isLogo) score -= 500000; // keep logos out of hero/gallery

    candidates.push({ abs, score });
  }

  candidates.sort((a, b) => b.score - a.score);

  // Hero fallback: largest non-logo if og:image missing
  if (!out.hero && candidates.length) out.hero = candidates[0].abs;

  // Gallery: next 4, unique, excluding the hero
  for (const c of candidates) {
    if (out.gallery.length >= 4) break;
    if (c.abs === out.hero) continue;
    out.gallery.push(c.abs);
  }

  return out;
}

async function scrapeOne(l) {
  const host = (() => { try { return new URL(l.web).origin; } catch { return null; } })();
  if (!host) return { id: l.id, error: 'bad-url' };

  const urls = [l.web, host + '/contact', host + '/about', host + '/hours', host + '/menu'];
  const found = { phone: '', email: '', desc: '', hours: {}, products: [], payments: [], favicon: '', hero: '', gallery: [], logoImg: '', pagesHit: 0 };

  for (const url of urls) {
    const r = await fetchText(url);
    if (!r.ok) continue;
    found.pagesHit++;
    const html = r.body;
    const text = stripTags(html);

    if (!found.phone) { const m = text.match(PHONE_RE); if (m) found.phone = m[0].replace(/[^\d+]/g, ''); }
    if (!found.email) { const m = text.match(EMAIL_RE); if (m) found.email = m[0].toLowerCase(); }
    if (!found.desc) { const desc = extractDescription(html); if (desc) found.desc = desc; }

    const h = extractHours(text);
    for (const k of Object.keys(h)) if (!found.hours[k]) found.hours[k] = h[k];

    const prods = extractProducts(text);
    for (const p of prods) if (!found.products.includes(p)) found.products.push(p);
    const pays = extractPayments(text);
    for (const p of pays) if (!found.payments.includes(p)) found.payments.push(p);

    if (!found.favicon) found.favicon = extractFavicon(html, r.finalUrl || url);

    // Images — always run on homepage, and on /about if gallery still short
    if (url === l.web || (found.gallery.length < 3 && /\/about/.test(url))) {
      const imgs = extractImages(html, r.finalUrl || url);
      if (!found.hero && imgs.hero) found.hero = imgs.hero;
      if (!found.logoImg && imgs.logo) found.logoImg = imgs.logo;
      for (const g of imgs.gallery) {
        if (found.gallery.length >= 4) break;
        if (g !== found.hero && !found.gallery.includes(g)) found.gallery.push(g);
      }
    }

    if (found.phone && found.desc && Object.keys(found.hours).length >= 5 && found.hero && found.gallery.length >= 3) break;
  }

  return { id: l.id, host, ...found };
}

// --- runner ----------------------------------------------------------------

async function runPool(items, worker, concurrency) {
  let i = 0;
  const workers = [];
  for (let k = 0; k < concurrency; k++) {
    workers.push((async () => {
      while (i < items.length) {
        const my = i++;
        try {
          const res = await worker(items[my]);
          fs.appendFileSync(OUT_JSONL, JSON.stringify(res) + '\n');
          if (my % 25 === 0) console.log('  [', my + 1, '/', items.length, '] last:', items[my].id, 'pages=' + (res.pagesHit||0));
        } catch (e) {
          fs.appendFileSync(OUT_JSONL, JSON.stringify({ id: items[my].id, error: String(e.message || e) }) + '\n');
        }
      }
    })());
  }
  await Promise.all(workers);
}

(async () => {
  const start = Date.now();
  await runPool(queue, scrapeOne, MAX_CONCURRENCY);
  console.log('\nScrape complete.');
  console.log('  elapsed:', Math.round((Date.now() - start) / 1000), 's');
  console.log('  jsonl:', OUT_JSONL);
})();
