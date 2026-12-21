#!/usr/bin/env node
// Generate one static HTML page per premium/select listing at
// site/dispensary/<id>/index.html. Each page carries LocalBusiness and
// BreadcrumbList JSON-LD derived from the listing record in site/data.js,
// a Leaflet map at the listing's lat/lng, and links back to the city Guide
// and state explore page. Templates match the Premium / Select prototypes
// used by the SPA, so static pages, SPA clicks, and SSR all look alike.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const OUT = path.join(SITE, 'dispensary');
const ORIGIN = 'https://dispensary.reviews';

const raw = fs.readFileSync(path.join(SITE, 'data.js'), 'utf8')
  .replace(/^window\.__DATA\s*=\s*/, '')
  .replace(/;\s*$/, '');
const DATA = JSON.parse(raw);
const STATES = Object.fromEntries(DATA.states.map(s => [s.c, s.n]));

const TYPE_LABEL = { rec: 'Recreational', med: 'Medical', hemp: 'Hemp/CBD' };
const DOW = [['mon', 'Mon'], ['tue', 'Tue'], ['wed', 'Wed'], ['thu', 'Thu'], ['fri', 'Fri'], ['sat', 'Sat'], ['sun', 'Sun']];
const DN_FULL = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function jsonEsc(s) { return String(s == null ? '' : s).replace(/</g, '\\u003c'); }

function hoursSpec(hw) {
  if (!hw) return [];
  const out = [];
  for (const [k] of DOW) {
    const v = hw[k]; if (!v) continue;
    const [open, close] = v.split('-');
    out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: DN_FULL[k], opens: open, closes: close });
  }
  return out;
}

function fmtTime(t) {
  const m = String(t).match(/^(\d{1,2}):?(\d{0,2})/);
  if (!m) return t;
  let h = +m[1]; const mm = m[2] ? +m[2] : 0;
  if (h === 24) h = 0;
  const ap = h >= 12 ? 'PM' : 'AM', hh = h % 12 || 12;
  return hh + (mm ? ':' + String(mm).padStart(2, '0') : '') + ' ' + ap;
}

function fmtPhone(v) {
  const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || '');
}

function hoursRows(hw) {
  if (!hw) return null;
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const rows = [];
  for (const d of order) {
    const v = hw[d];
    const last = rows[rows.length - 1];
    if (last && last.v === v) last.to = d;
    else rows.push({ from: d, to: d, v });
  }
  return rows.map(r => {
    const label = DN_FULL[r.from] + (r.to !== r.from ? ' \u2013 ' + DN_FULL[r.to] : '');
    let val;
    if (!r.v || r.v === 'closed') val = 'Closed';
    else if (r.v === '00:00-24:00') val = 'Open 24 hours';
    else {
      const parts = String(r.v).split('-');
      val = parts.length === 2 ? fmtTime(parts[0]) + ' \u2013 ' + fmtTime(parts[1]) : r.v;
    }
    return { label, val };
  });
}

function initialsOf(name) {
  return (name || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/)
    .filter(w => w && !/^(the|of|and|dispensary|cannabis|co)$/i.test(w))
    .slice(0, 2).map(w => w[0].toUpperCase()).join('') || (name || '?')[0];
}

function hostOf(u) {
  try { return new URL((u || '').startsWith('http') ? u : 'https://' + u).host.replace(/^www\./, ''); }
  catch { return u; }
}

function telHref(v) { return 'tel:' + String(v || '').replace(/[^+\d]/g, ''); }
function safeUrl(u) { try { const x = new URL(u); return x.protocol === 'https:' ? u : ''; } catch { return ''; } }

// --------- shared chrome ---------
const HEADER_HTML = `<header class="dr-top"><div class="dr-wrap"><a class="dr-brand" href="/"><span class="dr-mark">DISPENSARY</span><span class="dr-dot">.reviews</span></a><nav class="dr-nav"><a href="/#explore">Explore</a><a href="/#how-it-works">How It Works</a><a href="/#state-laws">Laws</a><a href="/#for-dispensaries">For Dispensaries</a></nav></div></header>`;

function footerHtml(stateName, stateCode) {
  return `<footer class="dr-foot"><div class="dr-wrap"><strong>DISPENSARY.REVIEWS</strong><p><a href="/">Directory home</a> \u00b7 <a href="/#explore-${esc(stateCode.toLowerCase())}">${esc(stateName)} directory</a> \u00b7 Adult-use information \u00b7 21+</p><p>Keep cannabis away from children. Do not drive under the influence.</p><p>\u00a9 2026 Mystic Ventures, LLC \u00b7 <a href="/legal/privacy/">Privacy</a> \u00b7 <a href="/legal/terms/">Terms</a></p></div></footer>`;
}

