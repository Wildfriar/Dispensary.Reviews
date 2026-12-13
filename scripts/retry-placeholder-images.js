// scripts/retry-placeholder-images.js
//
// Finds every listing currently serving a Cloudinary placeholder
// (featuredImageIsPlaceholder: true), re-tries downloading its
// original featuredImageOriginal URL, and if the fetch succeeds this
// time, replaces the placeholder with a real upload and clears the
// placeholder flag.
//
// Use this after the main migration, periodically, to keep improving
// real-image coverage. Safe to run any number of times.
//
// Env: MONGODB_URI, MONGODB_DB, CLOUDINARY_*
//
// Usage:
//   node -r dotenv/config scripts/retry-placeholder-images.js
//   node -r dotenv/config scripts/retry-placeholder-images.js --limit 100
//   node -r dotenv/config scripts/retry-placeholder-images.js --concurrency 10 --timeout 20000
//   node -r dotenv/config scripts/retry-placeholder-images.js --max-retries 3   # skip listings tried this many times
//
require('dotenv').config();
const { MongoClient } = require('mongodb');
const cloudinary = require('cloudinary').v2;
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const flag = (name, def) => {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return def;
  const next = args[i + 1];
  return next && !next.startsWith('--') ? next : true;
};
const LIMIT       = parseInt(flag('limit', 0), 10) || 0;
const CONCURRENCY = parseInt(flag('concurrency', 8), 10) || 8;
const TIMEOUT_MS  = parseInt(flag('timeout', 25000), 10) || 25000;
const MAX_RETRIES = parseInt(flag('max-retries', 5), 10) || 5;
const MAX_BYTES   = 8 * 1024 * 1024;
const PROGRESS_LOG = path.join(__dirname, '..', 'retry-placeholders.progress.log');

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key:    process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

const log = (...a) => {
  const line = `[${new Date().toISOString()}] ${a.join(' ')}`;
  console.log(line);
  try { fs.appendFileSync(PROGRESS_LOG, line + '\n'); } catch {}
};

async function fetchImage(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      redirect: 'follow',
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'image/avif,image/webp,image/apng,image/*,*/*;q=0.8',
      },
    });
    if (!r.ok) throw new Error(`http ${r.status}`);
    const ct = r.headers.get('content-type') || '';
    if (ct && !ct.startsWith('image/')) throw new Error(`not image: ${ct}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error(`too big: ${buf.length}`);
    if (buf.length < 500) throw new Error(`too small: ${buf.length}`);
    return buf;
  } finally {
    clearTimeout(t);
  }
}

function uploadBuffer(buf, publicId) {
  return new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(
      {
        public_id: publicId,
        folder: 'dispensary',
        overwrite: true,
        resource_type: 'image',
        format: 'webp',
        quality: 'auto:good',
        transformation: [{ width: 1200, height: 800, crop: 'limit' }],
      },
      (err, result) => (err ? reject(err) : resolve(result)),
    );
    stream.end(buf);
  });
}

async function retryOne(doc, col) {
  const url = doc.featuredImageOriginal;
  if (!url) return { ok: false, error: 'no original url' };
  try {
    const buf = await fetchImage(url);
    const result = await uploadBuffer(buf, doc.slug);
    await col.updateOne(
      { _id: doc._id },
      {
        $set: {
          featuredImage: result.secure_url,
          featuredImageMigratedAt: new Date(),
        },
        $unset: {
          featuredImageIsPlaceholder: '',
          featuredImageError: '',
        },
      },
    );
    return { ok: true, bytes: buf.length };
  } catch (e) {
    await col.updateOne(
      { _id: doc._id },
      {
        $set: { featuredImageError: e.message },
        $inc: { featuredImageRetryCount: 1 },
      },
    );
    return { ok: false, error: e.message };
  }
}

async function main() {
  const missing = ['MONGODB_URI','CLOUDINARY_CLOUD_NAME','CLOUDINARY_API_KEY','CLOUDINARY_API_SECRET'].filter(k => !process.env[k]);
  if (missing.length) { console.error('missing env:', missing.join(', ')); process.exit(1); }

  try { fs.writeFileSync(PROGRESS_LOG, ''); } catch {}

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const col = client.db(process.env.MONGODB_DB || 'dispensary_reviews').collection('listings');

  const query = {
    featuredImageIsPlaceholder: true,
    featuredImageOriginal: { $exists: true, $ne: '' },
    $or: [
      { featuredImageRetryCount: { $exists: false } },
      { featuredImageRetryCount: { $lt: MAX_RETRIES } },
    ],
  };
  const total = await col.countDocuments(query);
  log(`found ${total.toLocaleString()} placeholder listings to retry (concurrency=${CONCURRENCY}, timeout=${TIMEOUT_MS}ms, max-retries=${MAX_RETRIES}${LIMIT?`, limit=${LIMIT}`:''})`);
  if (!total) { await client.close(); return; }

  const q = col.find(query).project({ _id: 1, slug: 1, featuredImageOriginal: 1, featuredImageRetryCount: 1, state: 1 });
  if (LIMIT) q.limit(LIMIT);
  const docs = await q.toArray();
  const workTotal = docs.length;
  log(`loaded ${workTotal.toLocaleString()} listings, starting workers`);

  let done = 0, ok = 0, fail = 0, bytes = 0, idx = 0;
  const t0 = Date.now();

  async function worker() {
    while (idx < docs.length) {
      const doc = docs[idx++];
      const r = await retryOne(doc, col);
      done++;
      if (r.ok) { ok++; bytes += r.bytes; }
      else { fail++; }
      if (done % 25 === 0 || done === workTotal) {
        const sec = (Date.now() - t0) / 1000;
        const rate = done / sec;
        const eta = workTotal > done ? Math.round((workTotal - done) / rate) : 0;
        log(`progress ${done}/${workTotal} recovered=${ok} still-placeholder=${fail} ${(bytes/1024/1024).toFixed(1)}MB ${rate.toFixed(1)}/s eta=${eta}s`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const sec = (Date.now() - t0) / 1000;
  const totalPh = await col.countDocuments({ featuredImageIsPlaceholder: true });
  log(`DONE in ${sec.toFixed(0)}s · recovered=${ok} still-placeholder=${fail} · ${(bytes/1024/1024).toFixed(1)}MB uploaded`);
  log(`placeholders remaining in DB: ${totalPh.toLocaleString()}`);
  await client.close();
}

main().catch(e => { console.error(e); process.exit(1); });
