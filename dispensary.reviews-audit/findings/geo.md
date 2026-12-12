# GEO / AI Search Readiness — dispensary.reviews

**Overall Score: 42/100** — Strong crawler policy undermined by SPA rendering, missing authority signals, and a TLS cert issue on `www`.

## Dimension Breakdown
- Citability: 8/25
- Structural Readability: 7/20
- Multi-Modal: 6/15
- Authority & Brand: 7/20
- Technical Accessibility: 14/20

## AI Crawler Access (robots.txt) — GOOD
All major AI crawlers explicitly `Allow: /`. Only `/checkout` is disallowed.

| Bot | Governs | Status |
|---|---|---|
| OAI-SearchBot | ChatGPT Search citation | Allowed |
| ChatGPT-User | ChatGPT user-fetch | Allowed |
| GPTBot | OpenAI training | Allowed |
| ClaudeBot | Anthropic training | Allowed |
| Claude-Web / anthropic-ai | legacy Claude | Allowed |
| PerplexityBot / Perplexity-User | Perplexity | Allowed |
| Google-Extended | Gemini/Vertex training & grounding | Allowed |
| Applebot / Applebot-Extended | Siri discovery / Apple Intelligence training | Allowed |
| Bytespider, Amazonbot, Meta-ExternalAgent, CCBot, cohere-ai, YouBot | various | Allowed |

Note: `Claude-SearchBot` (governs Claude search citability) is not explicitly named; falls under `*` allow — acceptable.

## [CRITICAL] TLS Certificate Hostname Mismatch on www
Raw fetch to `https://www.dispensary.reviews/` fails `SSL: CERTIFICATE_VERIFY_FAILED — Hostname mismatch`. The cert is not valid for the `www` host that `robots.txt` declares as canonical (`Host: www.dispensary.reviews`). Strict AI crawlers (OAI-SearchBot, PerplexityBot) will drop the request. Fix cert SAN to include `www.dispensary.reviews` or 301 www→apex consistently.

## [HIGH] SPA Shell — Content Invisible Pre-JS
Homepage returns an age-gate + "Loading dispensaries…" placeholder with hash-based routing (`#home`, `#explore`). Core listings, FAQ answers, and state summaries are client-rendered. Most AI crawlers (PerplexityBot, OAI-SearchBot) do not execute JS reliably. Implement SSR/prerendering for `/`, state pages, and dispensary detail pages.

## [HIGH] llms.txt Missing / llms-full.txt Referenced
Page text references `llms-full.txt` but `/llms.txt` discovery was not confirmed at root. Publish canonical `/llms.txt` (index) + `/llms-full.txt` (detailed) per the llmstxt.org spec with site purpose, key URLs, and licensing.

## [HIGH] No Authority Signals
No author bylines, no published/updated dates, no editorial methodology, no schema.org JSON-LD detected in rendered HTML, no visible citation of state regulators. Add `Organization`, `WebSite`, `LocalBusiness`, and `FAQPage` JSON-LD. Add "Last verified" timestamps per dispensary.

## [MEDIUM] Weak Passage-Level Citability
No self-contained 130–170-word answer blocks, no question-based H2s, no FAQ Q/A text server-rendered. Per-state pages should emit a 2–3 sentence legal summary + a "Quick Facts" block (legal age, possession limits, licensing body) directly in HTML.

## [MEDIUM] Brand Entity Signals Unverified
No Wikipedia entity, YouTube presence, or Reddit footprint confirmed from page. Build entity graph: Wikidata item, consistent `sameAs` in Organization schema, LinkedIn company page.

## Platform Scores
- Google AI Overviews: 45/100 (Googlebot renders JS; schema gap hurts)
- ChatGPT Search: 35/100 (SPA + TLS risk)
- Perplexity: 30/100 (no SSR, thin passages)
- Bing Copilot: 40/100 (Bingbot allowed, needs schema)

## Top 5 Fixes (Impact / Effort)
1. **Fix www TLS cert SAN** — CRITICAL / 1h
2. **SSR or prerender state + dispensary pages** — HIGH / 1–2 wk
3. **Publish `/llms.txt` + JSON-LD (Organization, FAQPage, LocalBusiness)** — HIGH / 1 day
4. **Server-render state legal summaries as 130–170-word self-contained blocks with question H2s** — HIGH / 3 days
5. **Add author/editor bylines, "Last verified" dates, and sources cited** — MEDIUM / 2 days