const BASE_CSS = `
*{box-sizing:border-box}body{margin:0;background:#fff;color:#303022;font:16px/1.55 Arial,Helvetica,sans-serif}a{color:inherit;text-decoration:none}a:hover{text-decoration:underline}img{max-width:100%;display:block}
.dr-wrap{max-width:1240px;margin:auto;padding:0 26px}
.dr-top{background:#fff;box-shadow:0 3px 9px #00000018}.dr-top .dr-wrap{min-height:76px;display:flex;align-items:center;justify-content:space-between;gap:22px}
.dr-brand{font:900 20px/1 Arial,Helvetica,sans-serif;letter-spacing:-.6px;color:#303022;background:#ffbd12;padding:9px 13px;border-radius:6px;white-space:nowrap}
.dr-brand .dr-dot{color:#205d42;margin-left:2px}
.dr-nav{display:flex;gap:22px;font-size:14px}.dr-nav a{color:#303022;font-weight:500}
.dr-crumb{font-size:14px;color:#71716b;padding:24px 0}.dr-crumb a{color:#71716b}
.dr-foot{background:#f8f8f5;border-top:1px solid #e4e4de;padding:28px 0;color:#64645e;font-size:12px;margin-top:40px}.dr-foot strong{color:#303022;font-size:14px}.dr-foot p{margin:7px 0}.dr-foot a{color:#64645e}
@media(max-width:1050px){.dr-nav{display:none}}
@media(max-width:760px){.dr-wrap{padding:0 15px}.dr-top .dr-wrap{min-height:62px}.dr-brand{font-size:16px;padding:7px 10px}.dr-crumb{font-size:12px;padding:16px 0}}
`;

