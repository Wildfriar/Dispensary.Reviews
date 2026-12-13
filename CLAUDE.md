# CLAUDE.md — standing project instructions

This file holds durable instructions that apply to every Claude Code session on this repository. Read it at the start of every session.

## Repository

Dispensary.Reviews — a national cannabis dispensary directory for Mystic Ventures, LLC, deployed to Vercel from `wildfriar/dispensary.reviews`. Static Node.js SPA built by `scripts/build.js`.

## Standing rules

### Resume-after-cap (MANDATORY)

The user hits multiple 5-hour usage caps per day, and the resume behavior must fire on **EVERY cap hit** during an assigned task — not just the end-of-day one. The rule is not time-specific and does not depend on a particular reset hour.

When an assigned task is in progress and ANY usage cap hits:

1. **Read the cap-reset time** from the tool-error response (it includes a "resets HH:MM UTC" phrase or similar). Use whatever reset time the server reports for this specific cap, not a stored or assumed one.
2. **Immediately schedule a one-shot trigger** via `mcp__claude-code-remote__create_trigger` (preferred) or `mcp__claude-code-remote__send_later`, set to fire **1 minute after the reported cap reset**.
3. **Build the trigger prompt from the live task context** — it must include:
   - What the task is
   - What has been completed (list of commits/PRs merged so far, or in-progress edits)
   - Where the task resumes (next city, next section, next step)
   - The verification/discipline rules that apply
   - The same attribution lines in use this session
   - An instruction that if the fresh session also hits a cap mid-task, it must apply this same rule and schedule its own resume trigger — the pattern is recursive across cap cycles.
4. **When the trigger fires**, resume the work exactly where it stopped. If the cap hits again during the resumed work, repeat this cycle. Continue through as many cap cycles as needed until the task completes or the user intervenes.
5. **This applies multiple times per day.** Every cap cycle during the same assigned task gets its own resume trigger. There is no quota on how many times this rule fires — it fires once per cap hit, for as long as the task is in progress.
6. **Do not wait for user permission** to schedule the resume trigger — the user has pre-authorized this behavior as a standing rule.
7. **If the trigger service itself is refused** (e.g., the MCP tool is also rate-limited), leave a status note in the conversation describing where work stopped and what the next step is, so a later session or the next trigger that does land can pick up manually.
8. **If the user explicitly says "stop"** or marks the task completed/cancelled, cancel any pending resume trigger via `delete_trigger` and do not schedule new ones.

### Denver-parity hard rule (MANDATORY — NO EXCEPTIONS)

**Denver is THE benchmark. For every city, both the annual Dispensary Guide AND the Cannabis Trail must meet Denver depth.** This is a HARD rule. No shortcuts. No "we'll uplift later." No "mid-depth 9.0 batch pace." No "we can ship a framework and fill in later." No "the Trail is a lighter product." Both pages must match or exceed the Denver reference in byte count and section count. If either falls short, do NOT commit, do NOT push, do NOT open a PR, do NOT merge.

Reference files:
- `site/city/denver/index.html` (109 KB+ / 28 sections) — the Guide reference.
- `site/trail/denver/index.html` (107 KB+ / 25+ sections) — the Trail reference.

Atlanta is a secondary peer, not the benchmark. Every past attempt to relax Denver parity by pointing at Atlanta is a shortcut.

**Interactive Leaflet map is required on BOTH the Guide AND the Trail of every city** — a real slippy-map (Leaflet 1.9.4 from unpkg, CARTO light tile layer), with pins at verified latitude/longitude for every profiled dispensary (on the Guide) and every civic trail stop (on the Trail), teal zone/district pins carrying popup lists, and a "Find my nearest" button that geolocates and recenters. District-filter chips alone do NOT satisfy this requirement — chips lack spatial context and are a shortcut. References: Denver's `#dvmap` (Guide) and New Haven's `#nhtmap` (Trail). Atlanta's `#atmap` is also acceptable modeling.

Every annual Guide must include:

1. Full head with meta, Inter font, inline CSS, JSON-LD schema (including ItemList for dispensaries).
2. Hero split with inline SVG map, copy, pills, meta row, PDF download + Trail link.
3. Welcome + TOC.
4. History teal band with 5+ event timeline.
5. Deep Dive teal band — 6 retail-landscape cards.
6. Industry Heritage — 6 institution cards.
7. Dispensary Experience — 6 visit cards.
8. At a Glance stat panel (6 metrics minimum).
9. Market Intelligence — **a specific statewide sales chart with year-by-year data**, not a relative placeholder bar graph.
10. **Interactive Leaflet map** on the Guide (see rule above for the shared requirement across Guide and Trail).
11. City Atlas gold band with **4 named district subsections, 3–4 paragraphs each of neighborhood retail context** — not 4 brief cards.
12. Some of Our Favorites — **exactly 8 cards** (directory slug or Coming Soon placeholder, dashed-border formatting matches).
13. **Historical License Timeline** — specific brand-first-license dates per state, named operators.
14. Review Standards — 8-step rubric.
15. **Compare Two Dispensaries tool** — functional JavaScript side-by-side compare.
16. License Verify teal band with "How to verify" callout.
17. The Law — 6 cards (possession, home grow, daily purchase, public consumption, driving, interstate).
18. Menus &amp; Price gold band with 3+ tax cards.
19. Health &amp; Safety — 6 cards.
20. Common Beginner Mistakes — 6 cards.
21. Dispensary Rhythm — 6 cards.
22. Pre-Trip Checklist — 6 cards.
23. Out-of-State Visitor — 4 cards.
24. Gift &amp; Souvenir Options — 6 cards.
25. FAQ — 6+ Q/A pairs.
26. Trail companion split (navy, linking to /trail/{slug}/).
27. Reference library — 15+ sources with working URLs.
28. Footer.

