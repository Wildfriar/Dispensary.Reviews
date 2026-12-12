# Design System Audit — site/index.html

**Scope:** inline `<style>` block + usage across the SPA rendered from `site/index.html` (~1,100 CSS lines, hash-router SPA).
**Date:** 2026-12-12
**Score:** 42 / 100

## Summary

- **Components reviewed:** ~16 distinct patterns (header, nav, dropdown, hero, search card, button, card/tile, row/carousel, section header, footer block, modal, age-gate, chat widget, form, badge, table)
- **Issues found:** 28
- **Score: 42 / 100** — the site has a clear voice (comment block at line 36 declares teal/navy/gold/Inter) but almost no token discipline below the color layer.

## Naming consistency

| Issue | Example components | Recommendation |
|---|---|---|
| Classes are terse abbreviations with no namespace or convention | `.nv`, `.dd`, `.hbar`, `.fbox`, `.sec`, `.shead`, `.ads`, `.row`, `.sel`, `.ic`, `.ch`, `.cb`, `.ckerr`, `.ckren`, `.ldfeat` | Adopt a BEM-lite scheme (`.card`, `.card__title`, `.card--featured`) or a prefix (`dr-`), and give elements names a new teammate can read without the file. |
| Three tokens for the same font family | `--cal`, `--sora`, `--inter` all equal `'Inter',system-ui,sans-serif` | Collapse to `--font-sans`. The `--sora` name is a leftover from a different typeface and misleads future editors. |
| Button styles have inconsistent names | `.btn-gold`, `.btn-tl` (teal?), unnamed inline button styles inside `.hbar` | Standardise on `.btn`, `.btn--primary`, `.btn--secondary`, `.btn--ghost`. |
| Semantic vs presentational mixing | `.ads` (badge), `.sec` (section), `.ic` (icon) are presentational; `.chatb`, `.modal`, `.mbox` are structural | Separate presentation (`.badge`, `.icon`) from layout. |

## Token coverage

Declared tokens (:root, line 41):
- Colors: `--ink #333121`, `--teal #026873`, `--teal2 #196774`, `--navy #023E73`, `--gold #FFBE0B`, `--gray7 #374151`, `--line #e5e7eb`
- Typography: `--cal`, `--sora`, `--inter` (all Inter)
- Nothing else — no spacing scale, no radius scale, no shadow scale, no motion scale, no font-size scale.

| Category | Tokenised | Hardcoded in the sheet |
|---|---|---|
| Colors | 7 tokens | **~161 raw `#rrggbb` / `oklch()` values** across the stylesheet — e.g. `#333121`, `#4a4a3e`, `#374151`, `#f1f6f7`, `#C98F00`, `#FFBE0B` all repeat. `oklch(.145 0 0)` on `body` (line 44) bypasses tokens entirely. |
| Spacing | 0 tokens | Hundreds of raw `px` values (~281 declarations ending in `px`). Common values 4, 8, 10, 12, 14, 16, 20, 22, 24, 28, 30, 40, 44, 56, 62, 82 — close to an 8-step scale but never named. |
| Radius | 0 tokens | 80+ `border-radius` declarations with ~10 different values: 6, 8, 9.5, 10, 12, 22. No scale. |
| Shadow / elevation | 0 tokens | 23 raw `rgba()` shadows, e.g. `box-shadow:0 4px 6px -1px rgba(0,0,0,.1),0 2px 4px -2px rgba(0,0,0,.1)` (header), `1.1px 6.6px 16.5px rgba(186,186,186,.5)` (search card), `0 10px 30px rgba(0,0,0,.12)` (dropdown). Every one is one-off. |
| Font sizes | 0 tokens | `clamp(46px,5.6vw,80px)`, `clamp(16px,1.4vw,19px)`, 10.5, 11, 14, 16, 18, 20, 22, 26, 30, 33, 38, 52, 72, 84, 104, 136, 144, 272 all appear inline. |
| Motion | 0 tokens | `transition:transform .4s,opacity .2s` and `transition:color .2s` scattered; no `--ease-*`, no `--dur-*`. |
| Breakpoints | 0 named | Media queries at 420, 760, 1200 as magic numbers. |
| Z-index | None | Raw numbers (49, 50) scattered in header/mnav/modal. |

## Component completeness

