// Rewrites site/data.js to use the new slugs from scripts/data/slug-aliases.json.
// Also updates any {sel:1,tier:'...',prem:1} rows whose id is the old slug.
//
// Safe to re-run: on a listing whose id no longer matches any alias key it is
// a no-op.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..', '..');
const DATA_JS = path.join(ROOT, 'site', 'data.js');
const ALIASES = path.join(__dirname, 'slug-aliases.json');

const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const aliases = JSON.parse(fs.readFileSync(ALIASES, 'utf8'));

let touched = 0;
for (const l of d.listings || []) {
  if (l.id && Object.prototype.hasOwnProperty.call(aliases, l.id)) {
    l.id = aliases[l.id];
    touched++;
  }
}

fs.writeFileSync(DATA_JS, 'window.__DATA=' + JSON.stringify(d) + ';');
console.log('Applied slug aliases to', touched, 'listings.');
console.log('Wrote', DATA_JS);
