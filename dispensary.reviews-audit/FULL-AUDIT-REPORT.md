# Dispensary.Reviews — Full SEO Audit

**Audited:** https://www.dispensary.reviews/ (apex: https://dispensary.reviews/)
**Date:** 2026-12-12
**Business type:** National cannabis dispensary directory (YMYL, US, all 50 states)
**Overall SEO Health Score: 40 / 100**

---

## Executive Summary

The site has the right bones — real pages for `/state/*`, `/city/*`, `/dispensary/*`, a 4,000-URL sitemap, llms.txt, broad AI-crawler opt-in — but three class-of-platform issues are suppressing almost every downstream score:

1. **Broken `www` TLS certificate.** SAN covers only the apex; `www` fails `CERTIFICATE_VERIFY_FAILED` (hostname mismatch). Every canonical, `og:url`, hreflang, sitemap `<loc>` and the robots `Sitemap:` / `Host:` lines point at `www` — i.e., at a host browsers and strict crawlers will reject.
2. **Hash-routed SPA shell.** Raw HTML has only ~124 words plus a "Loading dispensaries…" placeholder. Google can render JS, but Perplexity, OAI-SearchBot, Bytespider and many agent fetchers do not. Listing, FAQ, and state-law content is invisible to them.
3. **Trailing-slash redirect loop with sitemap.** `vercel.json` sets `trailingSlash:false`; all 4,000 sitemap URLs use a trailing slash → every one 308-redirects → and lands on a host whose cert fails. Double indexing tax.

Fixing those three unblocks the rest of the audit's recommendations.

### Top 5 Critical Issues
1. **TLS SAN missing `www`** — Critical (Technical, Schema, Perf, GEO, Agentic all blocked)
2. **Canonical/sitemap/hreflang point to `www` while apex is primary** — Critical
3. **Sitemap URLs use trailing slash; server 308s them away** — Critical
4. **SPA content hidden from non-JS AI crawlers** — Critical for GEO, High for Google
5. **YMYL trust gap:** no named editor, no publisher entity, no sources on legal claims, uncited "federal hemp rules change on December 11, 2026" statement — Critical for cannabis-vertical E-E-A-T

### Top 5 Quick Wins
1. Add `www.dispensary.reviews` to the Vercel cert, or 301 `www` → apex and rewrite canonicals/sitemap. (1h)
2. Align `trailingSlash` config with sitemap format; pick one, update the other. (30m)
3. Publish `/llms.txt` (currently 200 but has an empty H2); add `sameAs`, named editor, `datePublished`/`dateModified` on at least state-law pages. (1 day)
4. Replace formulaic listing descriptions (`listingLd()` template) with original per-dispensary copy, or add a methodology page explaining the shape. (2 days)
5. Prerender state and dispensary pages (they already have real URLs — just emit the body server-side). (1–2 weeks)

---

## Category Scores

| Category | Weight | Score | Status |
|---|---|---|---|
| Technical SEO | 22% | 38 / 100 | fail |
| Content Quality | 23% | 42 / 100 | fail |
| On-Page SEO | 20% | 55 / 100 | warn |
| Schema / Structured Data | 10% | 45 / 100 | warn |
| Performance (CWV) | 10% | not measured | — |
| AI Search Readiness | 10% | 42 / 100 (GEO) + Agent-UX 96/100 apex | warn |
| Images | 5% | 60 / 100 | warn |
| **Weighted total** | | **~40 / 100** | fail |

CWV could not be measured: PageSpeed Insights hit a daily keyless quota (HTTP 429) on both hosts; set `GOOGLE_API_KEY` to retry.

---

## Technical SEO (38/100)

Full detail: [findings/technical.md](findings/technical.md).