Target file size at Denver parity: the Guide must be **109 KB+** (matching `site/city/denver/index.html`), the Trail must be **107 KB+** (matching `site/trail/denver/index.html`). A page under its Denver reference is not Denver depth.

Every Trail must also include: a 12-pin hero SVG map at civic scale; a timeline of 10+ events; a four-district geography reading; a 12-stop map context section AND the interactive Leaflet map; 8 day-itinerary variants; a "First-Time Context" primer; "Trail Stops in Detail" close readings (8+ of the 12 pins); "Connecting Bridges" walking distances; Local Flavor food/music/civic section; a legal-framework band; a visitor-planning section; an "If you only have…" shortest-honest-trail block; a companion split linking to the Guide; a 20+ source reference library; and footer.

Before any commit of a Guide OR Trail file, run a size check (bytes vs Denver reference) and section-count check. If either falls short, do NOT commit — continue building the missing sections.

Pre-PR checklist for every city pair (Guide + Trail) before merging:
1. Guide bytes ≥ Denver Guide bytes (currently 109,592).
2. Trail bytes ≥ Denver Trail bytes (currently 109,592).
3. Both files contain `unpkg.com/leaflet@1.9.4` and a working map div.
4. Both files contain a "Find my nearest" geolocation button.
5. Every specific fact (bill number, ordinance, address, date, capacity, elevation, distance, population) has been WebSearch-verified against a primary source IN THIS SESSION before writing. Record verifications in the task list.
6. Full + walker PDFs regenerated for BOTH Guide and Trail.
7. Tag balance (`<section` count matches `</section` count; `<div` and `</div>` roughly balanced).
8. No references to a model identifier in the HTML file.

Deploying a sub-Denver Guide or Trail violates this rule. Every past violation is on record; do not repeat.

### Verification discipline (MANDATORY)

Any specific fact written to a published page — bill numbers, ordinance numbers, rule numbers, addresses, dates, tax percentages, license counts, buffer distances, regulatory URLs, program names, governor names, dispensary names and locations — **must be verified against a primary source via WebSearch before being written**.

- Primary sources: state cannabis regulator websites, city licensing office websites, major local newspaper coverage, Ballotpedia for ballot measures.
- If a specific cannot be verified: abstract the claim, drop it, or replace it with a qualitative description.
- **Never fabricate** a bill number, ordinance number, rule number, URL, address, or statistic.

### Trail guides vs. annual guidebooks

Dispensary.Reviews publishes two separate products per city:

- **Cannabis Trail** (`site/trail/<city>/`) — cultural travel companion. Heritage, museums, neighborhoods, itineraries, civic grain.
- **Annual Dispensary Guide** (`site/city/<city>/`) — consumer retail directory. Licensed retail, review standards, license verification, pricing, the dispensary visit.

**The two publications must not duplicate content.** Deep Dive / Culture / Local Flavor on the Trail side covers heritage and civic grain. The same-named sections on the Guide side cover retail landscape, licensing institutions, and the dispensary visit.

## Attribution lines

Git commits must end with:

```
Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01SyZ2NwfAHxBRSVragrnLgG
```

Pull request descriptions must end with:

```
🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01SyZ2NwfAHxBRSVragrnLgG
```

## Deployment basics

- Working directory: `/home/user/Dispensary.Reviews`
- Build: `npm run build` → writes to `dist/`
- Local preview: `cd dist && python3 -m http.server 3361`
- Branch pattern: `claude/<short-topic>` (e.g., `claude/guide-build-A`)
- Push, open PR via `gh api -X POST repos/Wildfriar/Dispensary.Reviews/pulls`, merge squash after local validation

## 22-city canon

denver, portland, seattle, boston, san-francisco, los-angeles, new-york, new-orleans, chicago, las-vegas, detroit, phoenix, washington, baltimore, philadelphia, minneapolis, st-louis, miami, columbus, albuquerque, atlanta — 21 trails complete at 9.6+, 21 annual guides shipped at Denver parity (PR #131); Atlanta rebuilt post-SB 220 with verified 2026 facts.
