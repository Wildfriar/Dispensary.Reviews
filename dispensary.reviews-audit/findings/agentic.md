# Agentic readiness: dispensary.reviews (checked 2026-12-12)

Lighthouse Agentic Browsing: unavailable (PSI HTTP 429 quota, mobile and desktop, both hosts). No X/N reported.
Agent-UX heuristic (apex): 96/100, complete. 1 input without label. 1103 a11y nodes, 0 unnamed interactive.

## P0
- www.dispensary.reviews TLS cert covers only dispensary.reviews (SAN), so strict clients fail with hostname mismatch. Sitemap in robots.txt points at www. Fix: add www to the cert or redirect at DNS/edge with a valid cert; align canonical host and sitemap URL.
- Server rendering warn: 124 words without JS, JS shell marker present. Agents that skip JS see little. Fix: SSR/prerender main content.

## P1
- robots.txt OK: 21 groups, no root block of search crawlers.
- Content-Signal: none (draft proposal, vendor-matrix checked 2026-09-23). Opportunity.
- llms.txt pass (5248 bytes, llms-full.txt 200); info note: empty H2 section line 5.
- Unknown URLs return real 404.
## Access policy (named groups in robots.txt, all root-allowed)
- Training: GPTBot, ClaudeBot, Google-Extended, Applebot-Extended, CCBot allowed
- Search: OAI-SearchBot, Claude-SearchBot allowed
- User-triggered: ChatGPT-User (robots may not apply), Claude-User honours, Perplexity-User generally ignores
## Opportunities (not defects)
- Markdown delivery: none (no Accept negotiation, no alternate, index.md 404).
- WebMCP (draft): no registerTool or modelContext; 2 unannotated forms (hs, ms).
- ai-catalog.json (draft), api-catalog, OAuth, agent-card, UCP: 404, not applicable.
