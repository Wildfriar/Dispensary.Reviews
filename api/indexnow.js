// On-demand IndexNow submitter — runs on Vercel, so the outbound POST
// originates from a US-based Vercel IP (api.indexnow.org drops POSTs from
// some regions, so we can't submit from a dev laptop everywhere).
//
// Usage:
//   GET /api/indexnow                        → submits every URL in the live sitemap
//   GET /api/indexnow?sample=1               → submits just the sitemap index (smoke test)
//   GET /api/indexnow?urls=<url1>,<url2>     → submits an explicit comma-separated list
//
// Must be authorized with ?token=<INDEXNOW_SUBMIT_TOKEN> to prevent abuse.
// Environment:
//   INDEXNOW_KEY             — the key placed at /<key>.txt
//   INDEXNOW_SUBMIT_TOKEN    — shared secret required on the URL
const https = require('https');

const HOST = 'dispensary.reviews';

function fetchText(url) {
  return new Promise((resolve, reject) => {
    https.get(url, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        resolve(fetchText(res.headers.location));
        return;
      }
      if (res.statusCode !== 200) { reject(new Error(`HTTP ${res.statusCode} on ${url}`)); return; }
      let d = ''; res.on('data', (c) => d += c); res.on('end', () => resolve(d));
    }).on('error', reject);
  });
}

function extractLocs(xml) {
  const out = [];
  const re = /<loc>([^<]+)<\/loc>/g;
  let m; while ((m = re.exec(xml)) !== null) out.push(m[1].trim());
  return out;
}

async function collectAllUrls() {
  const index = await fetchText(`https://${HOST}/sitemap.xml`);
  const childSitemaps = extractLocs(index);
  const urls = new Set();
  for (const sm of childSitemaps) {
    const xml = await fetchText(sm);
    for (const u of extractLocs(xml)) {
      if (u.startsWith(`https://${HOST}/`)) urls.add(u);
    }
  }
  return [...urls];
}

function post(key, urls) {
  return new Promise((resolve) => {
    const body = JSON.stringify({ host: HOST, key, keyLocation: `https://${HOST}/${key}.txt`, urlList: urls });
    const req = https.request({
      method: 'POST', host: 'api.indexnow.org', path: '/IndexNow',
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) },
    }, (res) => {
      let d = ''; res.on('data', (c) => d += c);
      res.on('end', () => resolve({ status: res.statusCode, body: d.slice(0, 200) }));
    });
    req.on('error', (e) => resolve({ status: 0, body: e.message }));
    req.write(body); req.end();
  });
}

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, `https://${req.headers.host}`);
    // Accept either (a) ?token= matching INDEXNOW_SUBMIT_TOKEN for manual
    // invocations, or (b) Vercel's own cron authentication: scheduled
    // invocations arrive with "Authorization: Bearer <CRON_SECRET>" set
    // automatically by Vercel when CRON_SECRET is defined in env vars. This
    // keeps the submit URL out of vercel.json (which is checked into the
    // public repo).
    const token = url.searchParams.get('token');
    const auth = req.headers['authorization'] || '';
    const cronOk = process.env.CRON_SECRET && auth === `Bearer ${process.env.CRON_SECRET}`;
    const tokenOk = process.env.INDEXNOW_SUBMIT_TOKEN && token === process.env.INDEXNOW_SUBMIT_TOKEN;
    if (!cronOk && !tokenOk) {
      res.statusCode = 403; res.setHeader('content-type', 'text/plain');
      res.end('forbidden — need ?token=<INDEXNOW_SUBMIT_TOKEN> or Vercel cron Authorization'); return;
    }
    const key = process.env.INDEXNOW_KEY;
    if (!key) { res.statusCode = 500; res.end('INDEXNOW_KEY not set'); return; }

    const explicit = url.searchParams.get('urls');
    const sample = url.searchParams.get('sample');
    let urls;
    if (explicit) urls = explicit.split(',').map((s) => s.trim()).filter(Boolean);
    else if (sample) urls = [`https://${HOST}/sitemap.xml`];
    else urls = await collectAllUrls();

    const CHUNK = 10000;
    const results = [];
    for (let i = 0; i < urls.length; i += CHUNK) {
      const batch = urls.slice(i, i + CHUNK);
      const r = await post(key, batch);
      results.push({ batch: Math.floor(i / CHUNK) + 1, size: batch.length, status: r.status, body: r.body });
    }
    res.statusCode = 200;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ total: urls.length, batches: results }, null, 2));
  } catch (e) {
    res.statusCode = 500; res.end('indexnow error: ' + e.message);
  }
};
