/* Hero map on city Guides and Trails: animation only. The map keeps the size and
   framing the page gives it (whole drawing visible); there are no controls and no
   pointer interaction. Injected by the build (scripts/build.js); the pages' own
   markup is not edited.

   Animations (skipped when the visitor asks for reduced motion):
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
    var reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // The map keeps the size and framing the page gives it: the whole drawing is visible.
    if (!reduce) {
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

  }
  if (document.readyState === 'complete') init(); else window.addEventListener('load', init);
})();