// --------- Premium template ---------
function premiumBody(l, stateName, stateCode, addr, dir, mapQ, web, photos, pay, prod, am, rows, stars, chips, heroImg, logo) {
  const rec = (l.cats || []).includes('rec'), med = (l.cats || []).includes('med');
  const hasMap = l.lt != null && l.ln != null;
  const css = BASE_CSS + `
.hero{display:grid;grid-template-columns:1.15fr 1fr;gap:0;min-height:340px;overflow:hidden;background:#fff;border:1px solid #e9e9e4;border-radius:24px;box-shadow:0 8px 28px #0000000c;margin-bottom:16px}
.hero-media{position:relative;min-height:340px;background:#f4f4f0;overflow:hidden}.hero-media img{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}
.hero-content{padding:36px;align-self:center}
.premium{display:inline-block;background:#ffbd12;color:#302b16;font-weight:700;letter-spacing:.7px;font-size:12px;padding:7px 12px;border-radius:6px;margin-bottom:18px}
.identity{display:flex;align-items:center;gap:14px}
.logo{width:64px;height:64px;background:#fff;border:1px solid #eee;border-radius:13px;object-fit:contain}
.hero h1{font-size:clamp(36px,4.2vw,54px);letter-spacing:-1.5px;font-weight:700;color:#303022;line-height:1.08;margin:0}
.hero p{color:#56564f;font-size:15px;margin:12px 0 6px}
.ratingline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:14px 0}
.stars{color:#ffb800;letter-spacing:2px;font-size:17px}
.meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px}.meta span{background:#fff;color:#303022;border:1px solid #d5d5ce;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:700}
.actionbar{background:#fff;display:flex;justify-content:space-between;align-items:center;gap:15px;padding:18px 22px;border:1px solid #e6e6e1;border-radius:16px;box-shadow:0 5px 18px #00000008;margin-bottom:14px;flex-wrap:wrap}
.actionbar>div{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.btn{display:inline-flex;justify-content:center;align-items:center;gap:8px;border:1px solid #b9b9b0;border-radius:11px;background:#fff;padding:12px 16px;color:#303022;font-size:15px;font-weight:600;text-decoration:none}
.btn.primary{background:#ffbd12;color:#fff;border-color:#ffbd12}
.subnav{background:#fff;display:flex;gap:26px;overflow:auto;white-space:nowrap;padding:16px 0 12px;border-bottom:1px solid #deded7;font-weight:700;font-size:15px}.subnav a{color:#303022}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:24px;margin:22px 0 34px;align-items:start}
.main,.side{display:grid;gap:19px}
.card{background:#fff;border:1px solid #ecece7;border-radius:20px;padding:26px;box-shadow:0 5px 20px #00000008;min-width:0}
.kicker{font-size:11px;letter-spacing:1.3px;text-transform:uppercase;color:#77621e;font-weight:800;margin-bottom:8px}
h2{font-size:29px;line-height:1.18;letter-spacing:-.55px;margin:0 0 14px;font-weight:700;color:#303022}
h3{font-size:17px;line-height:1.3;margin:0 0 7px}p{margin:0 0 12px}
.muted,small{color:#64645e}.fine{font-size:12px;color:#64645e}
.featuregrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:19px}
.feature{padding:15px;background:#fafaf8;border:1px solid #e7e7e0;border-radius:12px}
.feature strong{display:block;margin:4px 0}.feature p{font-size:13px;color:#64645e;margin:0}
.icon{display:inline-grid;place-items:center;width:32px;height:32px;border-radius:8px;background:#fff3cf;color:#303022;font-weight:800;font-size:17px}
.gallery{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.photo{position:relative;aspect-ratio:1.35;border-radius:15px;overflow:hidden;background:#f2f2ed}
.photo img{width:100%;height:100%;object-fit:cover}.photo span{position:absolute;bottom:0;left:0;right:0;background:linear-gradient(transparent,#000a);padding:23px 9px 7px;color:#fff;font-size:11px;font-weight:700}
.tags{display:flex;gap:8px;flex-wrap:wrap;margin:15px 0}.tag{border:1px solid #d5d5ce;border-radius:9px;padding:7px 10px;background:#fff;font-size:12px;color:#303022}
.rowfact{border-bottom:1px solid #e5e5df;padding:12px 0}.rowfact:last-child{border:0}
.rowfact span{display:block;font-size:11px;color:#64645e;font-weight:700;letter-spacing:.3px;text-transform:uppercase}
.hours{display:grid;grid-template-columns:1fr auto;gap:7px;font-size:12px;margin-top:9px}
#dmap{width:100%;height:265px;border:0;border-radius:9px;background:#f2f2ed}
.review{display:flex;gap:17px;align-items:center;padding:18px;background:#fafaf8;border:1px solid #e7e7e0;border-radius:12px;margin:12px 0}
.ratingnumber{font-size:43px;font-weight:800;color:#303022;line-height:1}
.notice{border-left:3px solid #ffbd12;padding:12px 15px;background:#fafaf8;color:#303022;font-size:12px;border-radius:0 7px 7px 0}
.side .card h2{font-size:24px}
@media(max-width:1050px){.layout{grid-template-columns:minmax(0,1fr) 295px}}
@media(max-width:900px){.hero{grid-template-columns:1fr;min-height:0}.hero-media{min-height:220px}.layout{grid-template-columns:1fr}.hero-content{padding:28px}}
@media(max-width:760px){.hero{border-radius:18px}.hero-content{padding:21px 19px}.hero h1{font-size:35px;letter-spacing:-.8px}.actionbar{padding:15px}.card{padding:19px;border-radius:17px}h2{font-size:25px}.gallery{grid-template-columns:1fr 1fr;gap:10px}.featuregrid{gap:10px}}
`;
  return `<style>${css}</style>
${HEADER_HTML}
<main class="dr-wrap">
<div class="dr-crumb"><a href="/">Home</a> / <a href="/#explore-${esc(stateCode.toLowerCase())}">${esc(stateName)}</a> / ${esc(l.c)} / ${esc(l.n)}</div>
<section class="hero"><div class="hero-media">${heroImg ? `<img src="${esc(heroImg)}" alt="${esc(l.n)} storefront" loading="eager">` : ''}</div><div class="hero-content"><span class="premium">\u2605 Premium</span><div class="identity">${logo ? `<img class="logo" src="${esc(logo)}" alt="${esc(l.n)} logo">` : ''}<h1>${esc(l.n)}</h1></div><p>${esc(l.c)}, ${esc(stateName)}</p>${l.r ? `<div class="ratingline"><span class="stars">${stars}</span><b>${Number(l.r).toFixed(1)}</b><a href="#reviews">${l.rc || 0} review${l.rc === 1 ? '' : 's'}</a></div>` : ''}<div class="meta">${chips.map(c => `<span>${esc(c)}</span>`).join('')}</div></div></section>
<div class="actionbar"><div><strong>${esc(addr)}</strong></div><div><a class="btn primary" href="#visit">Location &amp; hours</a>${l.ph ? `<a class="btn" href="${telHref(l.ph)}">Call ${esc(fmtPhone(l.ph))}</a>` : ''}<a class="btn" href="${dir}" target="_blank" rel="noopener">Directions</a></div></div>
<nav class="subnav"><a href="#overview">Overview</a>${photos.length ? '<a href="#gallery">Photos</a>' : ''}${(prod.length || am.length) ? '<a href="#assortment">Assortment</a>' : ''}${l.r ? '<a href="#reviews">Reviews</a>' : ''}<a href="#visit">Location</a><a href="#faq">FAQs</a></nav>
<div class="layout"><div class="main">
<section class="card" id="overview"><div class="kicker">Premium profile \u00b7 ${esc(l.c)}</div><h2>Get to know ${esc(l.n)}</h2>${l.desc ? `<p>${esc(l.desc)}</p>` : `<p>${esc(l.n)} is a licensed cannabis dispensary serving ${esc(l.c)} and the surrounding area.</p>`}
<div class="featuregrid"><div class="feature"><span class="icon">\u2302</span><strong>Local retail destination</strong><p>Serving ${esc(l.c)}, ${esc(stateName)}.</p></div><div class="feature"><span class="icon">\u25ce</span><strong>Education-oriented staff</strong><p>Knowledgeable team ready to help.</p></div><div class="feature"><span class="icon">\u25a4</span><strong>Curated menu</strong><p>Selected flower, pre-rolls, edibles and more.</p></div><div class="feature"><span class="icon">P</span><strong>On-site parking</strong><p>Ample space for visitors.</p></div></div></section>
${photos.length ? `<section class="card" id="gallery"><div class="kicker">Photo gallery</div><h2>Explore ${esc(l.n)}</h2><div class="gallery">${photos.map(p => `<div class="photo"><img src="${esc(p.u)}" alt="${esc(p.c || l.n)}" loading="lazy">${p.c ? `<span>${esc(p.c)}</span>` : ''}</div>`).join('')}</div></section>` : ''}
${(prod.length || am.length) ? `<section class="card" id="assortment"><div class="kicker">Business information</div><h2>Products &amp; amenities</h2>${prod.length ? `<p>Product categories available at this dispensary.</p><div class="tags">${prod.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}${am.length ? `<p style="margin-top:14px">Amenities &amp; services</p><div class="tags">${am.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}<div class="notice">Live catalog data is not represented here. Confirm current availability and prices with the dispensary.</div></section>` : ''}
${l.r ? `<section class="card" id="reviews"><div class="kicker">Independent customer feedback</div><h2>Ratings &amp; reviews</h2><div class="review"><div class="ratingnumber">${Number(l.r).toFixed(1)}</div><div><div class="stars">${stars}</div><h3>${l.rc || 0} review${l.rc === 1 ? '' : 's'}</h3><p class="muted">Rating displayed on Dispensary.Reviews.</p></div></div><p class="fine">Premium membership is a paid placement designation. It does not influence customer ratings or review moderation.</p></section>` : ''}
<section class="card" id="visit"><div class="kicker">Geography &amp; visitor information</div><h2>${esc(l.c)} location</h2><p>${esc(addr)}. <a href="${dir}" target="_blank" rel="noopener">Get directions \u2192</a></p>${hasMap ? '<div id="dmap" role="application" aria-label="' + esc(l.n) + ' on map"></div>' : ''}</section>
<section class="card" id="faq"><div class="kicker">Know before you go</div><h2>Frequently asked questions</h2>
<details open><summary><b>What type of dispensary is this?</b></summary><p>${esc(l.n)} is a ${rec && med ? 'adult-use and medical' : rec ? 'adult-use recreational' : med ? 'medical' : 'licensed cannabis'} dispensary in ${esc(l.c)}, ${esc(stateName)}.</p></details>
<details><summary><b>What identification is required?</b></summary><p>${rec ? 'Visitors must be 21 or older and present a valid, unexpired government-issued photo ID.' : 'Purchases require a valid medical cannabis card plus a government-issued photo ID.'}</p></details>
<details><summary><b>Can cannabis be transported across state lines?</b></summary><p>No. Transporting cannabis across state lines is illegal under federal law.</p></details>
</section>
</div>
<aside class="side"><section class="card"><div class="kicker">Location details</div><h3 style="font:700 22px Arial,Helvetica,sans-serif;margin:0 0 6px">${esc(l.n)}</h3>
<div class="rowfact"><span>Address</span>${esc(l.a || '')}${l.a ? '<br>' : ''}${esc(l.c)}, ${esc(l.s)} ${esc(l.z || '')}</div>
${l.ph ? `<div class="rowfact"><span>Business phone</span><a href="${telHref(l.ph)}">${esc(fmtPhone(l.ph))}</a></div>` : ''}
${web ? `<div class="rowfact"><span>Website</span><a href="${esc(web)}" target="_blank" rel="noopener nofollow">${esc(hostOf(web))}</a></div>` : ''}
<div class="rowfact"><span>Type</span>${rec && med ? 'Adult-use &amp; medical' : rec ? 'Adult-use recreational' : med ? 'Medical' : 'Cannabis'}</div>
${(rows || l.hrs) ? `<div class="rowfact"><span>Published hours</span>${rows ? `<div class="hours">${rows.map(r => `<span>${esc(r.label)}</span><b>${esc(r.val)}</b>`).join('')}</div>` : `<p>${esc(l.hrs)}</p>`}</div>` : ''}
${pay.length ? `<div class="rowfact"><span>Payment</span>${pay.map(esc).join(', ')}</div>` : ''}
<p class="fine">Holiday hours and business policies may differ.</p></section>
<section class="card"><div class="kicker">Premium membership</div><h3>Dedicated business profile</h3><p class="fine">This expanded Premium page includes an expanded business story, gallery and dedicated location information, without competitor advertising.</p></section>
</aside></div>
</main>
${footerHtml(stateName, stateCode)}`;
}

// --------- Select template ---------
function selectBody(l, stateName, stateCode, addr, dir, mapQ, web, photos, pay, prod, am, rows, stars, heroImg, logo) {
  const rec = (l.cats || []).includes('rec'), med = (l.cats || []).includes('med');
  const typeLine = rec && med ? 'Adult-use &amp; medical dispensary \u00b7 21+' : rec ? 'Adult-use recreational dispensary \u00b7 21+' : 'Medical dispensary \u00b7 medical card required';
  const initials = initialsOf(l.n);
  const hasMap = l.lt != null && l.ln != null;
  const css = BASE_CSS + `
body{background:#fafaf8}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 328px;gap:24px;align-items:start;margin-bottom:58px}
.main,.sidebar{display:grid;gap:18px;min-width:0}
.card{border:1px solid #ecece7;border-radius:20px;box-shadow:0 5px 20px #00000008;background:#fff;padding:28px}
.listing{padding:30px 32px}
.select-badge{display:inline-flex;align-items:center;gap:6px;background:#fff4cf;border:1px solid #f0db98;color:#73530b;border-radius:999px;font-size:12px;font-weight:700;padding:5px 11px;letter-spacing:.3px;margin-bottom:16px}
.identity{display:flex;align-items:center;gap:17px}
.storelogo{width:84px;height:84px;border:1px solid #e5e5df;border-radius:15px;display:grid;place-items:center;overflow:hidden;flex-shrink:0;background:#f4f4ed;color:#45523b;font-size:25px;font-weight:bold}
.storelogo img{width:100%;height:100%;object-fit:contain;background:#fff;grid-area:1/1}.storelogo .initials{grid-area:1/1}
.name h1{font-size:clamp(29px,3.5vw,40px);line-height:1.1;letter-spacing:-1px;margin:0 0 5px}
.location{color:#64645e;font-size:15px}
.rating{display:flex;gap:8px;align-items:center;margin-top:15px;font-size:15px;flex-wrap:wrap}
.stars{color:#b98000;letter-spacing:2px;font-size:18px}.reviews{color:#64645e;font-size:14px}
.typepill{display:inline-block;background:#f4f4f0;color:#5c5c51;border-radius:6px;padding:5px 10px;font-size:12px;margin-top:14px}
.address{margin:16px 0 0;color:#64645e;font-size:14px}
.card h2{font-size:22px;letter-spacing:-.5px;line-height:1.25;margin:0 0 12px}
.card p{font-size:15px;color:#626259;margin:0}
.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px}
.photo{position:relative;display:block;width:100%;aspect-ratio:1.3;border:0;border-radius:12px;overflow:hidden;background:#f0f0e9}
.photo img{width:100%;height:100%;object-fit:cover;display:block}
.photo .photolabel{position:absolute;left:0;bottom:0;right:0;padding:22px 8px 8px;background:linear-gradient(transparent,#0009);color:#fff;font-weight:600;font-size:12px}
.fine{font-size:12px;color:#64645e}
#dmap{width:100%;height:260px;border:1px solid #e5e5df;border-radius:12px;background:#f2f2ed;margin:15px 0 10px}
.rule{border:0;border-top:1px solid #e5e5df;margin:23px 0}
.contact .fact{display:flex;align-items:flex-start;gap:12px;margin:17px 0}.contact .fact svg{width:19px;height:19px;flex-shrink:0;color:#74746b;margin-top:3px}.contact .fact small{color:#64645e;display:block;font-size:12px}.contact .fact p{color:#303022;font-size:14px;margin:0}
.hours{display:grid;grid-template-columns:1fr auto;gap:8px 12px;font-size:13px;margin:11px 0 12px}.hours b{font-weight:600}
.payment-title{font-size:14px;font-weight:700;margin:0 0 7px}
.payments{display:flex;flex-wrap:wrap;gap:9px;margin:10px 0 12px}
.pay-method{display:inline-flex;align-items:center;gap:8px;border:1px solid #e5e5df;border-radius:9px;padding:9px 12px;background:#f8f8f5;font-size:13px;font-weight:600}
.pay-method svg{width:21px;height:21px;color:#6e6e5e;flex-shrink:0}
.btn{display:flex;justify-content:center;align-items:center;padding:13px 16px;font-weight:700;font-size:15px;border:1px solid #b9b9b0;border-radius:11px;color:#303022;background:#fff;text-align:center;gap:8px;width:100%;text-decoration:none;margin-top:13px}
.btn.primary{background:#ffbd12;border-color:#ffbd12}
.premium-card{background:#fff;border:1px solid #e4dfd1;box-shadow:none}
.premium-card .eyebrow{font-size:11px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#77621e;margin-bottom:9px}
.premium-card h2{font-size:21px}.premium-card p{font-size:14px}
.premium-card ul{list-style:none;padding:0;margin:14px 0 0;font-size:13px;color:#55554b}.premium-card li{margin:7px 0}.premium-card li:before{content:'\u2713';color:#896500;margin-right:8px}
.adslot{border:1px dashed #d7d6cb;box-shadow:none;background:transparent;padding:20px;text-align:center}.adslot p{font-size:12px}.adslot strong{font-size:13px}
.tags{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 0}.tag{border:1px solid #e5e5df;border-radius:6px;padding:7px 11px;background:#f8faf7;font-size:12px}
@media(max-width:760px){.grid{grid-template-columns:1fr;gap:16px;margin-bottom:30px}.card,.listing{padding:21px;border-radius:17px}.gallery{grid-template-columns:1fr 1fr;gap:7px}.photo{aspect-ratio:1.05}.card h2{font-size:21px}.storelogo{width:66px;height:66px}#dmap{height:225px}}
`;
  const payIcon = p => /cash/i.test(p)
    ? '<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/></svg>'
    : '<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></svg>';

  return `<style>${css}</style>
${HEADER_HTML}
<main class="dr-wrap">
<div class="dr-crumb"><a href="/">Home</a> / <a href="/#explore-${esc(stateCode.toLowerCase())}">${esc(stateName)}</a> / ${esc(l.c)} / ${esc(l.n)}</div>
<div class="grid"><div class="main">
<article class="card listing"><div class="select-badge">\u2726 SELECT LISTING</div>
<div class="identity"><div class="storelogo">${logo ? `<img src="${esc(logo)}" alt="${esc(l.n)} logo">` : `<span class="initials" aria-hidden="true">${esc(initials)}</span>`}</div><div class="name"><h1>${esc(l.n)}</h1><div class="location">${esc(l.c)}, ${esc(stateName)}</div>${l.r ? `<div class="rating"><span class="stars" aria-label="${l.r} stars">${stars}</span><b>${Number(l.r).toFixed(1)}</b><span class="reviews">(${l.rc || 0} review${l.rc === 1 ? '' : 's'})</span></div>` : ''}</div></div>
<div class="typepill">${typeLine}</div><p class="address">${esc(addr)}</p></article>
${l.desc ? `<section class="card"><h2>About ${esc(l.n)}</h2><p>${esc(l.desc)}</p></section>` : ''}
${(photos.length || heroImg) ? `<section class="card"><h2>Photos</h2><div class="gallery">${(photos.length ? photos : [{ u: heroImg, c: l.n + ' storefront' }]).map(p => `<div class="photo"><img src="${esc(p.u)}" alt="${esc(p.c || l.n)}" loading="lazy">${p.c ? `<span class="photolabel">${esc(p.c)}</span>` : ''}</div>`).join('')}</div><p class="fine" style="margin-top:11px">Photography courtesy of ${esc(l.n)}.</p></section>` : ''}
${(prod.length || am.length) ? `<section class="card"><h2>Products &amp; amenities</h2>${prod.length ? `<p class="fine">Product categories on this dispensary's menu.</p><div class="tags">${prod.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}${am.length ? `<p class="fine" style="margin-top:14px">Amenities &amp; services</p><div class="tags">${am.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}</section>` : ''}
<section class="card"><h2>Location &amp; map</h2><p class="address" style="margin-top:0">${esc(addr)}</p>${hasMap ? '<div id="dmap" role="application" aria-label="' + esc(l.n) + ' on map"></div>' : ''}<p class="fine"><a href="${dir}" target="_blank" rel="noopener">Get directions \u2192</a></p></section>
${l.r ? `<section class="card"><h2>Ratings &amp; reviews</h2><div class="rating" style="margin-top:0"><span class="stars">${stars}</span><b>${Number(l.r).toFixed(1)} out of 5</b><span class="reviews">${l.rc || 0} review${l.rc === 1 ? '' : 's'}</span></div><p class="fine" style="margin-top:10px">Rating from the directory snapshot. Paid placement does not influence customer ratings.</p></section>` : ''}
</div>
<aside class="sidebar"><section class="card contact"><h2>Business information</h2>
<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg><div><small>Address</small><p>${esc(l.a || '')}${l.a ? '<br>' : ''}${esc(l.c)}, ${esc(l.s)} ${esc(l.z || '')}</p></div></div>
${l.ph ? `<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.6 2.8a2 2 0 0 1-.6 2.1L7.8 10a16 16 0 0 0 6.2 6.2l1.4-1.3a2 2 0 0 1 2.1-.6l2.8.6a2 2 0 0 1 1.7 2Z"/></svg><div><small>Telephone</small><p><a href="${telHref(l.ph)}">${esc(fmtPhone(l.ph))}</a></p></div></div>` : ''}
${web ? `<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg><div><small>Website</small><p><a href="${esc(web)}" target="_blank" rel="noopener nofollow">${esc(hostOf(web))}</a></p></div></div>` : ''}
${(rows || l.hrs) ? `<hr class="rule"><div class="fact" style="margin-bottom:9px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg><div><small>Business hours</small></div></div>${rows ? `<div class="hours">${rows.map(r => `<span>${esc(r.label)}</span><b>${esc(r.val)}</b>`).join('')}</div>` : `<p class="fine">${esc(l.hrs)}</p>`}<p class="fine">Published hours may vary on holidays.</p>` : ''}
${pay.length ? `<hr class="rule"><h3 class="payment-title">Payment methods accepted</h3><div class="payments">${pay.map(p => `<span class="pay-method">${payIcon(p)}${esc(p)}</span>`).join('')}</div>` : ''}
<a class="btn primary" href="/#d-${esc(l.id)}">Business inquiry</a>
${l.ph ? `<a class="btn" href="${telHref(l.ph)}">Call ${esc(fmtPhone(l.ph))}</a>` : ''}
</section>
<section class="card premium-card"><div class="eyebrow">For business owners</div><h2>Make your brand the destination.</h2><p>Upgrade from Select to Premium for a dedicated, expanded business profile.</p><ul><li>Full-width hero photography</li><li>Expanded brand story and photo gallery</li><li>Multimedia and company updates</li><li>Highest directory placement</li><li>No competitor advertising</li></ul><a class="btn primary" href="/for-dispensaries/">Explore Premium</a></section>
<section class="card adslot" aria-label="Reserved sponsored directory placement"><strong>Sponsored placement</strong><p>Reserved for eligible featured listings.</p></section>
</aside></div>
</main>
${footerHtml(stateName, stateCode)}`;
}

function pageHTML(l) {
  const stateName = STATES[l.s] || l.s;
  const typeStr = (l.cats || []).map(c => TYPE_LABEL[c] || c).join(' and ');
  const addr = `${l.a}, ${l.c}, ${l.s}${l.z ? ' ' + l.z : ''}`;
  const title = `${l.n} \u2014 ${l.c}, ${stateName} ${typeStr} Dispensary | Dispensary.Reviews`;
  const descBase = l.desc ? String(l.desc).replace(/\s+/g, ' ').trim().slice(0, 155) : `Visit ${l.n} in ${l.c}, ${stateName}. Licensed ${typeStr.toLowerCase()} retailer${l.r ? ` rated ${l.r}/5 across ${l.rc || 0} reviews` : ''}. Verified on Dispensary.Reviews.`;
  const url = `${ORIGIN}/dispensary/${encodeURIComponent(l.id)}/`;
  const ogImage = `${ORIGIN}/img/og/${(l.s || 'default').toLowerCase()}-guide.png`;

  const localBusiness = {
    '@context': 'https://schema.org', '@type': 'CannabisStore', '@id': url,
    name: l.n, url, description: descBase,
    address: { '@type': 'PostalAddress', streetAddress: l.a, addressLocality: l.c, addressRegion: l.s, postalCode: l.z || undefined, addressCountry: 'US' },
    telephone: l.ph || undefined, image: ogImage,
  };
  if (l.lt != null && l.ln != null) localBusiness.geo = { '@type': 'GeoCoordinates', latitude: l.lt, longitude: l.ln };
  if (l.web) localBusiness.sameAs = [l.web];
  if (l.r && l.rc) localBusiness.aggregateRating = { '@type': 'AggregateRating', ratingValue: l.r, reviewCount: l.rc, bestRating: 5, worstRating: 1 };
  if (l.pay && l.pay.length) localBusiness.paymentAccepted = l.pay.join(', ');
  if (l.am && l.am.length) localBusiness.amenityFeature = l.am.map(a => ({ '@type': 'LocationFeatureSpecification', name: a }));
  const opens = hoursSpec(l.hw);
  if (opens.length) localBusiness.openingHoursSpecification = opens;

  const breadcrumb = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: ORIGIN + '/' },
      { '@type': 'ListItem', position: 2, name: stateName, item: `${ORIGIN}/#explore-${l.s.toLowerCase()}` },
      { '@type': 'ListItem', position: 3, name: l.n, item: url },
    ],
  };

  const hasMap = l.lt != null && l.ln != null;
  const dir = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(addr);
  const web = l.web ? (l.web.startsWith('http') ? l.web : 'https://' + l.web) : '';
  const photos = (Array.isArray(l.pics) ? l.pics : []).filter(p => p && safeUrl(p.u)).slice(0, 6);
  const pay = Array.isArray(l.pay) ? l.pay : [];
  const prod = Array.isArray(l.prod) ? l.prod : [];
  const am = Array.isArray(l.am) ? l.am : [];
  const rows = hoursRows(l.hw);
  const rec = (l.cats || []).includes('rec'), med = (l.cats || []).includes('med');
  const stars = l.r ? '\u2605'.repeat(Math.round(l.r)) + '\u2606'.repeat(5 - Math.round(l.r)) : '';
  const chips = [rec && 'Adult-use recreational', med && 'Medical', 'Locally operated', rec ? '21+' : null].filter(Boolean);
  const heroImg = l.img && /^https:\/\//.test(l.img) ? l.img : (l.img ? `${ORIGIN}/${l.img.replace(/^\//, '')}` : '');
  const logo = l.logo && safeUrl(l.logo) ? l.logo : '';
  const mapQ = encodeURIComponent(addr);

  const isPremium = l.tier === 'premium' || l.prem;
  const body = isPremium
    ? premiumBody(l, stateName, l.s, addr, dir, mapQ, web, photos, pay, prod, am, rows, stars, chips, heroImg, logo)
    : selectBody(l, stateName, l.s, addr, dir, mapQ, web, photos, pay, prod, am, rows, stars, heroImg, logo);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-NLF2D736');</script>
<!-- End Google Tag Manager -->
<title>${esc(title)}</title>
<meta name="description" content="${esc(descBase)}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<link rel="canonical" href="${url}">
<meta property="og:type" content="business.business">
<meta property="og:site_name" content="Dispensary.Reviews">
<meta property="og:url" content="${url}">
<meta property="og:title" content="${esc(l.n)} \u2014 ${esc(l.c)}, ${esc(stateName)}">
<meta property="og:description" content="${esc(descBase)}">
<meta property="og:image" content="${ogImage}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="${ogImage}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23ffbd12'/%3E%3Cpath d='M16 6l2 6h6l-5 4 2 6-5-4-5 4 2-6-5-4h6z' fill='%23303022'/%3E%3C/svg%3E">
${hasMap ? '<link rel="preconnect" href="https://unpkg.com" crossorigin>\n<link rel="preconnect" href="https://a.basemaps.cartocdn.com" crossorigin>\n<link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY=" crossorigin="">' : ''}
<script type="application/ld+json">${jsonEsc(JSON.stringify(localBusiness))}</script>
<script type="application/ld+json">${jsonEsc(JSON.stringify(breadcrumb))}</script>
</head>
<body>
<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-NLF2D736" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->
${body}
${hasMap ? `<script defer src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js" integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo=" crossorigin=""></script>
<script>
(function(){var el=document.getElementById('dmap');if(!el)return;function init(){if(typeof L==='undefined'){window.addEventListener('load',init);return;}var m=L.map('dmap',{scrollWheelZoom:false}).setView([${l.lt},${l.ln}],15);
  L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png',{attribution:'&copy; OpenStreetMap &copy; CARTO',maxZoom:19}).addTo(m);
  L.marker([${l.lt},${l.ln}]).addTo(m).bindPopup('<b>${jsonEsc(l.n).replace(/'/g, "\\'")}</b><br>${jsonEsc(addr).replace(/'/g, "\\'")}').openPopup();
}if('IntersectionObserver' in window){new IntersectionObserver(function(e,o){if(e[0].isIntersecting){init();o.disconnect();}},{rootMargin:'300px'}).observe(el);}else{window.addEventListener('load',init);}})();
</script>` : ''}
</body></html>`;
}

function main() {
  // Clean the output dir so stale pages (old slugs, old template) don't survive.
  if (fs.existsSync(OUT)) {
    for (const name of fs.readdirSync(OUT)) {
      const p = path.join(OUT, name);
      try { fs.rmSync(p, { recursive: true, force: true }); } catch (e) { /* ignore */ }
    }
  } else {
    fs.mkdirSync(OUT, { recursive: true });
  }

  const premium = DATA.listings.filter(l => l.prem || l.tier === 'premium' || l.tier === 'select');
  let n = 0;
  for (const l of premium) {
    const dir = path.join(OUT, l.id);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir);
    fs.writeFileSync(path.join(dir, 'index.html'), pageHTML(l));
    n++;
  }
  console.log(`Wrote ${n} dispensary pages`);
}
main();
