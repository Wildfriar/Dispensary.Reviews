#!/usr/bin/env node
// Catch-all rewrites don't fire on this Vercel deployment, so every checkout
// URL /checkout/<plan>/<bill>/ needs to exist as a real file on disk serving
// the SPA. The SPA's checkout() function reads ?claim=<listing-id> from the
// query string, so one static shell per (plan, bill) combo covers every
// listing without pre-rendering thousands of per-listing files.

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SPA_FILE = path.join(ROOT, 'dist', 'index.html');
const OUT_ROOT = path.join(ROOT, 'dist', 'checkout');

if (!fs.existsSync(SPA_FILE)) {
  console.error('[checkout-pages] dist/index.html not found — run scripts/build.js first');
  process.exit(1);
}
const SPA_HTML = fs.readFileSync(SPA_FILE, 'utf8');

const PLANS = ['free', 'select', 'premium'];
const BILLS = ['m', 'y'];

const PLAN_LABEL = { free: 'Claim Your Free Listing', select: 'Select Plan — Verified Listing', premium: 'Premium Plan — Full Brand Page' };
const PLAN_DESC = {
  free: 'Claim your free dispensary listing on Dispensary.Reviews — verify details, edit hours, and respond to review correction requests.',
  select: 'Upgrade to a Select listing on Dispensary.Reviews — verified badge, logo and photo gallery, payment-method badges, and a business inquiry button.',
  premium: 'Go Premium on Dispensary.Reviews — full-width hero, brand story, interactive map, FAQ sections, and top placement with no competitor ads.',
};

const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function render(plan, bill) {
  const canonical = `https://dispensary.reviews/checkout/${plan}/${bill}/`;
  const title = `${PLAN_LABEL[plan]} | Dispensary.Reviews`;
  const desc = PLAN_DESC[plan];

  let html = SPA_HTML;
  html = html.replace(/<title>[^<]*<\/title>/i, `<title>${esc(title)}</title>`);
  if (/<meta[^>]+name=["']description["'][^>]*>/i.test(html)) {
    html = html.replace(/<meta[^>]+name=["']description["'][^>]*>/i, `<meta name="description" content="${esc(desc)}">`);
  } else {
    html = html.replace(/<\/title>/i, `</title>\n<meta name="description" content="${esc(desc)}">`);
  }
  if (/<link[^>]+rel=["']canonical["'][^>]*>/i.test(html)) {
    html = html.replace(/<link[^>]+rel=["']canonical["'][^>]*>/i, `<link rel="canonical" href="${canonical}">`);
  } else {
    html = html.replace(/<\/title>/i, `</title>\n<link rel="canonical" href="${canonical}">`);
  }
  // Checkout pages are intentionally kept out of the index — they are
  // transactional flows, not content. Googlebot shouldn't rank them.
  if (!/name=["']robots["']/i.test(html)) {
    html = html.replace(/<\/head>/i, `<meta name="robots" content="noindex,follow">\n</head>`);
  }
  return html;
}

let written = 0;
for (const plan of PLANS) {
  for (const bill of BILLS) {
    const dir = path.join(OUT_ROOT, plan, bill);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), render(plan, bill));
    written++;
  }
}
console.log('[checkout-pages] wrote ' + written + ' checkout shells (' + PLANS.length + ' plans × ' + BILLS.length + ' billing cycles)');
