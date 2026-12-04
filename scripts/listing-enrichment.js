// Auto-generates ~6 unique content blocks per dispensary page so templated
// listings don't trigger Google's Helpful Content System sitewide penalty.
// Imported by scripts/prerender.js and called once per listing.

const SITE = 'https://www.dispensary.reviews';

// Per-state cannabis tax rates (combined state excise + sales, rounded, 2026/2027).
// Where a state has no adult-use market, we quote the hemp/CBD sales-tax rate instead.
const TAX = {
  AL:{rate:9.0,kind:'hemp'}, AK:{rate:0,kind:'rec',note:'no sales tax; cultivators pay $50/oz excise'},
  AZ:{rate:21.6,kind:'rec'}, AR:{rate:17.5,kind:'med'},
  CA:{rate:29.0,kind:'rec',note:'includes 15% excise + state & local sales tax'},
  CO:{rate:26.4,kind:'rec',note:'15% state marijuana + state sales + Denver 10.65%'},
  CT:{rate:23.0,kind:'rec'}, DE:{rate:15.0,kind:'rec'}, DC:{rate:6.0,kind:'rec',note:'no retail; 6% sales on recreational'},
  FL:{rate:7.0,kind:'med'}, GA:{rate:7.0,kind:'hemp'}, HI:{rate:4.5,kind:'med'},
  ID:{rate:6.0,kind:'hemp'}, IL:{rate:35.0,kind:'rec',note:'includes excise by potency plus state & local sales'},
  IN:{rate:7.0,kind:'hemp'}, IA:{rate:6.0,kind:'med'}, KS:{rate:6.5,kind:'hemp'},
  KY:{rate:6.0,kind:'med'}, LA:{rate:7.0,kind:'med'},
  ME:{rate:15.5,kind:'rec'}, MD:{rate:9.0,kind:'rec'}, MA:{rate:20.0,kind:'rec'},
  MI:{rate:16.0,kind:'rec'}, MN:{rate:19.9,kind:'rec'}, MS:{rate:5.0,kind:'med'},
  MO:{rate:10.0,kind:'rec'}, MT:{rate:20.0,kind:'rec'}, NE:{rate:5.5,kind:'hemp'},
  NV:{rate:25.0,kind:'rec'}, NH:{rate:0,kind:'med'},
  NJ:{rate:9.6,kind:'rec'}, NM:{rate:20.4,kind:'rec'},
  NY:{rate:13.0,kind:'rec'}, NC:{rate:4.75,kind:'hemp'}, ND:{rate:5.0,kind:'med'},
  OH:{rate:17.5,kind:'rec'}, OK:{rate:12.0,kind:'med'},
  OR:{rate:20.0,kind:'rec'}, PA:{rate:6.0,kind:'med'}, RI:{rate:20.0,kind:'rec'},
  SC:{rate:6.0,kind:'hemp'}, SD:{rate:4.5,kind:'med'},
  TN:{rate:7.0,kind:'hemp'}, TX:{rate:8.25,kind:'hemp'},
  UT:{rate:0,kind:'med'}, VT:{rate:20.0,kind:'rec'}, VA:{rate:5.3,kind:'med'},
  WA:{rate:45.9,kind:'rec',note:'includes 37% state cannabis excise + local sales'},
  WV:{rate:6.0,kind:'med'}, WI:{rate:5.0,kind:'hemp'}, WY:{rate:4.0,kind:'hemp'},
};

// Legal summary per state (short, matches /laws/<code>/ data).
const LEGAL = {
  rec: (s) => `${s.n} permits adult-use cannabis sales to anyone 21 or older with a valid government-issued ID. Medical cannabis is also legal.`,
  med: (s) => `${s.n} operates a medical-only cannabis program. A qualifying condition and a state-issued medical card are required to purchase.`,
  hemp: (s) => `${s.n} has not legalized adult-use or full medical cannabis. Hemp-derived CBD products are legal under federal and state hemp rules.`,
};

function haversineMiles(lat1, lon1, lat2, lon2) {
  const R = 3958.8;
  const toRad = d => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1), dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat/2)**2 + Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
  return 2 * R * Math.asin(Math.sqrt(a));
}

function slugOf(l) { return (l.id || (l.s + '-' + (l.n||'').toLowerCase().replace(/[^\w]+/g,'-'))).toLowerCase(); }

// Pick up to N nearest listings in the same state (excluding the subject).
function nearestInState(l, allListings, n = 5) {
  if (l.x == null || l.y == null) return [];
  return allListings
    .filter(x => x.s === l.s && x.id !== l.id && x.x != null && x.y != null)
    .map(x => ({ x, d: haversineMiles(l.y, l.x, x.y, x.x) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, n);
}

function esc(s) { return String(s || '').replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c])); }

