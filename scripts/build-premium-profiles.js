// scripts/build-premium-profiles.js
//
// Two steps for the Premium profile pages (site/js/premium.js):
//
//  1. import <dir>  Reads the research results (out-*.jsonl, see BRIEF.md). Downloads each
//                   logo/photo (store's own site only), uploads it to Cloudinary at
//                   dispensary/premium/<slug>/..., and saves listings.premiumProfile in Mongo.
//                   Dry run unless --apply.
//  2. json          Writes site/pp/<slug>.json for every Premium listing that has a
//                   premiumProfile (plus its verified weekly hours). Safe to re-run any time.
//
// Usage:
//   node scripts/build-premium-profiles.js import <dir> [--apply] [--concurrency 6]
//   node scripts/build-premium-profiles.js json
//   node scripts/build-premium-profiles.js import <dir> --tier select [--apply]
//       Select mode: logo + up to 3 photos only, uploaded to dispensary/select/<slug>/...,
//       saved as listings.selectProfile {logo, logoDark, photos, at, siteHost}. data.js picks
//       them up via scripts/inject-details-into-data.js (fields logo, lgd, pics).
//
// Env (from .env via dotenv): MONGODB_URI, MONGODB_DB, CLOUDINARY_CLOUD_NAME,
// CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET. Values are never printed.
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

const args = process.argv.slice(2);
const cmd = args[0];
const flag = (n, d) => { const i = args.indexOf('--' + n); if (i < 0) return d; const v = args[i + 1]; return v && !v.startsWith('--') ? v : true; };
const APPLY = !!flag('apply', false);
const CONC = parseInt(flag('concurrency', 6), 10) || 6;
const OUT_DIR = path.join(__dirname, '..', 'site', 'pp');
const TIER = flag('tier', 'premium') === 'select' ? 'select' : 'premium';
const MAXPH = TIER === 'select' ? 3 : 6;
const BLOCKED_HOSTS = /(^|\.)(localdatacdn\.com|leafly\.com|weedmaps\.com|yelp\.com|googleusercontent\.com|google\.com|gstatic\.com|fbcdn\.net|facebook\.com|instagram\.com|cdninstagram\.com|tripadvisor\.)/i;