| Component | Variants | States (hover/active/disabled/loading/focus) | Docs | A11y | Score |
|---|---|---|---|---|---|
| Header + logo (`.top`, `.logo`) | 1 | hover on nav items only | none | Logo has `aria-label`; sticky, visually OK | 7/10 |
| Main nav + dropdown (`.nv`, `.dd`) | 1 | `:hover`, `:focus-within` expand dropdown | none | **No keyboard escape; no `aria-expanded`; `.burger` has no `aria-controls`** | 4/10 |
| Button `.btn-gold` | 1 | hover (translateY) | none | No `:focus-visible`; no disabled; no loading | 4/10 |
| Button `.btn-tl` | 1 | unclear | none | — | 3/10 |
| Hero / brand-eyebrow | 1 | n/a | none | `h1` present; eyebrow is a `<p>` | 7/10 |
| Search card `.fbox` + `.sel` | 1 | hover on button only | none | `<select>` has `aria-label`; no error state; no empty state | 6/10 |
| Section header `.shead` + `.ads` badge | 1 | n/a | none | `.ads` icon lacks label beyond "Ads" text | 7/10 |
| Row carousel `.row` | 1 (desktop) + 1 (mobile grid override) | native scroll | none | **No prev/next buttons; `.carr` hidden by `display:none` at 760; keyboard users lose access to beyond-first-screen cards** | 3/10 |
| Tile / card (various `.tile`, `.card`, `l.card`) | 3+ (base, `.rtile`, featured) | hover implicit | none | Image uses alt where present; "Show more" is a `<span>`, not a button | 4/10 |
| Modal `.modal` + `.mbox` | 1 | open/close | none | `role="dialog"` + `aria-modal="true"` on wrapper; **no focus trap; `Escape` close not visible in handler; no labelled title** | 5/10 |
| Age gate (`#agebox`) | 1 | `ageyes` / `ageno` | none | No labelled dialog; destroys `document.body.innerHTML` on No (destructive, blocks back) | 4/10 |
| Chat widget `.chatb` / `.chatp` | 1 | open/close | none | Button has `aria-label`; chat panel heading hardcoded; close `×` button has `aria-label` | 6/10 |
| Form fields (`.cb`, `data-cc`) | multiple inline | focus default | none | Labels are present via `<label>` wrapper; **no visible error style class**, error reported via `.ckerr` div only | 5/10 |
| Footer blocks `.fblk`, `.fgrid` | 1 | n/a | none | Semantic `<footer>` present | 7/10 |
| Table (state laws) | 1 | n/a | none | **No `<caption>`, no `<th scope>`** confirmed in audit of markup | 4/10 |
| Quiz step `.qopts`, `.qfoot` | 1 | selected | none | Radio semantics unclear from CSS alone | 5/10 |
| Chat bubble, dropdown divider, divider | — | — | none | — | — |

Completeness average ≈ 5/10 — nothing is fully specified, nothing is documented.

## Accessibility findings tied to tokens

- Focus styles: **no `:focus-visible` rules** in the stylesheet except what UA defaults provide. Keyboard users can lose their place, particularly on `.btn-gold` and `.nv > button`.
- Color contrast risk: `.hero p` uses `#4a4a3e` on `#fff` (≈7.0:1, passes), but `.logo .sm` uses raw `var(--ink)` at 10.5px — OK on contrast, but under-min font size. `.nv > a` at 14px/`#374151` on white is 7.9:1 — pass.
- Touch targets: `.hsearch button` is 22×22, `.dd a` padding 9×12 → effective target ~20px tall, both below the WCAG 2.2 AA 24×24 minimum.
- Motion: no `prefers-reduced-motion` honored; `.btn-gold:hover{transform:translateY(-6px)}` and the auto-scroll handlers run unconditionally.
- Dark mode: `color-scheme:light` is explicitly set; no dark-mode tokens at all.

## Priority actions

1. **Adopt a radius + spacing + shadow + font-size scale as tokens.** Minimum: `--radius-sm 6px`, `--radius-md 10px`, `--radius-lg 16px`, `--radius-xl 22px`; `--space-1 4 … --space-16 64`; `--shadow-1`, `--shadow-2`, `--shadow-3`; `--fs-{xs,sm,md,lg,xl,2xl,3xl,hero}`. Replace the raw `rgba()`/`px` values incrementally.
2. **Collapse `--cal`, `--sora`, `--inter` into `--font-sans`.** The three-name legacy is misleading.
3. **Give buttons proper variants + states.** Primary (`.btn.btn--primary` = current `.btn-gold`), secondary (teal outline), ghost (`.btn--ghost`), destructive. Add `:focus-visible`, `[disabled]`, loading spinner, and align hover to a shared `--dur-md` + `--ease-out` token.
4. **Add `prefers-reduced-motion` rules** that disable `transform` hovers and the auto-scroll. Low effort, high accessibility win.
5. **Carousel keyboard support:** show visible prev/next buttons (`.carr`) on all breakpoints or provide `← →` key handlers + `aria-roledescription="carousel"`.
6. **Modal and age-gate:** add focus trap, Escape to close, visible `aria-labelledby` title, and stop the `document.body.innerHTML` rewrite on "No" — it breaks the back button and anti-spam policy (see technical SEO finding: Google added back-button hijacking to spam policies 2026-04-13, enforcement 2026-06-15).
7. **Document each component in a `/docs/design-system/` folder** (markdown, one file per component) or a Storybook. Even a single-sentence "Use for the primary action on a page; one per view" per component is useful.
8. **Name the breakpoints.** `--bp-sm 420`, `--bp-md 760`, `--bp-lg 1200`. The three current values are consistent; just expose them.
9. **Replace the inline JSON SVG paths in CSS with reusable `<symbol>` references.** Fewer bytes, easier to retint.
10. **Add a `tokens.css` top-of-file section** (or a `:root[data-theme="light"]` block + `[data-theme="dark"]` future) so an editor can see the whole token surface in one place rather than hunting through the sheet.

## What's working

- Clear brand palette: 7 color tokens with a documented voice in the file header.
- One typeface family, loaded with `preconnect`.
- Grid using `clamp()` for fluid hero typography — a good instinct that just needs to extend to spacing/radius.
- Semantic markup in most places: `<header>`, `<nav aria-label>`, `<main id="app">`, `<footer>`, `role="dialog" aria-modal`.
- Single viewport-correct `.wrap` with fluid gutter.
