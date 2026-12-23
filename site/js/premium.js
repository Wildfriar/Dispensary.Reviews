// Premium listing profile page.
// Rich profile data lives in /pp/<id>.json (written by scripts/build-premium-profiles.js
// from Mongo) and is fetched only when a Premium listing is opened, so data.js stays small.
// Relies on globals from the main inline script in index.html: esc, telH, stock, drawMap,
// ST, TYPES, PHI, tierChk, rcard, loadReviews, D, $.
(function () {
  'use strict';
  // Helpers from the main page script (exposed as window.__dr in index.html).
  let ST, TYPES, PHI, esc, telH, stock, drawMap, tierChk, rcard, loadReviews, $, demoBanner, D;
  function bind() { const g = window.__dr; ({ ST, TYPES, PHI, esc, telH, stock, drawMap, tierChk, rcard, loadReviews, $, demoBanner } = g); D = g.D; }

  // ---------- time zones (state default + longitude splits) ----------
  const TZ = {AK:'America/Anchorage',AL:'America/Chicago',AR:'America/Chicago',AZ:'America/Phoenix',CA:'America/Los_Angeles',CO:'America/Denver',CT:'America/New_York',DC:'America/New_York',DE:'America/New_York',FL:'America/New_York',GA:'America/New_York',HI:'Pacific/Honolulu',IA:'America/Chicago',ID:'America/Boise',IL:'America/Chicago',IN:'America/Indiana/Indianapolis',KS:'America/Chicago',KY:'America/New_York',LA:'America/Chicago',MA:'America/New_York',MD:'America/New_York',ME:'America/New_York',MI:'America/Detroit',MN:'America/Chicago',MO:'America/Chicago',MS:'America/Chicago',MT:'America/Denver',NC:'America/New_York',ND:'America/Chicago',NE:'America/Chicago',NH:'America/New_York',NJ:'America/New_York',NM:'America/Denver',NV:'America/Los_Angeles',NY:'America/New_York',OH:'America/New_York',OK:'America/Chicago',OR:'America/Los_Angeles',PA:'America/New_York',PR:'America/Puerto_Rico',RI:'America/New_York',SC:'America/New_York',SD:'America/Chicago',TN:'America/Chicago',TX:'America/Chicago',UT:'America/Denver',VA:'America/New_York',VT:'America/New_York',WA:'America/Los_Angeles',WI:'America/Chicago',WV:'America/New_York',WY:'America/Denver'};
  function tzFor(l) {
    const s = l.s, x = l.ln, y = l.lt;
    if (x != null) {
      if (s === 'FL' && x < -85.0) return 'America/Chicago';
      if (s === 'TN' && x > -85.25) return 'America/New_York';
      if (s === 'KY' && x < -86.0) return 'America/Chicago';
      if (s === 'MI' && x < -87.6) return 'America/Menominee';
      if (s === 'TX' && x < -104.9) return 'America/Denver';
      if ((s === 'NE' || s === 'KS') && x < -101.6) return 'America/Denver';
      if ((s === 'ND' || s === 'SD') && x < -101.0) return 'America/Denver';
      if (s === 'OR' && x > -117.6) return 'America/Boise';
      if (s === 'ID' && y > 45.6) return 'America/Los_Angeles';
    }
    return TZ[s] || 'America/New_York';
  }

  // ---------- hours ----------
  const DK = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const DN = { sun: 'Sunday', mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday' };
  const mins = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
  function fmt(t) {
    let [h, m] = t.split(':').map(Number); if (h === 24) h = 0;
    const ap = h >= 12 ? 'PM' : 'AM', hh = h % 12 || 12;
    return hh + (m ? ':' + String(m).padStart(2, '0') : '') + ' ' + ap;
  }
  function dayText(v) {
    if (!v || v === 'closed') return 'Closed';
    if (v === '00:00-24:00') return 'Open 24 hours';
    const [a, b] = v.split('-'); return fmt(a) + ' – ' + fmt(b);
  }
  function now(tz) {
    const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(new Date());
    const g = t => (p.find(x => x.type === t) || {}).value;
    return { d: DK.indexOf(String(g('weekday')).slice(0, 3).toLowerCase()), m: Number(g('hour')) * 60 + Number(g('minute')) };
  }
  // Returns {open, text} from published weekly hours, or null.
  function status(hw, tz) {
    if (!hw) return null;
    const n = now(tz); if (n.d < 0) return null;
    const range = k => { const v = hw[k]; if (!v || v === 'closed') return null; if (v === '00:00-24:00') return [0, 1440]; const [a, b] = v.split('-').map(mins); return [a, b <= a ? b + 1440 : b]; };
    const today = range(DK[n.d]), yest = range(DK[(n.d + 6) % 7]);
    if (yest && yest[1] > 1440 && n.m < yest[1] - 1440) return { open: true, text: 'Open now · closes ' + fmt(hw[DK[(n.d + 6) % 7]].split('-')[1]) };
    if (today && today[1] - today[0] >= 1440) return { open: true, text: 'Open 24 hours today' };
    if (today && n.m >= today[0] && n.m < today[1]) return { open: true, text: 'Open now · closes ' + fmt(hw[DK[n.d]].split('-')[1]) };
    if (today && n.m < today[0]) return { open: false, text: 'Closed now · opens ' + fmt(hw[DK[n.d]].split('-')[0]) + ' today' };
    for (let i = 1; i <= 7; i++) { const k = DK[(n.d + i) % 7], r = range(k); if (r) return { open: false, text: 'Closed now · opens ' + (i === 1 ? 'tomorrow' : DN[k]) + ' ' + fmt(hw[k].split('-')[0]) }; }
    return null;
  }

  // ---------- data ----------
  const cache = {};
  async function load(id) {
    if (id in cache) return cache[id];
    try { const r = await fetch('pp/' + encodeURIComponent(id) + '.json'); cache[id] = r.ok ? await r.json() : null; }
    catch (e) { cache[id] = null; }
    return cache[id];
  }

  // (xxx) xxx-xxxx for 10-digit US numbers, otherwise as stored.
  const fph = v => { const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || ''); };
  const safeUrl = u => (typeof u === 'string' && (/^https:\/\//i.test(u) || /^img\/[\w\/.-]+$/.test(u))) ? u : '';
  const host = u => { try { return new URL(u).host.replace(/^www\./, ''); } catch (e) { return u; } };
  function videoEmbed(u) {
    u = safeUrl(u); if (!u) return '';
    let m = u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/);
    if (m) return 'https://www.youtube-nocookie.com/embed/' + m[1];
    m = u.match(/vimeo\.com\/(?:video\/)?(\d+)/);
    if (m) return 'https://player.vimeo.com/video/' + m[1];
    return '';
  }

  // ---------- render ----------
  function html(l, P) {
    const s = ST(l.s), types = l.cats.map(c => TYPES[c]), tz = tzFor(l);
    const photos = (P.photos || []).filter(p => safeUrl(p.u));
    const heroP = photos.find(p => p.k === 'storefront') || photos[0];
    const heroSrc = heroP ? heroP.u : stock(l, 1);
    const storyP = photos.find(p => p.k === 'team' || p.k === 'brand') || photos.find(p => p !== heroP && p.k === 'interior');
    const expP = photos.find(p => p.k === 'interior' && p !== storyP);
    const addr = `${l.a}, ${l.c}, ${l.s} ${l.z || ''}`.trim();
    const dir = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(`${l.n}, ${addr}`);
    const web = l.web ? (l.web.startsWith('http') ? l.web : 'https://' + l.web) : '';
    const vis = P.visit || {};
    const am = (l.am || []), pay = (l.pay || []), prod = (l.prod || []);
    const hl = (P.hl || []).slice(0, 4);
    const st = status(P.hw, tz);
    const vid = videoEmbed(P.video);
    const soc = Object.entries(P.social || {}).filter(([, u]) => safeUrl(u));
    const lic = P.lic && P.lic.n ? P.lic : null;
    const chips = [...types, P.founded ? 'Since ' + P.founded : null, l.cats.includes('rec') ? '21+' : 'Medical card required'].filter(Boolean);
    const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));

    // Generated FAQs use only facts already verified on this listing.
    const faqs = [...(P.faqs || [])];
    faqs.push({ q: `What type of dispensary is ${l.n}?`, a: lic ? `It is a ${types.join(' and ').toLowerCase()} dispensary holding ${s.n} license ${lic.n}.` : `It is listed on Dispensary.Reviews as a ${types.join(' and ').toLowerCase()} dispensary in ${s.n}. You can confirm its current license with the ${s.n} cannabis regulator.` });
    faqs.push({ q: 'What do I need to bring?', a: l.cats.includes('rec') ? 'Adult-use customers must be 21 or older and show a valid, unexpired government-issued photo ID.' + (l.cats.includes('med') ? ' Medical purchases also require a valid medical cannabis card as required by state law.' : '') : `Purchases require a valid medical cannabis card as required by ${s.n} law, plus a government-issued photo ID.` });
    if (pay.length) faqs.push({ q: 'Which payment methods are accepted?', a: `The dispensary lists ${pay.join(', ')}. Confirm with the store before visiting, as payment options can change.` });
    const ord = am.filter(a => /Online Ordering|Curbside|Delivery/.test(a));
    if (ord.length) faqs.push({ q: 'Can I order ahead?', a: `Yes. The dispensary offers ${ord.join(', ').toLowerCase()}.` });
    faqs.push({ q: 'Can I take cannabis across state lines?', a: 'No. Transporting cannabis across state lines is illegal under federal law, even between two states where it is legal.' });

    const nav = [['overview', 'Overview'], photos.length > 1 && ['gallery', 'Photos'], (P.story && P.story.length) && ['story', 'Our story'], ['experience', 'Experience'], (prod.length || l.dutchie || l.jane || l.menu) && ['menu', 'Menu'], !l.demo && ['reviews', 'Reviews'], ['visit', 'Location'], ['faq', 'FAQs']].filter(Boolean);
    const tag = x => `<span class="pm-tag">${esc(x)}</span>`;
    const img = (p, cls) => `<img class="${cls || ''}" src="${esc(p.u)}" alt="${esc(p.c || l.n)}" loading="lazy" onerror="this.closest('.pm-hide-on-err')?this.closest('.pm-hide-on-err').remove():this.remove()">`;

    const acts = `${l.ph ? `<a class="btn-tl" href="${telH(l)}" style="text-decoration:none">${PHI.replace('stroke="currentColor"', 'stroke="#fff" width="14" height="14"')}Call<span class="cn"> ${esc(fph(l.ph))}</span></a>` : ''}${l.dutchie ? `<a class="btn-gd" href="https://dutchie.com/dispensary/${esc(l.dutchie)}" target="_blank" rel="noopener" style="text-decoration:none">Shop Menu</a>` : ''}<button class="btn-gd" data-modal="contact" data-for="${l.id}">Contact Now</button>`;
    $('#sbar').className = 'sbar s';
    $('#sbar').innerHTML = `<div class="in"><div><h3>${esc(l.n)} ${tierChk(l)}</h3><div class="dmeta" style="font-size:11px"><span>${esc(addr)}</span></div></div><div class="dact">${acts}</div></div>`;

    // Dutchie/Jane embeds load for US visitors but are blocked elsewhere (bot check),
    // so the link card stays above the embed as a fallback.
    const menuUrl = l.dutchie ? `https://dutchie.com/dispensary/${esc(l.dutchie)}` : l.jane ? `https://www.iheartjane.com/stores/${esc(l.jane)}` : (l.menu && /^https:\/\//.test(l.menu) ? esc(l.menu) : '');
    const menuSrc = l.dutchie ? 'Dutchie' : l.jane ? 'Jane' : '';
    const menuEmbed = l.dutchie ? `https://dutchie.com/embedded-menu/${esc(l.dutchie)}` : l.jane ? `https://www.iheartjane.com/stores/${esc(l.jane)}?embedded=true` : '';
    const menuBox = menuEmbed
      ? `<div class="menuembed"><iframe src="${menuEmbed}" loading="lazy" allow="payment" title="${esc(l.n)} menu"></iframe><div class="me-shield" aria-hidden="true"><span>Click to browse the menu</span></div><button class="me-btn" type="button" data-menu-expand aria-label="Expand menu">⤢ Expand menu</button></div><p class="pm-fine"><a href="${menuUrl}" target="_blank" rel="noopener">Open full menu on ${menuSrc} →</a> Menu, prices and deals are provided by the dispensary via ${menuSrc}; Dispensary.Reviews does not verify them. Confirm at the register.</p>`
      : menuUrl ? `<div class="pm-menucard"><div><b>${menuSrc ? 'Live menu &amp; online ordering' : 'Online menu'}</b><p>See today's products, prices and deals${menuSrc ? ` on ${menuSrc}, and order ahead for pickup` : ' on the dispensary\'s own site'}.</p></div><a class="btn-gd" href="${menuUrl}" target="_blank" rel="noopener">Browse the menu ↗</a></div><p class="pm-fine">Menu, prices and deals are provided by the dispensary${menuSrc ? ` via ${menuSrc}` : ''}; Dispensary.Reviews does not verify them. Confirm at the register.</p>` : '';

    const near = D.listings.filter(x => x.s === l.s && x.id !== l.id).sort((a, b) => ((a.x - l.x) ** 2 + (a.y - l.y) ** 2) - ((b.x - l.x) ** 2 + (b.y - l.y) ** 2)).slice(0, 6);

    return `<div class="wrap pm" style="padding-top:0">${l.demo?demoBanner(l):""}
<section class="pm-hero">
 <div class="pm-hero-c">
  <span class="pm-badge">★ Premium</span>
  ${P.logo ? `<img class="pm-logo${P.logoDark ? ' dark' : ''}" src="${esc(P.logo)}" alt="${esc(l.n)} logo" onerror="this.remove()">` : ''}<div class="pm-id"><h1>${esc(l.n)} ${tierChk(l)}</h1></div>
  <p class="pm-loc">${esc(l.c)}, ${esc(s.n)}</p>
  ${l.r ? `<div class="pm-rate"><span class="pm-stars">${stars(l.r)}</span><b>${Number(l.r).toFixed(1)}</b><a href="/dispensary/${l.id}/" data-jump="reviews">${l.rc || 0} review${l.rc === 1 ? '' : 's'}</a></div>` : ''}
  <div class="pm-chips">${chips.map(c => `<span>${esc(c)}</span>`).join('')}</div>
 </div>
 <div class="pm-hero-m"><img fetchpriority="high" loading="eager" src="${esc(heroSrc)}" alt="${esc(l.n)} ${heroP ? esc(heroP.c || 'storefront') : 'storefront'}" onerror="this.src='${stock(l, 1)}'"></div>
</section>
<div class="pm-bar"><div><b>${esc(addr)}</b>${lic ? `<span class="pm-fine">State license ${esc(lic.n)}</span>` : ''}${st ? `<span class="pm-open ${st.open ? 'on' : ''}">${esc(st.text)}</span>` : ''}</div><div class="pm-acts">${acts}<a class="btn-ot" href="${dir}" target="_blank" rel="noopener" style="text-decoration:none">Directions</a>${web ? `<a class="btn-ot" href="${esc(web)}" target="_blank" rel="noopener" style="text-decoration:none">Website</a>` : ''}<button class="btn-ot" id="pm-share">↗ Share</button></div></div>
<nav class="pm-nav">${nav.map(([id, t]) => `<a href="/dispensary/${l.id}/" data-jump="${id}">${t}</a>`).join('')}</nav>
<div class="pm-layout"><div class="pm-main">
<section class="pm-card" id="pm-overview"><div class="pm-k">Premium profile · ${esc(l.c)}</div><h2>Get to know ${esc(l.n)}</h2>${l.desc ? `<p class="pm-desc">${esc(l.desc)}</p>` : ''}${hl.length ? `<div class="pm-feats">${hl.map((h, i) => `<div class="pm-feat"><span class="pm-ic">${['⌂', '◎', '▤', '✦'][i]}</span><b>${esc(h.t)}</b><p>${esc(h.x)}</p></div>`).join('')}</div>` : ''}</section>
${photos.length > 1 ? `<section class="pm-card" id="pm-gallery"><div class="pm-k">Photo gallery</div><h2>Explore ${esc(l.n)}</h2><p class="pm-mut">Select any photo to enlarge it.</p><div class="pm-gal">${photos.map((p, i) => `<button class="pm-ph pm-hide-on-err" data-ph="${i}">${img(p)}<span>${esc(p.c || '')}</span></button>`).join('')}</div><p class="pm-fine">Photos published by ${esc(l.n)}.</p></section>` : ''}
${P.story && P.story.length ? `<section class="pm-card" id="pm-story"><div class="pm-k">Brand story</div><h2>${esc(P.storyTitle || 'Our story')}</h2><div class="pm-story${storyP ? '' : ' one'}">${storyP ? `<div class="pm-imgbox pm-hide-on-err">${img(storyP)}</div>` : ''}<div>${P.story.map(p => `<p>${esc(p)}</p>`).join('')}</div></div></section>` : ''}
<section class="pm-card" id="pm-experience"><div class="pm-k">The visit</div><h2>The dispensary experience</h2><div class="pm-story${expP ? '' : ' one'}">${expP ? `<div class="pm-imgbox pm-hide-on-err">${img(expP)}</div>` : ''}<div>
 ${[['Parking', vis.parking], ['Walk-ins', vis.walkIns], ['Appointments', vis.appointments], ['ID policy', vis.idPolicy], ['Pickup', vis.pickup], ['Accessibility', vis.accessibility], ['On-site consumption', vis.consumption]].filter(r => r[1]).map(r => `<div class="pm-row"><span>${r[0]}</span>${esc(r[1])}</div>`).join('')}
 ${am.length ? `<h3>Amenities</h3><div class="pm-tags">${am.map(tag).join('')}</div>` : ''}
 ${pay.length ? `<h3>Payment</h3><div class="pm-tags">${pay.map(tag).join('')}</div>` : ''}
</div></div></section>
${(prod.length || menuBox) ? `<section class="pm-card" id="pm-menu"><div class="pm-k">Menu</div><h2>Products &amp; menu</h2>${prod.length ? `<p class="pm-mut">Product categories on this dispensary's menu.</p><div class="pm-tags">${prod.map(tag).join('')}</div>` : ''}${menuBox}</section>` : ''}
${l.demo ? '' : `<section class="pm-card" id="pm-reviews"><div class="pm-k">Customer feedback</div><h2>Ratings &amp; reviews</h2>${l.r ? `<div class="pm-revsum"><div class="pm-big">${Number(l.r).toFixed(1)}</div><div><div class="pm-stars">${stars(l.r)}</div><b>${l.rc || 0} review${l.rc === 1 ? '' : 's'}</b></div></div>` : ''}<section class="revsec" id="revs" data-listing="${l.id}" style="margin:0;padding:0;border:0"><div id="revwrap"><p class="sub">Loading reviews…</p></div></section><p class="pm-fine">Premium is a paid listing upgrade. It does not influence ratings or review moderation.</p></section>`}
${vid || soc.length ? `<section class="pm-card"><div class="pm-k">More from ${esc(l.n)}</div><h2>Video &amp; social</h2>${vid ? `<div class="pm-video"><iframe src="${esc(vid)}" title="${esc(l.n)} video" loading="lazy" allow="encrypted-media; picture-in-picture" allowfullscreen></iframe></div>` : ''}${soc.length ? `<div class="pm-tags">${soc.map(([k, u]) => `<a class="pm-tag" href="${esc(u)}" target="_blank" rel="noopener">${({ instagram: 'Instagram', facebook: 'Facebook', x: 'X', youtube: 'YouTube' })[k] || k} ↗</a>`).join('')}</div>` : ''}</section>` : ''}
<section class="pm-card" id="pm-visit"><div class="pm-k">Location</div><h2>Find ${esc(l.n)}</h2><p>${esc(addr)}${l.ph ? ` · <a class="dtel" href="${telH(l)}">${esc(fph(l.ph))}</a>` : ''} · <a href="${dir}" target="_blank" rel="noopener">Get directions →</a></p><div class="locmap mapc" id="lmap" style="position:relative;top:0"></div></section>
<section class="pm-card" id="pm-faq"><div class="pm-k">Know before you go</div><h2>Frequently asked questions</h2>${faqs.map((f, i) => `<details${i ? '' : ' open'}><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}</section>
<section class="pm-card"><div class="pm-k">Editorial transparency</div><h2>About this profile</h2><p class="pm-fine">Information reviewed ${esc(P.at || 'December 2026')}${(P.src || []).length ? '. Sources: ' + P.src.filter(x => safeUrl(x.u)).map(x => `<a href="${esc(x.u)}" target="_blank" rel="noopener nofollow">${esc(x.t || host(x.u))}</a>`).join(', ') : ''}. Details can change; confirm hours, payment and policies with the dispensary before visiting.</p></section>
</div>
<aside class="pm-side"><section class="pm-card pm-loccard"><div class="pm-k">Location details</div><h3>${esc(l.n)}</h3>
 <div class="pm-row"><span>Address</span>${esc(l.a)}<br>${esc(l.c)}, ${esc(l.s)} ${esc(l.z || '')}</div>
 ${l.ph ? `<div class="pm-row"><span>Phone</span><a class="dtel" href="${telH(l)}">${esc(fph(l.ph))}</a></div>` : ''}
 ${web ? `<div class="pm-row"><span>Website</span><a href="${esc(web)}" target="_blank" rel="noopener">${esc(host(web))}</a></div>` : ''}
 <div class="pm-row"><span>Type</span>${esc(types.join(', '))}</div>
 ${P.hw ? `<div class="pm-row"><span>Hours</span>${st ? `<div class="pm-open ${st.open ? 'on' : ''}">${esc(st.text)}</div>` : ''}<div class="pm-hours">${[1, 2, 3, 4, 5, 6, 0].map(i => { const k = DK[i], t = now(tz).d === i; return `<span class="${t ? 'td' : ''}">${DN[k]}</span><b class="${t ? 'td' : ''}">${esc(dayText(P.hw[k]))}</b>`; }).join('')}</div>${P.hnote ? `<p class="pm-fine">${esc(P.hnote)}</p>` : ''}</div>` : (l.hrs ? `<div class="pm-row"><span>Hours</span>${esc(l.hrs)}</div>` : '')}
 ${lic ? `<div class="pm-row"><span>State license</span>${lic.url && safeUrl(lic.url) ? `<a href="${esc(lic.url)}" target="_blank" rel="noopener nofollow">${esc(lic.n)}</a>` : esc(lic.n)}${lic.reg ? `<small> · ${esc(lic.reg)}</small>` : ''}</div>` : ''}
 ${vis.parking ? `<div class="pm-row"><span>Parking</span>${esc(vis.parking)}</div>` : ''}
 <p class="pm-fine">Holiday hours may differ.</p></section>
</aside></div>
<div class="nearby"><div><div class="shead" style="margin-bottom:6px"><div><h2 style="font:600 22px/1.3 var(--sora);color:var(--ink);margin:0">Other nearby dispensaries</h2></div><a class="btn-ot" style="padding:8px 14px;font-size:13px;border-color:#999;color:#111" href="/explore/${l.s.toLowerCase()}/">See All</a></div><div class="rgrid">${near.map(rcard).join('')}</div></div><div class="mapc" id="nmap"></div></div>
<dialog class="pm-lb" id="pm-lb"><div class="pm-lbh"><b id="pm-lbt"></b><button class="btn-ot" id="pm-lbx">Close ×</button></div><img id="pm-lbi" alt=""></dialog>
</div>`;
  }

  function wire(l, P) {
    const photos = (P.photos || []).filter(p => safeUrl(p.u));
    const lb = document.getElementById('pm-lb');
    document.querySelectorAll('.pm-ph').forEach(b => b.onclick = () => {
      const p = photos[+b.dataset.ph]; if (!p || !lb || !lb.showModal) return;
      document.getElementById('pm-lbi').src = p.u; document.getElementById('pm-lbi').alt = p.c || l.n;
      document.getElementById('pm-lbt').textContent = p.c || ''; lb.showModal();
    });
    const x = document.getElementById('pm-lbx'); if (x) x.onclick = () => lb.close();
    if (lb) lb.addEventListener('click', e => { if (e.target === lb) lb.close(); });
    document.querySelectorAll('[data-jump]').forEach(a => a.onclick = e => {
      e.preventDefault(); const t = document.getElementById('pm-' + a.dataset.jump);
      if (t) window.scrollTo({ top: t.getBoundingClientRect().top + scrollY - 140, behavior: 'smooth' });
    });
    const sh = document.getElementById('pm-share');
    if (sh) sh.onclick = async () => {
      const url = location.origin + '/#d-' + l.id;
      try { if (navigator.share) await navigator.share({ title: l.n, url }); else { await navigator.clipboard.writeText(url); sh.textContent = '✓ Link copied'; } } catch (e) {}
    };
  }

  // Called by route(). Renders the Premium layout, or calls fallback() when no profile exists.
  window.renderPremium = async function (l, app, fallback) {
    bind();
    const P = await Promise.race([load(l.id), new Promise(r => setTimeout(() => r(null), 3500))]);
    if (location.hash !== '#d-' + l.id) return;
    if (!P) { fallback(); return; }
    app.innerHTML = html(l, P);
    wire(l, P);
    loadReviews();
    requestAnimationFrame(() => {
      const nm = $('#nmap'); if (nm) nm.dataset.allpins = '1'; // nearby map mirrors the 6 cards, so all their pins show
      drawMap(nm, window.__dr.nearList(l));
      const lm = $('#lmap'); if (lm) drawMap(lm, [l]);
    });
  };

  // ---------- Contact popup (replaces the generic modal for listings) ----------
  window.openContact = async function (l) {
    bind();
    const P = (l.id in cache) ? cache[l.id] : await Promise.race([load(l.id), new Promise(r => setTimeout(() => r(null), 1500))]);
    const tz = tzFor(l), st = P ? status(P.hw, tz) : null;
    const addr = `${l.a}, ${l.c}, ${l.s} ${l.z || ''}`.trim();
    const dir = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(`${l.n}, ${addr}`);
    const web = l.web ? (l.web.startsWith('http') ? l.web : 'https://' + l.web) : '';
    const today = P && P.hw ? dayText(P.hw[DK[now(tz).d]]) : null;
    const soc = Object.entries((P && P.social) || {}).filter(([, u]) => safeUrl(u));
    const box = $('#mbox');
    box.classList.add('ct');
    box.innerHTML = `<button class="ct-x" type="button" aria-label="Close">×</button>
<div class="ct-h">${P && P.logo ? `<img class="ct-logo${P.logoDark ? ' dark' : ''}" src="${esc(P.logo)}" alt="" onerror="this.remove()">` : ''}<div><h3>Contact ${esc(l.n)}</h3><p>${esc(addr)}</p></div></div>
${st ? `<div class="pm-open ${st.open ? 'on' : ''}" style="margin:2px 0 10px">${esc(st.text)}${today ? ' · today ' + esc(today) : ''}</div>` : (l.hrs ? `<p class="pm-fine" style="margin:0 0 10px">Hours: ${esc(l.hrs)}</p>` : '')}
<div class="ct-acts">${l.ph ? `<a class="btn-tl" href="${telH(l)}">Call ${esc(fph(l.ph))}</a>` : ''}<a class="btn-ot" href="${dir}" target="_blank" rel="noopener">Directions</a>${web ? `<a class="btn-ot" href="${esc(web)}" target="_blank" rel="noopener">Website</a>` : ''}</div>
${soc.length ? `<div class="ct-soc">${soc.map(([k, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${({ instagram: 'Instagram', facebook: 'Facebook', x: 'X', youtube: 'YouTube' })[k] || k} ↗</a>`).join('')}</div>` : ''}
<form id="ctf" novalidate><div class="ct-k">Send a message</div>
<div class="ct-row"><div><label for="ct-n">Your name</label><input id="ct-n" name="name" required autocomplete="name" maxlength="100"></div><div><label for="ct-e">Email</label><input id="ct-e" name="email" type="email" required autocomplete="email" maxlength="254"></div></div>
<label for="ct-p">Phone <span>(optional)</span></label><input id="ct-p" name="phone" type="tel" autocomplete="tel" maxlength="30">
<label for="ct-m">Message</label><textarea id="ct-m" name="message" required maxlength="2000" rows="4" placeholder="Ask about products, hours, parking or anything else."></textarea>
<input class="ct-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true">
<p class="ct-err" id="ct-err" role="alert"></p>
<button class="btn-gd" type="submit" id="ct-s">Send message</button>
<p class="pm-fine">Sent through Dispensary.Reviews. Please don't include medical or payment details. For anything urgent, call the store.</p></form>
<div class="ct-ok" id="ct-ok" hidden><b>Message sent.</b><p>Thanks, we've received your message for ${esc(l.n)}. Replies go to the email you provided.</p><button class="btn-ot" type="button" id="ct-done">Close</button></div>`;
    const m = $('#modal'); m.classList.add('on');
    const close = () => { m.classList.remove('on'); box.classList.remove('ct'); };
    box.querySelector('.ct-x').onclick = close;
    const f = document.getElementById('ctf'), err = document.getElementById('ct-err'), btn = document.getElementById('ct-s');
    f.onsubmit = async e => {
      e.preventDefault(); err.textContent = '';
      const fd = Object.fromEntries(new FormData(f));
      if (!f.checkValidity()) { err.textContent = 'Please fill in your name, a valid email and a message.'; return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const r = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: l.id, ...fd }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || (r.status === 429 ? 'Too many messages. Please try again later.' : 'Could not send your message. Please call instead.'));
        f.hidden = true; const ok = document.getElementById('ct-ok'); ok.hidden = false;
        document.getElementById('ct-done').onclick = close;
      } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Send message'; }
    };
    setTimeout(() => { const n = document.getElementById('ct-n'); if (n) n.focus(); }, 50);
  };
  // ---------- Select listing page (layout from the Select template) ----------
  // Uses only data.js fields (no profile fetch): desc, img, hw/hrs, pay, am, prod, menu.
  const TZN = { 'America/New_York': 'Eastern', 'America/Detroit': 'Eastern', 'America/Indiana/Indianapolis': 'Eastern', 'America/Chicago': 'Central', 'America/Denver': 'Mountain', 'America/Boise': 'Mountain', 'America/Phoenix': 'Arizona', 'America/Los_Angeles': 'Pacific', 'America/Anchorage': 'Alaska', 'Pacific/Honolulu': 'Hawaii', 'America/Puerto_Rico': 'Atlantic' };
  const ICO = {
    pin: '<path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/>',
    ph: '<path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.6 2.8a2 2 0 0 1-.6 2.1L7.8 10a16 16 0 0 0 6.2 6.2l1.4-1.3a2 2 0 0 1 2.1-.6l2.8.6a2 2 0 0 1 1.7 2Z"/>',
    web: '<circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/>',
    cash: '<rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/>',
    card: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/>',
  };
  const svg = k => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[k]}</svg>`;

  // Group consecutive days with the same hours: "Monday – Wednesday  9 AM – 8 PM".
  function hoursRows(hw, today) {
    const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'], rows = [];
    for (const d of order) { const v = hw[d], last = rows[rows.length - 1]; if (last && last.v === v) last.to = d; else rows.push({ from: d, to: d, v }); }
    return rows.map(r => { const on = order.indexOf(today) >= order.indexOf(r.from) && order.indexOf(today) <= order.indexOf(r.to);
      return `<span class="${on ? 'ps-today' : ''}">${DN[r.from]}${r.to !== r.from ? ' – ' + DN[r.to] : ''}</span><b class="${on ? 'ps-today' : ''}">${esc(dayText(r.v))}</b>`; }).join('');
  }

  // Select photos: researched gallery (pics, up to 3) or the single listing photo.
  function selPhotos(l) {
    const pics = (l.pics || []).filter(x => safeUrl(x.u)).slice(0, 3);
    if (pics.length) return pics.map(x => ({ u: x.u, c: x.c || '' }));
    return l.img && l.img.indexOf('/') > 0 ? [{ u: `https://res.cloudinary.com/${window.__dr.CLOUD || 'ubydg0t9'}/image/upload/c_fill,w_1200,h_620,q_auto,f_auto/${l.img}`, c: '' }] : [];
  }

  function selectHtml(l) {
    const s = ST(l.s), tz = tzFor(l), rec = l.cats.includes('rec'), med = l.cats.includes('med');
    const addr = `${l.a}, ${l.c}, ${l.s} ${l.z || ''}`.trim();
    const dir = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(`${l.n}, ${addr}`);
    const web = l.web ? (l.web.startsWith('http') ? l.web : 'https://' + l.web) : '';
    const initials = l.n.replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(the|of|and|dispensary|cannabis|co)$/i.test(w)).slice(0, 2).map(w => w[0].toUpperCase()).join('') || l.n[0];
    const typeLine = rec && med ? 'Adult-use &amp; medical dispensary · 21+' : rec ? 'Adult-use recreational dispensary · 21+' : 'Medical dispensary · medical card required';
    const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
    const photos = selPhotos(l);
    const st = l.hw ? status(l.hw, tz) : null, today = DK[now(tz).d];
    const pay = l.pay || [], am = l.am || [], prod = l.prod || [];
    const menuUrl = l.dutchie ? `https://dutchie.com/dispensary/${esc(l.dutchie)}` : l.jane ? `https://www.iheartjane.com/stores/${esc(l.jane)}` : (l.menu && /^https:\/\//.test(l.menu) ? esc(l.menu) : '');
    const menuEmbed = l.dutchie ? `https://dutchie.com/embedded-menu/${esc(l.dutchie)}` : l.jane ? `https://www.iheartjane.com/stores/${esc(l.jane)}?embedded=true` : '';
    const menuSrc = l.dutchie ? 'Dutchie' : l.jane ? 'Jane' : '';
    const near = window.__dr.nearList(l);
    const tag = x => `<span class="pm-tag">${esc(x)}</span>`;
    return `<div class="wrap ps">
${l.demo ? demoBanner(l) : ''}
<nav class="ps-crumb"><a href="/">Home</a> / <a href="/explore/${l.s.toLowerCase()}/">${esc(s.n)}</a> / ${esc(l.c)} / ${esc(l.n)}</nav>
<div class="ps-grid"><div class="ps-main">
<article class="ps-card ps-head" id="dtop"><div class="ps-badge">✦ SELECT LISTING</div>
<div class="ps-id"><div class="ps-logo${l.logo && l.lgd ? ' dark' : ''}" aria-hidden="true">${l.logo && safeUrl(l.logo) ? `<img src="${esc(l.logo)}" alt="" onerror="this.remove()">` : ''}<span>${esc(initials)}</span></div><div><h1>${esc(l.n)} ${tierChk(l)}</h1><div class="ps-loc">${esc(l.c)}, ${esc(s.n)}</div>
${l.r ? `<div class="ps-rate"><span class="ps-stars" aria-label="${Number(l.r).toFixed(1)} stars">${stars(l.r)}</span><b>${Number(l.r).toFixed(1)}</b><span class="ps-mut">(${l.rc || 0} review${l.rc === 1 ? '' : 's'})</span></div>` : ''}</div></div>
<div class="ps-type">${typeLine}</div><p class="ps-addr">${esc(addr)}</p></article>
${l.desc ? `<section class="ps-card"><h2>About ${esc(l.n)}</h2><p>${esc(l.desc)}</p></section>` : ''}
${photos.length ? `<section class="ps-card"><h2>Photos</h2><div class="ps-gal${photos.length === 1 ? ' one' : ''}">${photos.map((x, i) => `<button type="button" class="ps-photo pm-ph" data-ph="${i}" aria-label="View ${esc(x.c || 'photo')}"><img src="${esc(x.u)}" alt="${esc(x.c || l.n)}" loading="lazy" onerror="this.closest('.ps-photo').remove()">${x.c ? `<span class="ps-cap">${esc(x.c)}</span>` : ''}</button>`).join('')}</div><p class="ps-fine">${l.pics && l.pics.length ? `Photography courtesy of ${esc(l.n)}.` : 'Photography from the dispensary\'s public listing.'}</p></section>` : ''}
${(prod.length || am.length) ? `<section class="ps-card"><h2>Products &amp; amenities</h2>${prod.length ? `<p class="ps-sub">Product categories on this dispensary's menu.</p><div class="pm-tags">${prod.map(tag).join('')}</div>` : ''}${am.length ? `<p class="ps-sub">Amenities &amp; services</p><div class="pm-tags">${am.map(tag).join('')}</div>` : ''}</section>` : ''}
${menuUrl ? `<section class="ps-card"><h2>Menu</h2>${menuEmbed ? `<div class="menuembed"><iframe src="${menuEmbed}" loading="lazy" allow="payment" title="${esc(l.n)} menu"></iframe><div class="me-shield" aria-hidden="true"><span>Click to browse the menu</span></div><button class="me-btn" type="button" data-menu-expand aria-label="Expand menu">⤢ Expand menu</button></div><p class="ps-fine"><a href="${menuUrl}" target="_blank" rel="noopener">Open full menu on ${menuSrc} →</a> Menu and prices are provided by the dispensary; confirm at the register.</p>` : `<p><a class="btn-ot" style="display:inline-block;text-decoration:none" href="${menuUrl}" target="_blank" rel="noopener">View the online menu ↗</a></p>`}</section>` : ''}
<section class="ps-card"><h2>Location &amp; map</h2><p class="ps-addr" style="margin-top:0">${esc(addr)} · <a href="${dir}" target="_blank" rel="noopener">Get directions →</a></p><div class="locmap mapc ps-map" id="lmap" style="position:relative;top:0"></div></section>
${l.demo ? '' : `<section class="ps-card"><h2>Ratings &amp; reviews</h2>${l.r ? `<div class="ps-rate" style="margin-top:0"><span class="ps-stars">${stars(l.r)}</span><b>${Number(l.r).toFixed(1)} out of 5</b><span class="ps-mut">${l.rc || 0} review${l.rc === 1 ? '' : 's'}</span></div>` : ''}<section class="revsec" id="revs" data-listing="${l.id}" style="margin:10px 0 0;padding:0;border:0"><div id="revwrap"><p class="sub">Loading reviews…</p></div></section><p class="ps-fine">Paid placement does not influence customer ratings.</p></section>`}
</div>
<aside class="ps-side"><section class="ps-card ps-info"><h2>Business information</h2>
<div class="ps-fact">${svg('pin')}<div><small>Address</small><p>${esc(l.a)}<br>${esc(l.c)}, ${esc(l.s)} ${esc(l.z || '')}</p></div></div>
${l.ph ? `<div class="ps-fact">${svg('ph')}<div><small>Telephone</small><p><a href="${telH(l)}">${esc(fph(l.ph))}</a></p></div></div>` : ''}
${web ? `<div class="ps-fact">${svg('web')}<div><small>Website</small><p><a href="${esc(web)}" target="_blank" rel="noopener">${esc(host(web))}</a></p></div></div>` : ''}
${(l.hw || l.hrs) ? `<hr class="ps-rule"><div class="ps-fact" style="margin-bottom:6px">${svg('clock')}<div><small>Business hours${l.hw ? ' · ' + (TZN[tz] || 'local') + ' time' : ''}</small>${st ? `<div class="pm-open ${st.open ? 'on' : ''}" style="margin:2px 0 0">${esc(st.text)}</div>` : ''}</div></div>${l.hw ? `<div class="ps-hours">${hoursRows(l.hw, today)}</div>` : `<p class="ps-fine" style="margin:4px 0 8px">${esc(l.hrs)}</p>`}<p class="ps-fine">Published hours may vary on holidays.</p>` : ''}
${pay.length ? `<hr class="ps-rule"><h3 class="ps-h3">Payment methods accepted</h3><div class="ps-pay">${pay.map(p => `<span>${svg(/cash/i.test(p) ? 'cash' : 'card')}${esc(p)}</span>`).join('')}</div>` : ''}
<button type="button" class="btn-gd ps-btn" data-modal="contact" data-for="${l.id}">Business inquiry</button>
${l.ph ? `<a class="btn-ot ps-btn" href="${telH(l)}">Call ${esc(fph(l.ph))}</a>` : ''}</section>
<section class="ps-card ps-up"><div class="ps-eye">For business owners</div><h2>Make your brand the destination.</h2><p>Upgrade from Select to Premium for a dedicated, expanded business profile.</p><ul><li>Full-width hero photography</li><li>Expanded brand story and photo gallery</li><li>Multimedia and company updates</li><li>Highest directory placement</li><li>No competitor advertising</li></ul><a class="btn-gd ps-btn" href="/for-dispensaries/">Explore Premium</a></section>
<section class="ps-card ps-ad" aria-label="Reserved sponsored directory placement"><b>Sponsored placement</b><p>Reserved for eligible featured listings.</p></section>
</aside></div>
<div class="nearby"><div><div class="shead" style="margin-bottom:6px"><div><h2 style="font:600 22px/1.3 var(--sora);color:var(--ink);margin:0">Other nearby dispensaries</h2></div><a class="btn-ot" style="padding:8px 14px;font-size:13px;border-color:#999;color:#111" href="/explore/${l.s.toLowerCase()}/">See All</a></div><div class="rgrid">${near.map(rcard).join('')}</div></div><div class="mapc" id="nmap"></div></div>
<dialog class="pm-lb" id="pm-lb"><button class="pm-lbx" id="pm-lbx" aria-label="Close">×</button><img id="pm-lbi" alt=""><p id="pm-lbt"></p></dialog>
</div>`;
  }

  window.renderSelect = function (l, app) {
    bind();
    app.innerHTML = selectHtml(l);
    wire(l, { photos: selPhotos(l) });
    if (!l.demo) loadReviews();
    const acts = `${l.ph ? `<a class="btn-tl" href="${telH(l)}" style="text-decoration:none">Call<span class="cn"> ${esc(fph(l.ph))}</span></a>` : ''}<button class="btn-gd" data-modal="contact" data-for="${l.id}">Business inquiry</button>`;
    $('#sbar').className = 'sbar s';
    $('#sbar').innerHTML = `<div class="in"><div><h3>${esc(l.n)} ${tierChk(l)}</h3><div class="dmeta" style="font-size:11px"><span>${esc(`${l.a}, ${l.c}, ${l.s}`)}</span></div></div><div class="dact">${acts}</div></div>`;
    requestAnimationFrame(() => {
      const nm = $('#nmap'); if (nm) nm.dataset.allpins = '1';
      drawMap(nm, window.__dr.nearList(l));
      const lm = $('#lmap'); if (lm) drawMap(lm, [l]);
    });
  };

  // ---------- Free listing page (layout from the Basic/free listing template) ----------
  // Directory basics only: name, location, rating, address, business type. No contact details.
  function freeHtml(l) {
    const s = ST(l.s), rec = l.cats.includes('rec'), med = l.cats.includes('med');
    const type = rec && med ? 'Adult-use &amp; medical dispensary' : rec ? 'Adult-use recreational dispensary' : med ? 'Medical dispensary' : esc(l.cats.map(c => TYPES[c]).join(', '));
    const stars = n => '★★★★★'.slice(0, Math.round(n)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(n));
    const near = window.__dr.nearList(l);
    return `<div class="wrap ps pf">
${l.demo ? demoBanner(l) : ''}
<nav class="ps-crumb"><a href="/">Home</a> / <a href="/explore/${l.s.toLowerCase()}/">${esc(s.n)}</a> / ${esc(l.c)} / ${esc(l.n)}</nav>
<div class="ps-grid">
<article class="ps-card ps-head pf-card" id="dtop" aria-label="Basic directory listing"><div class="pf-type">Basic directory listing</div>
<div class="ps-id"><div class="ps-logo pf-pin" aria-hidden="true">${svg('pin')}</div><div><h1>${esc(l.n)}</h1><div class="ps-loc">${esc(l.c)}, ${esc(s.n)}</div></div></div>
${l.r ? `<div class="ps-rate" style="margin-top:18px"><span class="ps-stars" aria-label="${Number(l.r).toFixed(1)} stars">${stars(l.r)}</span><b>${Number(l.r).toFixed(1)}</b><span class="ps-mut">(${l.rc || 0} review${l.rc === 1 ? '' : 's'})</span></div>` : ''}
<hr class="ps-rule">
<div class="ps-fact">${svg('pin')}<div><small>Address</small><p>${esc(l.a)}<br>${esc(l.c)}, ${esc(l.s)} ${esc(l.z || '')}</p></div></div>
<div class="ps-fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M3 9h18v12H3zM2 9l3-6h14l3 6M9 21v-7h6v7"/></svg><div><small>Business type</small><p>${type}</p></div></div>
<p class="ps-fine" style="margin-top:20px!important">Basic directory information. Details may change; owners can claim this listing to verify and update it.</p>
<div class="pf-claimrow" style="margin-top:22px;padding:18px 20px;border:1px dashed #d8b35a;border-radius:14px;background:#fff8e4;display:flex;flex-wrap:wrap;align-items:center;gap:14px;justify-content:space-between"><div style="flex:1;min-width:200px"><b style="display:block;font-size:15px;color:#303022;margin-bottom:2px">Is this your dispensary?</b><small style="color:#64645e;font-size:13px">Claim this listing to verify details, add photos, and respond to reviews.</small></div><a class="btn-gd" style="width:auto;flex-shrink:0" href="/for-dispensaries/?claim=${encodeURIComponent(l.id)}">Claim this listing</a></div></article>
<aside class="ps-card ps-up pf-owner"><div class="ps-eye">For business owners</div><h2>Make your listing stand out.</h2><p>Give visitors a more complete picture of your business with an enhanced profile.</p><ul><li>Business logo and photo gallery</li><li>Expanded business information</li><li>Enhanced visibility and branding</li></ul>
<a class="btn-gd ps-btn" href="/for-dispensaries/?claim=${encodeURIComponent(l.id)}">Claim Your Listing</a>
<div class="dact pf-claim"></div>
<button type="button" class="pf-link" data-correction="${l.id}">Request a listing correction</button></aside>
</div>
<div class="nearby"><div><div class="shead" style="margin-bottom:6px"><div><h2 style="font:600 22px/1.3 var(--sora);color:var(--ink);margin:0">Other nearby dispensaries</h2></div><a class="btn-ot" style="padding:8px 14px;font-size:13px;border-color:#999;color:#111" href="/explore/${l.s.toLowerCase()}/">See All</a></div><div class="rgrid">${near.map(rcard).join('')}</div></div><div class="mapc" id="nmap"></div></div>
</div>`;
  }

  // Listing-correction form (any tier) -> /api/leads with kind "correction".
  function openCorrection(l) {
    const box = $('#mbox'); box.classList.add('ct');
    box.innerHTML = `<button class="ct-x" type="button" aria-label="Close">×</button><h3 style="margin:0 0 6px">Request a correction</h3><p class="pm-fine" style="margin:0 0 6px">${esc(l.n)} · ${esc(l.c)}, ${esc(l.s)}. Tell us what is wrong or out of date; our team reviews every request.</p>
<form id="ctf" novalidate><div class="ct-row"><div><label for="ct-n">Your name</label><input id="ct-n" name="name" required maxlength="100" autocomplete="name"></div><div><label for="ct-e">Email</label><input id="ct-e" name="email" type="email" required maxlength="254" autocomplete="email"></div></div>
<label for="ct-m">What needs correcting?</label><textarea id="ct-m" name="message" required maxlength="2000" rows="4" placeholder="e.g. the store moved, new name, wrong hours or type, permanently closed…"></textarea>
<input class="ct-hp" name="website" tabindex="-1" autocomplete="off" aria-hidden="true"><p class="ct-err" id="ct-err" role="alert"></p><button class="btn-gd" type="submit" id="ct-s">Send request</button></form>
<div class="ct-ok" id="ct-ok" hidden><b>Request received.</b><p>Thanks, we'll review the listing for ${esc(l.n)}.</p><button class="btn-ot" type="button" id="ct-done">Close</button></div>`;
    const m = $('#modal'); m.classList.add('on');
    const close = () => { m.classList.remove('on'); box.classList.remove('ct'); };
    box.querySelector('.ct-x').onclick = close;
    const f = document.getElementById('ctf'), err = document.getElementById('ct-err'), btn = document.getElementById('ct-s');
    f.onsubmit = async e => {
      e.preventDefault(); err.textContent = '';
      if (!f.checkValidity()) { err.textContent = 'Please fill in your name, a valid email and what needs correcting.'; return; }
      btn.disabled = true; btn.textContent = 'Sending…';
      try {
        const r = await fetch('/api/leads', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ listingId: l.id, kind: 'correction', ...Object.fromEntries(new FormData(f)) }) });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.error || (r.status === 429 ? 'Too many requests. Please try again later.' : 'Could not send your request.'));
        f.hidden = true; document.getElementById('ct-ok').hidden = false; document.getElementById('ct-done').onclick = close;
      } catch (x) { err.textContent = x.message; btn.disabled = false; btn.textContent = 'Send request'; }
    };
    setTimeout(() => { const n = document.getElementById('ct-n'); if (n) n.focus(); }, 50);
  }

  window.renderFree = function (l, app) {
    bind();
    app.innerHTML = freeHtml(l);
    const cb = app.querySelector('[data-correction]'); if (cb) cb.onclick = () => openCorrection(l);
    $('#sbar').className = 'sbar';
    $('#sbar').innerHTML = '';
    requestAnimationFrame(() => {
      const nm = $('#nmap'); if (nm) nm.dataset.allpins = '1';
      drawMap(nm, window.__dr.nearList(l));
    });
  };

  // exported for tests
  window.__pmStatus = status; window.__pmTz = tzFor;
})();
