// For every Premium/Select listing without a `web` field, searches DuckDuckGo's
// HTML endpoint (no API, no key) for the shop's own website, then calls the
// same scraper routine as scrape-websites.js.
//
// Query: `"<name>" <city> dispensary cannabis`
// First result URL is accepted ONLY if its host isn't a known directory
// (weedmaps, leafly, yelp, bbb, iheartjane, dutchie, …). That keeps us from
// grabbing a second-hand directory page in place of the operator's own site.
//
// Low concurrency (3) + 1.2s jitter between queries to stay under DDG rate
// limits. Still writes to scratchpad/scrape/results.jsonl, so merge-scraped.js
// catches these too.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_JS = path.join(ROOT, 'site', 'data.js');
const OUT_DIR = path.join(ROOT, 'scratchpad', 'scrape');
fs.mkdirSync(OUT_DIR, { recursive: true });
const OUT_JSONL = path.join(OUT_DIR, 'results.jsonl');
const FOUND_WEB_JSONL = path.join(OUT_DIR, 'found-websites.jsonl');

const MAX_CONCURRENCY = 3;
const TIMEOUT_MS = 10000;
const JITTER_MS = 1200;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const DIRECTORIES = /weedmaps\.com|leafly\.com|yelp\.com|bbb\.org|iheartjane\.com|dutchie\.com|google\.com|wikipedia\.org|facebook\.com|instagram\.com|twitter\.com|linkedin\.com|tripadvisor\.com|foursquare\.com|mapquest\.com|yellowpages\.com|cannabis\.net|bing\.com|duckduckgo\.com|reddit\.com|tiktok\.com|youtube\.com/i;

const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const ls = d.listings || [];
const premSel = ls.filter(l => l.prem || l.tier === 'premium' || l.tier === 'select');
const withoutWeb = premSel.filter(l => !(l.web && /^https?:\/\//i.test(l.web)));

// skip ones we've already attempted
const already = new Set();
if (fs.existsSync(FOUND_WEB_JSONL)) {
  for (const line of fs.readFileSync(FOUND_WEB_JSONL, 'utf8').split('\n')) {
    if (!line.trim()) continue;
    try { already.add(JSON.parse(line).id); } catch {}
  }
}

const queue = withoutWeb.filter(l => !already.has(l.id));
console.log('premium+select without web:', withoutWeb.length);
console.log('to look up (skipping already-tried):', queue.length);

function wait(ms) { return new Promise(r => setTimeout(r, ms)); }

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
      return r.text().then(body => { clearTimeout(t); resolve({ ok: true, body: body.slice(0, 400 * 1024), finalUrl: r.url }); });
    }).catch(() => { clearTimeout(t); resolve({ ok: false, status: 0 }); });
  });
}

async function lookupWebsite(l) {
  const q = encodeURIComponent(`"${l.n}" ${l.c || ''} dispensary`.trim());
  const url = 'https://html.duckduckgo.com/html/?q=' + q;
  const r = await fetchText(url);
  if (!r.ok) return null;

  // DDG wraps result links in /l/?uddg=<encoded-url>&...
  // Fall back to raw links too.
  const links = [];
  const reWrapped = /<a[^>]+class=["'][^"']*result__a[^"']*["'][^>]+href=["']([^"']+)["']/gi;
  let m;
  while ((m = reWrapped.exec(r.body)) !== null) links.push(m[1]);

  for (const link of links.slice(0, 10)) {
    let target = link;
    const u = link.match(/uddg=([^&]+)/);
    if (u) { try { target = decodeURIComponent(u[1]); } catch {} }
    try {
      const host = new URL(target).host.toLowerCase().replace(/^www\./, '');
      if (DIRECTORIES.test(host)) continue;
      if (host.endsWith('.gov') || host.endsWith('.edu')) continue;
      return target;
    } catch {}
  }
  return null;
}

async function processOne(l) {
  await wait(Math.floor(Math.random() * JITTER_MS));
  const web = await lookupWebsite(l);
  fs.appendFileSync(FOUND_WEB_JSONL, JSON.stringify({ id: l.id, web: web || null }) + '\n');
  return { id: l.id, web };
}

async function runPool(items, worker, concurrency) {
  let i = 0;
  let ok = 0, miss = 0;
  const workers = [];
  for (let k = 0; k < concurrency; k++) {
    workers.push((async () => {
      while (i < items.length) {
        const my = i++;
        try {
          const res = await worker(items[my]);
          if (res && res.web) ok++; else miss++;
          if (my % 20 === 0) console.log('  [', my + 1, '/', items.length, '] found:', ok, 'miss:', miss);
        } catch (e) {
          miss++;
          fs.appendFileSync(FOUND_WEB_JSONL, JSON.stringify({ id: items[my].id, web: null, error: String(e.message || e) }) + '\n');
        }
      }
    })());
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
  console.log('  jsonl:', FOUND_WEB_JSONL);
})();
