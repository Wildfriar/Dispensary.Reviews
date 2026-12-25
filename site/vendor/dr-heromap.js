/* Hero map on city Guides and Trails: fill the whole panel (no empty bands above
   or below), let visitors drag and zoom it, name each pin on hover, and add a
   short opening animation. Injected by the build (scripts/build.js); the pages'
   own markup is not edited. Works off the SVG as it is: nothing is redrawn. */
(function () {
  function init() {
    var svgs = [].slice.call(document.querySelectorAll('svg[viewBox][role="img"]'));
    var svg = null, best = 0;
    svgs.forEach(function (s) {
      var r = s.getBoundingClientRect(), top = r.top + window.pageYOffset;
      if (r.width < 280 || top > 1600) return;
      if (r.width * r.height > best) { best = r.width * r.height; svg = s; }
    });
    if (!svg || svg.__drHero) return;
    svg.__drHero = true;
    var vb = (svg.getAttribute('viewBox') || '').split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || !(vb[2] > 0) || !(vb[3] > 0)) return;
    var X0 = vb[0], Y0 = vb[1], W = vb[2], H = vb[3];
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var z = 1, cx = X0 + W / 2, cy = Y0 + H / 2, vw = W, vh = H;

    function box() { var r = svg.getBoundingClientRect(); return { w: Math.max(r.width, 1), h: Math.max(r.height, 1) }; }
    function apply() {
      var b = box(), a = b.w / b.h;
      // Largest rectangle of the panel's shape that fits inside the drawing, then zoom.
      if (a < W / H) { vh = H / z; vw = vh * a; } else { vw = W / z; vh = vw / a; }
      // z = 1 fills the panel. Below 1 the view is wider than the drawing: keep it centred.
      cx = vw >= W ? X0 + W / 2 : Math.min(X0 + W - vw / 2, Math.max(X0 + vw / 2, cx));
      cy = vh >= H ? Y0 + H / 2 : Math.min(Y0 + H - vh / 2, Math.max(Y0 + vh / 2, cy));
      svg.setAttribute('viewBox', (cx - vw / 2).toFixed(2) + ' ' + (cy - vh / 2).toFixed(2) + ' ' + vw.toFixed(2) + ' ' + vh.toFixed(2));
    }
    var ZMAX = 6;
    function zmin() { var b = box(), a = b.w / b.h, r = W / H; return Math.min(a / r, r / a); } // whole drawing visible
    var anim = null;
    // Zoom to "target", keeping the drawing point under (px,py) fixed; px/py are panel pixels.
    function zoomTo(target, px, py, instant) {
      target = Math.max(zmin(), Math.min(ZMAX, target));
      var b = box();
      if (px == null) { px = b.w / 2; py = b.h / 2; }
      var ux = cx - vw / 2 + px * vw / b.w, uy = cy - vh / 2 + py * vh / b.h;
      var z0 = z, t0 = null, dur = instant || reduce ? 0 : 180;
      if (anim) cancelAnimationFrame(anim);
      function set(zz) {
        z = zz; apply();
        cx = ux - (px / b.w - 0.5) * vw; cy = uy - (py / b.h - 0.5) * vh; apply();
      }
      if (!dur) { set(target); return; }
      anim = requestAnimationFrame(function step(ts) {
        if (t0 === null) t0 = ts;
        var k = Math.min(1, (ts - t0) / dur); set(z0 + (target - z0) * (1 - Math.pow(1 - k, 3)));
        if (k < 1) anim = requestAnimationFrame(step);
      });
    }
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    svg.style.cursor = 'grab';
    svg.style.touchAction = 'pan-y';

    // ---- controls -------------------------------------------------------
    var host = svg.parentNode;
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    var bar = document.createElement('div');
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', 'Map controls');
    bar.style.cssText = 'position:absolute;z-index:5;display:flex;flex-direction:column;gap:6px';
    function btn(label, text, fn) {
      var b = document.createElement('button');
      b.type = 'button'; b.textContent = text; b.setAttribute('aria-label', label); b.title = label;
      b.style.cssText = 'width:36px;height:36px;border-radius:10px;border:1px solid rgba(1,42,74,.25);background:rgba(255,255,255,.94);color:#012A4A;font:700 18px/1 Inter,system-ui,sans-serif;cursor:pointer;box-shadow:0 2px 6px rgba(0,0,0,.18);padding:0';
      b.addEventListener('click', function (e) { e.preventDefault(); fn(); used(); });
      bar.appendChild(b); return b;
    }
    btn('Zoom in', '+', function () { zoomTo(z * 1.5); });
    btn('Zoom out', '\u2212', function () { zoomTo(z / 1.5); });
    btn('Show whole map', '\u26F6', function () { cx = X0 + W / 2; cy = Y0 + H / 2; zoomTo(zmin()); });
    btn('Reset map', '\u21BA', function () { cx = X0 + W / 2; cy = Y0 + H / 2; zoomTo(1); });
    var hint = document.createElement('div');
    hint.textContent = 'Scroll to zoom \u00B7 drag to move \u00B7 hover a pin';
    hint.style.cssText = 'position:absolute;z-index:5;background:rgba(1,42,74,.82);color:#fff;font:600 12px/1 Inter,system-ui,sans-serif;padding:8px 11px;border-radius:999px;pointer-events:none;transition:opacity .4s';
    host.appendChild(bar); host.appendChild(hint);
    function place() {
      // SVG elements have no offsetLeft/offsetTop, so measure against the host box.
      var s = svg.getBoundingClientRect(), h = host.getBoundingClientRect();
      var left = s.left - h.left - host.clientLeft, top = s.top - h.top - host.clientTop;
      bar.style.left = (left + s.width - 48) + 'px';
      bar.style.top = (top + 12) + 'px';
      hint.style.left = (left + 12) + 'px';
      hint.style.top = (top + s.height - 40) + 'px';
    }
    var usedOnce = false;
    function used() { if (!usedOnce) { usedOnce = true; hint.style.opacity = '0'; } }

    // ---- drag to pan (mouse and pen; touch keeps normal page scrolling) --
    var drag = null;
    svg.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, cx: cx, cy: cy };
      svg.setPointerCapture(e.pointerId); svg.style.cursor = 'grabbing';
    });
    svg.addEventListener('pointermove', function (e) {
      if (!drag) return;
      var b = box();
      cx = drag.cx - (e.clientX - drag.x) * vw / b.w;
      cy = drag.cy - (e.clientY - drag.y) * vh / b.h;
      apply(); used();
    });
    function end() { drag = null; svg.style.cursor = 'grab'; }
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    svg.addEventListener('dblclick', function (e) {
      e.preventDefault(); var r = svg.getBoundingClientRect();
      zoomTo(z >= ZMAX - 0.1 ? 1 : z * 1.8, e.clientX - r.left, e.clientY - r.top); used();
    });
    svg.addEventListener('wheel', function (e) {
      var out = e.deltaY > 0;
      if ((out && z <= zmin() + 0.001) || (!out && z >= ZMAX - 0.001)) return; // let the page scroll
      e.preventDefault();
      var r = svg.getBoundingClientRect(), f = Math.pow(1.0018, -e.deltaY * (e.deltaMode === 1 ? 33 : 1));
      zoomTo(z * f, e.clientX - r.left, e.clientY - r.top, true); used();
    }, { passive: false });
    // Two-finger pinch on touch screens (one finger still scrolls the page).
    var touches = {}, pinch = null;
    svg.addEventListener('touchstart', function (e) {
      if (e.touches.length === 2) {
        var a = e.touches[0], b = e.touches[1], r = svg.getBoundingClientRect();
        pinch = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: z, px: (a.clientX + b.clientX) / 2 - r.left, py: (a.clientY + b.clientY) / 2 - r.top };
      }
    }, { passive: true });
    svg.addEventListener('touchmove', function (e) {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      var a = e.touches[0], b = e.touches[1];
      zoomTo(pinch.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinch.d, pinch.px, pinch.py, true); used();
    }, { passive: false });
    svg.addEventListener('touchend', function () { pinch = null; });

    // ---- pins: name on hover, grow on hover, pop in on load --------------
    var names = {};
    [].forEach.call(svg.querySelectorAll('text'), function (t) {
      var sp = t.querySelectorAll('tspan');
      if (sp.length >= 2 && /^\d{1,2}$/.test(sp[0].textContent.trim())) {
        var n = sp[0].textContent.trim(), rest = [].slice.call(sp, 1).map(function (s) { return s.textContent; }).join(' ').replace(/\s+/g, ' ').trim();
        if (rest && !names[n]) names[n] = rest;
      }
    });
    var tip = document.createElement('div');
    tip.style.cssText = 'position:fixed;z-index:9999;background:#012A4A;color:#fff;font:600 13px/1.3 Inter,system-ui,sans-serif;padding:7px 11px;border-radius:8px;pointer-events:none;opacity:0;transition:opacity .12s;max-width:260px;box-shadow:0 4px 14px rgba(0,0,0,.25)';
    document.body.appendChild(tip);
    var pins = [];
    [].forEach.call(svg.querySelectorAll('g'), function (g) {
      var circle = null, num = null, label = null;
      [].forEach.call(g.children, function (c) {
        var tag = c.tagName.toLowerCase();
        if (tag === 'circle' && !circle) circle = c;
        else if (tag === 'text' && !num && /^\d{1,2}$/.test(c.textContent.trim())) num = c.textContent.trim();
        else if (tag === 'g' && !label) { var t = c.querySelector('text'); if (t) label = t.textContent.replace(/\s+/g, ' ').trim(); }
      });
      if (!circle || !num) return;
      var name = label || names[num] || '';
      g.style.cursor = 'pointer';
      circle.style.transformBox = 'fill-box'; circle.style.transformOrigin = 'center'; circle.style.transition = 'transform .15s';
      g.addEventListener('pointerenter', function () { circle.style.transform = 'scale(1.22)'; if (name) { tip.textContent = num + ' \u00B7 ' + name; tip.style.opacity = '1'; } });
      g.addEventListener('pointermove', function (e) { tip.style.left = Math.min(window.innerWidth - 270, e.clientX + 14) + 'px'; tip.style.top = (e.clientY + 16) + 'px'; });
      g.addEventListener('pointerleave', function () { circle.style.transform = ''; tip.style.opacity = '0'; });
      pins.push(circle);
    });
    if (!reduce && pins.length && circleAnimOk()) {
      var st = document.createElement('style');
      st.textContent = '@keyframes drHeroPop{0%{transform:scale(0)}70%{transform:scale(1.25)}100%{transform:scale(1)}}';
      document.head.appendChild(st);
      pins.forEach(function (c, i) { c.style.animation = 'drHeroPop .55s ' + (0.25 + i * 0.07).toFixed(2) + 's both'; });
    }
    function circleAnimOk() { return 'transformBox' in document.documentElement.style; }

    // ---- opening sweep across the part that starts off-panel -------------
    apply(); place();
    var b0 = box(), slack = (W - vw) / 2;
    if (!reduce && slack > W * 0.03 && b0.w / b0.h < W / H) {
      var t0 = null, from = X0 + vw / 2, to = X0 + W / 2, dur = 2200;
      cx = from; apply();
      requestAnimationFrame(function step(ts) {
        if (usedOnce || drag) return;
        if (t0 === null) t0 = ts;
        var p = Math.min(1, (ts - t0) / dur), e = p < .5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        cx = from + (to - from) * e; apply();
        if (p < 1) requestAnimationFrame(step);
      });
    }
    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { apply(); place(); }, 120); });
    setTimeout(function () { hint.style.opacity = '0'; }, 9000);
  }
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);
})();
