// Strain glossary at /strains/ with per-strain reference pages at /strains/<slug>/.
// 50 strains + glossary index. Each strain page carries DefinedTerm schema and
// cross-links to the Denver Dispensary Guide (and other guides as they ship).
const fs = require('fs');
const path = require('path');

const SITE = 'https://www.dispensary.reviews';

// Curated top-50 commercial strains with the editorial-safe facts.
// Keep it factual: no THC% (varies by phenotype, grower, batch).
const STRAINS = [
  { slug: 'blue-dream',        name: 'Blue Dream',        lean: 'Sativa-dominant hybrid', parents: 'Blueberry × Haze', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'A California original that defined the modern hybrid era. Berry-sweet nose, balanced lift, forgiving for newer consumers.', uses: ['Daytime use', 'Social settings', 'Creative work'] },
  { slug: 'og-kush',           name: 'OG Kush',           lean: 'Hybrid',                 parents: 'Chemdawg × Hindu Kush (disputed)', terpenes: 'Myrcene, limonene, caryophyllene', notes: 'The genetic backbone of West Coast cannabis. Earthy, pine-citrus aroma; heavy but focused effects.', uses: ['Evening', 'Appetite'] },
  { slug: 'girl-scout-cookies',name: 'Girl Scout Cookies',lean: 'Indica-leaning hybrid',  parents: 'OG Kush × Durban Poison', terpenes: 'Caryophyllene, limonene, humulene', notes: 'Rebranded by many dispensaries as "GSC" after a trademark dispute. Sweet, earthy, sometimes minty profile.', uses: ['Evening', 'Stress'] },
  { slug: 'sour-diesel',       name: 'Sour Diesel',       lean: 'Sativa',                 parents: 'Chemdawg 91 × Super Skunk (disputed)', terpenes: 'Caryophyllene, limonene, myrcene', notes: 'The East Coast reference sativa — pungent fuel-citrus nose and an energetic, cerebral head change.', uses: ['Daytime', 'Focus'] },
  { slug: 'granddaddy-purple', name: 'Granddaddy Purple', lean: 'Indica',                 parents: 'Purple Urkle × Big Bud', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'A classic California indica — deep purple, grape-berry nose, sedating body profile.', uses: ['Nighttime', 'Sleep support'] },
  { slug: 'wedding-cake',      name: 'Wedding Cake',      lean: 'Indica-leaning hybrid',  parents: 'Triangle Kush × Animal Mints', terpenes: 'Limonene, caryophyllene, myrcene', notes: 'A modern dessert strain. Vanilla-cream sweetness; heavy, relaxing profile.', uses: ['Evening', 'Appetite'] },
  { slug: 'gelato',            name: 'Gelato',            lean: 'Hybrid',                 parents: 'Sunset Sherbet × Thin Mint GSC', terpenes: 'Caryophyllene, limonene, humulene', notes: 'A dessert-forward hybrid from the Bay Area Cookies family. Sweet, creamy, and long-lasting.', uses: ['Afternoon', 'Social'] },
  { slug: 'runtz',             name: 'Runtz',             lean: 'Hybrid',                 parents: 'Zkittlez × Gelato', terpenes: 'Caryophyllene, limonene, linalool', notes: 'Candy-fruit nose; a short, bright hybrid lift. One of the most frequently counterfeited brand-strain names.', uses: ['Afternoon'] },
  { slug: 'pineapple-express', name: 'Pineapple Express', lean: 'Sativa-leaning hybrid',  parents: 'Trainwreck × Hawaiian', terpenes: 'Caryophyllene, pinene, limonene', notes: 'Tropical-citrus nose, light and functional head change. Uses lifted by the film of the same name.', uses: ['Daytime', 'Focus'] },
  { slug: 'northern-lights',   name: 'Northern Lights',   lean: 'Indica',                 parents: 'Afghani × Thai', terpenes: 'Myrcene, caryophyllene, pinene', notes: 'A foundational indoor indica from the 1980s. Sweet, spicy, piney; deeply relaxing.', uses: ['Nighttime', 'Sleep'] },
  { slug: 'bruce-banner',      name: 'Bruce Banner',      lean: 'Sativa-leaning hybrid',  parents: 'OG Kush × Strawberry Diesel', terpenes: 'Caryophyllene, myrcene, limonene', notes: 'Named for a fast-acting head rush. Diesel-sweet nose; favored by connoisseurs for its potency.', uses: ['Afternoon'] },
  { slug: 'durban-poison',     name: 'Durban Poison',     lean: 'Sativa (landrace)',      parents: 'South African landrace', terpenes: 'Terpinolene, myrcene, ocimene', notes: 'A pure sativa landrace from South Africa. Pine-licorice-anise nose; clean, awake effect.', uses: ['Morning', 'Focus'] },
  { slug: 'hindu-kush',        name: 'Hindu Kush',        lean: 'Indica (landrace)',      parents: 'Afghan–Pakistan Kush landrace', terpenes: 'Myrcene, caryophyllene, pinene', notes: 'The reference indica landrace; parent to most modern Kush cultivars.', uses: ['Nighttime'] },
  { slug: 'acdc',              name: 'ACDC',              lean: 'High-CBD sativa',        parents: 'Cannatonic phenotype', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'High-CBD, very low THC. Favored by patients who want the plant without strong intoxication.', uses: ['Daytime', 'High-CBD'] },
  { slug: 'harlequin',         name: 'Harlequin',         lean: 'High-CBD sativa',        parents: 'Colombian Gold × Thai × Swiss × Nepali Indica', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'Earthy-musk nose; a daytime-usable high-CBD strain.', uses: ['Daytime', 'High-CBD'] },
  { slug: 'cannatonic',        name: 'Cannatonic',        lean: 'High-CBD hybrid',        parents: 'MK Ultra × G13 Haze', terpenes: 'Myrcene, pinene, linalool', notes: 'Early high-CBD breeder cross that produced many 1:1 THC:CBD phenotypes.', uses: ['High-CBD'] },
  { slug: 'jack-herer',        name: 'Jack Herer',        lean: 'Sativa-leaning hybrid',  parents: 'Haze × Northern Lights #5 × Shiva Skunk', terpenes: 'Pinene, caryophyllene, terpinolene', notes: 'Named for the cannabis activist. Pine-spice nose; clean, focused daytime high.', uses: ['Daytime', 'Focus'] },
  { slug: 'super-lemon-haze',  name: 'Super Lemon Haze',  lean: 'Sativa',                 parents: 'Lemon Skunk × Super Silver Haze', terpenes: 'Terpinolene, caryophyllene, ocimene', notes: 'Bright lemon-zest nose, uplifting and social.', uses: ['Daytime', 'Social'] },
  { slug: 'strawberry-cough',  name: 'Strawberry Cough',  lean: 'Sativa',                 parents: 'Strawberry Fields × Haze (disputed)', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'Sweet berry nose; a focused, social sativa.', uses: ['Daytime', 'Social'] },
  { slug: 'purple-haze',       name: 'Purple Haze',       lean: 'Sativa',                 parents: 'Purple Thai × Haze', terpenes: 'Myrcene, pinene, terpinolene', notes: 'Berry-grape nose; cerebral, dreamy effect.', uses: ['Afternoon'] },
  { slug: 'trainwreck',        name: 'Trainwreck',        lean: 'Sativa-leaning hybrid',  parents: 'Mexican × Thai × Afghani', terpenes: 'Terpinolene, pinene, myrcene', notes: 'Pine-lemon-spice nose. Fast-acting, often intense.', uses: ['Afternoon'] },
  { slug: 'white-widow',       name: 'White Widow',       lean: 'Hybrid',                 parents: 'Brazilian × South Indian landrace', terpenes: 'Myrcene, caryophyllene, pinene', notes: 'Dutch coffeeshop classic; resin-heavy, balanced effect.', uses: ['Afternoon'] },
  { slug: 'ak-47',             name: 'AK-47',             lean: 'Sativa-leaning hybrid',  parents: 'Colombian × Mexican × Thai × Afghani', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'A long-standing Dutch breeder cross. Earthy-floral, social lift.', uses: ['Afternoon', 'Social'] },
  { slug: 'skywalker-og',      name: 'Skywalker OG',      lean: 'Indica-leaning hybrid',  parents: 'Skywalker × OG Kush', terpenes: 'Caryophyllene, limonene, myrcene', notes: 'Earthy-citrus nose; heavy body profile favored by evening users.', uses: ['Nighttime'] },
  { slug: 'bubba-kush',        name: 'Bubba Kush',        lean: 'Indica',                 parents: 'OG Kush × Northern Lights (disputed)', terpenes: 'Caryophyllene, myrcene, limonene', notes: 'Coffee-cocoa nose; a deeply sedating indica standard.', uses: ['Nighttime'] },
  { slug: 'master-kush',       name: 'Master Kush',       lean: 'Indica',                 parents: 'Hindu Kush × Skunk', terpenes: 'Myrcene, caryophyllene, pinene', notes: 'Earthy-citrus nose; relaxing, body-heavy.', uses: ['Evening'] },
  { slug: 'lemon-skunk',       name: 'Lemon Skunk',       lean: 'Sativa-leaning hybrid',  parents: 'Skunk #1 phenotype', terpenes: 'Limonene, myrcene, caryophyllene', notes: 'Citrus-forward nose; a social, uplifting profile.', uses: ['Afternoon', 'Social'] },
  { slug: 'zkittlez',          name: 'Zkittlez',          lean: 'Indica-leaning hybrid',  parents: 'Grape Ape × Grapefruit', terpenes: 'Caryophyllene, humulene, linalool', notes: 'Candy-fruit nose; a relaxed, chatty profile.', uses: ['Afternoon', 'Social'] },
  { slug: 'mimosa',            name: 'Mimosa',            lean: 'Sativa-leaning hybrid',  parents: 'Clementine × Purple Punch', terpenes: 'Limonene, caryophyllene, myrcene', notes: 'Bright citrus nose; a morning-usable, functional hybrid.', uses: ['Daytime', 'Focus'] },
  { slug: 'do-si-dos',         name: 'Do-Si-Dos',         lean: 'Indica-leaning hybrid',  parents: 'OGKB × Face Off OG', terpenes: 'Limonene, caryophyllene, linalool', notes: 'Dessert-earthy nose; heavy evening profile.', uses: ['Nighttime'] },
  { slug: 'purple-punch',      name: 'Purple Punch',      lean: 'Indica',                 parents: 'Larry OG × Granddaddy Purple', terpenes: 'Caryophyllene, limonene, pinene', notes: 'Grape-berry nose; a go-to evening indica.', uses: ['Nighttime'] },
  { slug: 'jet-fuel',          name: 'Jet Fuel',          lean: 'Sativa-leaning hybrid',  parents: 'Aspen OG × High Country Diesel', terpenes: 'Caryophyllene, limonene, myrcene', notes: 'Diesel-sour-pine nose; an energetic sativa-leaning hybrid.', uses: ['Daytime', 'Focus'] },
  { slug: 'blueberry',         name: 'Blueberry',         lean: 'Indica',                 parents: 'Afghani × Thai × Purple Thai', terpenes: 'Myrcene, pinene, caryophyllene', notes: '1970s American classic; sweet berry nose, long-lasting relaxed body.', uses: ['Evening'] },
  { slug: 'tangie',            name: 'Tangie',            lean: 'Sativa',                 parents: 'California Orange × Skunk', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'Tangerine-citrus nose; uplifting and bright.', uses: ['Daytime', 'Creative'] },
  { slug: 'gorilla-glue-4',    name: 'GG4 (Gorilla Glue #4)', lean: 'Hybrid',             parents: 'Chem Sister × Sour Dubb × Chocolate Diesel', terpenes: 'Caryophyllene, limonene, myrcene', notes: 'Rebranded as "GG4" by many sellers after the Gorilla Glue trademark dispute. Resin-heavy, powerful.', uses: ['Afternoon'] },
  { slug: 'cherry-pie',        name: 'Cherry Pie',        lean: 'Hybrid',                 parents: 'Granddaddy Purple × Durban Poison', terpenes: 'Caryophyllene, limonene, myrcene', notes: 'Cherry-dessert nose; balanced, versatile effects.', uses: ['Afternoon'] },
  { slug: 'sunset-sherbet',    name: 'Sunset Sherbet',    lean: 'Indica-leaning hybrid',  parents: 'GSC × Pink Panties', terpenes: 'Caryophyllene, limonene, linalool', notes: 'Candy-citrus-earth nose; relaxed, slightly cerebral.', uses: ['Afternoon'] },
  { slug: 'hash-plant',        name: 'Hash Plant',        lean: 'Indica',                 parents: 'Hash Plant × Northern Lights #1', terpenes: 'Myrcene, caryophyllene, pinene', notes: 'Hash-earthy nose; a long-standing indoor indica.', uses: ['Evening'] },
  { slug: 'critical-mass',     name: 'Critical Mass',     lean: 'Indica-leaning hybrid',  parents: 'Afghani × Skunk #1', terpenes: 'Myrcene, caryophyllene, limonene', notes: 'Big yields; earthy-sweet, relaxed profile.', uses: ['Evening'] },
  { slug: 'super-silver-haze', name: 'Super Silver Haze', lean: 'Sativa',                 parents: 'Skunk × Northern Lights × Haze', terpenes: 'Terpinolene, caryophyllene, myrcene', notes: 'A multi-Cup-winning sativa from the late 1990s.', uses: ['Daytime', 'Social'] },
  { slug: 'amnesia-haze',      name: 'Amnesia Haze',      lean: 'Sativa',                 parents: 'Jamaican × Hawaiian × Afghan × South Asian', terpenes: 'Terpinolene, myrcene, caryophyllene', notes: 'Amsterdam coffeeshop staple; citrus-earth nose, strong cerebral lift.', uses: ['Daytime', 'Creative'] },
  { slug: 'green-crack',       name: 'Green Crack',       lean: 'Sativa',                 parents: 'Skunk #1 phenotype', terpenes: 'Myrcene, caryophyllene, pinene', notes: 'Sometimes relabeled "Green Cush." Mango-citrus nose, highly energetic.', uses: ['Morning', 'Focus'] },
  { slug: 'critical-kush',     name: 'Critical Kush',     lean: 'Indica',                 parents: 'Critical Mass × OG Kush', terpenes: 'Myrcene, caryophyllene, limonene', notes: 'Earthy-sweet nose; strong relaxing profile.', uses: ['Nighttime'] },
  { slug: 'ice-cream-cake',    name: 'Ice Cream Cake',    lean: 'Indica-leaning hybrid',  parents: 'Wedding Cake × Gelato #33', terpenes: 'Caryophyllene, limonene, humulene', notes: 'Vanilla-dessert nose; a heavy modern dessert strain.', uses: ['Nighttime'] },
  { slug: 'chemdawg',          name: 'Chemdawg',          lean: 'Hybrid',                 parents: 'Origin disputed (early 1990s)', terpenes: 'Caryophyllene, limonene, myrcene', notes: 'A key genetic ancestor for Sour Diesel and OG Kush. Pungent fuel nose.', uses: ['Afternoon'] },
  { slug: 'skunk-1',           name: 'Skunk #1',          lean: 'Hybrid',                 parents: 'Afghani × Acapulco Gold × Colombian Gold', terpenes: 'Myrcene, pinene, caryophyllene', notes: 'A foundational cross of modern cannabis breeding. Skunky-earth nose; balanced effect.', uses: ['Afternoon'] },
  { slug: 'lemon-haze',        name: 'Lemon Haze',        lean: 'Sativa',                 parents: 'Lemon Skunk × Amnesia Haze (one lineage)', terpenes: 'Limonene, terpinolene, caryophyllene', notes: 'Fresh lemon-zest nose; bright and functional.', uses: ['Morning', 'Social'] },
  { slug: 'blueberry-muffin',  name: 'Blueberry Muffin',  lean: 'Indica-leaning hybrid',  parents: 'Blueberry × Purple Panty Dropper', terpenes: 'Myrcene, caryophyllene, pinene', notes: 'Berry-muffin nose; a relaxed, chatty profile.', uses: ['Evening', 'Social'] },
  { slug: 'kush-mints',        name: 'Kush Mints',        lean: 'Indica-leaning hybrid',  parents: 'Bubba Kush × Animal Mints', terpenes: 'Caryophyllene, limonene, pinene', notes: 'Mint-cookie-earth nose; a heavy modern dessert strain.', uses: ['Evening'] },
  { slug: 'lemon-cherry-gelato', name: 'Lemon Cherry Gelato', lean: 'Indica-leaning hybrid', parents: 'Sunset Sherbet × Girl Scout Cookies', terpenes: 'Limonene, caryophyllene, humulene', notes: 'Cherry-lemon nose; a popular modern Cookies lineage strain.', uses: ['Afternoon'] },
  { slug: 'apple-fritter',     name: 'Apple Fritter',     lean: 'Hybrid',                 parents: 'Sour Apple × Animal Cookies', terpenes: 'Caryophyllene, limonene, pinene', notes: 'Apple-pastry nose; balanced, chill effect.', uses: ['Afternoon'] },
];

