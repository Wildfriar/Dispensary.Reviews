# Dispensary.Reviews

Static website (home, explore/map, listings, regions, quiz, state laws, FAQs, about,
For Dispensaries pricing, checkout) built and served with Node.js.

## Requirements

- Node.js 18+ (22 recommended, see `.nvmrc`)

## Commands

```bash
npm install        # install dev tools (only needed for `npm run data`)
npm run build      # copy site/ into dist/, ready to deploy
npm start          # serve dist/ at http://localhost:3000 (set PORT to change)
npm run dev        # build + start
npm run data       # regenerate site/data.js from source-data/verified.txt
```

## Project layout

```
site/                 The website source
  index.html          All pages, styles and code (hash-routed single page app)
  data.js             All listings (generated — see `npm run data`)
  map.js              U.S. map shapes
  img/                Photos
source-data/
  verified.txt        Verified listings: state|category|name|street|city|zip|source
  gen2.original.js    Original generator script (reference)
  HANDOFF-NOTES.txt   Original build notes and launch to-do list
scripts/
  build.js            Builds dist/
  generate-data.js    verified.txt -> site/data.js (keeps phone numbers & Select flags)
server.js             Zero-dependency Node.js static server
.github/workflows/    GitHub Pages deployment
```

### Updating listings

Edit `source-data/verified.txt`, then run `npm run data`. Phone numbers (`ph`) and
Select flags (`sel`) are not in `verified.txt`; they are carried over from the current
`site/data.js` by matching state + name + street. To add a phone number or Select flag,
edit `site/data.js` directly.

## Deployment

### GitHub Pages (automatic)

`.github/workflows/deploy.yml` builds the site with Node.js and publishes `dist/` on
every push to `main`. One-time setup: in the repository go to **Settings → Pages** and
set **Source** to **GitHub Actions**.

Note: GitHub Pages on a **private** repository needs a paid GitHub plan (Pro, Team or
Enterprise). Otherwise make the repo public or use a Node host below.

### Any Node.js host (Render, Railway, Heroku, a VPS…)

- Build command: `npm install && npm run build`
- Start command: `npm start`

The server reads the `PORT` environment variable.

## Before launch

See `source-data/HANDOFF-NOTES.txt`: connect a payment processor to checkout, add a
Google Maps API key for Street View, finish address research, and connect the
contact/claim forms.
