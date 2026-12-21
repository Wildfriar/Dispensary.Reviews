// For every Premium/Select listing without a `web` field, searches Bing HTML
// for the shop and VALIDATES each candidate by fetching the homepage and
// checking whether the business name or address appears. First validated
// candidate wins; unvalidated misses are logged null.
//
// Low concurrency (3) + jitter to stay under rate limits. Writes one line per
// listing to scratchpad/scrape/found-websites.jsonl (resumable).
//
// Requires a US-exiting IP (ProtonVPN / similar). Bing geolocates by source IP
// and returns garbage from non-US addresses.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_JS = path.join(ROOT, 'site', 'data.js');
const OUT_DIR = path.join(ROOT, 'scratchpad', 'scrape');
fs.mkdirSync(OUT_DIR, { recursive: true });
const FOUND_WEB_JSONL = path.join(OUT_DIR, 'found-websites.jsonl');

const MAX_CONCURRENCY = 3;
const TIMEOUT_MS = 10000;
const JITTER_MS = 1200;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const DIRECTORIES = /weedmaps\.com|leafly\.com|yelp\.com|bbb\.org|iheartjane\.com|dutchie\.com|google\.com|wikipedia\.org|facebook\.com|instagram\.com|twitter\.com|x\.com|linkedin\.com|tripadvisor\.com|foursquare\.com|mapquest\.com|yellowpages\.com|cannabis\.net|bing\.com|duckduckgo\.com|reddit\.com|tiktok\.com|youtube\.com|threads\.net|pinterest\.com|merriam-webster\.com|dictionary\.com|britannica\.com|getharvest\.com|nativecos\.com|native-instruments\.com|nativeshoes\.com|clubcorp\.com|chatgpt\.com|openai\.com|amazon\.com|ebay\.com|craigslist\.org|bestbuy\.com|target\.com|walmart\.com|homedepot\.com/i;

