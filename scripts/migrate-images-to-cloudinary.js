// scripts/migrate-images-to-cloudinary.js
//
// Walks the listings collection, downloads each featuredImage, uploads
// it to Cloudinary at dispensary/<slug>, and updates Mongo's
// featuredImage to the Cloudinary secure_url.
//
// Safe to re-run: any listing whose featuredImage already points at
// res.cloudinary.com is skipped.
//
// Env (loaded from .env via dotenv):
//   MONGODB_URI, MONGODB_DB
//   CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET
//
// Usage:
//   node -r dotenv/config scripts/migrate-images-to-cloudinary.js
//   node -r dotenv/config scripts/migrate-images-to-cloudinary.js --limit 25     # test batch
//   node -r dotenv/config scripts/migrate-images-to-cloudinary.js --dry-run
//   node -r dotenv/config scripts/migrate-images-to-cloudinary.js --concurrency 20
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
const CONCURRENCY = parseInt(flag('concurrency', 10), 10) || 10;
const DRY_RUN     = !!flag('dry-run', false);
const TIMEOUT_MS  = parseInt(flag('timeout', 20000), 10) || 20000;
const MAX_BYTES   = 8 * 1024 * 1024; // 8 MB per image, skip larger
const PROGRESS_LOG = path.join(__dirname, '..', 'migrate-images.progress.log');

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
        'User-Agent': 'Mozilla/5.0 (compatible; DispensaryReviewsBot/1.0; +https://dispensary.reviews)',
        'Accept': 'image/*,*/*;q=0.8',
      },
    });
    if (!r.ok) throw new Error(`http ${r.status}`);
    const len = parseInt(r.headers.get('content-length') || '0', 10);
    if (len && len > MAX_BYTES) throw new Error(`too big: ${len}`);
    const ct = r.headers.get('content-type') || '';
    if (ct && !ct.startsWith('image/')) throw new Error(`not image: ${ct}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > MAX_BYTES) throw new Error(`too big: ${buf.length}`);
    if (buf.length < 100) throw new Error(`too small: ${buf.length}`);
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

const PLACEHOLDER_BASE = 'https://res.cloudinary.com/' + (process.env.CLOUDINARY_CLOUD_NAME || '') + '/image/upload/dispensary/placeholders/';
const PLACEHOLDERS = ['s1','s2','s3','s4','s5','s6','s7','s8'];
const USE_FALLBACK = !!flag('fallback', false);

function placeholderFor(slug) {
  let h = 0;
  for (let i = 0; i < slug.length; i++) h = ((h << 5) - h + slug.charCodeAt(i)) | 0;
  const pick = PLACEHOLDERS[Math.abs(h) % PLACEHOLDERS.length];
  return PLACEHOLDER_BASE + pick + '.webp';
}

async function migrateOne(doc, col) {
  const url = doc.featuredImage;
  try {
    const buf = await fetchImage(url);
    const result = await uploadBuffer(buf, doc.slug);
    if (!DRY_RUN) {
      await col.updateOne(
        { _id: doc._id },
        { $set: { featuredImage: result.secure_url, featuredImageOriginal: url, featuredImageMigratedAt: new Date() } },
      );
    }
    return { ok: true, bytes: buf.length, url: result.secure_url };
  } catch (e) {
    if (USE_FALLBACK && !DRY_RUN) {
      const ph = placeholderFor(doc.slug);
      await col.updateOne(
        { _id: doc._id },
        { $set: {
            featuredImage: ph,
            featuredImageOriginal: url,
            featuredImageMigratedAt: new Date(),
            featuredImageIsPlaceholder: true,
            featuredImageError: e.message,
            featuredImageRetryCount: (doc.featuredImageRetryCount || 0) + 1,
        } },
      );
      return { ok: false, error: e.message, fallback: true };
    }
    return { ok: false, error: e.message };
  }
}

async function main() {
  const missing = ['MONGODB_URI', 'CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET']
    .filter(k => !process.env[k]);
  if (missing.length) { console.error('missing env:', missing.join(', ')); process.exit(1); }

  // Fresh log
  try { fs.writeFileSync(PROGRESS_LOG, ''); } catch {}

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const col = client.db(process.env.MONGODB_DB || 'dispensary_reviews').collection('listings');

  const query = {
    featuredImage: { $regex: '^https?://', $exists: true },
    $expr: { $not: { $regexMatch: { input: '$featuredImage', regex: 'res\\.cloudinary\\.com' } } },
  };
  const total = await col.countDocuments(query);
  log(`found ${total.toLocaleString()} listings to migrate (concurrency=${CONCURRENCY}${LIMIT?`, limit=${LIMIT}`:''}${DRY_RUN?', DRY RUN':''})`);

  log('preloading work list…');
  const q = col.find(query).project({ _id: 1, slug: 1, featuredImage: 1, name: 1, state: 1 });
  if (LIMIT) q.limit(LIMIT);
  const docs = await q.toArray();
  const workTotal = docs.length;
  log(`loaded ${workTotal.toLocaleString()} listings, starting workers`);

  let done = 0, ok = 0, fail = 0, fb = 0, bytes = 0, idx = 0;
  const failures = [];
  const t0 = Date.now();

  async function worker() {
    while (idx < docs.length) {
      const doc = docs[idx++];
      const r = await migrateOne(doc, col);
      done++;
      if (r.ok) { ok++; bytes += r.bytes; }
      else { fail++; if (r.fallback) fb++; failures.push({ slug: doc.slug, state: doc.state, url: doc.featuredImage, error: r.error, fallback: !!r.fallback }); }
      if (done % 25 === 0 || done === workTotal) {
        const sec = (Date.now() - t0) / 1000;
        const rate = done / sec;
        const eta = workTotal > done ? Math.round((workTotal - done) / rate) : 0;
        log(`progress ${done}/${workTotal} ok=${ok} fail=${fail} fallback=${fb} ${(bytes/1024/1024).toFixed(1)}MB ${rate.toFixed(1)}/s eta=${eta}s`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, worker));

  const sec = (Date.now() - t0) / 1000;
  log(`DONE in ${sec.toFixed(0)}s · ok=${ok} fail=${fail} fallback=${fb} total=${done} · ${(bytes/1024/1024).toFixed(1)}MB uploaded`);
  if (failures.length) {
    const failPath = path.join(__dirname, '..', 'migrate-images.failures.json');
    fs.writeFileSync(failPath, JSON.stringify(failures, null, 2));
    log(`failures written to ${failPath}`);
  }
  await client.close();
}

main().catch(e => { console.error(e); process.exit(1); });
