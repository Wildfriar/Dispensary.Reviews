#!/usr/bin/env node
// For every hemp_cbd_listings doc with a website: set logoUrl (Clearbit)
// and featuredImage (OG/Twitter image scraped from the site). Idempotent:
// skips docs already enriched unless --force.
//
// Usage:
//   node scripts/enrich-hemp-cbd-logos-og.js [--limit N] [--concurrency 20] [--go] [--force]
//
// Without --go, it's a dry run (prints progress, no DB writes).

require('dotenv').config();
const { MongoClient } = require('mongodb');

function arg(name, def) {
  const i = process.argv.indexOf('--' + name);
  if (i >= 0) {
    const next = process.argv[i + 1];
    return next && !next.startsWith('--') ? next : true;
  }
  return def;
}

const LIMIT = parseInt(arg('limit', 0)) || 0;
const CONC = parseInt(arg('concurrency', 20)) || 20;
const GO = !!arg('go', false);
const FORCE = !!arg('force', false);
const TIMEOUT_MS = 6000;

function hostname(url) {
  try { return new URL(url.startsWith('http') ? url : 'https://' + url).hostname.replace(/^www\./, ''); }
  catch { return null; }
}

function resolveUrl(maybeRel, base) {
  try { return new URL(maybeRel, base).toString(); } catch { return null; }
}

async function fetchWithTimeout(url, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; DispensaryReviewsBot/1.0; +https://dispensary.reviews/about)',
        'Accept': 'text/html,application/xhtml+xml',
      },
    });
    return res;
  } finally {
    clearTimeout(t);
  }
}

function extractOgImage(html, baseUrl) {
  // Prefer og:image, fall back to twitter:image, then first <img>
  const re1 = /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i;
  const re2 = /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i;
  const re3 = /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i;
  const re4 = /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image(?::src)?["']/i;
  for (const re of [re1, re2, re3, re4]) {
    const m = html.match(re);
    if (m && m[1]) {
      const abs = resolveUrl(m[1].trim(), baseUrl);
      if (abs && /^https?:\/\//i.test(abs)) return abs;
    }
  }
  return null;
}

async function enrichOne(doc) {
  const site = (doc.website || '').trim();
  const host = hostname(site);
  if (!host) return { _id: doc._id, logoUrl: null, featuredImage: null, note: 'bad-url' };

  // Logo is deterministic — no fetch needed
  const logoUrl = `https://logo.clearbit.com/${host}`;

  // OG image requires a fetch
  let featuredImage = null;
  let note = 'ok';
  try {
    const url = site.startsWith('http') ? site : 'https://' + site;
    const res = await fetchWithTimeout(url, TIMEOUT_MS);
    if (!res.ok) { note = `http-${res.status}`; }
    else {
      const contentType = res.headers.get('content-type') || '';
      if (!contentType.includes('text/html') && !contentType.includes('application/xhtml')) {
        note = 'not-html';
      } else {
        const html = (await res.text()).slice(0, 65536); // first 64 KB is plenty for meta tags
        featuredImage = extractOgImage(html, res.url);
        if (!featuredImage) note = 'no-og';
      }
    }
  } catch (e) {
    note = e.name === 'AbortError' ? 'timeout' : `err-${(e.message || 'unknown').slice(0, 40)}`;
  }

  return { _id: doc._id, logoUrl, featuredImage, note };
}

async function withConcurrency(items, conc, worker, onProgress) {
  const results = new Array(items.length);
  let idx = 0, done = 0;
  async function pump() {
    while (true) {
      const i = idx++;
      if (i >= items.length) return;
      results[i] = await worker(items[i]);
      done++;
      if (onProgress && done % 50 === 0) onProgress(done, items.length);
    }
  }
  await Promise.all(Array.from({ length: conc }, pump));
  if (onProgress) onProgress(done, items.length);
  return results;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'dispensary_reviews';
  if (!uri) throw new Error('MONGODB_URI missing');

  const client = new MongoClient(uri);
  await client.connect();
  const coll = client.db(dbName).collection('hemp_cbd_listings');

  const q = { website: { $exists: true, $ne: '' } };
  if (!FORCE) q.logoUrl = { $exists: false };

  const cursor = coll.find(q, { projection: { _id: 1, website: 1 } });
  let docs = await cursor.toArray();
  if (LIMIT) docs = docs.slice(0, LIMIT);
  console.log(`[enrich] target set: ${docs.length} docs (concurrency=${CONC}, force=${FORCE}, go=${GO})`);

  const t0 = Date.now();
  const results = await withConcurrency(docs, CONC, enrichOne, (d, t) => {
    const dt = (Date.now() - t0) / 1000;
    const rate = d / dt;
    const eta = (t - d) / rate;
    process.stdout.write(`\r  ${d}/${t}  ${rate.toFixed(1)}/s  eta ${Math.round(eta)}s          `);
  });
  console.log();

  // Stats
  const noteCounts = {};
  let hasOg = 0;
  for (const r of results) {
    noteCounts[r.note] = (noteCounts[r.note] || 0) + 1;
    if (r.featuredImage) hasOg++;
  }
  console.log(`[enrich] ${hasOg}/${results.length} featured images found (${(100 * hasOg / results.length).toFixed(1)}%)`);
  console.log(`[enrich] notes:`, noteCounts);

  if (!GO) {
    console.log(`\n[dry-run] no DB writes. Pass --go to persist.`);
    console.log(`\n[sample results]`);
    for (const r of results.slice(0, 10)) console.log(JSON.stringify(r));
    await client.close();
    return;
  }

  console.log(`\n[write] persisting ${results.length} updates…`);
  let written = 0;
  for (let i = 0; i < results.length; i += 500) {
    const chunk = results.slice(i, i + 500);
    const ops = chunk.map(r => ({
      updateOne: {
        filter: { _id: r._id },
        update: {
          $set: {
            logoUrl: r.logoUrl,
            featuredImage: r.featuredImage,
            featuredImageSource: r.featuredImage ? 'og-scrape' : '',
            logoSource: r.logoUrl ? 'clearbit' : '',
            enrichedAt: new Date(),
            enrichmentNote: r.note,
          },
        },
      },
    }));
    const res = await coll.bulkWrite(ops, { ordered: false });
    written += res.modifiedCount || 0;
    process.stdout.write(`\r  written ${Math.min(i + 500, results.length)}/${results.length}`);
  }
  console.log(`\n[write] done. modified=${written}`);
  await client.close();
}

main().catch(e => { console.error(e); process.exit(1); });
