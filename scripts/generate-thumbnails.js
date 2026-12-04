// Generates placeholder SVG thumbnails for Denver Guide dispensaries and
// Trail cultural stops. Each 400x260, gradient background, large white
// landmark icon, title + subtitle.
const fs = require('fs');
const path = require('path');

const COLORS = {
  teal: ['#026873', '#013C45'],
  navy: ['#023E73', '#011C37'],
  gold: ['#FFBE0B', '#C68900'],
  ink:  ['#333121', '#1A1912'],
};
// icon = inline SVG path(s), rendered white, centered in a 160px glyph
const ICONS = {
  storefront: '<g transform="translate(120,80)" fill="#fff"><path d="M0 40 L160 40 L160 50 L0 50 Z"/><path d="M10 50 L10 140 L50 140 L50 90 L110 90 L110 140 L150 140 L150 50 Z" opacity=".95"/><path d="M60 100 L100 100 L100 140 L60 140 Z" opacity=".55"/><path d="M15 25 L145 25 L155 40 L5 40 Z" opacity=".9"/><circle cx="30" cy="75" r="6" opacity=".65"/><circle cx="130" cy="75" r="6" opacity=".65"/></g>',
  train: '<g transform="translate(120,80)" fill="#fff"><rect x="20" y="30" width="120" height="80" rx="12"/><rect x="30" y="42" width="30" height="24" fill="#fff" opacity=".35"/><rect x="100" y="42" width="30" height="24" fill="#fff" opacity=".35"/><rect x="25" y="110" width="110" height="10"/><circle cx="50" cy="128" r="10"/><circle cx="110" cy="128" r="10"/><path d="M80 0 L80 30 M60 15 L100 15" stroke="#fff" stroke-width="4" fill="none"/></g>',
  capitol: '<g transform="translate(120,70)" fill="#fff"><path d="M80 0 L55 30 L105 30 Z" opacity=".95"/><rect x="60" y="30" width="40" height="8"/><ellipse cx="80" cy="46" rx="24" ry="10"/><rect x="24" y="56" width="112" height="14"/><rect x="30" y="70" width="12" height="60"/><rect x="54" y="70" width="12" height="60"/><rect x="74" y="70" width="12" height="60"/><rect x="94" y="70" width="12" height="60"/><rect x="118" y="70" width="12" height="60"/><rect x="18" y="132" width="124" height="14"/></g>',
  museum: '<g transform="translate(120,70)" fill="#fff"><path d="M18 60 L80 20 L142 60 L18 60 Z"/><rect x="28" y="60" width="104" height="10"/><rect x="34" y="70" width="12" height="54"/><rect x="60" y="70" width="12" height="54"/><rect x="88" y="70" width="12" height="54"/><rect x="114" y="70" width="12" height="54"/><rect x="22" y="124" width="116" height="12"/><rect x="18" y="136" width="124" height="10"/></g>',
  art: '<g transform="translate(120,70)" fill="#fff"><circle cx="80" cy="80" r="56" opacity=".95"/><circle cx="56" cy="56" r="10" fill="#FFBE0B"/><circle cx="104" cy="54" r="10" fill="#c0392b"/><circle cx="118" cy="82" r="10" fill="#1255A0"/><circle cx="96" cy="112" r="10" fill="#2a9d55"/><circle cx="56" cy="104" r="10" fill="#9b59b6"/><path d="M80 50 L105 155 L70 155 Z" opacity=".55"/></g>',
  music: '<g transform="translate(140,70)" fill="#fff"><path d="M60 10 L60 110 c0 14 -12 22 -24 22 c-13 0 -24 -9 -24 -20 c0 -11 11 -20 24 -20 c6 0 11 2 16 5 L52 20 L96 10 L96 90 c0 14 -12 22 -24 22 c-13 0 -24 -9 -24 -20 c0 -11 11 -20 24 -20 c6 0 11 2 16 5 L88 22 Z"/></g>',
  neighborhood: '<g transform="translate(110,74)" fill="#fff"><path d="M20 70 L70 30 L120 70 L120 140 L20 140 Z"/><rect x="55" y="90" width="30" height="50" opacity=".55"/><rect x="30" y="76" width="18" height="18" opacity=".4"/><rect x="92" y="76" width="18" height="18" opacity=".4"/><path d="M140 80 L170 60 L200 80 L200 140 L140 140 Z"/><rect x="156" y="104" width="28" height="36" opacity=".55"/></g>',
  industrial: '<g transform="translate(120,74)" fill="#fff"><path d="M10 140 L10 80 L50 80 L50 60 L90 60 L90 80 L130 80 L130 60 L170 60 L170 80 L180 80 L180 140 Z"/><rect x="24" y="100" width="18" height="24" opacity=".55"/><rect x="60" y="80" width="18" height="24" opacity=".55"/><rect x="98" y="100" width="18" height="24" opacity=".55"/><rect x="140" y="100" width="22" height="24" opacity=".55"/><path d="M30 60 L30 30 L45 30 L45 60 Z" opacity=".9"/><path d="M110 60 L110 20 L125 20 L125 60 Z" opacity=".9"/></g>',
  broadway: '<g transform="translate(110,74)" fill="#fff"><rect x="20" y="70" width="200" height="60" rx="4"/><rect x="30" y="80" width="42" height="40" opacity=".55"/><rect x="80" y="80" width="42" height="40" opacity=".65"/><rect x="130" y="80" width="42" height="40" opacity=".55"/><rect x="180" y="80" width="30" height="40" opacity=".65"/><path d="M20 55 L220 55 L215 70 L25 70 Z" opacity=".9"/><circle cx="120" cy="40" r="10" opacity=".9"/><circle cx="90" cy="34" r="6" opacity=".7"/><circle cx="150" cy="34" r="6" opacity=".7"/></g>',
  leaf: '<g transform="translate(140,70)" fill="#fff"><path d="M70 10 c-40 10 -60 50 -50 100 c40 10 80 -10 100 -50 c-20 -20 -40 -40 -50 -50z M30 110 L95 45" stroke="#fff" stroke-width="3" stroke-linecap="round" fill-rule="evenodd"/></g>',
};