const LEAN_COLOR = {
  'Sativa': '#FFBE0B',
  'Sativa-leaning hybrid': '#FFBE0B',
  'Sativa-dominant hybrid': '#FFBE0B',
  'Sativa (landrace)': '#FFBE0B',
  'Hybrid': '#026873',
  'Indica': '#023E73',
  'Indica-leaning hybrid': '#023E73',
  'Indica (landrace)': '#023E73',
  'High-CBD sativa': '#5c8a4f',
  'High-CBD hybrid': '#5c8a4f',
};

const SHARED_CSS = `:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}*{box-sizing:border-box}body{margin:0;background:#fff;color:var(--ink);font:16px/1.65 Inter,system-ui,sans-serif}a{color:var(--teal)}.top{position:sticky;top:0;background:#fff;border-bottom:1px solid var(--line);padding:16px 24px;display:flex;align-items:center;justify-content:space-between;z-index:10}.logo{display:flex;align-items:center;gap:10px;font:700 20px Inter;color:var(--ink);text-decoration:none}.logo svg{width:32px;height:32px}.logo small{display:block;font:500 9.5px Inter;letter-spacing:.53em;color:var(--gray7)}.nav{display:flex;gap:22px;font:500 14px Inter}.nav a{color:var(--ink);text-decoration:none}.wrap{max-width:1140px;margin:0 auto;padding:0 24px}.breadcrumb{font-size:13px;color:var(--gray7);margin:28px 0 14px}.breadcrumb a{color:var(--gray7);text-decoration:none}.kick{font:600 12px Inter;color:var(--teal);letter-spacing:.14em;text-transform:uppercase;margin:0 0 6px}h1{font:800 clamp(34px,4.4vw,52px)/1.05 Inter;margin:0 0 10px;letter-spacing:-.02em}.lede{font:500 17px/1.55 Inter;color:var(--gray7);margin:0 0 32px;max-width:760px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:12px;margin:0 0 60px}.card{border:1px solid var(--line);border-radius:12px;padding:16px 18px;background:#fff;text-decoration:none;color:var(--ink);transition:transform .15s,box-shadow .15s;display:block}.card:hover{transform:translateY(-1px);box-shadow:0 8px 20px rgba(0,0,0,.08)}.card h3{margin:0 0 4px;font:700 16px Inter;color:var(--navy)}.card .pill{display:inline-block;font:700 10px Inter;letter-spacing:.1em;text-transform:uppercase;padding:3px 8px;border-radius:999px;color:#fff;margin-top:4px}.card small{display:block;color:var(--gray7);font-size:12.5px;margin-top:6px}.foot{border-top:1px solid var(--line);padding:30px 24px;text-align:center;color:var(--gray7);font-size:13px;background:#fafafa;margin-top:60px}.foot a{color:var(--gray7);text-decoration:none;margin:0 10px}.bod{max-width:760px;margin:0 auto}.rowmeta{display:grid;grid-template-columns:140px 1fr;gap:6px 20px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 20px;margin:0 0 20px;font-size:14.5px}.rowmeta b{color:var(--gray7);font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:.08em}.pill-lg{display:inline-flex;align-items:center;font:700 12px Inter;letter-spacing:.08em;text-transform:uppercase;padding:5px 12px;border-radius:999px;color:#fff}.notes{background:#eef6f7;border-left:4px solid var(--teal);border-radius:10px;padding:16px 20px;margin:0 0 20px;font-size:15px}.cta{display:inline-flex;gap:8px;background:var(--gold);color:#1a1300;padding:12px 20px;border-radius:10px;font:700 14px Inter;text-decoration:none;margin-top:14px}.disclaimer{font-size:12.5px;color:var(--gray7);margin-top:28px;border-top:1px dashed var(--line);padding-top:14px}@media(max-width:760px){.wrap{padding:0 16px}h1{font:800 30px Inter}.rowmeta{grid-template-columns:1fr}}`;

