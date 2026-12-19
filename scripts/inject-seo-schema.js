#!/usr/bin/env node
// Inject BreadcrumbList + LocalBusiness/TouristAttraction JSON-LD into every
// city Guide and Trail page. Idempotent — skips files where a block with the
// marker comment is already present.

const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, 'site');
const MARKER = '<!-- seo-schema-injected -->';

function titleCase(slug) {
  return slug.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ');
}

function cityFromTitle(html) {
  const m = html.match(/<title>([^<|]+?)\s+Dispensary (?:Guide|Cannabis Trail)/i)
    || html.match(/<title>([^<|]+?)\s+Cannabis Trail/i)
    || html.match(/<title>([^<|]+?)\s/i);
  return m ? m[1].trim() : null;
}

function processPage(filePath, kind) {
  let html = fs.readFileSync(filePath, 'utf8');
  if (html.includes(MARKER)) return { skipped: true };
  const slug = path.basename(path.dirname(filePath));
  const city = cityFromTitle(html) || titleCase(slug);
  const breadcrumbCrumbs = kind === 'guide'
    ? [
        { pos: 1, name: 'Home', url: 'https://dispensary.reviews/' },
        { pos: 2, name: 'City Guides', url: 'https://dispensary.reviews/#cities' },
        { pos: 3, name: `${city} Dispensary Guide`, url: `https://dispensary.reviews/city/${slug}/` }
      ]
    : [
        { pos: 1, name: 'Home', url: 'https://dispensary.reviews/' },
        { pos: 2, name: 'Cannabis Trail', url: 'https://dispensary.reviews/trail/' },
        { pos: 3, name: `${city} Cannabis Trail`, url: `https://dispensary.reviews/trail/${slug}/` }
      ];
  const breadcrumb = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: breadcrumbCrumbs.map(c => ({
      '@type': 'ListItem', position: c.pos, name: c.name, item: c.url
    }))
  };
  const secondary = kind === 'guide'
    ? {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: `${city} Dispensary Guide`,
        description: `Annual dispensary directory and licensed-retail guide for ${city}.`,
        about: {
          '@type': 'Thing',
          name: 'Licensed cannabis retail',
          sameAs: 'https://en.wikipedia.org/wiki/Cannabis_dispensaries_in_the_United_States'
        },
        isPartOf: { '@type': 'WebSite', name: 'Dispensary.Reviews', url: 'https://dispensary.reviews/' }
      }
    : {
        '@context': 'https://schema.org',
        '@type': 'TouristAttraction',
        name: `${city} Cannabis Trail`,
        description: `A cultural cannabis walking trail through ${city} — heritage, civic grain, and neighborhood context.`,
        containedInPlace: { '@type': 'City', name: city },
        isPartOf: { '@type': 'WebSite', name: 'Dispensary.Reviews', url: 'https://dispensary.reviews/' }
      };
  const injected = `
${MARKER}
<script type="application/ld+json">${JSON.stringify(breadcrumb)}</script>
<script type="application/ld+json">${JSON.stringify(secondary)}</script>
`;
  if (!html.includes('</head>')) return { skipped: true, reason: 'no </head>' };
  html = html.replace('</head>', `${injected}</head>`);
  fs.writeFileSync(filePath, html);
  return { skipped: false };
}

let gcount = 0, tcount = 0, skipped = 0;
for (const slug of fs.readdirSync(path.join(SITE, 'city'))) {
  const p = path.join(SITE, 'city', slug, 'index.html');
  if (!fs.existsSync(p)) continue;
  const r = processPage(p, 'guide');
  if (r.skipped) skipped++; else gcount++;
}
for (const slug of fs.readdirSync(path.join(SITE, 'trail'))) {
  const p = path.join(SITE, 'trail', slug, 'index.html');
  if (!fs.existsSync(p)) continue;
  const r = processPage(p, 'trail');
  if (r.skipped) skipped++; else tcount++;
}
console.log(`Injected schema into ${gcount} guides + ${tcount} trails (${skipped} skipped — already present)`);
