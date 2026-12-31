#!/usr/bin/env node
// Adds a linked list of the city's stores to each full city guide in dist/,
// after the table of contents. Runs at build time from data.js, so the list
// follows the directory and the guide source files stay as written.
const fs = require('fs');
const path = require('path');
const { CITIES_BY_STATE, CITY_ALIAS } = require('./generate-region-pages.js');

const DIST = path.join(__dirname, '..', 'dist');
const MAX = 60, OPEN = 24; // the rest sit in a collapsed block so long lists don't bury the guide
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const D = JSON.parse(fs.readFileSync(path.join(DIST, 'data.js'), 'utf8').match(/window\.__DATA=(\{[\s\S]*\});?\s*$/)[1]);

const byCity = new Map();
for (const l of D.listings) {
  const k = `${l.s}|${slug(l.c)}`;
  if (!byCity.has(k)) byCity.set(k, []);
  byCity.get(k).push(l);
}
const names = Object.fromEntries(D.states.map(s => [s.c, s.n]));

let done = 0; const none = [], noAnchor = [];
for (const [st, cities] of Object.entries(CITIES_BY_STATE)) for (const c of new Set(cities)) {
  const dir = CITY_ALIAS[`${st}:${c}`] || c;
  const file = path.join(DIST, 'city', dir, 'index.html');
  // Skip cities without a full guide of their own.
  if (!fs.existsSync(file) || !fs.existsSync(path.join(__dirname, '..', 'site', 'city', dir, 'index.html'))) continue;
  const stores = (byCity.get(`${st}|${c}`) || []).sort((a, b) => (b.prem || 0) - (a.prem || 0) || a.n.localeCompare(b.n));
  if (!stores.length) { none.push(dir); continue; }
  let h = fs.readFileSync(file, 'utf8');
  if (h.includes('id="store-list"')) continue;
  const toc = h.indexOf('<div class="toc"');
  // Guides without a contents block: after the hero section instead.
  const end = h.indexOf('</section>', toc < 0 ? h.indexOf('<section') : toc);
  if (end < 0) { noAnchor.push(dir); continue; }
  const city = stores[0].c, state = names[st] || st, shown = stores.slice(0, MAX);
  const more = stores.length > shown.length ? `Showing ${shown.length} of ${stores.length}. ` : '';
  const item = l => `<li><a href="/dispensary/${esc(l.id)}/">${esc(l.n)}</a>${l.a ? ` <span style="color:#5b5b54;font-size:13px">${esc(l.a)}</span>` : ''}</li>`;
  const list = ls => `<ul style="columns:260px;padding-left:20px;line-height:1.8">${ls.map(item).join('')}</ul>`;
  const html = `\n<section class="sec narrow" id="store-list"><h2>${esc(city)} dispensaries in our directory</h2>
<p>${stores.length} ${esc(city)} ${stores.length === 1 ? 'store is' : 'stores are'} listed. ${more}Confirm a store&rsquo;s license and hours before you visit. <a href="/dispensaries/${st.toLowerCase()}/">See all ${esc(state)} dispensaries</a>.</p>
${list(shown.slice(0, OPEN))}${shown.length > OPEN ? `<details><summary style="cursor:pointer;font-weight:600">Show ${shown.length - OPEN} more</summary>${list(shown.slice(OPEN))}</details>` : ''}</section>`;
  h = h.slice(0, end + 10) + html + h.slice(end + 10);
  fs.writeFileSync(file, h);
  done++;
}
console.log(`[guide-stores] store lists added to ${done} guides; no stores: ${none.join(', ') || 'none'}; no place found: ${noAnchor.join(', ') || 'none'}`);
if (noAnchor.length) process.exitCode = 1;
