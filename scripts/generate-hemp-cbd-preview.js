#!/usr/bin/env node
// Pulls docs from hemp_cbd_listings and renders a static preview page
// at site/hemp-cbd-preview/index.html.

require('dotenv').config();
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function card(d) {
  const site = d.website ? `<a href="${esc(d.website)}" target="_blank" rel="noopener">${esc(d.website)}</a>` : '<span class="muted">no website</span>';
  const tel = d.phone ? `<a href="tel:${esc(d.phone)}">${esc(d.phone)}</a>` : '<span class="muted">no phone</span>';
  const maps = d.lat != null && d.lon != null
    ? `<a href="https://www.google.com/maps?q=${d.lat},${d.lon}" target="_blank" rel="noopener">${d.lat}, ${d.lon}</a>`
    : '<span class="muted">no coords</span>';
  const cat = d.category || '<span class="muted">(uncategorized)</span>';
  const logo = d.logoUrl
    ? `<img class="logo" src="${esc(d.logoUrl)}" alt="${esc(d.name)} logo" loading="lazy" onerror="this.style.display='none'">`
    : '';
  const hero = d.featuredImage
    ? `<img class="hero" src="${esc(d.featuredImage)}" alt="${esc(d.name)}" loading="lazy" onerror="this.parentElement.classList.add('no-hero');this.remove()">`
    : '';
  return `<article class="card${d.featuredImage ? '' : ' no-hero'}">
  ${hero ? `<div class="hero-wrap">${hero}</div>` : ''}
  <header>
    ${logo}
    <div class="title">
      <h2>${esc(d.name)}</h2>
      <div class="chips">
        <span class="chip">${cat}</span>
        <span class="chip chip-rt">${esc(d.retailType)}</span>
        ${d.logoSource ? `<span class="chip chip-src">${esc(d.logoSource)}</span>` : ''}
      </div>
    </div>
  </header>
  <dl>
    <dt>Address</dt><dd>${esc(d.address1)}, ${esc(d.city)}, ${esc(d.state)} ${esc(d.zip)}</dd>
    <dt>Phone</dt><dd>${tel}</dd>
    <dt>Website</dt><dd>${site}</dd>
    <dt>Coords</dt><dd>${maps}</dd>
    <dt>Source</dt><dd>${esc(d.source)}</dd>
    <dt>External ID</dt><dd><code>${esc(d.externalId)}</code></dd>
    <dt>Rating</dt><dd>${d.rating ?? 0} (${d.reviewCount ?? 0} reviews)</dd>
    <dt>City peer count</dt><dd>${d.cityShopCount ?? ''}</dd>
    <dt>Imported</dt><dd>${esc(new Date(d.importedAt).toISOString())}</dd>
  </dl>
  ${d.description ? `<p class="desc"><strong>Editorial:</strong> ${esc(d.description)}</p>` : ''}
  ${d.nearbyShops ? `<p class="nearby"><strong>Nearby:</strong> ${esc(d.nearbyShops)}</p>` : ''}
  <details><summary>Raw document</summary><pre>${esc(JSON.stringify(d, null, 2))}</pre></details>
</article>`;
}

async function main() {
  const uri = process.env.MONGODB_URI;
  const dbName = process.env.MONGODB_DB || 'dispensary_reviews';
  if (!uri) throw new Error('MONGODB_URI missing');

  const client = new MongoClient(uri);
  await client.connect();
  const docs = await client.db(dbName).collection('hemp_cbd_listings').find({}).limit(10).toArray();
  await client.close();

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Hemp &amp; CBD preview — Dispensary.Reviews</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<style>
body{margin:0;background:#f7f8fa;color:#1a1f2e;font:16px/1.55 system-ui,-apple-system,Segoe UI,sans-serif;padding:32px 20px}
.wrap{max-width:900px;margin:0 auto}
h1{margin:0 0 8px;font-size:28px}
.sub{color:#5a6678;margin:0 0 24px}
.card{background:#fff;border:1px solid #e4e8ee;border-radius:12px;padding:20px 24px;margin:0 0 20px;box-shadow:0 1px 3px rgba(0,0,0,.03)}
.card header{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin:0 0 14px}
.card h2{margin:0;font-size:20px;flex:1}
.chip{display:inline-block;background:#eef2f7;color:#425066;font:600 11px/1 system-ui;padding:5px 10px;border-radius:999px;letter-spacing:.04em;text-transform:uppercase}
.chip-rt{background:#026873;color:#fff}
dl{display:grid;grid-template-columns:140px 1fr;gap:6px 14px;margin:0;font-size:14px}
dt{color:#5a6678;font-weight:600}
dd{margin:0}
.muted{color:#9aa3b2;font-style:italic}
.desc,.nearby{background:#f5f7fa;border-left:3px solid #026873;padding:10px 14px;border-radius:0 6px 6px 0;margin:14px 0 0;font-size:14px}
.nearby{border-left-color:#f2c94c}
details{margin-top:14px}
summary{cursor:pointer;color:#5a6678;font-size:13px;user-select:none}
pre{background:#1e2330;color:#d3dae7;padding:14px;border-radius:8px;font:12px/1.5 Menlo,Consolas,monospace;overflow:auto;max-height:400px;margin:10px 0 0}
code{background:#eef2f7;padding:2px 6px;border-radius:4px;font:12px Menlo,Consolas,monospace}
a{color:#026873}
</style>
</head>
<body>
<div class="wrap">
<h1>Hemp &amp; CBD preview</h1>
<p class="sub">${docs.length} record${docs.length === 1 ? '' : 's'} from <code>hemp_cbd_listings</code> (noindex). Imported ${new Date().toISOString().slice(0, 10)}.</p>
${docs.map(card).join('\n')}
</div>
</body>
</html>`;

  const outDir = path.join(__dirname, '..', 'site', 'hemp-cbd-preview');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  console.log(`wrote ${outDir}\\index.html with ${docs.length} docs`);
}

main().catch(e => { console.error(e); process.exit(1); });