function header(current) {
  return `<header class="top"><a href="/" class="logo"><svg viewBox="0 0 64 64"><rect y="6" width="58" height="58" rx="9.5" fill="#FFBE0B" stroke="#C98F00"/><path d="M64 11.8 24.6 51.8 10.4 37.1l5.2-5 9 9.4L58.9 6.8z" fill="#fff"/></svg><span><small>DISPENSARY</small>REVIEWS</span></a>
<nav class="nav"><a href="/#explore">Explore</a><a href="/laws/">Laws</a><a href="/strains/">Strains</a><a href="/#for-dispensaries">For Dispensaries</a></nav></header>`;
}

const footer = `<footer class="foot"><p><a href="/">Dispensary.Reviews</a> &bull; <a href="/legal/terms/">Terms</a> &bull; <a href="/legal/privacy/">Privacy</a></p><p>&copy; 2027 Mystic Ventures, LLC &bull; Adult readers 21+</p></footer>`;

function strainPage(s) {
  const canonical = `${SITE}/strains/${s.slug}/`;
  const title = `${s.name} — Strain Profile | Dispensary.Reviews`;
  const desc = `${s.name}: ${s.lean}. Parent genetics ${s.parents}. Dominant terpenes: ${s.terpenes}.`;
  const definedTerm = {
    '@context': 'https://schema.org',
    '@type': 'DefinedTerm',
    '@id': canonical,
    name: s.name,
    description: `${s.lean} cannabis cultivar. Parent genetics: ${s.parents}. Dominant terpenes: ${s.terpenes}.`,
    inDefinedTermSet: { '@type': 'DefinedTermSet', name: 'Dispensary.Reviews Strain Glossary', url: SITE + '/strains/' },
    alternateName: s.name === 'Girl Scout Cookies' ? 'GSC' : s.name === 'GG4 (Gorilla Glue #4)' ? 'Gorilla Glue #4' : undefined,
    url: canonical,
  };
  const article = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline: `${s.name} strain profile`,
    description: desc,
    mainEntityOfPage: canonical,
    author: { '@type': 'Organization', name: 'Dispensary.Reviews' },
    publisher: { '@type': 'Organization', name: 'Dispensary.Reviews' },
    datePublished: '2026-12-04',
    dateModified: '2026-12-04',
    about: { '@id': canonical },
  };
  const breadcrumb = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Strain Glossary', item: SITE + '/strains/' },
      { '@type': 'ListItem', position: 3, name: s.name, item: canonical },
    ],
  };
  const color = LEAN_COLOR[s.lean] || '#026873';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title><meta name="description" content="${desc}">