const THUMBS = [
  // Dispensaries
  ['tgs-wewatta',      'The Green Solution',      'Wewatta · LoDo',           'storefront','teal'],
  ['goodchem-colfax',  'Good Chemistry',          'East Colfax',              'storefront','navy'],
  ['herbs4you',        'Herbs 4 You',             'Golden Triangle',          'storefront','gold'],
  ['simply-pure',      'Simply Pure',             'Highland · W 32nd Ave',    'storefront','teal'],
  ['giving-tree',      'The Giving Tree',         'Sunnyside · W 38th Ave',   'storefront','navy'],
  ['snaxland',         'Snaxland',                'Federal Boulevard',        'storefront','gold'],
  ['goodchem-sobo',    'Good Chemistry',          'South Broadway',           'storefront','teal'],
  ['delmundo-sobo',    'Del Mundo',               'South Broadway',           'storefront','navy'],
  ['gardens',          'Gardens',                 'Lincoln Park',             'storefront','gold'],
  ['delmundo-colfax',  'Del Mundo',               'East Colfax',              'storefront','teal'],
  ['medicine-man',     'Medicine Man',            'Northeast · Nome Street',  'storefront','navy'],
  ['lightshade',       'Lightshade',              'Evans Avenue',             'storefront','gold'],
  // Cultural / areas of interest
  ['union-station',    'Union Station',           'LoDo · 1701 Wynkoop',      'train',       'navy'],
  ['civic-center',     'Civic Center & Capitol',  'Downtown core',            'capitol',     'teal'],
  ['history-colorado', 'History Colorado Center', '12th & Broadway',          'museum',      'gold'],
  ['golden-triangle',  'Golden Triangle',         'Museum district',          'art',         'navy'],
  ['five-points',      'Five Points',             'Welton Street corridor',   'music',       'teal'],
  ['highland',         'Highland / Sunnyside',    'Northwest corridors',      'neighborhood','gold'],
  ['rino',             'RiNo Arts District',      'Creative reuse',           'industrial',  'ink'],
  ['santa-fe',         'Art District on Santa Fe','Lincoln Park / Baker',     'art',         'teal'],
  ['south-broadway',   'South Broadway',          'SoBo · Baker to Platt',    'broadway',    'navy'],
];

function makeThumb(title, subtitle, iconKey, colorKey) {
  const [a,b] = COLORS[colorKey];
  const ink = colorKey==='gold' ? '#1a1300' : '#ffffff';
  const sub = colorKey==='gold' ? 'rgba(26,19,0,.75)' : 'rgba(255,255,255,.82)';
  const mark = colorKey==='gold' ? '#1a1300' : '#ffffff';
  const iconSvg = ICONS[iconKey] || '';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 260" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${title}">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs>
<rect width="400" height="260" fill="url(#g)"/>
<g opacity=".8">${iconSvg.replace(/translate\(([-\d.]+),([-\d.]+)\)/g, (m,x,y)=>`translate(${(+x)+20},${(+y)-10})`)}</g>
<rect x="0" y="190" width="400" height="70" fill="${mark==='#ffffff'?'rgba(0,0,0,.35)':'rgba(255,255,255,.4)'}"/>
<text x="24" y="221" font-family="Inter, Arial, sans-serif" font-size="22" font-weight="800" fill="${ink}" letter-spacing="-.4">${title}</text>
<text x="24" y="246" font-family="Inter, Arial, sans-serif" font-size="13" font-weight="500" fill="${sub}">${subtitle}</text>
<rect x="340" y="18" width="42" height="18" rx="4" fill="${mark==='#ffffff'?'rgba(255,255,255,.22)':'rgba(26,19,0,.15)'}"/>
<text x="361" y="31" font-family="Inter, Arial, sans-serif" font-size="9" font-weight="700" fill="${mark}" text-anchor="middle" letter-spacing="1.2">DR</text>
</svg>`;
}

function run(){
  const out = path.join(__dirname,'..','site','img','thumbs');
  fs.mkdirSync(out,{recursive:true});
  for (const [slug,title,sub,icon,color] of THUMBS) {
    fs.writeFileSync(path.join(out,`${slug}.svg`), makeThumb(title,sub,icon,color));
  }
  console.log(`Wrote ${THUMBS.length} thumbnail SVGs → site/img/thumbs/`);
}
if (require.main===module) run();
module.exports={run};