- **Critical.** Broken `www` cert; sitemap+canonical host mismatch; trailing-slash conflict with `vercel.json`.
- **High.** SPA shell, hash routes in nav, 404s respond 404 but render the full homepage body (confirm `noindex`), security headers mostly absent (only HSTS, no `includeSubDomains`/`preload`; no CSP, XFO, XCTO, Referrer-Policy, Permissions-Policy). HTML served with `Access-Control-Allow-Origin: *`.
- **Medium.** `robots.txt` carries `Crawl-delay` (Google ignores) and a non-standard `Host:` line, otherwise fine and broadly AI-open; hreflang is self-referencing `en-US` + `x-default` only (harmless). Render-blocking Google Fonts, geolocation to `ipapi.co` on load, cache-control `max-age=0` on HTML.

## Content Quality (42/100)

Full detail: [findings/content.md](findings/content.md).

- **High.** Cannabis = YMYL; no named authors/editors, no credentials, no publisher entity, no corrections policy. About (~70 words), FAQs (~120), How-It-Works (~230), State-Laws (table only, no narrative) are all thin. Hero promises "exclusive city guides and curated cannabis trails" that don't exist on the site.
- **High.** Uncited specific claim: "federal hemp rules change on December 11, 2026."
- **Medium.** Templated metadata (`setSeo()` appends ` | Dispensary.Reviews` on every route); every listing description follows `listingLd()` formula — bulk shape Google flags as thin-at-scale.
- **Medium.** No `datePublished` / `dateModified` on any page.
- **Low.** Readability fine (grade 7–9).

## Schema / Structured Data (45/100)

Full detail: [findings/schema.md](findings/schema.md).

- **Critical.** SSL block prevents crawler fetch of per-listing JSON-LD.
- **Critical.** Listing and ItemList schema is JS-injected and tied to hash URLs (`#d-id`, `#explore-xx`); Google ignores fragment `@id`/`url`.
- **High.** Invalid `SearchAction` target (`#search?q=`); `Store` listings lack `geo`, `openingHoursSpecification`, `priceRange`, ratings; Organization `logo` is a photo filename as bare string (needs `ImageObject`); `sameAs` only points to itself.
- **Medium.** No `BreadcrumbList` anywhere; state/city pages have no `CollectionPage` / `ItemList`; no `AggregateRating` from real first-party reviews.
- **Info.** `FAQPage` rich results retired by Google May 2026 — harmless to keep, no SERP benefit.

## Performance / CWV (not measured)

Full detail: [findings/performance.md](findings/performance.md).

- Lab + field data unavailable (TLS block + PSI 429). Likely LCP risks: age-gate modal painted after JS, render-blocking Google Fonts, large inline CSS/JS in the single HTML, no hero image preload. Likely INP risks: single-click age-gate handler that rewrites `document.body.innerHTML`.

## AI Search Readiness (GEO 42 + Agent-UX 96)

Full detail: [findings/geo.md](findings/geo.md), [findings/agentic.md](findings/agentic.md).

- **Good.** Broad AI-bot allow-list in `robots.txt` (OAI-SearchBot, ChatGPT-User, GPTBot, ClaudeBot, Claude-Web, anthropic-ai, PerplexityBot, Google-Extended, Applebot-Extended, CCBot, Bytespider, Amazonbot, Meta-ExternalAgent, cohere-ai, YouBot). `llms.txt` and `llms-full.txt` both 200. 404 is a real 404. Agent-UX heuristic on apex: 96/100 (1103 a11y nodes, 0 unnamed interactive elements, 1 unlabeled input).
- **P0.** Agentic-Browsing Lighthouse score unavailable (PSI quota). `www` TLS blocks strict clients.
- **High.** Raw HTML = 124 words + JS shell → Perplexity/OAI-SearchBot see nothing.
- **High.** `llms.txt` has an empty H2 at line 5.
- **Opportunity.** No `Content-Signal` headers, no Markdown delivery (Accept negotiation / `index.md`), no WebMCP tools, no `ai-catalog.json`.
- **Platform scores:** Google AIO 45, ChatGPT 35, Perplexity 30, Bing Copilot 40.

---

## Action Plan (summary)

See [ACTION-PLAN.md](ACTION-PLAN.md) for the full phased plan.

---

## Audit artifacts

- Per-category findings: [findings/](findings/)
- Structured envelope: [audit-data.json](audit-data.json)
- Render transcript: `render.json` (empty — TLS failure on `www`)
