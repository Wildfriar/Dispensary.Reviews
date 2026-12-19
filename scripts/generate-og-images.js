#!/usr/bin/env node
// Generate 1200x630 OG social-share images for every city/trail page.
// Writes PNGs to site/img/og/<slug>-guide.png and <slug>-trail.png,
// then rewrites each page's og:image + twitter:image to point at its own file.
//
// Design: brand gradient card with the city name, subtitle (Guide or Trail),
// a gold accent bar, and the Dispensary.Reviews wordmark. All inline SVG —
// renders identically on any screen.
//
// Renders via headless Chrome screenshot. Chunked in parallel batches of 4.

const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const OUT = path.join(SITE, 'img', 'og');

const CHROME = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => fs.existsSync(p));
if (!CHROME) { console.error('Chrome not found'); process.exit(1); }

if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

function titleCase(slug) {
  return slug.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}
function cityFromPage(html, slug) {
  const m = html.match(/<title>([^<|]+?)\s+(?:Dispensary|Cannabis)/i);
  return (m ? m[1].trim() : titleCase(slug));
}

// 1200x630 card template — body is the card, no surrounding chrome
function cardHTML(city, kind) {
  const subtitle = kind === 'guide'
    ? 'Dispensary Guide &middot; 2027 Annual Edition'
    : 'Cannabis Trail &middot; Cultural Walking Guide';
  // Shrink font if the city name is long so it never wraps
  const nameLen = city.length;
  const nameSize = nameLen > 18 ? 96 : nameLen > 13 ? 120 : 148;
  return `<!doctype html><html><head><meta charset="utf-8">
<style>
*{margin:0;padding:0;box-sizing:border-box}
html,body{width:1200px;height:630px;overflow:hidden;font-family:'Inter','Segoe UI','Helvetica Neue',Arial,sans-serif;-webkit-font-smoothing:antialiased}
body{
  background:linear-gradient(135deg,#026873 0%,#023E73 100%);
  color:#fff;position:relative;padding:80px 90px;display:flex;flex-direction:column;justify-content:space-between;
}
.corner{position:absolute;top:0;right:0;width:360px;height:360px;background:radial-gradient(circle at 100% 0,rgba(255,190,11,.18) 0,transparent 70%)}
.bar{width:88px;height:10px;background:#FFBE0B;border-radius:5px;margin-bottom:28px}
.kind{font-size:28px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;opacity:.82;margin-bottom:18px;color:#FFBE0B}
.city{font-size:${nameSize}px;font-weight:800;letter-spacing:-2px;line-height:1;margin-bottom:28px}
.sub{font-size:30px;font-weight:500;opacity:.92;letter-spacing:.2px}
.foot{display:flex;align-items:center;justify-content:space-between;color:rgba(255,255,255,.88)}
.brand{font-size:28px;font-weight:700;letter-spacing:.6px}
.brand span{color:#FFBE0B}
.url{font-size:22px;opacity:.78;font-weight:500}
</style></head><body>
<div class="corner"></div>
<div>
  <div class="bar"></div>
  <div class="kind">${kind === 'guide' ? 'Annual City Guide' : 'Cultural Cannabis Trail'}</div>
  <div class="city">${city.replace(/</g,'&lt;')}</div>
  <div class="sub">${subtitle}</div>
</div>
<div class="foot">
  <div class="brand">Dispensary<span>.</span>Reviews</div>
  <div class="url">dispensary.reviews</div>
</div>
</body></html>`;
}

function screenshot(htmlPath, outPath) {
  return new Promise((resolve, reject) => {
    execFile(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-sandbox',
      '--window-size=1200,630',
      `--screenshot=${outPath}`,
      `file:///${htmlPath.replace(/\\/g,'/')}`,
    ], { timeout: 60000 }, (err) => err ? reject(err) : resolve());
  });
}

async function runBatch(items, concurrency = 4) {
  let i = 0;
  const workers = Array.from({length: concurrency}, async () => {
    while (i < items.length) {
      const idx = i++;
      const it = items[idx];
      const tmpHtml = path.join(os.tmpdir(), `og-${it.slug}-${it.kind}.html`);
      fs.writeFileSync(tmpHtml, it.html);
      try {
        await screenshot(tmpHtml, it.out);
        process.stdout.write('.');
      } catch (e) {
        console.error(`\nfail ${it.slug}/${it.kind}: ${e.message}`);
      } finally {
        try { fs.unlinkSync(tmpHtml); } catch {}
      }
    }
  });
  await Promise.all(workers);
  process.stdout.write('\n');
}

async function main() {
  const jobs = [];
  for (const kind of ['city', 'trail']) {
    const dir = path.join(SITE, kind);
    for (const slug of fs.readdirSync(dir)) {
      const indexPath = path.join(dir, slug, 'index.html');
      if (!fs.existsSync(indexPath)) continue;
      const html = fs.readFileSync(indexPath, 'utf8');
      const city = cityFromPage(html, slug);
      const kindKey = kind === 'city' ? 'guide' : 'trail';
      const outFile = path.join(OUT, `${slug}-${kindKey}.png`);
      jobs.push({ slug, kind: kindKey, html: cardHTML(city, kindKey), out: outFile, pagePath: indexPath });
    }
  }
  console.log(`Rendering ${jobs.length} OG images...`);
  await runBatch(jobs, 4);

  // Rewrite og:image + twitter:image in every page
  let updated = 0;
  for (const j of jobs) {
    let h = fs.readFileSync(j.pagePath, 'utf8');
    const ogUrl = `https://dispensary.reviews/img/og/${j.slug}-${j.kind}.png`;
    const before = h;
    if (/<meta\s+property="og:image"/i.test(h)) {
      h = h.replace(/<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
                    `<meta property="og:image" content="${ogUrl}">`);
    } else {
      // Insert a new og:image block after og:site_name (or og:title, or first og: tag)
      const insertion = `<meta property="og:image" content="${ogUrl}">\n<meta property="og:url" content="https://dispensary.reviews/${j.kind === 'guide' ? 'city' : 'trail'}/${j.slug}/">`;
      if (/<meta\s+property="og:site_name"[^>]*>/i.test(h)) {
        h = h.replace(/(<meta\s+property="og:site_name"[^>]*>)/i, `$1\n${insertion}`);
      } else if (/<meta\s+property="og:title"[^>]*>/i.test(h)) {
        h = h.replace(/(<meta\s+property="og:title"[^>]*>)/i, `$1\n${insertion}`);
      } else {
        h = h.replace('</head>', `${insertion}\n</head>`);
      }
    }
    if (!/og:image:width/.test(h)) {
      h = h.replace(/(<meta\s+property="og:image"[^>]*>)/,
        `$1\n<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">`);
    }
    // Add/replace twitter:image
    if (/twitter:image/.test(h)) {
      h = h.replace(/<meta\s+name="twitter:image"[^>]*>/i,
                    `<meta name="twitter:image" content="${ogUrl}">`);
    } else {
      h = h.replace(/(<meta\s+name="twitter:card"[^>]*>)/i,
                    `$1\n<meta name="twitter:image" content="${ogUrl}">`);
    }
    if (h !== before) { fs.writeFileSync(j.pagePath, h); updated++; }
  }
  console.log(`Updated og:image on ${updated} pages`);
}
main().catch(e => { console.error(e); process.exit(1); });