const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const ls = d.listings || [];
const premSel = ls.filter(l => l.prem || l.tier === 'premium' || l.tier === 'select');
const withoutWeb = premSel.filter(l => !(l.web && /^https?:\/\//i.test(l.web)));

const already = new Set();
if (fs.existsSync(FOUND_WEB_JSONL)) {
  for (const line of fs.readFileSync(FOUND_WEB_JSONL, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { already.add(JSON.parse(line).id); } catch {}
  }
}

const queue = withoutWeb.filter(l => !already.has(l.id));
console.log('premium+select without web:', withoutWeb.length);
console.log('to look up:', queue.length);

process.on('unhandledRejection', (err) => { console.error('UNHANDLED_REJECTION', err && err.message ? err.message : err); });
process.on('uncaughtException', (err) => { console.error('UNCAUGHT', err && err.message ? err.message : err); });

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

function fetchText(url, timeout = TIMEOUT_MS) {
  return new Promise((resolve) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeout);
    fetch(url, {
      headers: { 'user-agent': UA, 'accept': 'text/html,*/*;q=0.5', 'accept-language': 'en-US,en;q=0.9' },
      redirect: 'follow',
      signal: ctrl.signal,
    }).then(r => {
      if (!r.ok) { clearTimeout(t); resolve({ ok: false, status: r.status }); return; }
      return r.text().then(body => { clearTimeout(t); resolve({ ok: true, body: body.slice(0, 200 * 1024), finalUrl: r.url }); });
    }).catch(() => { clearTimeout(t); resolve({ ok: false, status: 0 }); });
  });
}

function stripTags(h) {
  return h.replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function slugify(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ''); }

// Validate candidate: fetch its homepage, verify the business name or address
// appears. Returns true if the page looks like the right shop.
async function validate(candidate, listing) {
  const r = await fetchText(candidate);
  if (!r.ok) return false;
  const text = stripTags(r.body);

  const nameWords = String(listing.n || '').toLowerCase().split(/\s+/).filter(w => w.length >= 4 && !/^(the|and|for|with|from|this|that)$/.test(w));
  const addrFragment = String(listing.a || '').toLowerCase().split(/\s+/).find(w => /^\d+$/.test(w) && w.length >= 3);
  const city = String(listing.c || '').toLowerCase();

  // Strong match: address number + city
  if (addrFragment && city && text.includes(addrFragment) && text.includes(city)) return true;

  // Strong match: full name token (longest) + city or state
  if (nameWords.length) {
    const longest = nameWords.sort((a, b) => b.length - a.length)[0];
    if (longest && text.includes(longest) && (text.includes(city) || text.includes(String(listing.s || '').toLowerCase()))) return true;
  }

  // Medium match: ≥2 name tokens appear
  let hit = 0;
  for (const w of nameWords) if (text.includes(w)) hit++;
  if (hit >= 2) return true;

  return false;
}

async function lookupWebsite(l) {
  const q = encodeURIComponent((l.n || '') + ' ' + (l.c || '') + ' ' + (l.s || '') + ' dispensary cannabis');
  const url = 'https://www.bing.com/search?q=' + q + '&setlang=en-US&cc=US';
  const r = await fetchText(url);
  if (!r.ok) return null;

  // Bing wraps actual URLs in /ck/a? redirects. The <cite> tag carries the
  // display URL which includes the real domain. Extract candidate domains.
  const cites = [...r.body.matchAll(/<cite[^>]*>([^<]+)<\/cite>/gi)].map(m => m[1].trim().replace(/<[^>]+>/g, ''));
  const seen = new Set();
  const candidates = [];
  for (const c of cites) {
    const m = c.match(/^(https?:\/\/[^\s›…]+)/);
    if (!m) continue;
    try {
      const host = new URL(m[1]).host.toLowerCase().replace(/^www\./, '');
      if (DIRECTORIES.test(host)) continue;
      if (host.endsWith('.gov') || host.endsWith('.edu')) continue;
      if (seen.has(host)) continue;
      seen.add(host);
      candidates.push('https://' + host + '/');
    } catch {}
    if (candidates.length >= 5) break;
  }

  // Validate top candidates
  for (const url of candidates) {
    if (await validate(url, l)) return url;
  }

  return null;
}

async function processOne(l) {
  await wait(Math.floor(Math.random() * JITTER_MS));
  try {
    const web = await lookupWebsite(l);
    fs.appendFileSync(FOUND_WEB_JSONL, JSON.stringify({ id: l.id, web: web || null }) + '\n');
    return web;
  } catch (e) {
    fs.appendFileSync(FOUND_WEB_JSONL, JSON.stringify({ id: l.id, web: null, error: String(e.message || e) }) + '\n');
    return null;
  }
}

async function runPool(items, worker, concurrency) {
  let i = 0, ok = 0, miss = 0;
  const workers = [];
  for (let k = 0; k < concurrency; k++) {
    workers.push((async () => {
      while (i < items.length) {
        const my = i++;
        try {
          const res = await worker(items[my]);
          if (res) ok++; else miss++;
        } catch (e) {
          miss++;
          console.error('WORKER_ERR id=' + (items[my] && items[my].id) + ':', e && e.message ? e.message : e);
        }
        if (my % 10 === 0) console.log('  [', my + 1, '/', items.length, '] found:', ok, 'miss:', miss);
      }
    })().catch(e => console.error('WORKER_TOP', e && e.message ? e.message : e)));
  }
  await Promise.all(workers);
  return { ok, miss };
}

(async () => {
  const start = Date.now();
  const { ok, miss } = await runPool(queue, processOne, MAX_CONCURRENCY);
  console.log('\nLookup pass complete.');
  console.log('  found websites:', ok);
  console.log('  no result:    ', miss);
  console.log('  elapsed:', Math.round((Date.now() - start) / 1000), 's');
})();
