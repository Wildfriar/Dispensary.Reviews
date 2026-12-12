# Technical SEO findings: dispensary.reviews (audited 2026-12-12)
Score: ~38/100

## Critical
1. www host has an invalid TLS cert (hostname mismatch; render.json is an error). www 307s to apex https://dispensary.reviews/. Every canonical, og:url, hreflang, sitemap <loc> and robots Sitemap/Host points at www -> unreachable for strict clients and contradicts the real serving host.
2. Canonical conflict: canonical = www (which redirects to apex), so canonical target != indexed host. Fix: pick apex (simplest, cert valid) and update all canonicals/sitemap/robots/og; or attach www cert in Vercel and make www primary (308).
3. Trailing slash: vercel.json trailingSlash:false -> /state/ca/ , /city/denver/ , /legal/terms/ 308 to non-slash, but canonicals and all 4,000 sitemap URLs use trailing slash. Canonicals point to redirecting URLs. Align one way.
4. Sitemap lists 4,000 URLs all on www (cert-broken, double redirect). Also includes 8 hash-fragment URLs (#explore etc.) that are not crawlable distinct pages.

## High
- Homepage is a SPA shell (137 KB, hash router); multiple <h1>s in raw HTML (age-gate "Come back when you're 21", hero, template h1s). Age-gate modal may block/dilute indexable content; ensure Googlebot is not gated and one h1/page.
- Hash routes (#explore, #state-laws, #faqs...) cannot be indexed; need real paths. Static pages exist for /state/xx, /city/*, /dispensary/*, /guides, /trails: good, ensure internal links use them.
- Unknown URLs return HTTP 404 but body is the full homepage (title/meta); ok status, but verify 404 template is noindex.
- Security headers: only HSTS (no includeSubDomains/preload). Missing CSP, X-Frame-Options/frame-ancestors, X-Content-Type-Options, Referrer-Policy, Permissions-Policy. Access-Control-Allow-Origin: * on HTML.

## Medium
- robots.txt: Crawl-delay ignored by Google; non-standard "Host:" line (Yandex only, deprecated); redundant per-bot Allow blocks. Sitemap URL on www.
- Hreflang: self-referencing en-US + x-default only, on www; harmless but redundant for single-locale site; ensure present on subpages consistently.
- Pagination: none detected; 2,681 dispensary + 1,259 city URLs in a single sitemap (limit 50k, fine; consider splitting by type with sitemap index; lastmod accuracy).
- Third-party ipapi.co call on load (preconnect + client geolocation): privacy/perf, CLS/LCP risk if it triggers layout changes; Google Fonts render-blocking CSS link.
- Structured data: ld+json present on homepage (3 mentions) and dispensary pages (1); validate types (LocalBusiness/Review/Organization/WebSite).
- Large inline CSS/JS in one 137 KB document: INP/LCP risk; Cache-Control max-age=0 on HTML.

## Low
- Favicon only data-URI SVG; no apple-touch-icon.
- meta keywords obsolete. Viewport present, mobile burger nav exists, 47 width attrs on 5+ lazy images (few lazy).
- og:image u_owner.jpg may not be a branded 1200x630 asset.
- llms.txt exists (200).

## Passing
HTTPS+HSTS on apex, apex http->https 308, robots allows all incl. AI bots, sitemap valid XML, viewport/meta robots index, state pages have unique titles/canonicals, 50 state pages.

Note: render_page.py could not render (cert failure on www); analysis used raw apex fetches. No browser sandbox note applicable.
