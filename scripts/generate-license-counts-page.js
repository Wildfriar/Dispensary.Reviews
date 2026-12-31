#!/usr/bin/env node
// Builds /licensed-dispensaries-by-state/ and its CSV from
// source-data/state-license-counts.json. Every figure there must come from an
// official state source; leave "figure" null when none could be read.
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const D = JSON.parse(fs.readFileSync(path.join(ROOT, 'source-data', 'state-license-counts.json'), 'utf8'));
const OUT = path.join(ROOT, 'dist', 'licensed-dispensaries-by-state');
const URL_ = 'https://dispensary.reviews/licensed-dispensaries-by-state/';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const known = D.rows.filter(r => r.figure);
const checked = new Date(D.checked + 'T12:00:00Z').toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' });
const title = 'Licensed Dispensaries by State: Official Counts';
const desc = 'How many licensed cannabis dispensaries each state has, taken from state regulators, with the date, the source and what each number counts.';

const tr = r => {
  // The directory has no DC state page.
  const name = r.code === 'DC' ? esc(r.name) : `<a href="/dispensaries/${r.code.toLowerCase()}/">${esc(r.name)}</a>`;
  return r.figure
    ? `<tr><th scope="row">${name}</th><td class="n">${esc(r.figure)}</td><td>${esc(r.counts)}</td><td>${esc(r.date)}</td><td><a href="${esc(r.source)}" rel="noopener">Official source</a></td></tr>`
    : `<tr class="na"><th scope="row">${name}</th><td class="n">Not confirmed yet</td><td colspan="3">We could not read a current official figure.</td></tr>`;
};

const about = fs.readFileSync(path.join(ROOT, 'site', 'about', 'index.html'), 'utf8').replace(/\r\n/g, '\n');
const icon = about.match(/<link rel="icon"[^\n]*/)[0];
const ld = {
  '@context': 'https://schema.org', '@type': 'Dataset', name: title, description: desc, url: URL_,
  dateModified: D.checked, isAccessibleForFree: true, spatialCoverage: 'United States',
  creator: { '@type': 'Organization', name: 'Dispensary.Reviews', url: 'https://dispensary.reviews/' },
  distribution: [{ '@type': 'DataDownload', encodingFormat: 'text/csv', contentUrl: URL_ + 'licensed-dispensaries-by-state.csv' }],
};

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title>
<meta name="description" content="${desc}">
<link rel="canonical" href="${URL_}">
<meta name="robots" content="index,follow,max-image-preview:large,max-snippet:-1">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${desc}">
<meta property="og:url" content="${URL_}">
<meta property="og:image" content="https://dispensary.reviews/img/og/default-guide.png">
${icon}
<link rel="stylesheet" href="/css/chrome.css">
<script type="application/ld+json">${JSON.stringify(ld)}</script>
<style>
main.wrap{max-width:1092px;padding:20px clamp(16px,1.75vw,28px) 40px}
h1{font:600 clamp(30px,4vw,44px)/1.1 var(--inter);letter-spacing:-.4px;margin:0 0 18px;color:var(--ink)}
h2{font:600 22px/1.3 var(--inter);margin:36px 0 12px;color:var(--ink)}
main p,main li{color:#3a3a32;font-size:16px;line-height:1.65;max-width:75ch}
main p{margin:0 0 14px}
main a{color:var(--teal)}
.crumb{font-size:14px;color:#71716b;padding:24px 0}.crumb a{color:#71716b}
.tw{overflow-x:auto;border:1px solid var(--line);border-radius:12px;margin:22px 0}
table{border-collapse:collapse;width:100%;font-size:15px;line-height:1.45;color:#3a3a32}
th,td{text-align:left;vertical-align:top;padding:12px 14px;border-bottom:1px solid var(--line)}
tr:last-child>*{border-bottom:0}
thead th{background:#fafaf8;font-weight:600;color:var(--ink);white-space:nowrap}
tbody th{font-weight:600;white-space:nowrap}
.n{font-weight:600;color:var(--ink);font-variant-numeric:tabular-nums}
.na td{color:#71716b;font-weight:400}
td:nth-child(4),td:nth-child(5){white-space:nowrap}
@media(max-width:700px){
 .tw{border:0;overflow:visible}thead{display:none}table,tbody,tr,th,td{display:block}
 tr{border:1px solid var(--line);border-radius:12px;padding:12px 14px;margin-bottom:10px}
 tbody th,td{border:0;padding:2px 0}
}
</style>
</head>
<body>
<!-- CHROME:HEADER -->
<main class="wrap">
<div class="crumb"><a href="/">Home</a> / Licensed dispensaries by state</div>
<h1>Licensed dispensaries by state</h1>
<p>These are the numbers of licensed cannabis dispensaries reported by state regulators. Each one links to its official source and shows its date. We last checked them on ${checked}.</p>
<p><strong>Compare states with care.</strong> Some regulators count licenses, some count store locations, and some count only stores that are open. For that reason we do not rank the states or add up a national total.</p>
<p><a href="/licensed-dispensaries-by-state/licensed-dispensaries-by-state.csv" download>Download the table (CSV)</a></p>
<div class="tw"><table>
<thead><tr><th scope="col">State</th><th scope="col">Dispensaries</th><th scope="col">What the number counts</th><th scope="col">Date</th><th scope="col">Source</th></tr></thead>
<tbody>
${D.rows.map(tr).join('\n')}
</tbody>
</table></div>
<h2>How we got these numbers</h2>
<ul>
<li>We used only official state sources: regulator websites, license lists, open data and government reports. No figure comes from our own directory or another listing site.</li>
<li>Where a state publishes a list instead of a total, we counted the rows.</li>
<li>&ldquo;Checked&rdquo; means the source shows no date of its own, so we give the day we read it.</li>
<li>&ldquo;Not confirmed yet&rdquo; means we could not read a current official figure. It does not mean the state has no dispensaries.</li>
<li>Hemp and CBD shops are not included.</li>
</ul>
<h2>Using this data</h2>
<p>You are welcome to quote these figures with a link to this page. License counts change often, so check the official source before relying on a number. If you spot an error, email <a href="mailto:hello@dispensary.reviews">hello@dispensary.reviews</a>.</p>
</main>
<!-- CHROME:FOOTER -->
</body>
</html>
`;

const q = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
const csv = [['State', 'Code', 'Dispensaries', 'What the number counts', 'Date', 'Source'].map(q).join(',')]
  .concat(D.rows.map(r => [r.name, r.code, r.figure || 'Not confirmed yet', r.counts, r.date, r.source].map(q).join(','))).join('\r\n') + '\r\n';

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), html);
fs.writeFileSync(path.join(OUT, 'licensed-dispensaries-by-state.csv'), csv);
console.log(`[license-counts] ${known.length} of ${D.rows.length} jurisdictions with an official figure`);
