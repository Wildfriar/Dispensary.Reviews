#!/usr/bin/env node
// Last HTML step of the build.
// 1. Puts real content into the homepage's <main id="app">: the same hero the
//    app renders, plus links to every state, guide and trail. The app replaces
//    it once data.js has loaded, so crawlers and slow connections no longer get
//    an empty page. Runs after the state and checkout pages have been copied
//    from dist/index.html, so they do not inherit it.
// 2. Adds Open Graph tags to indexable pages that lack them.
const fs = require('fs');
const path = require('path');

const DIST = path.join(__dirname, '..', 'dist');
const HOME = path.join(DIST, 'index.html');
const SITE = 'https://dispensary.reviews';
const esc = s => String(s).replace(/&(?![a-z#0-9]+;)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const die = m => { console.error('[home-static] ' + m); process.exit(1); };

let home = fs.readFileSync(HOME, 'utf8');
const D = JSON.parse(fs.readFileSync(path.join(DIST, 'data.js'), 'utf8').match(/window\.__DATA=(\{[\s\S]*\});?\s*$/)[1]);

const hs = home.indexOf('<section class="hero">');
const he = home.indexOf('</section>', hs);
if (hs < 0 || he < 0) die('hero template not found');
const hero = home.slice(hs, he + 10).replace('${stateOpts}', D.states.map(s => `<option value="${s.c}">${esc(s.n)}</option>`).join(''));
if (hero.includes('${')) die('hero template has a placeholder this script does not fill');

// Link text comes from each page's own title: "Denver Dispensary Guide 2027 | ..." -> "Denver".
const pages = kind => fs.readdirSync(path.join(DIST, kind)).filter(d => fs.existsSync(path.join(__dirname, '..', 'site', kind, d, 'index.html')))
  .map(d => {
    const h = fs.readFileSync(path.join(DIST, kind, d, 'index.html'), 'utf8');
    const t = (h.match(/<title>([^<|]*)/) || [])[1] || d;
    return `<li><a href="/${kind}/${d}/">${t.trim()}</a></li>`;
  }).join('');
const list = items => `<ul style="columns:200px;padding-left:20px;line-height:1.8">${items}</ul>`;
const body = `<main id="app"><div class="wrap">${hero}
<h2>Browse dispensaries by state</h2>${list(D.states.map(s => `<li><a href="/dispensaries/${s.c.toLowerCase()}/">${esc(s.n)}</a></li>`).join(''))}
<h2>City dispensary guides</h2>${list(pages('city'))}
<h2>Cannabis trails</h2>${list(pages('trail'))}
<h2>Dispensary data and laws</h2>${list('<li><a href="/licensed-dispensaries-by-state/">Licensed dispensaries by state</a></li><li><a href="/state-laws/">Cannabis laws by state</a></li><li><a href="/how-it-works/">Dispensary types explained</a></li><li><a href="/for-dispensaries/">List your dispensary</a></li>')}
</div></main>`;
const APP = /<main id="app">[\s\S]*?<\/main>/;
if (!APP.test(home)) die('<main id="app"> not found');
fs.writeFileSync(HOME, home.replace(APP, () => body));

let og = 0;
(function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { walk(p); continue; }
    if (e.name !== 'index.html') continue;
    const h = fs.readFileSync(p, 'utf8');
    if (/<meta name="robots" content="noindex/.test(h) || !/<\/head>/i.test(h)) continue;
    const title = (h.match(/<title>([^<]*)/i) || [])[1];
    const desc = (h.match(/<meta name="description" content="([^"]*)"/i) || [])[1];
    const url = (h.match(/<link rel="canonical" href="([^"]*)"/i) || [])[1];
    const add = [];
    const need = (prop, val) => { if (val && !h.includes(`property="${prop}"`)) add.push(`<meta property="${prop}" content="${val}">`); };
    need('og:title', title); need('og:description', desc); need('og:url', url);
    const own = p.replace(/\\/g, '/').match(/\/(city|trail)\/([^/]+)\/index\.html$/);
    const card = own && `/img/og/${own[2]}-${own[1] === 'city' ? 'guide' : 'trail'}.png`;
    need('og:image', SITE + (card && fs.existsSync(path.join(DIST, card)) ? card : '/img/og/default-guide.png'));
    if (!add.length) continue;
    fs.writeFileSync(p, h.replace(/<\/head>/i, () => add.join('\n') + '\n</head>'));
    og++;
  }
})(DIST);
console.log(`[home-static] homepage content written; Open Graph tags added to ${og} pages`);