const str = (v, max) => (typeof v === 'string' && v.trim()) ? v.trim().replace(/\s+/g, ' ').slice(0, max || 2000) : null;
const https = v => (typeof v === 'string' && /^https?:\/\//i.test(v.trim())) ? v.trim() : null;
const hostOf = u => { try { return new URL(u).host.toLowerCase(); } catch { return ''; } };

function readResults(dir) {
  const by = {};
  for (const f of fs.readdirSync(dir).filter(f => /^out-\d+\.jsonl$/.test(f)).sort()) {
    for (const line of fs.readFileSync(path.join(dir, f), 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { const r = JSON.parse(line); if (r && r.slug) by[r.slug] = r; } catch { /* skip bad line */ }
    }
  }
  return by;
}

// Normalise one research record into the stored premiumProfile shape (no images yet).
function shape(r) {
  const visit = {};
  for (const k of ['parking', 'walkIns', 'appointments', 'idPolicy', 'accessibility', 'consumption', 'pickup']) {
    const v = r.visit && str(r.visit[k], 160); if (v) visit[k] = v;
  }
  const lic = r.license && r.license.verified && str(r.license.number, 60)
    ? { n: str(r.license.number, 60), reg: str(r.license.regulator, 120), url: https(r.license.url) } : null;
  const social = {};
  for (const k of ['instagram', 'facebook', 'x', 'youtube']) { const u = r.social && https(r.social[k]); if (u && /^https:/.test(u)) social[k] = u; }
  const story = Array.isArray(r.story) ? r.story : (typeof r.story === 'string' ? r.story.split(/\n\s*\n|\n/) : []);
  const src = [];
  const seen = new Set();
  for (const [k, u] of Object.entries(r.sources || {})) {
    const h = https(typeof u === 'string' ? u : (u && u.url));
    if (h && !seen.has(h)) { seen.add(h); src.push({ t: hostOf(h).replace(/^www\./, '') + (k ? '' : ''), u: h }); }
  }
  return {
    story: story.map(p => str(p, 900)).filter(Boolean).slice(0, 4),
    storyTitle: str(r.storyTitle, 80),
    hl: (r.highlights || []).map(h => h && str(h.title, 40) && str(h.text, 160) ? { t: str(h.title, 40), x: str(h.text, 160) } : null).filter(Boolean).slice(0, 4),
    visit,
    lic,
    social,
    founded: Number.isInteger(r.founded) && r.founded > 1900 && r.founded <= 2026 ? r.founded : null,
    video: https(r.video),
    faqs: (r.faqs || []).map(f => f && str(f.q, 200) && str(f.a, 500) ? { q: str(f.q, 200), a: str(f.a, 500) } : null).filter(Boolean).slice(0, 4),
    src: src.slice(0, 12),
    notes: str(r.notes, 2000),
  };
}

async function fetchImage(url) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, redirect: 'follow', headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36', Accept: 'image/avif,image/webp,image/png,image/svg+xml,image/*;q=0.8' } });
    if (!r.ok) return { err: 'http ' + r.status };
    const ct = (r.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/')) return { err: 'not image: ' + ct.slice(0, 40) };
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 12 * 1024 * 1024) return { err: 'too large' };
    return { buf, ct };
  } catch (e) { return { err: e.name === 'AbortError' ? 'timeout' : 'fetch failed' }; }
  finally { clearTimeout(t); }
}

async function upload(cloudinary, buf, ct, publicId) {
  const dataUri = `data:${ct.split(';')[0]};base64,${buf.toString('base64')}`;
  const res = await cloudinary.uploader.upload(dataUri, { public_id: publicId, overwrite: true, resource_type: 'image', invalidate: true, colors: true });
  return res;
}

// True when a logo's main colours are near-white (it would vanish on a white page).
function isLight(res) {
  const cols = (res.colors || []).filter(([hex]) => /^#[0-9a-f]{6}$/i.test(hex));
  if (!cols.length) return false;
  let light = 0, total = 0;
  for (const [hex, pct] of cols) { const n = parseInt(hex.slice(1), 16), l = (0.2126 * (n >> 16) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255)) / 255; total += pct; if (l > 0.85) light += pct; }
  return total > 0 && light / total > 0.7;
}

// Cloudinary delivery URL with automatic format/quality and a sensible max width.
const deliver = (res, w) => res.secure_url.replace('/upload/', `/upload/f_auto,q_auto,c_limit,w_${w}/`);

async function importCmd(dir) {
  const by = readResults(dir);
  const slugs = Object.keys(by);
  console.log(`[premium] ${slugs.length} research records in ${dir}`);
  const cloudinary = require('cloudinary').v2;
  cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME, api_key: process.env.CLOUDINARY_API_KEY, api_secret: process.env.CLOUDINARY_API_SECRET, secure: true });
  for (const k of ['CLOUDINARY_CLOUD_NAME', 'CLOUDINARY_API_KEY', 'CLOUDINARY_API_SECRET', 'MONGODB_URI']) if (!process.env[k]) throw new Error('missing env ' + k);

  const c = new MongoClient(process.env.MONGODB_URI); await c.connect();
  const col = c.db(process.env.MONGODB_DB || 'dispensary_reviews').collection('listings');
  const docs = await col.find({ featureTier: TIER, slug: { $in: slugs } }, { projection: { slug: 1, website: 1 } }).toArray();
  const R = { premiumMatched: docs.length, logos: 0, photos: 0, rejected: [], withStory: 0, withLicense: 0, withHighlights: 0 };
  const ops = [];

  let i = 0;
  async function worker() {
    while (i < docs.length) {
      const doc = docs[i++]; const r = by[doc.slug]; const prof = shape(r);
      const siteHost = hostOf(doc.website || '').replace(/^www\./, '');
      const okImg = u => u && !BLOCKED_HOSTS.test(hostOf(u)) && !/^data:/i.test(u);
      // logo
      let logo = null, logoDark = false;
      if (okImg(https(r.logo))) {
        if (!APPLY) logo = '(dry-run)';
        else {
          const f = await fetchImage(r.logo);
          if (f.buf) { try { const up = await upload(cloudinary, f.buf, f.ct, `dispensary/${TIER}/${doc.slug}/logo`); logo = deliver(up, 240).replace('/upload/f_auto,', '/upload/f_png,'); logoDark = isLight(up); R.logos++; } catch (e) { R.rejected.push({ slug: doc.slug, url: r.logo, why: 'upload: ' + (e.message || '').slice(0, 80) }); } }
          else R.rejected.push({ slug: doc.slug, url: r.logo, why: f.err });
        }
      }
      // photos
      const photos = [];
      let n = 0;
      for (const p of (r.photos || []).slice(0, 6)) {
        if (photos.length >= MAXPH) break;
        const u = https(p && p.url);
        if (!okImg(u)) { if (u) R.rejected.push({ slug: doc.slug, url: u, why: 'blocked host' }); continue; }
        const k = ['storefront', 'interior', 'team', 'brand', 'other'].includes(p.kind) ? p.kind : 'other';
        const cap = str(p.caption, 60) || '';
        if (!APPLY) { photos.push({ u: '(dry-run)', c: cap, k, from: u }); continue; }
        const f = await fetchImage(u);
        if (!f.buf) { R.rejected.push({ slug: doc.slug, url: u, why: f.err }); continue; }
        if (/svg/.test(f.ct)) { R.rejected.push({ slug: doc.slug, url: u, why: 'svg photo' }); continue; }
        try {
          const up = await upload(cloudinary, f.buf, f.ct, `dispensary/${TIER}/${doc.slug}/photo-${++n}`);
          if ((up.width || 0) < 400 || (up.height || 0) < 250) { R.rejected.push({ slug: doc.slug, url: u, why: `too small ${up.width}x${up.height}` }); await cloudinary.uploader.destroy(up.public_id).catch(() => {}); n--; continue; }
          photos.push({ u: deliver(up, 1400), c: cap, k, from: u, pageUrl: https(p.pageUrl) });
          R.photos++;
        } catch (e) { n--; R.rejected.push({ slug: doc.slug, url: u, why: 'upload: ' + (e.message || '').slice(0, 80) }); }
      }
      if (prof.story.length) R.withStory++;
      if (prof.lic) R.withLicense++;
      if (prof.hl.length) R.withHighlights++;
      const set = TIER === 'select'
        ? { selectProfile: { logo, logoDark, photos: photos.map(({ u, c, k, from, pageUrl }) => ({ u, c, k, from, pageUrl })), at: new Date(), siteHost } }
        : { premiumProfile: { ...prof, logo, logoDark, photos, at: new Date(), siteHost } };
      ops.push({ updateOne: { filter: { _id: doc._id }, update: { $set: { ...set, updatedAt: new Date() } } } });
      process.stdout.write(`\r[premium] ${ops.length}/${docs.length}`);
    }
  }
  await Promise.all(Array.from({ length: CONC }, worker));
  console.log('');
  if (APPLY && ops.length) {
    const w = await col.bulkWrite(ops, { ordered: false });
    console.log(`[premium] mongo matched=${w.matchedCount} modified=${w.modifiedCount}`);
  }
  console.log('[premium] summary', JSON.stringify({ ...R, rejected: R.rejected.length }, null, 1));
  fs.writeFileSync(path.join(dir, 'import-report.json'), JSON.stringify(R, null, 1));
  console.log(`[premium] report -> ${path.join(dir, 'import-report.json')}${APPLY ? '' : '  (dry run: nothing uploaded or written; add --apply)'}`);
  await c.close();
}

async function jsonCmd() {
  const c = new MongoClient(process.env.MONGODB_URI); await c.connect();
  const col = c.db(process.env.MONGODB_DB || 'dispensary_reviews').collection('listings');
  const docs = await col.find({ featureTier: 'premium', premiumProfile: { $exists: true } }, { projection: { slug: 1, premiumProfile: 1, hoursWeekly: 1, hoursNote: 1 } }).toArray();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const keep = new Set(['demo-premium-preview.json']);
  const month = d => new Date(d).toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  for (const d of docs) {
    const p = d.premiumProfile;
    const out = {
      logo: p.logo && /^https:/.test(p.logo) ? p.logo : null, logoDark: !!p.logoDark,
      photos: (p.photos || []).filter(x => /^https:/.test(x.u)).map(x => ({ u: x.u, c: x.c, k: x.k })),
      storyTitle: p.storyTitle || null, story: p.story || [], hl: p.hl || [], visit: p.visit || {},
      lic: p.lic || null, social: p.social || {}, founded: p.founded || null, video: p.video || null, faqs: p.faqs || [],
      hw: d.hoursWeekly || null, hnote: d.hoursNote || null, src: p.src || [], at: p.at ? month(p.at) : null,
    };
    fs.writeFileSync(path.join(OUT_DIR, d.slug + '.json'), JSON.stringify(out));
    keep.add(d.slug + '.json');
  }
  let removed = 0;
  for (const f of fs.readdirSync(OUT_DIR)) if (f.endsWith('.json') && !keep.has(f)) { fs.unlinkSync(path.join(OUT_DIR, f)); removed++; }
  console.log(`[premium] wrote ${docs.length} profile files to site/pp (removed ${removed} stale)`);
  await c.close();
}

(async () => {
  if (cmd === 'import' && args[1]) await importCmd(args[1]);
  else if (cmd === 'json') await jsonCmd();
  else { console.log('usage: build-premium-profiles.js import <dir> [--apply] | json'); process.exit(1); }
})().catch(e => { console.error('[premium] failed:', e.message); process.exit(1); });