<meta name="theme-color" content="#026873"><link rel="canonical" href="${canonical}">
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Crect width='32' height='32' rx='6' fill='%23FFBE0B'/%3E%3Cpath d='M26 10 14 22 8 16l2-2 4 4L24 8z' fill='%23fff'/%3E%3C/svg%3E">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify(definedTerm)}</script>
<script type="application/ld+json">${JSON.stringify(article)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumb)}</script>
<style>${SHARED_CSS}</style></head><body>
${header()}
<main class="wrap bod">
<p class="breadcrumb"><a href="/">Home</a> &rsaquo; <a href="/strains/">Strain Glossary</a> &rsaquo; ${s.name}</p>
<p class="kick">Strain Profile</p>
<h1>${s.name}</h1>
<p><span class="pill-lg" style="background:${color}">${s.lean}</span></p>
<div class="rowmeta" style="margin-top:20px">
 <b>Parent genetics</b><span>${s.parents}</span>
 <b>Dominant terpenes</b><span>${s.terpenes}</span>
 <b>Typical uses</b><span>${s.uses.join(' · ')}</span>
</div>
<div class="notes">${s.notes}</div>
<h2 style="font:700 20px Inter;margin:30px 0 8px">Finding ${s.name} at licensed dispensaries</h2>
<p>Availability of a named cultivar changes week to week — most stores stock a handful of their current favorites, then rotate. A dispensary's live menu is the only reliable way to check same-day stock.</p>
<p>Explore the <a href="/guides/">Annual City Guides</a> for reporting on which stores in a given market consistently carry classic genetics like this one, or browse <a href="/">every licensed dispensary in the national directory</a> by state.</p>
<a class="cta" href="/strains/">Back to the Strain Glossary &rsaquo;</a>
<div class="disclaimer"><b>Editorial note.</b> Parent-genetic lineage for many commercial cultivars is disputed or unverifiable; where a canonical lineage is not established, that's noted. Terpene profiles vary by phenotype and growing conditions. No medical claims are made.</div>
</main>
${footer}
</body></html>`;
}

function indexPage() {
  const canonical = `${SITE}/strains/`;
  const itemLd = {
    '@context': 'https://schema.org', '@type': 'DefinedTermSet',
    name: 'Dispensary.Reviews Strain Glossary',
    url: canonical,
    description: `${STRAINS.length} commercial cannabis cultivars — parent genetics, dominant terpenes and typical uses.`,
    hasDefinedTerm: STRAINS.map(s => ({ '@type': 'DefinedTerm', name: s.name, url: `${SITE}/strains/${s.slug}/` })),
  };
  const breadcrumb = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Strain Glossary', item: canonical },
    ],
  };
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Cannabis Strain Glossary — ${STRAINS.length} Classic &amp; Modern Cultivars | Dispensary.Reviews</title>
<meta name="description" content="A plain-English reference to ${STRAINS.length} widely sold cannabis cultivars — sativa / indica / hybrid lean, parent genetics, dominant terpenes, typical uses.">
<meta name="theme-color" content="#026873"><link rel="canonical" href="${canonical}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script type="application/ld+json">${JSON.stringify(itemLd)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumb)}</script>
<style>${SHARED_CSS}</style></head><body>
${header()}
<main class="wrap">
<p class="breadcrumb"><a href="/">Home</a> &rsaquo; Strain Glossary</p>
<p class="kick">Reference</p>
<h1>Cannabis Strain Glossary</h1>
<p class="lede">A plain-English reference to ${STRAINS.length} widely sold cannabis cultivars — sativa / indica / hybrid lean, parent genetics, dominant terpenes, typical uses. No THC percentages (varies by grower, batch and phenotype), no medical claims.</p>
<div class="grid">
${STRAINS.map(s => { const color = LEAN_COLOR[s.lean] || '#026873'; return `<a class="card" href="/strains/${s.slug}/"><h3>${s.name}</h3><span class="pill" style="background:${color}">${s.lean}</span><small>${s.parents}</small></a>`; }).join('')}
</div>
</main>
${footer}
</body></html>`;
}

function render(outDir) {
  const strainsDir = path.join(outDir, 'strains');
  fs.mkdirSync(strainsDir, { recursive: true });
  fs.writeFileSync(path.join(strainsDir, 'index.html'), indexPage());
  let count = 1;
  for (const s of STRAINS) {
    const dir = path.join(strainsDir, s.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), strainPage(s));
    count++;
  }
  return { count, strains: STRAINS.length };
}

module.exports = { render, STRAINS };
