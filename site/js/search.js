// Directory search: tokenised, typo-tolerant, ranked matching over the listings in data.js,
// plus a suggestion dropdown for the header / mobile search boxes.
//
//   DRSearch.run(q)        -> { hits: Map(id -> score), filters, zip } (cached per query)
//   DRSearch.didYouMean(q) -> corrected query string or ''
//
// Each query word must match the listing's name, city, state, ZIP or street address:
// exactly, as a prefix, or with one typo (longer words). Filler words ("dispensary", "near",
// "in") are ignored, punctuation/accents are dropped, and st/saint, ft/fort, mt/mount are
// treated alike. Feature words ("delivery", "medical", "open now", "atm"…) become filters.
(function () {
  const D = () => (window.__dr && window.__dr.D) || window.__DATA || { listings: [], states: [] };

  const CANON = { st: 'saint', ste: 'saint', ft: 'fort', mt: 'mount', mtn: 'mountain', n: 'north', s: 'south', e: 'east', w: 'west', ctr: 'center', centre: 'center', '&': 'and' };
  const STOP = new Set(['dispensary', 'dispensaries', 'cannabis', 'marijuana', 'weed', 'pot', 'store', 'stores', 'shop', 'shops', 'near', 'me', 'nearby', 'in', 'the', 'a', 'an', 'of', 'at', 'and', 'for', 'best', 'find', 'top', 'around', 'close', 'to', 'co', 'llc', 'inc']);
  // Feature words -> filter. am = amenity label in listing.am (verified tiered data).
  const FEATURES = [
    [/\bdeliver(y|ies|s)?\b/, { am: 'Delivery' }],
    [/\bcurbside\b/, { am: 'Curbside Pickup' }],
    [/\bonline order(ing)?\b|\border online\b/, { am: 'Online Ordering' }],
    [/\batms?\b/, { am: 'ATM On-Site' }],
    [/\bveterans?( discount)?\b/, { am: 'Veteran Discount' }],
    [/\bada\b|\bwheelchair\b|\baccessible\b/, { am: 'ADA Accessible' }],
    [/\bfirst ?time( deals?)?\b/, { am: 'First-Time Deals' }],
    [/\bopen late\b|\blate night\b/, { am: 'Open Late' }],
    [/\bopen now\b/, { open: true }],
    [/\bmedical\b|\bmed\b|\bmmj\b/, { cat: 'med' }],
    [/\brecreational\b|\brec\b|\badult ?use\b/, { cat: 'rec' }],
    [/\bhemp\b|\bcbd\b/, { cat: 'hemp' }],
  ];

  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/['’`]/g, '').replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
  const toks = s => norm(s).split(' ').filter(Boolean).map(t => CANON[t] || t);

  // Optimal string alignment distance, bailing out once it exceeds max.
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    const d = []; for (let i = 0; i <= a.length; i++) { d[i] = [i]; }
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) {
      let rowMin = 1e9;
      for (let j = 1; j <= b.length; j++) {
        const c = a[i - 1] === b[j - 1] ? 0 : 1;
        let v = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, d[i - 2][j - 2] + 1);
        d[i][j] = v; if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return max + 1;
    }
    return d[a.length][b.length];
  }
  const fuzzMax = t => (t.length >= 8 ? 2 : t.length >= 4 ? 1 : 0);

  // ---------- index (built once, after data loads) ----------
  let IDX = null, VOCAB = null, ZIPS = null;
  function build() {
    const d = D(); if (!d.listings.length) return false;
    const SN = {}; (d.states || []).forEach(s => { SN[s.c] = s.n; });
    IDX = d.listings.map(l => {
      const name = toks(l.n), city = toks(l.c), state = toks((SN[l.s] || '') + ' ' + l.s), addr = toks(l.a), zip = String(l.z || '').slice(0, 5);
      return { l, name, city, state, addr, zip, nameN: norm(l.n).split(' ').map(t => CANON[t] || t).join(' ') };
    });
    VOCAB = new Map(); // word -> frequency, for "did you mean"
    const add = t => { if (t.length > 2 && !STOP.has(t)) VOCAB.set(t, (VOCAB.get(t) || 0) + 1); };
    IDX.forEach(x => { x.name.forEach(add); x.city.forEach(add); x.state.forEach(add); });
    ZIPS = new Map(); IDX.forEach(x => { if (x.zip && x.l.lt != null) { const z = ZIPS.get(x.zip) || [0, 0, 0]; z[0] += x.l.lt; z[1] += x.l.ln; z[2]++; ZIPS.set(x.zip, z); } });
    return true;
  }

  // Best match of one query word against a list of words: 3 exact, 2 prefix, 1 typo, 0 none.
  function wordMatch(q, words) {
    let best = 0;
    for (const w of words) {
      if (w === q) return 3;
      if (best < 2 && q.length >= 3 && w.startsWith(q)) best = 2;
      else if (best < 1) { const m = fuzzMax(q); if (m && Math.abs(w.length - q.length) <= m && w[0] === q[0] && dist(q, w, m) <= m) best = 1; }
    }
    return best;
  }
  const W = { name: 10, city: 6, state: 3, addr: 2 };

  function parse(raw) {
    let s = ' ' + norm(raw) + ' ';
    const filters = { am: [], cat: null, open: false, near: /\bnear ?me\b|\bnearby\b|\bclosest\b|\baround me\b/.test(s) };
    for (const [re, f] of FEATURES) {
      if (re.test(s)) { if (f.am) filters.am.push(f.am); if (f.cat) filters.cat = f.cat; if (f.open) filters.open = true; s = s.replace(re, ' '); }
    }
    let words = s.split(/\s+/).filter(Boolean).map(t => CANON[t] || t);
    const zip = words.find(t => /^\d{5}$/.test(t)) || null;
    words = words.filter(t => t !== zip);
    const core = words.filter(t => !STOP.has(t));
    return { words: core, filters, zip, phrase: core.join(' ') };
  }

  const KM = (a, b, c, d) => { const r = Math.PI / 180, x = (d - b) * r * Math.cos((a + c) / 2 * r), y = (c - a) * r; return Math.sqrt(x * x + y * y) * 6371; };

  let cacheQ = null, cacheR = null;
  function run(raw) {
    if (raw === cacheQ && cacheR) return cacheR;
    if (!IDX && !build()) return { hits: null, filters: {}, zip: null };
    const P = parse(raw), hits = new Map();
    const status = window.__pmStatus, tzf = window.__pmTz;
    let zc = null; if (P.zip && ZIPS.has(P.zip)) { const z = ZIPS.get(P.zip); zc = [z[0] / z[2], z[1] / z[2]]; }
    for (const x of IDX) {
      const l = x.l;
      if (P.filters.cat && !l.cats.includes(P.filters.cat)) continue;
      if (P.filters.am.length && !(l.sel && P.filters.am.every(a => (l.am || []).includes(a)))) continue;
      if (P.filters.open && !(l.hw && status && tzf && (status(l.hw, tzf(l)) || {}).open)) continue;
      let score = 0, ok = true;
      for (const q of P.words) {
        let best = 0;
        for (const f of ['name', 'city', 'state', 'addr']) { const m = wordMatch(q, x[f]); if (m) best = Math.max(best, W[f] * m / 3 + (f === 'name' ? m : 0)); }
        if (!best) { ok = false; break; }
        score += best;
      }
      if (!ok) continue;
      if (P.filters.near) {
        const g = window.DRSearch.loc; if (!g || l.lt == null) continue;
        const km = KM(g[0], g[1], l.lt, l.ln); if (km > 40) continue; score += Math.max(0, 20 - km / 2);
      }
      if (P.zip) {
        if (x.zip === P.zip) score += 12;
        else if (zc && l.lt != null) { const km = KM(zc[0], zc[1], l.lt, l.ln); if (km > 25) continue; score += Math.max(0, 10 - km / 2.5); }
        else continue;
      }
      if (P.phrase && x.nameN.startsWith(P.phrase)) score += 15;
      else if (P.phrase && (' ' + x.nameN + ' ').includes(' ' + P.phrase + ' ')) score += 8;
      score += l.prem ? 0.6 : l.sel ? 0.3 : 0; // tier breaks near-ties only
      hits.set(l.id, score);
    }
    if (!P.words.length && !P.zip && !P.filters.near && !P.filters.am.length && !P.filters.cat && !P.filters.open) { cacheQ = raw; cacheR = { hits, filters: P.filters, zip: null, empty: true }; return cacheR; }
    cacheQ = raw; cacheR = { hits, filters: P.filters, zip: P.zip, needsLoc: P.filters.near && !window.DRSearch.loc };
    return cacheR;
  }

  function didYouMean(raw) {
    if (!IDX && !build()) return '';
    const P = parse(raw); let changed = false;
    const out = P.words.map(q => {
      if (VOCAB.has(q)) return q;
      let best = null, bd = 9, bf = 0;
      const m = Math.max(1, fuzzMax(q) + (q.length >= 6 ? 1 : 0));
      for (const [w, f] of VOCAB) { if (Math.abs(w.length - q.length) > m) continue; const dd = dist(q, w, m); if (dd <= m && (dd < bd || (dd === bd && f > bf))) { best = w; bd = dd; bf = f; } }
      if (best) { changed = true; return best; } return null; // unknown word: drop it from the suggestion
    }).filter(Boolean);
    return changed && out.length ? out.join(' ') : '';
  }

  // ---------- suggestion dropdown ----------
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function suggest(raw) {
    const r = run(raw); if (!r.hits || !r.hits.size) return [];
    const d = D(), SN = {}; (d.states || []).forEach(s => { SN[s.c] = s.n; });
    const ids = [...r.hits.entries()].sort((a, b) => b[1] - a[1]);
    const byId = {}; d.listings.forEach(l => { byId[l.id] = l; });
    const disp = ids.slice(0, 5).map(([id]) => byId[id]).filter(Boolean).map(l => ({ kind: 'Dispensaries', label: l.n, sub: `${l.c}, ${l.s}`, tier: l.prem ? 'prem' : l.sel ? 'sel' : '', go: () => { location.hash = 'd-' + l.id; } }));
    const qn = norm(raw), cities = new Map();
    for (const [id] of ids) { const l = byId[id]; if (!l) continue; const key = norm(l.c) + '|' + l.s; /* data has case variants (Denver/denver) */ if (!cities.has(key) && norm(l.c).startsWith(qn.split(' ')[0] || '~')) cities.set(key, l); if (cities.size >= 3) break; }
    const city = [...cities.values()].map(l => ({ kind: 'Cities', label: `${l.c}, ${SN[l.s] || l.s}`, sub: 'All dispensaries', go: q => q(`${l.c} ${l.s}`) }));
    const states = (d.states || []).filter(s => qn && (norm(s.n).startsWith(qn) || norm(s.c) === qn)).slice(0, 2).map(s => ({ kind: 'States', label: s.n, sub: 'Explore the state', go: () => { location.hash = 'explore-' + s.c.toLowerCase(); } }));
    return [...disp, ...city, ...states];
  }

  function attach(input, submit) {
    if (!input || input.__drs) return; input.__drs = 1;
    input.setAttribute('autocomplete', 'off'); input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-expanded', 'false');
    const box = document.createElement('div'); box.className = 'drs'; box.setAttribute('role', 'listbox'); box.hidden = true;
    const host = input.closest('form') || input.parentElement; host.style.position = host.style.position || 'relative'; host.appendChild(box);
    let items = [], sel = -1, t = null;
    const close = () => { box.hidden = true; sel = -1; input.setAttribute('aria-expanded', 'false'); };
    const pick = i => { const it = items[i]; if (!it) return; close(); input.value = ''; it.go(q => submit(q)); input.blur(); };
    const render = () => {
      if (!items.length) { close(); return; }
      let last = '';
      box.innerHTML = items.map((it, i) => { const h = it.kind !== last ? `<div class="drs-h">${it.kind}</div>` : ''; last = it.kind; return `${h}<div class="drs-i${i === sel ? ' on' : ''}" role="option" data-i="${i}"><b>${esc(it.label)}${it.tier ? `<span class="drs-t ${it.tier}">${it.tier === 'prem' ? 'Premium' : 'Select'}</span>` : ''}</b><small>${esc(it.sub)}</small></div>`; }).join('') + `<div class="drs-i drs-all" role="option" data-i="all">See all results for “${esc(input.value.trim())}” →</div>`;
      box.hidden = false; input.setAttribute('aria-expanded', 'true');
    };
    input.addEventListener('input', () => { clearTimeout(t); t = setTimeout(() => { const v = input.value.trim(); items = v.length >= 2 ? suggest(v) : []; sel = -1; if (v.length >= 2 && !items.length) { box.innerHTML = `<div class="drs-none">No matches${(() => { const m = didYouMean(v); return m ? ` — try <a href="#" data-dym="${esc(m)}">${esc(m)}</a>` : ''; })()}</div>`; box.hidden = false; } else render(); }, 120); });
    input.addEventListener('keydown', e => {
      if (box.hidden) return;
      const n = items.length;
      if (e.key === 'ArrowDown') { e.preventDefault(); sel = (sel + 1) % (n + 1); render(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); sel = (sel - 1 + n + 1) % (n + 1); render(); }
      else if (e.key === 'Enter' && sel >= 0 && sel < n) { e.preventDefault(); pick(sel); }
      else if (e.key === 'Escape') close();
    });
    box.addEventListener('mousedown', e => {
      e.preventDefault();
      const dy = e.target.closest('[data-dym]'); if (dy) { input.value = dy.dataset.dym; input.dispatchEvent(new Event('input')); return; }
      const el = e.target.closest('[data-i]'); if (!el) return;
      if (el.dataset.i === 'all') { const v = input.value.trim(); close(); input.value = ''; submit(v); } else pick(+el.dataset.i);
    });
    input.addEventListener('blur', () => setTimeout(close, 150));
  }

  window.DRSearch = { run, didYouMean, attach, norm, loc: null, reset: () => { IDX = null; cacheQ = null; },
    // Ask the browser for the visitor's location once (for "near me" searches).
    locate: () => new Promise(res => { if (window.DRSearch.loc || !navigator.geolocation) return res(window.DRSearch.loc); navigator.geolocation.getCurrentPosition(p => { window.DRSearch.loc = [p.coords.latitude, p.coords.longitude]; cacheQ = null; res(window.DRSearch.loc); }, () => res(null), { timeout: 8000, maximumAge: 600000 }); }) };
})();
