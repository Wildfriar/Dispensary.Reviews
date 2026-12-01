// Builds the static site: copies site/ into dist/ ready to deploy.
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const src = path.join(root, 'site');
const out = path.join(root, 'dist');

fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(src, out, { recursive: true });

// Fail the build early if a required file is missing.
for (const f of ['index.html', 'data.js', 'map.js']) {
  if (!fs.existsSync(path.join(out, f))) {
    console.error(`Build failed: missing ${f}`);
    process.exit(1);
  }
}

// GitHub Pages: skip Jekyll processing and serve files as-is.
fs.writeFileSync(path.join(out, '.nojekyll'), '');
// Single-page app: hash routing, so 404s can fall back to the home page.
fs.copyFileSync(path.join(out, 'index.html'), path.join(out, '404.html'));

let files = 0, bytes = 0;
(function walk(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) walk(p);
    else { files++; bytes += fs.statSync(p).size; }
  }
})(out);
console.log(`Built dist/ — ${files} files, ${(bytes / 1048576).toFixed(1)} MB`);