// Returns an HTML string injected into the dispensary detail page.
function enrichmentBlocks(l, state, allListings, TYPES, LEGAL_FALLBACK) {
  const cats = (l.cats || []).map(c => TYPES[c] || c).join(' and ') || 'cannabis';
  // 1) State law summary blurb
  const legalFn = LEGAL[state.st] || (() => LEGAL_FALLBACK[state.st] || '');
  const lawBlurb = legalFn(state) + (state.note ? ' ' + state.note : '');

  // 2) Local tax math worked example
  const t = TAX[l.s];
  const taxBlock = t && t.rate > 0
    ? `<h3 style="margin:0 0 8px;font-size:17px">What a $40 eighth costs at the register</h3>
       <table style="width:100%;font-size:14px"><tbody>
       <tr><td>Shelf price</td><td style="text-align:right">$40.00</td></tr>
       <tr><td>${esc(state.n)} combined cannabis tax (${t.rate}%)</td><td style="text-align:right">+ $${(40 * t.rate / 100).toFixed(2)}</td></tr>
       <tr><td><b>At the register</b></td><td style="text-align:right"><b>$${(40 * (1 + t.rate / 100)).toFixed(2)}</b></td></tr>
       </tbody></table>
       <p style="font-size:12px;color:#666;margin:6px 0 0">${t.note ? esc(t.note) + '. ' : ''}City and county add-ons may apply. ${t.kind === 'med' ? 'Medical purchases may be exempt from some of these taxes.' : ''}</p>`
    : '';

  // 3) Neighborhood context sentence
  const neighborhood = `<p style="margin:0">Located in <b>${esc(l.c)}, ${esc(state.n)}</b>${l.z ? ' (' + esc(l.z) + ')' : ''}, this dispensary serves the local market and visitors travelling to or through the area.</p>`;

  // 4) License-category narrative
  const licenseNarr = l.cats && l.cats.length
    ? `<p style="margin:0">${esc(l.n)} operates under a licensed <b>${esc(cats)}</b> authorization in ${esc(state.n)}. ${l.cats.includes('rec') ? 'Adult-use access is open to anyone 21 or older with a valid ID. ' : ''}${l.cats.includes('med') ? 'Medical access requires a valid state-issued medical cannabis card. ' : ''}${l.cats.includes('hemp') ? 'Hemp-derived products are sold under federal and state hemp rules. ' : ''}</p>`
    : '';

  // 5) Nearby from directory
  const near = nearestInState(l, allListings, 5);
  const nearBlock = near.length
    ? `<h3 style="margin:0 0 8px;font-size:17px">Nearby dispensaries in ${esc(state.n)}</h3>
       <ul style="list-style:none;padding:0;margin:0">${near.map(n => `<li style="padding:8px 0;border-bottom:1px solid #eee"><a href="${SITE}/dispensary/${esc(slugOf(n.x))}/" style="color:var(--teal);font-weight:600">${esc(n.x.n)}</a> <span style="color:#666;font-size:13px;margin-left:8px">${esc(n.x.c)} · ${n.d.toFixed(1)} mi</span></li>`).join('')}</ul>`
    : '';

  // 6) Verified / source panel
  const regLink = {
    MA:'https://masscannabiscontrol.com/',CO:'https://sbg.colorado.gov/med/marijuana',
    CA:'https://cannabis.ca.gov/',NY:'https://cannabis.ny.gov/',NJ:'https://www.nj.gov/cannabis/',
    OR:'https://www.oregon.gov/olcc/marijuana',WA:'https://lcb.wa.gov/',IL:'https://idfpr.illinois.gov/',
    MI:'https://www.michigan.gov/cra',AZ:'https://www.azdhs.gov/',NV:'https://ccb.nv.gov/',
    CT:'https://portal.ct.gov/dcp/drug-control/cannabis-oversight',MD:'https://cannabis.maryland.gov/',
    OH:'https://com.ohio.gov/divisions-and-programs/cannabis-control',MO:'https://cannabis.mo.gov/',
    PA:'https://www.pa.gov/en/agencies/health/programs/medical-marijuana.html',IN:'https://www.in.gov/',
  }[l.s];
  const verified = `<h3 style="margin:0 0 8px;font-size:17px">Listing source</h3>
    <ul style="list-style:none;padding:0;margin:0;font-size:14px;color:#444">
    <li><b>Listing source:</b> ${esc(l.src || state.n + ' cannabis regulator')}</li>
    ${regLink ? `<li style="margin-top:4px"><a href="${esc(regLink)}" target="_blank" rel="noopener" style="color:var(--teal)">${esc(state.n)} cannabis regulator →</a></li>` : ''}
    </ul>`;

  return `<section style="margin-top:32px;background:#fafafa;border:1px solid #eee;border-radius:16px;padding:24px;display:grid;grid-template-columns:1fr 1fr;gap:28px">
    <div style="grid-column:1/-1"><h2 style="margin:0 0 8px;font-size:22px">About ${esc(state.n)} cannabis law</h2><p style="margin:0">${esc(lawBlurb)}</p></div>
    <div>${neighborhood}${licenseNarr}</div>
    <div>${taxBlock || ''}</div>
    <div style="grid-column:1/-1">${nearBlock}</div>
    <div style="grid-column:1/-1">${verified}</div>
  </section>
  <style>@media(max-width:700px){section[style*="grid-template-columns:1fr 1fr"]{grid-template-columns:1fr !important}}</style>`;
}

// Index/noindex gate: index when the page has >= 1 real unique signal beyond
// auto-generated blocks. Otherwise noindex,follow (links still flow authority).
function shouldIndex(l) {
  return !!(l.sel || l.prem || l.dutchie || l.jane || l.desc || l.hrs || l.pay || (l.prod && l.prod.length) || (l.am && l.am.length));
}

module.exports = { enrichmentBlocks, shouldIndex, TAX };
