#!/usr/bin/env node
/**
 * IndexNow ping — notifies Bing / Copilot / Yandex / Seznam / Naver about
 * URL changes without waiting for them to crawl. Submits in batches of 10k
 * (the IndexNow max per POST) to api.indexnow.org.
 *
 * Usage:
 *   node scripts/indexnow-ping.js --sample   (sends only the sitemap index — cheap smoke test)
 *   node scripts/indexnow-ping.js            (sends every URL in dist/sitemap-*.xml)
 *
 * Key file: a text file at /<INDEXNOW_KEY>.txt containing just the key string
 * must be reachable on the host. We ship ours at site/<key>.txt so Vercel
 * serves it at https://dispensary.reviews/<key>.txt.
 *
 * Environment:
 *   INDEXNOW_KEY   required at submit time. Not needed to GENERATE the key
 *                  file — use --generate-key for that.
 */
const fs = require('fs');
const path = require('path');
const https = require('https');
const crypto = require('crypto');

const ROOT = path.join(__dirname, '..');
const SITE_DIR = path.join(ROOT, 'site');
const DIST_DIR = path.join(ROOT, 'dist');
const HOST = 'dispensary.reviews';
const SITEMAP_INDEX = `https://${HOST}/sitemap.xml`;

function generateKey() {
  const key = crypto.randomBytes(16).toString('hex'); // 32-char hex, meets IndexNow spec
  const keyFile = path.join(SITE_DIR, `${key}.txt`);
  fs.writeFileSync(keyFile, key + '\n');
  console.log(`\nGenerated IndexNow key:\n  ${key}\n\nKey file written to:\n  ${keyFile}\n\nAdd this to your env:\n  INDEXNOW_KEY=${key}\n\nDeploy so the key file is live at https://${HOST}/${key}.txt before submitting.\n`);
  process.exit(0);
}

function collectUrls(fromSample) {
  if (fromSample) return [SITEMAP_INDEX];
  if (!fs.existsSync(DIST_DIR)) {
    console.error('dist/ not found — run npm run build first.');
    process.exit(1);
  }
  const urls = new Set();
  for (const f of fs.readdirSync(DIST_DIR)) {
    if (!/^sitemap.*\.xml$/.test(f)) continue;
    const xml = fs.readFileSync(path.join(DIST_DIR, f), 'utf8');
    const matches = xml.match(/<loc>([^<]+)<\/loc>/g) || [];
    for (const m of matches) {
      const u = m.slice(5, -6).trim();
      if (u && u.startsWith(`https://${HOST}/`)) urls.add(u);
    }
  }
  return [...urls];
}

function postBatch(key, urls) {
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

(async () => {
  const args = process.argv.slice(2);
  if (args.includes('--generate-key')) generateKey();

  const key = process.env.INDEXNOW_KEY;
  if (!key) {
    console.error('INDEXNOW_KEY env var missing. Run with --generate-key first, add the printed value to .env, then rerun.');
    process.exit(1);
  }
  const keyFile = path.join(SITE_DIR, `${key}.txt`);
  if (!fs.existsSync(keyFile)) {
    console.error(`Key file missing at ${keyFile}. The key file must exist AND be deployed before a submit.`);
    process.exit(1);
  }

  const sample = args.includes('--sample');
  const urls = collectUrls(sample);
  console.log(`[indexnow] ${urls.length} URLs to submit${sample ? ' (sample)' : ''}`);
  if (!urls.length) { console.log('[indexnow] nothing to do'); return; }

  const CHUNK = 10000;
  for (let i = 0; i < urls.length; i += CHUNK) {
    const batch = urls.slice(i, i + CHUNK);
    const r = await postBatch(key, batch);
    const n = Math.floor(i / CHUNK) + 1;
    console.log(`[indexnow] batch ${n}: ${batch.length} URLs -> HTTP ${r.status} ${r.body ? '(' + r.body + ')' : ''}`);
    // IndexNow: 200/202 = accepted, 422 = invalid URL list, 400 = malformed, 403 = key verification failed
  }
})();
