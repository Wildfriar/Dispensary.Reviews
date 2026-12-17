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

    const menuBox = l.dutchie || l.jane ? (() => {
      const d = !!l.dutchie, src = d ? 'Dutchie' : 'Jane';
      const f = d ? `https://dutchie.com/embedded-menu/${esc(l.dutchie)}` : `https://www.iheartjane.com/stores/${esc(l.jane)}?embedded=true`;
      const o = d ? `https://dutchie.com/dispensary/${esc(l.dutchie)}` : `https://www.iheartjane.com/stores/${esc(l.jane)}`;
      return `<div class="menuembed"><iframe src="${f}" loading="lazy" allow="payment" title="${esc(l.n)} menu"></iframe></div><p class="pm-fine"><a href="${o}" target="_blank" rel="noopener">Open full menu on ${src} →</a> Menu, prices and deals are provided by the dispensary via ${src}; Dispensary.Reviews does not verify them. Confirm at the register.</p>`;
    })() : (l.menu && /^https:\/\//.test(l.menu) ? `<p><a class="btn-ot" style="display:inline-block;text-decoration:none" href="${esc(l.menu)}" target="_blank" rel="noopener">View the online menu →</a></p>` : '');

    const near = D.listings.filter(x => x.s === l.s && x.id !== l.id).sort((a, b) => ((a.x - l.x) ** 2 + (a.y - l.y) ** 2) - ((b.x - l.x) ** 2 + (b.y - l.y) ** 2)).slice(0, 6);

    return `<div class="wrap pm" style="padding-top:0">${l.demo?demoBanner(l):""}
<section class="pm-hero">
 <div class="pm-hero-c">
  <span class="pm-badge">★ Premium</span>
  ${P.logo ? `<img class="pm-logo${P.logoDark ? ' dark' : ''}" src="${esc(P.logo)}" alt="${esc(l.n)} logo" onerror="this.remove()">` : ''}<div class="pm-id"><h1>${esc(l.n)} ${tierChk(l)}</h1></div>
  <p class="pm-loc">${esc(l.c)}, ${esc(s.n)}</p>
  ${l.r ? `<div class="pm-rate"><span class="pm-stars">${stars(l.r)}</span><b>${Number(l.r).toFixed(1)}</b><a href="#d-${l.id}" data-jump="reviews">${l.rc || 0} review${l.rc === 1 ? '' : 's'}</a></div>` : ''}
  <div class="pm-chips">${chips.map(c => `<span>${esc(c)}</span>`).join('')}</div>
 </div>
 <div class="pm-hero-m"><img src="${esc(heroSrc)}" alt="${esc(l.n)} ${heroP ? esc(heroP.c || 'storefront') : 'storefront'}" onerror="this.src='${stock(l, 1)}'"></div>
</section>
<div class="pm-bar"><div><b>${esc(addr)}</b>${lic ? `<span class="pm-fine">State license ${esc(lic.n)}</span>` : ''}${st ? `<span class="pm-open ${st.open ? 'on' : ''}">${esc(st.text)}</span>` : ''}</div><div class="pm-acts">${acts}<a class="btn-ot" href="${dir}" target="_blank" rel="noopener" style="text-decoration:none">Directions</a>${web ? `<a class="btn-ot" href="${esc(web)}" target="_blank" rel="noopener" style="text-decoration:none">Website</a>` : ''}<button class="btn-ot" id="pm-share">↗ Share</button></div></div>
<nav class="pm-nav">${nav.map(([id, t]) => `<a href="#d-${l.id}" data-jump="${id}">${t}</a>`).join('')}</nav>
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
 <section class="pm-card pm-cta"><div class="pm-k">Get in touch</div><h3>Questions for ${esc(l.n)}?</h3><p class="pm-fine">Send a message straight to the dispensary, or call during opening hours.</p><div class="pm-acts">${l.ph ? `<a class="btn-tl" href="${telH(l)}" style="text-decoration:none">Call</a>` : ''}<button class="btn-gd" data-modal="contact" data-for="${l.id}">Contact Now</button></div></section>
</aside></div>
<div class="nearby"><div><div class="shead" style="margin-bottom:6px"><div><h2 style="font:600 22px/1.3 var(--sora);color:var(--ink);margin:0">Other nearby dispensaries</h2></div><a class="btn-ot" style="padding:8px 14px;font-size:13px;border-color:#999;color:#111" href="#explore-${l.s.toLowerCase()}">See All</a></div><div class="rgrid">${near.map(rcard).join('')}</div></div><div class="mapc" id="nmap"></div></div>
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
      drawMap($('#nmap'), D.listings.filter(x => x.s === l.s));
      const lm = $('#lmap'); if (lm) drawMap(lm, [l]);
    });
  };
  // exported for tests
  window.__pmStatus = status; window.__pmTz = tzFor;
})();
