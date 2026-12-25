/* Hero map on city Guides and Trails: fill the whole panel height (no empty bands
   above or below) and animate it. No controls and no pointer interaction.
   Injected by the build (scripts/build.js); the pages' own markup is not edited.

   Animations (all skipped when the visitor asks for reduced motion):
   - a slow side-to-side drift, so the parts of a wide drawing that start
     off-panel come into view without the visitor doing anything;
   - numbered pins pop in one by one, then pulse gently;
   - dashed route lines flow along their path. */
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

    // ---- full height: show the largest panel-shaped window of the drawing ----
    var vw = W, vh = H, cx = X0 + W / 2, cy = Y0 + H / 2;
    function size() {
      var r = svg.getBoundingClientRect(), a = Math.max(r.width, 1) / Math.max(r.height, 1);
      if (a < W / H) { vh = H; vw = H * a; } else { vw = W; vh = W / a; }
    }
    function draw() {
      svg.setAttribute('viewBox', (cx - vw / 2).toFixed(2) + ' ' + (cy - vh / 2).toFixed(2) + ' ' + vw.toFixed(2) + ' ' + vh.toFixed(2));
    }
    svg.setAttribute('preserveAspectRatio', 'xMidYMid slice');
    size(); draw();

    if (!reduce) {
      // ---- slow drift across whatever starts off-panel (left edge first) -----
      var start = null, PERIOD = 26000;
      requestAnimationFrame(function drift(ts) {
        if (start === null) start = ts;
        var k = (1 - Math.cos(((ts - start) / PERIOD) * 2 * Math.PI)) / 2; // 0 → 1 → 0, eased
        var sx = (W - vw) / 2, sy = (H - vh) / 2;
        if (sx > 1 || sy > 1) {
          cx = X0 + W / 2 + (k * 2 - 1) * sx;
          cy = Y0 + H / 2 + (k * 2 - 1) * sy;
          draw();
        }
        requestAnimationFrame(drift);
      });

      var st = document.createElement('style');
      st.textContent = '@keyframes drHeroPop{0%{transform:scale(0)}70%{transform:scale(1.25)}100%{transform:scale(1)}}' +
        '@keyframes drHeroPulse{0%,100%{transform:scale(1)}50%{transform:scale(1.12)}}' +
        '@keyframes drHeroFlow{to{stroke-dashoffset:-48}}';
      document.head.appendChild(st);

      // ---- pins: pop in, then pulse ------------------------------------------
      var n = 0;
      [].forEach.call(svg.querySelectorAll('g'), function (g) {
        var circle = null, num = false;
        [].forEach.call(g.children, function (c) {
          var tag = c.tagName.toLowerCase();
          if (tag === 'circle' && !circle) circle = c;
          else if (tag === 'text' && /^\d{1,2}$/.test(c.textContent.trim())) num = true;
        });
        if (!circle || !num) return;
        circle.style.transformBox = 'fill-box'; circle.style.transformOrigin = 'center';
        var d = (0.3 + n * 0.08).toFixed(2), p = (1.4 + n * 0.25).toFixed(2);
        circle.style.animation = 'drHeroPop .55s ' + d + 's both, drHeroPulse 3.2s ' + p + 's ease-in-out infinite';
        n++;
      });

      // ---- dashed routes flow (thin dotted grid lines are left still) -------
      [].forEach.call(svg.querySelectorAll('[stroke-dasharray]'), function (el) {
        var tag = el.tagName.toLowerCase();
        if (tag !== 'path' && tag !== 'line' && tag !== 'polyline') return;
        if (parseFloat(getComputedStyle(el).strokeWidth) >= 2) el.style.animation = 'drHeroFlow 2.4s linear infinite';
      });
    }

    var rt; window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(function () { size(); draw(); }, 120); });
  }
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);
})();
