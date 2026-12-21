// Patches site/data.js: for each listing in scratchpad/scrape/found-websites.jsonl
// that has a non-null `web`, set l.web if currently empty.
const fs = require('fs');
const path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const DATA_JS = path.join(ROOT, 'site', 'data.js');
const JSONL = path.join(ROOT, 'scratchpad', 'scrape', 'found-websites.jsonl');

const src = fs.readFileSync(DATA_JS, 'utf8').replace(/^window\.__DATA=/, '').replace(/;?\s*$/, '');
const d = JSON.parse(src);
const byId = new Map((d.listings || []).map(l => [l.id, l]));

let patched = 0;
for (const line of fs.readFileSync(JSONL, 'utf8').split('\n')) {
  if (!line.trim()) continue;
  const row = JSON.parse(line);
  if (!row.web) continue;
  const l = byId.get(row.id);
  if (!l) continue;
  if (!l.web) { l.web = row.web; patched++; }
}
fs.writeFileSync(DATA_JS, 'window.__DATA=' + JSON.stringify(d) + ';');
console.log('patched', patched, 'listings with new websites');
