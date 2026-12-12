# Dispensary.Reviews — SEO Action Plan

Prioritised Critical → High → Medium → Low. Phase durations assume one FE + one SEO/content owner.

## Phase 1 — Critical Fixes (Week 1)

| # | Action | Owner | Effort | Why |
|---|---|---|---|---|
| 1 | Add `www.dispensary.reviews` to the Vercel TLS cert **or** redirect `www` → apex with a valid cert and rewrite canonicals/sitemap/hreflang/robots to the apex host. | DevOps | 1 h | Unblocks every crawler check; cert is fresh for 90 days. |
| 2 | Align `trailingSlash` setting with sitemap format. Either flip `vercel.json` to `trailingSlash:true`, or rewrite all 4,000 sitemap URLs without the slash. | DevOps | 30 min | Removes a 308 on every indexed URL. |
| 3 | Remove hash-fragment URLs (`#explore`, `#quiz`, `#state-laws`, …) from the sitemap. | Content | 15 min | Fragments are not separate index targets. |
| 4 | Confirm 404 responses carry `noindex` and don't ship the full homepage body. | FE | 30 min | Prevent soft-404s. |
| 5 | Add one named editor + Organization `address` + a public corrections/affiliate-disclosure page; add `datePublished` / `dateModified` to state-law pages. | Content | 1 day | Cannabis = YMYL; this is the minimum E-E-A-T bar. |
| 6 | Cite (or remove) the "federal hemp rules change on December 11, 2026" claim and every other legal statement with a federal/state source. | Content | 4 h | Uncited YMYL claim is a rater red flag. |

## Phase 2 — High-Impact Improvements (Weeks 2–3)

| # | Action | Owner | Effort |
|---|---|---|---|
| 7 | Prerender or SSR `/state/{xx}/`, `/city/{slug}/`, `/dispensary/{slug}/`. Emit the full body, JSON-LD, and canonical in the HTML response. | FE | 1–2 wk |
| 8 | Serve per-dispensary JSON-LD as `Store` with real `address`, `geo`, `openingHoursSpecification`, `telephone`, `priceRange`; use absolute URLs for `@id` / `url`. | FE | 3 days |
| 9 | Add `BreadcrumbList` on every non-home route and `CollectionPage` + `ItemList` on `/state/*` and `/city/*`. | FE | 2 days |
| 10 | Fix the `SearchAction`: point to a real `/search?q={search_term_string}` URL or remove it. | FE | 15 min |
| 11 | Replace `Organization.logo` string with an `ImageObject` to a real 1200×630-ready logo; add real `sameAs` profiles once social presence exists. | Content | 2 h |
| 12 | Security headers: add CSP (nonce-based for the inline scripts), `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`. Upgrade HSTS to `includeSubDomains; preload`. | DevOps | 1 day |
| 13 | Remove `Access-Control-Allow-Origin: *` from the HTML response. | DevOps | 15 min |
| 14 | Lazy-load `ipapi.co` call until after first paint; `preconnect` and `font-display:swap` for Google Fonts. | FE | 2 h |
| 15 | Fix `llms.txt` empty H2 at line 5; add publisher name, editor, data freshness note. | Content | 1 h |

## Phase 3 — Content & Authority (Month 2)

| # | Action | Owner | Effort |
|---|---|---|---|
| 16 | Rewrite About (currently ~70 words), How-It-Works (~230), FAQs (~120) with real copy — publisher identity, methodology, licensing sources, how listings are verified. | Content | 1 wk |
| 17 | Replace the formulaic `listingLd()` description template with 3–5 hand-written sentences per premium listing, pulled from verified profiles. | Content | ongoing |
| 18 | Add a server-rendered, 130–170-word "answer block" above the fold on every state page (legal status, possession limit, where to buy) with H2 phrased as a question. | Content | 1 wk |
| 19 | Build the "city guides" and "cannabis trails" the hero promises, or remove the promise. | Content | 2–4 wk |
| 20 | Add first-party `Review` / `AggregateRating` only after real reviews exist (no self-serving stars). | Content | after reviews ship |
| 21 | Publish `/.well-known` discovery files + an `ai-catalog.json` once content is prerendered. | FE | 1 day |

## Phase 4 — Monitoring & Iteration (Ongoing)

| # | Action | Owner | Effort |
|---|---|---|---|
| 22 | Connect Google Search Console to the canonical host; monitor coverage, Core Web Vitals, and Rich Results. | SEO | 1 h |
| 23 | Configure PSI/CrUX API key so future audits capture real LCP/INP/CLS. | DevOps | 15 min |
| 24 | Set up IndexNow for Bing/Yandex once URLs are stable on the canonical host. | FE | 1 h |
| 25 | Re-run `/seo-audit` monthly; diff against this baseline. | SEO | 1 h/month |

---

### What is NOT recommended

- **Don't** add `FAQPage` schema expecting rich results — Google retired them in May 2026 (harmless to keep existing markup).
- **Don't** add AMP.
- **Don't** add `rel=next/prev` for pagination (Google stopped using it in 2019) — use crawlable `<a href>` instead.
- **Don't** block AI training crawlers reflexively; current broad allow-list is the right default for a directory that wants to be cited.
