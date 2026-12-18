// scripts/generate-city-pdfs.js
//
// Prints the two PDF editions for a city's Guide and/or Trail with headless Chrome:
//   site/city/<slug>/<slug>-dispensary-guide-2027.pdf   + <slug>-dispensary-guide-walker.pdf
//   site/trail/<slug>/<slug>-cannabis-trail-2027.pdf    + <slug>-cannabis-trail-walker.pdf
// "Full" = the page as printed. "Walker" = a pocket edition: maps, photos, embeds,
// interactive tools and the Save/Listen/Print block are dropped, text kept.
//
// Usage: node scripts/generate-city-pdfs.js <slug> [<slug> ...] [--only guide|trail]
// Needs a built dist/ (node scripts/build.js) and Chrome installed.
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFile } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const CHROME = process.env.CHROME_PATH || [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].find(p => fs.existsSync(p));

const WALKER_CSS = `<style id="walker-pdf">
.leaflet-container,[id$="map"],.mapc,iframe,video,img,picture,#compare-tool,.hero svg,.hero-map,.save-listen,#save-listen,.slp,.print-hide,nav.toc a[href^="#"]+a{display:none!important}
@page{margin:11mm}html,body{font-size:11px!important;line-height:1.42!important}
section,.sec,.band,.wrap{padding-top:8px!important;padding-bottom:8px!important;margin-top:0!important;margin-bottom:6px!important;min-height:0!important}
h1{font-size:24px!important}h2{font-size:17px!important;margin:6px 0!important}h3{font-size:13.5px!important;margin:4px 0!important}p,li{margin:3px 0!important}
.card,.prof,.tev,article{padding:8px 10px!important;box-shadow:none!important}svg:not(.keep){display:none!important}
section{break-inside:auto}h2,h3{break-after:avoid}
/* pocket edition: two text columns; the reference library stays in the full edition */
body{column-count:2;column-gap:16px;column-rule:1px solid #ddd}header,footer,nav,.hero{column-span:all}
#refs,#references,section.refs,.reflib,[id*="reference"]{display:none!important}
table{font-size:10px!important}
</style>`;

const MIME = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.pdf': 'application/pdf' };
function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, rsp) => {
      let p = decodeURIComponent(req.url.split('?')[0]);
      let f = path.join(DIST, p);
      if (p.startsWith('/__walker/')) f = path.join(os.tmpdir(), 'dr-walker', p.slice('/__walker/'.length));
      if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
      if (!fs.existsSync(f)) { rsp.writeHead(404); return rsp.end(); }
      rsp.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream' });
      fs.createReadStream(f).pipe(rsp);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

// Async on purpose: the page server above runs in this same process, so a blocking
// execFileSync would deadlock (Chrome waits for pages the blocked server can't send).
function print(url, out) {
  return new Promise((res, rej) => execFile(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--run-all-compositor-stages-before-draw',
    '--virtual-time-budget=15000', `--print-to-pdf=${out}`, url], { timeout: 180000 }, err => {
    if (err && !fs.existsSync(out)) return rej(err);
    const b = fs.readFileSync(out).toString('latin1');
    res((b.match(/\/Type\s*\/Page[^s]/g) || []).length);
  }));
}

(async () => {
  const args = process.argv.slice(2);
  const only = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
  const slugs = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--only');
  if (!slugs.length) { console.error('usage: node scripts/generate-city-pdfs.js <slug> [...] [--only guide|trail]'); process.exit(1); }
  if (!CHROME) throw new Error('Chrome not found; set CHROME_PATH');
  if (!fs.existsSync(DIST)) throw new Error('dist/ missing: run node scripts/build.js first');
  fs.mkdirSync(path.join(os.tmpdir(), 'dr-walker'), { recursive: true });
  const srv = await serve(); const base = `http://127.0.0.1:${srv.address().port}`;
  try {
    for (const slug of slugs) {
      for (const [kind, dir, stem] of [['guide', 'city', 'dispensary-guide'], ['trail', 'trail', 'cannabis-trail']]) {
        if (only && only !== kind) continue;
        const page = path.join(DIST, dir, slug, 'index.html');
        if (!fs.existsSync(page)) { console.log(`[pdf] skip ${dir}/${slug}: not built`); continue; }
        const outDir = path.join(ROOT, 'site', dir, slug);
        const full = path.join(outDir, `${slug}-${stem}-2027.pdf`);
        const walker = path.join(outDir, `${slug}-${stem}-walker.pdf`);
        const nFull = await print(`${base}/${dir}/${slug}/`, full);
        // Walker: same page with the pocket-edition stylesheet injected (relative URLs kept via <base>).
        const html = fs.readFileSync(page, 'utf8').replace('</head>', `<base href="/${dir}/${slug}/">${WALKER_CSS}</head>`);
        const tmp = `${dir}-${slug}.html`;
        fs.writeFileSync(path.join(os.tmpdir(), 'dr-walker', tmp), html);
        const nWalk = await print(`${base}/__walker/${tmp}`, walker);
        console.log(`[pdf] ${dir}/${slug}: full ${nFull} pages (${Math.round(fs.statSync(full).size / 1024)}KB), walker ${nWalk} pages (${Math.round(fs.statSync(walker).size / 1024)}KB)`);
      }
    }
  } finally { srv.close(); }
})().catch(e => { console.error(e); process.exit(1); });
