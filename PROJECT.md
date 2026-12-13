# Dispensary.Reviews — Project Documentation

Living record of design decisions, functionality, architecture, completed work, open tasks, known issues and operator instructions. Update after every significant change. On any new session (after context compaction or a fresh resume), read this file BEFORE taking action.

Operator: Mystic Ventures, LLC (Fairfield County, Connecticut). Lawyer-operator. Site domain: www.dispensary.reviews. Repo: `wildfriar/dispensary.reviews`.

Last updated: 2026-12-13 (post-PR #52)

---

## 1. Standing operator instructions (preserve verbatim)

- **"always push the pr when we make changes"**
- **"always merge when you are done making a change"** (squash-merge after each PR)
- **"make sure you are only importing dispensary licenses"** (when scraping state regulators)
- **"you need to use real photos like you prepared in the example of free stock images"** (don't chase random Unsplash IDs that return unrelated pictures — use the `site/img/sN.jpg` stock set that's already in the repo)
- **"I did not mean you need to change spacing — go back to just prior spacing"** (airy spacing stays; "too much white space" means add color bands, not tighten margins)
- Treat clients' public info as fair game but **do not** scrape client-only data; pull from public sites only.

### Attribution rules for this session

- Git commit messages end with:
  ```
  Co-Authored-By: Claude Opus 4.7 <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_01SyZ2NwfAHxBRSVragrnLgG
  ```
- Pull request descriptions end with:
  ```
  🤖 Generated with [Claude Code](https://claude.com/claude-code)

  https://claude.ai/code/session_01SyZ2NwfAHxBRSVragrnLgG
  ```
- Never put a model identifier in commit messages, PR titles/bodies, or code comments.

---

## 2. Product

National directory of licensed cannabis dispensaries, with per-state, per-city and per-trail landing pages, plus curated city guidebooks and a "Cannabis Trail" travel series (Denver = series 001).

Monetization tiers (ascending): **Claimed** (free, gold checkmark), Select, Premium. Premium is the only tier that gets contact-form leads.

Live reviews are feature-flagged behind Supabase; dark until `SUPABASE_URL` is set in Vercel.

Age gate: localStorage key `dr_age21`.

Geo slider on home page: IP-based via ipapi.co, shows "Dispensaries in your state."

---

## 3. Architecture

- **Static SPA** built with Node.js, deployed to **Vercel** from GitHub.
- Build pipeline:
  - `scripts/build.js` — top-level build
  - `scripts/prerender.js` — renders static pages at `/dispensary/<slug>/`, `/state/<code>/`, `/city/<state>/<slug>/`
  - `scripts/generate-trail-pages.js` — generates `/trail/<slug>/` from data, **skips any slug that has a hand-crafted `site/trail/<slug>/index.html`** (Denver is hand-crafted)
  - `scripts/generate-data.js` — assembles `verified.txt` plus state importers into the listing JSON the site renders from
- `vercel.json` sets `outputDirectory: dist`.
- Reviews backend: `api/` (serverless) + `supabase/`.
- Serve locally for PDF generation: tiny Node HTTP server on a localhost port, Playwright `chromium.pdf` against it.

### State regulator importers

Socrata-based pulls for MA CCC, NJ, NY OCM, Oregon OLCC, Washington LCB. MI dead end (Accela postback). Regulator host allowlist lives in the environment via `mcp__claude-code-remote__update_environment`.

### Brand mapping

`source-data/brands/<state>.json` maps the regulator's registered LLC to the consumer-facing DBA (e.g. "Cdxx MA Transco" → "RISE"). Currently populated for MA (~45 entries).

### Data footprint

`source-data/verified.txt` holds ~2,681 listings across MA / NJ / NY / OR / WA plus the original ~320. Sitemap currently ~4,000 URLs.

### Branding

Fonts: Inter. Colors: teal `#026873`, navy `#023E73`, gold `#FFBE0B`, ink `#333121`. All gold boxes, checkmarks and buttons must be the same `#FFBE0B` (no mustard variants). Gold check-in-box replaces earlier green.

---

## 4. Payments

`site/payment-config.js` is processor-agnostic — any processor URL plugs in. Checkout page offers monthly **and** annual-prepay (discounted). One-line Terms+Privacy acceptance under the checkout submit button. Review-submission modal has a privacy-policy acceptance checkbox.

---

## 5. Pages and features

### Home (`site/index.html`)
- Hero: "Dispensary.Reviews" eyebrow / "Your Map to the Best Dispensaries." / body.
- "Find the right dispensary. In minutes." — all black text.
- Dispensary type picker with 4 options: existing 3 + **ALL**.
- "Dispensaries in your state" slider (IP geo).
- Two rows below type section: **City Guidebooks** and **Cannabis Trails** — Denver tile in both uses `img/denver-trail-map.svg` / `s4.jpg`.
- "Run a dispensary? It's free to be listed!" uses dispensary-interior imagery, not food.

### Legal
- `/legal/terms/` and `/legal/privacy/` — placeholder TOS and Privacy drafted for Mystic Ventures, LLC (Fairfield County, CT). Lawyer reviews.

### Denver city guidebook (`site/city/denver/index.html`)
- Hand-crafted from the user's 23-page PDF (`b4b6cff0-Denver_Annual_Guide.pdf`) in the website's visual system — not the PDF's green/mountain look.
- Teal split hero with aerial cityscape, alternating teal/gold/navy color bands.
- Content: welcome + TOC, History timeline, Market Intelligence (sales bar chart + stat tiles), City Atlas (7-district cards), four district guides (Downtown/Golden Triangle, RiNo/Five Points/Highland, South Broadway/Lincoln Park, Capitol Hill/East Colfax), **12 retail profiles** across 4 areas in a navy band, 100-point Review Standards rubric, "Verify a license, not a logo" numbered steps, Law table, Menus & Price Literacy table, Health/labeling/safety, FAQ, Trail companion split panel, Reference Library (40 numbered live source URLs).
- "Download PDF" button → `/city/denver/denver-dispensary-guide-2027.pdf` (Playwright-regenerated, internal nav rewritten to absolute `https://www.dispensary.reviews/...`).

### Denver Cannabis Trail (`site/trail/denver/index.html`)
- Hand-crafted from the user's 20-page PDF (`fde226a9-Denver_Cannabis_Trail_2027_1.pdf`).
- Teal split hero; illustrated watercolor map at `site/img/denver-trail-map.svg` (parchment, Rockies, S. Platte, Cherry Creek, City Park, Wash Park, Confluence, Capitol dome, Union Station, Coors Field, Mile High, DIA, Colfax, Broadway, 6-stop gold dashed trail).
- Sections: Welcome+TOC+Trail Status, History timeline, City Atlas (7 districts), Neighborhood Culture & Heritage (4 deep-dives), Signature Feature (3 tracks), Heritage Day itinerary, Arts/Equity itinerary, Commercial tour evolution, Hospitality-is-not-retail table, Museum-led legalization view, Food/art/neighborhood life, Visitor Planning checklist, The Law table, Health/labeling/safety, Reference Library (26 numbered sources, all live links).
- Printable PDF: `site/trail/denver/denver-cannabis-trail-2027.pdf`, regenerated by Playwright with internal nav rewritten to absolute `https://www.dispensary.reviews/...` URLs so links resolve in print.

---

## 6. SEO

Site is SEO'd and LLM-SEO'd around the domain name "Dispensary.Reviews". JSON-LD schema types in use: `Store`, `LocalBusiness`, `TouristTrip`, `Article`, `ItemList`, `FAQPage`.

Sitemap auto-regenerates during build; currently ~4,000 URLs.

---

## 7. Workflow (always-on)

1. Work on a branch named `claude/<topic>` (standing dev branch per environment config: `claude/focused-cray-r7sfs5` — but topic branches are fine; always push and PR).
2. Build locally: `npm run build`.
3. `git add` specific files, never `-A` blindly; check `git status` before committing.
4. Commit with the attribution footer.
5. `git push -u origin <branch>`, retry network errors up to 4x.
6. Open PR via `gh api` (no `gh pr`), merge via `gh api -X PUT .../pulls/<n>/merge -f merge_method=squash`.
7. `git checkout main && git pull --ff-only`.
8. Update **this file** if the change was significant, then commit + push + merge the doc update too.

---

## 8. Completed PRs (history)

| PR | Summary |
|----|---------|
| #29 | MA CCC import |
| #30 | MA brand DBA mappings |
| #31 | NJ import |
| #35 | NY / OR / WA imports |
| #36 | Home hero copy |
| #37 | City + Trail sections on home |
| #38 | Denver guidebook v1 |
| #39 | Denver image + PDF |
| #40 | Denver color bands + photos + illustrated map |
| #41 | Trail rebuild from PDF |
| #42 | Live source URLs wired into Trail reference library + PDF |
| #43 | Add PROJECT.md permanent project documentation |
| #44 | Enlarge home hero "Dispensary.Reviews" eyebrow; retitle Denver trail eyebrow to "Travel Series — Winter 2027 · Denver" |
| #45 | Rebuild Denver Dispensary Guide from the updated 23-page PDF into the website's visual system (teal/navy/gold bands, split hero, sales bar chart, 12 retail profiles, review rubric, license-verify steps, law table, menu literacy, health section, FAQs, 40 live source URLs) + regenerated printable PDF |
| #46 | Fill remaining PDF gaps on Denver guide (per-area ledes on retail directory, Trail companion split panel carrying both sub-headings, timeline wording); automated audit now 144/144 verbatim PDF text signals present |
| #47 | Home hero top line further enlarged (56–96px, 800wt); real aerial Denver + Rocky Mountains stock photo (`denver-hero.jpg`, CC BY-SA 4.0 Justusco/Wikimedia) now in home City Guidebooks tile + Denver guide hero + guide PDF; credit footer added |
| #48 | Move Editorial Independence callout to end of Denver guide |
| #49 | Home brand-eyebrow further enlarged to 72–136px |
| #50 | **Region-based Guide + Trail navigation.** Home tiles → Region tiles → State grid → City grid. Generator `scripts/generate-region-pages.js`. "Coming soon" tiles where no city content yet. |
| #51 | Adopt Sobriety Select's 10-region taxonomy (New England, Mid-Atlantic, Southeast, Southwest, Midwest, Great Plains, Mountain West, Pacific Northwest, West Coast, Non-Contiguous). State tiles now show a **white SVG outline of each state** at 25% opacity behind the text (`site/img/states/<CODE>.svg`, generated from `us-atlas` via `scripts/generate-state-svgs.js`, 51 states+DC). |
| #52 | **Atlanta annual guidebook at Denver parity.** New `site/city/atlanta/index.html` (113 KB, 919 lines), hand-crafted in the website's teal/navy/gold visual system. Covers Georgia's medical-only program under the Georgia Access to Medical Cannabis Commission, the 2017 Atlanta ordinance 17-O-1152, the 2026 SB 220 "Patients First Act" expansion (removed 5% THC cap, added vapes/concentrates/flower-for-vaporization, replaced term "low-THC oil"), and the dispensary footprint under Trulieve Georgia and Botanical Sciences. All 28 Denver-parity sections present (hero+SVG map, TOC, 6-event history timeline, 6-card deep dive, 6-card industry heritage, 6-card dispensary experience, 6-metric At a Glance, patient-registry enrollment chart with year-by-year data, Leaflet interactive map with district pins, 4 named district subsections in the gold band + 4 full District Guide sections (Cobb/DeKalb/Henry/Coweta, 3-4 paragraphs each), 8 Favorites cards, Historical License Timeline, 8-step Review Standards, Compare Two Dispensaries JS tool, License Verify teal band, 6-card The Law, 3-card Menus & Price gold band with worked example, 6-card Health & Safety, 6-card Beginner Mistakes, 4-card Out-of-State Visitors, 6-card Rhythm, 6-card Pre-Trip, 6-card Gift & Souvenir, 8 FAQs, Trail companion split, 30-source Reference Library, footer). All specific facts verified via WebSearch against GAMCC, DPH, NORML, MPP, AJC, WABE, Axios Atlanta, MJBizDaily, Fox 5 Atlanta, Akerman and the Georgia DOR rate chart. |

---

## 8a. Annual Guide Series — 108 city plan

Planned catalog (strategic decision, logged 2026-12-04):
- **108 cities** across all 50 states + DC
- 37 top-market multi-city coverage (CO 8, CA 10, MA 6, MI 4, NY 7, NJ 4, IL 2, WA 4, OR 5, NV 2, AZ 3, MO 2)
- 39 one-per-state anchors
- 27 round-1 tourist destinations (ski/mountain, beach/coast, desert, wine/culture, classic)
- 5 round-2 tourist (Savannah, Key West, Williamsburg, Lancaster, Myrtle Beach)
- Cities in `PLANNED_GUIDE` set (`scripts/generate-region-pages.js`) render as gold "Planned · 2027" tiles on state pages. When a Guide ships, slug moves to `HAVE_GUIDE`.
- Trails: only in top-6 cities (Denver already; LA, NYC, Boston, SF, Seattle planned). Trails stay premium editorial.
- **Positioning:** 108 is a publication decision, not a scraping decision; every other city has an auto-generated City Directory page.

## 9. Open tasks / backlog

- **Reviews go-live**: wire `SUPABASE_URL` in Vercel env, then flip reviews feature flag.
- **Keep scaling listings**: continue top-to-bottom state imports (next viable states after WA; MI remains blocked by Accela).
- **Shangri-La + United Cultivating client profiles**: pull from public sites only, no client-only data. One of each on Premium line, rest as Select.
- **Add more cities and trails**: Denver is the series opener; future trail slugs go in `scripts/generate-trail-pages.js` data unless hand-crafted (the generator skips hand-crafted dirs).

---

## 10. Known issues / watch-outs

- Hand-written data edits in `source-data/verified.txt` are wiped whenever an importer re-runs; manual fixes (e.g. UC Ashby premium fields) must be re-applied or moved into the importer logic.
- Unsplash random photo IDs return unrelated images — do **not** use them; use the stock `site/img/sN.jpg` set.
- Reading a PDF via image-render **loses hyperlinks**. To extract links, parse raw PDF bytes for `/URI (…)` annotations.
- `gh` porcelain is blocked in this session; everything through `gh api`.
- Printing the trail PDF from `localhost:<port>` leaves `localhost` in internal anchors — rewrite internal `href` to absolute `https://www.dispensary.reviews/...` before `page.pdf()`.
- Vercel will 503 with "missing public directory" if `vercel.json` loses `outputDirectory: dist`.
- The slug `trail/denver/` is hand-crafted; the generator must **skip** it (that guard is in `scripts/generate-trail-pages.js`).

---

## 11. Repo layout quick-ref

```
site/              source HTML, CSS, JS, images, legal pages
  city/<slug>/     city guidebook pages
  trail/<slug>/    cannabis trail pages (Denver is hand-crafted)
  img/             stock photos s1..sN + illustrated SVG maps
scripts/           build + prerender + generators
source-data/       verified.txt, brands/<state>.json, importer state
api/               serverless review endpoints
supabase/          schema / policies
dist/              build output (git-ignored)
vercel.json        outputDirectory: dist
package.json       npm run build
```

---

## 12. Maintenance protocol for this file

- Update whenever: a design decision changes, a new user instruction is given, a PR lands, a scraper/importer changes, a page is added/rebuilt, an environment setting changes, or a known issue is discovered or resolved.
- Keep operator instructions in §1 **verbatim**.
- Append to §8 (PR history) on every merge; move items between §9 (backlog) and §8 (done) as they land.
- After any context compaction or fresh session resume, read this file first.
