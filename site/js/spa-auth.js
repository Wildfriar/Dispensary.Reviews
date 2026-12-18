// Small companion script layered on top of the main SPA.
//   1) Replaces a placeholder in the top header with sign-in state + links.
//   2) On the dispensary detail route (#d-<slug>), fetches /api/dispensary so
//      fields trimmed from data.js (description, website, phone, image) still
//      render. Also injects a "Claim this listing" button for signed-in users.
(function () {
  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s==null?'':s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

  let session = null;
  let profile = null;
  const cache = {};

  async function loadSession() {
    try {
      const r = await fetch('/api/auth/get-session', { credentials: 'same-origin' });
      if (!r.ok) return;
      const d = await r.json();
      session = d && d.user ? d : null;
      if (session) {
        const pr = await fetch('/api/profile', { credentials: 'same-origin' });
        if (pr.ok) profile = await pr.json();
      }
    } catch {}
  }

  function renderAuthBar() {
    const bar = document.getElementById('authbar');
    if (!bar) return;
    if (session && session.user) {
      const role = (profile && profile.profile && profile.profile.role) || 'user';
      const dashHref = role === 'admin' ? '/admin/' : '/dashboard/';
      const dashLabel = role === 'admin' ? 'Admin' : 'Dashboard';
      bar.innerHTML =
        `<a href="${dashHref}" class="authlink">${dashLabel}</a>` +
        `<a href="/auth/logout/" class="authlink muted">Sign out</a>`;
    } else {
      bar.innerHTML =
        `<a href="/auth/login/" class="authlink">Sign in</a>` +
        `<a href="/auth/signup/" class="authlink primary">Sign up</a>`;
    }
  }

  async function hydrateDetail(slug) {
    if (!slug) return;
    if (!cache[slug]) {
      try {
        const r = await fetch('/api/dispensary?slug=' + encodeURIComponent(slug));
        if (!r.ok) return;
        cache[slug] = (await r.json()).listing;
      } catch { return; }
    }
    const l = cache[slug];
    if (!l) return;

    // Premium and Select pages (js/premium.js) already show phone, website and Contact in
    // their action bar, and are owned listings: no contact strip, no claim button.
    const spa = window.__dr && window.__dr.D && window.__dr.D.listings.find(x => x.id === slug);
    if (spa && (spa.prem || spa.sel)) { const s = document.getElementById('api-contact-strip'); if (s) s.remove(); return; }

    // Fill in hero image if the main SPA fell back to placeholder.
    const hero = document.querySelector('#pano img');
    if (hero && l.featuredImage && (!hero.src || hero.src.startsWith('data:'))) {
      hero.src = l.featuredImage;
    }

    // Insert description if the SPA printed the fallback template.
    // Replace the description only when the SPA printed a short generated fallback.
    const descEl = document.querySelector('.desc');
    if (descEl && l.description && l.description.length > 20 && descEl.textContent.trim().length < 160) {
      descEl.textContent = l.description;
    }

    // Contact strip: only for details the SPA page did not already show.
    // It sits ABOVE the .dbody grid, never inside it (inside, it takes over a grid cell).
    const page = document.querySelector('.dtop') ? document : null;
    const hasTel = page && document.querySelector('.dtop a[href^="tel:"], .dbody a[href^="tel:"]');
    const hasWeb = page && document.querySelector('.dbody .extras a[target="_blank"], .dbody a[rel~="noopener"][href^="http"]');
    const ownEmail = l.email && /@dispensary\.reviews$/i.test(l.email);
    // Free listing page (js/premium.js renderFree) shows directory basics only: no contact strip.
    const freePage = !!document.querySelector('.pf');
    const bits = [];
    if (!freePage && l.phone && !hasTel) bits.push(`📞 <a href="tel:${esc(l.phone.replace(/[^0-9+]/g,''))}" style="color:#026873">${esc(l.phone)}</a>`);
    if (!freePage && l.website && !hasWeb) {
      const href = l.website.startsWith('http') ? l.website : 'https://' + l.website;
      bits.push(`🌐 <a href="${esc(href)}" target="_blank" rel="noopener" style="color:#026873">${esc(l.website.replace(/^https?:\/\//,'').replace(/\/$/,''))}</a>`);
    }
    if (!freePage && l.email && !ownEmail) bits.push(`✉️ <a href="mailto:${esc(l.email)}" style="color:#026873">${esc(l.email)}</a>`);
    let strip = document.getElementById('api-contact-strip');
    if (!bits.length) { if (strip) strip.remove(); }
    else {
      if (!strip) {
        strip = document.createElement('div');
        strip.id = 'api-contact-strip';
        strip.style.cssText = 'display:flex;flex-wrap:wrap;gap:14px;font-size:14px;margin:12px 0 18px;padding:12px 14px;background:#f6f7f5;border-radius:10px';
        const grid = document.querySelector('.dbody');
        if (grid) grid.before(strip);
        else { const app = document.querySelector('#app'); if (app) app.prepend(strip); }
      }
      strip.innerHTML = bits.join(' ');
    }

    // Claim this listing button
    if (!l.isClaimed) {
      const dact = document.querySelector('.pf-claim') || document.querySelector('.dtop .dact') || document.querySelector('.dact');
      if (dact && !document.getElementById('api-claim-btn')) {
        const btn = document.createElement('button');
        btn.id = 'api-claim-btn';
        btn.textContent = 'Claim this listing';
        btn.style.cssText = 'padding:9px 16px;background:#FFBE0B;color:#333121;border:0;border-radius:8px;font-weight:700;cursor:pointer;font-size:13px';
        btn.onclick = () => claimListing(slug, l);
        dact.appendChild(btn);
      }
    }
  }

  async function claimListing(slug, listing) {
    if (!session) {
      sessionStorage.setItem('postLoginClaim', slug);
      location.href = '/auth/login/?next=' + encodeURIComponent(location.pathname + location.hash);
      return;
    }
    const evidenceUrl = prompt(
      `To claim "${listing.name}", provide a way to verify you're the owner.\n\n` +
      `Paste one of:\n` +
      ` • Your email on the dispensary's official domain\n` +
      ` • A link to a page that identifies you as owner/manager\n\n` +
      `An admin will review within 1–2 business days.`,
    );
    if (!evidenceUrl) return;
    try {
      const r = await fetch('/api/claims', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ listingId: listing._id, evidenceUrl }),
      });
      const d = await r.json();
      if (r.ok) alert('Claim submitted. An admin will review it shortly.');
      else alert('Could not submit: ' + (d.error || r.statusText));
    } catch {
      alert('Network error. Try again.');
    }
  }

  function onRoute() {
    const h = (location.hash || '').replace(/^#/, '');
    if (h.startsWith('d-')) hydrateDetail(h.slice(2));
  }

  // Translate pretty /dispensary/<slug>/ URLs into the SPA's #d-<slug> route.
  function pathToHash() {
    const m = location.pathname.match(/^\/dispensary\/([a-z0-9-]+)\/?$/i);
    if (m && !location.hash.startsWith('#d-')) location.hash = 'd-' + m[1];
  }

  window.addEventListener('hashchange', () => setTimeout(onRoute, 30));
  window.addEventListener('DOMContentLoaded', async () => {
    pathToHash();
    await loadSession();
    renderAuthBar();
    setTimeout(onRoute, 50); // after SPA has rendered
  });
})();
