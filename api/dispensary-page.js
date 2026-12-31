// Server-side rendered dispensary detail page.
// Vercel rewrites /dispensary/<slug>/ -> /api/dispensary-page?slug=<slug>.
// Returns a self-contained HTML page with meta tags + JSON-LD so crawlers see
// full content. The layout mirrors the Premium / Select / Free templates used
// by the SPA, so direct URL hits (refresh, share links, Google) render the
// same rich experience.
const { db } = require('./_db.js');
const { hasHempEvidence, isIndexableShop } = require('./_hemp.js');
const { getCachedReviewsForListing } = require('./_google-reviews.js');

// Native (first-party) reviews — approved only, newest first.
async function getApprovedNativeReviews(database, slug) {
  const rows = await database.collection('dispensary_reviews')
    .find({ slug, status: 'approved' }, {
      projection: { rating: 1, title: 1, body: 1, authorName: 1, decidedAt: 1, createdAt: 1 },
      sort: { decidedAt: -1 },
      limit: 25,
    })
    .toArray();
  if (!rows.length) return null;
  const sum = rows.reduce((s, r) => s + (r.rating || 0), 0);
  const avg = Math.round((sum / rows.length) * 10) / 10;
  return { reviews: rows, count: rows.length, avg };
}

const SITE = 'https://dispensary.reviews';

// Slug aliases: old slug -> new slug. `require` so Vercel's file tracer bundles
// the JSON with the function. When the handler can't find a listing by the
// requested slug but the slug is in this map, it 301s to the canonical URL —
// keeping every pre-2026-12-migration URL alive.
let SLUG_ALIASES = {};
try { SLUG_ALIASES = require('./_slug-aliases.json'); }
catch (e) { /* non-fatal: handler still serves canonical slugs */ }

const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California',
  CO: 'Colorado', CT: 'Connecticut', DE: 'Delaware', DC: 'Washington DC',
  FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana',
  ME: 'Maine', MD: 'Maryland', MA: 'Massachusetts', MI: 'Michigan',
  MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey',
  NM: 'New Mexico', NY: 'New York', NC: 'North Carolina', ND: 'North Dakota',
  OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota',
  TN: 'Tennessee', TX: 'Texas', UT: 'Utah', VT: 'Vermont', VA: 'Virginia',
  WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

const DN_FULL = { mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday', sat: 'Saturday', sun: 'Sunday' };

function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function safeUrl(u) {
  if (!u) return '';
  try { const x = new URL(u); return x.protocol === 'https:' ? u : ''; } catch { return ''; }
}

function fmtPhone(v) {
  const d = String(v || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : String(v || '');
}

function telHref(v) {
  const d = String(v || '').replace(/[^+\d]/g, '');
  return 'tel:' + d;
}

function hostOf(u) {
  try { return new URL(u.startsWith('http') ? u : 'https://' + u).host.replace(/^www\./, ''); }
  catch { return u; }
}

function initialsOf(name) {
  return (name || '').replace(/[^A-Za-z0-9 ]/g, ' ').split(/\s+/)
    .filter(w => w && !/^(the|of|and|dispensary|cannabis|co)$/i.test(w))
    .slice(0, 2).map(w => w[0].toUpperCase()).join('') || (name || '?')[0];
}

// Turn any YouTube URL (watch, youtu.be, shorts, embed, channel, @handle,
// /user/, /c/) into an embeddable src. Returns '' for anything it can't
// confidently embed.
function youtubeEmbedSrc(raw) {
  if (!raw) return '';
  let u;
  try { u = new URL(raw); } catch { return ''; }
  const host = u.hostname.replace(/^www\./, '');
  if (host !== 'youtube.com' && host !== 'youtu.be' && host !== 'm.youtube.com' && host !== 'youtube-nocookie.com') return '';
  // Video id forms
  let videoId = '';
  if (host === 'youtu.be') videoId = u.pathname.slice(1).split('/')[0];
  else if (u.searchParams.get('v')) videoId = u.searchParams.get('v');
  else {
    const m = u.pathname.match(/^\/(?:embed|shorts|v)\/([A-Za-z0-9_-]{6,})/);
    if (m) videoId = m[1];
  }
  if (videoId && /^[A-Za-z0-9_-]{6,}$/.test(videoId)) {
    return `https://www.youtube-nocookie.com/embed/${videoId}`;
  }
  // Channel / handle / user fallback: embed the channel's uploads playlist
  // via videoseries. For /channel/UCxxxx, the uploads playlist is UUxxxx.
  const chm = u.pathname.match(/^\/channel\/(UC[A-Za-z0-9_-]{10,})/);
  if (chm) return `https://www.youtube-nocookie.com/embed/videoseries?list=UU${chm[1].slice(2)}`;
  // Handles and /user/ can't be embedded without the Data API resolving to a
  // channel id; give up here so the page doesn't render a broken iframe.
  return '';
}

// Allow only iframes from a trusted video host. Returns clean HTML or ''.
function sanitizeVideoEmbed(raw) {
  if (!raw) return '';
  const s = String(raw);
  const m = s.match(/<iframe\b[^>]*?\bsrc=["']([^"']+)["'][^>]*>\s*<\/iframe>/i);
  if (!m) return '';
  let src;
  try { src = new URL(m[1]); } catch { return ''; }
  if (src.protocol !== 'https:') return '';
  const host = src.hostname.replace(/^www\./, '');
  const ok = new Set([
    'player.vimeo.com', 'youtube.com', 'youtube-nocookie.com',
    'fast.wistia.net', 'fast.wistia.com', 'embed.wistia.com',
  ]);
  if (!ok.has(host)) return '';
  return `<iframe src="${esc(src.toString())}" width="100%" height="420" frameborder="0" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen loading="lazy" title="Embedded video"></iframe>`;
}

// Normalize a Google Maps / Business Profile share URL for the "See reviews"
// CTA. Only https Google-owned hosts; otherwise returns ''.
function safeGoogleMapsUrl(raw) {
  if (!raw) return '';
  let u; try { u = new URL(raw); } catch { return ''; }
  if (u.protocol !== 'https:') return '';
  const host = u.hostname.replace(/^www\./, '');
  const ok = new Set(['maps.app.goo.gl', 'goo.gl', 'google.com', 'maps.google.com', 'google.co.uk']);
  if (!ok.has(host)) return '';
  return u.toString();
}

function fmtTime(t) {
  const m = String(t).match(/^(\d{1,2}):?(\d{0,2})/);
  if (!m) return t;
  let h = +m[1]; const mm = m[2] ? +m[2] : 0;
  if (h === 24) h = 0;
  const ap = h >= 12 ? 'PM' : 'AM', hh = h % 12 || 12;
  return hh + (mm ? ':' + String(mm).padStart(2, '0') : '') + ' ' + ap;
}

// Build grouped hours rows from a weekly map (hw) like {mon:'09:00-20:00', ...}.
// Falls back to the single-string hours field when hw is absent.
function hoursRows(hw) {
  if (!hw) return null;
  const order = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
  const rows = [];
  for (const d of order) {
    const v = hw[d];
    const last = rows[rows.length - 1];
    if (last && last.v === v) last.to = d;
    else rows.push({ from: d, to: d, v });
  }
  return rows.map(r => {
    const label = DN_FULL[r.from] + (r.to !== r.from ? ' \u2013 ' + DN_FULL[r.to] : '');
    let val;
    if (!r.v || r.v === 'closed') val = 'Closed';
    else if (r.v === '00:00-24:00') val = 'Open 24 hours';
    else {
      const parts = String(r.v).split('-');
      val = parts.length === 2 ? fmtTime(parts[0]) + ' \u2013 ' + fmtTime(parts[1]) : r.v;
    }
    return { label, val };
  });
}

function notFound(res, slug, status) {
  res.statusCode = status || 404;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.end(`<!doctype html><html><head><meta charset="utf-8"><title>Dispensary not found | Dispensary.Reviews</title><meta name="robots" content="noindex"></head><body style="font:16px/1.6 system-ui;max-width:640px;margin:48px auto;padding:0 20px;color:#333"><h1>Dispensary not found</h1><p>We couldn't find a dispensary matching <code>${esc(slug)}</code>. It may have been removed or renamed.</p><p><a href="${SITE}/" style="color:#026873">\u2190 Back to directory</a></p></body></html>`);
}

// Is this listing "thick" enough to deserve indexing by search engines?
// Thin listings (basic address + maybe a phone) risk triggering Google's
// thin-content / doorway-page penalties if indexed at 50k+ scale. Allow a
// listing to be indexed only when it has at least a basic bundle of
// substance: tier is Select/Premium OR (phone AND (description OR hours OR
// website)). Thin ones get <meta robots="noindex,follow"> so the links are
// still crawlable but the page itself is kept out of the index.
function isThick(l) {
  const tier = String(l.featureTier || '').toLowerCase();
  if (tier === 'premium' || tier === 'verified-pro' || tier === 'verified_pro' || tier === 'pro' || tier === 'select') return true;
  // Hemp/CBD pages receive ~500 words of state-varying educational content via
  // hempBodyHtml() + an SSR'd "Related dispensaries" section — genuine unique
  // content, enough to clear thin-content indexing. We require that they at
  // least name a real city + state (so Google isn't shown a stub).
  // Imported smoke and vape shops stay out until they are enriched (api/_hemp.js).
  if (l.retailType === 'hemp_cbd' && l.city && l.state) return !l.shopImport || isIndexableShop(l);
  const hasPhone = !!(l.phone || l.ph);
  const hasDesc = !!(l.description && l.description.length >= 60);
  const hasHours = !!(l.hours && Object.keys(l.hours).length >= 3);
  const hasWeb = !!l.website;
  return hasPhone && (hasDesc || hasHours || hasWeb);
}

// Opening hours for the listing markup. Accepts the weekly map under either
// key style ({mon:'09:00-20:00'} or {monday:'09:00-20:00'}); days marked closed
// or with an unreadable value are left out.
function openingHoursSpec(l) {
  const src = l.hw || (l.hours && typeof l.hours === 'object' ? l.hours : null);
  if (!src) return undefined;
  const days = [['mon', 'monday', 'Monday'], ['tue', 'tuesday', 'Tuesday'], ['wed', 'wednesday', 'Wednesday'], ['thu', 'thursday', 'Thursday'], ['fri', 'friday', 'Friday'], ['sat', 'saturday', 'Saturday'], ['sun', 'sunday', 'Sunday']];
  const out = [];
  for (const [a, b, name] of days) {
    const v = src[a] != null ? src[a] : src[b];
    const m = /^(\d{2}:\d{2})-(\d{2}:\d{2})$/.exec(String(v || ''));
    if (!m) continue;
    out.push({ '@type': 'OpeningHoursSpecification', dayOfWeek: 'https://schema.org/' + name, opens: m[1], closes: m[2] === '24:00' ? '23:59' : m[2] });
  }
  return out.length ? out : undefined;
}

// ------- Shared head + chrome -------
function headHtml(l, stateName, stateCode, descBase, canonical, ogImg, googleReviews) {
  // Longest variant that fits in 60 characters, so Google does not cut the title.
  const title = [
    `${l.name} \u2014 ${l.city}, ${stateName} ${l.retailType === 'hemp_cbd' ? (hempLabel(l) === 'Smoke & vape shop' ? 'Smoke Shop' : 'CBD Shop') : 'Dispensary'} | Dispensary.Reviews`,
    `${l.name} \u2014 ${l.city}, ${stateCode} ${l.retailType === 'hemp_cbd' ? (hempLabel(l) === 'Smoke & vape shop' ? 'Smoke Shop' : 'CBD Shop') : 'Dispensary'} | Dispensary.Reviews`,
    `${l.name} \u2014 ${l.city}, ${stateCode} | Dispensary.Reviews`,
    `${l.name} \u2014 ${l.city}, ${stateCode} ${l.retailType === 'hemp_cbd' ? (hempLabel(l) === 'Smoke & vape shop' ? 'Smoke Shop' : 'CBD Shop') : 'Dispensary'}`,
    `${l.name} \u2014 ${l.city}, ${stateCode}`,
  ].find((t, i, a) => t.length <= 60 || i === a.length - 1);
  const desc = descBase.length > 160 ? descBase.slice(0, 157) + '\u2026' : descBase;
  const robots = isThick(l) ? 'index, follow' : 'noindex, follow';
  const addr = [l.address1, l.address2].filter(Boolean).join(', ');
  // Prefer Google's live aggregate rating when we have it (paid tiers only);
  // fall back to the Leafly-import rating/reviewCount otherwise. Having
  // aggregateRating + a review[] on the store entity is what lights up stars in
  // Google SERP for these pages.
  // Ratings imported from Google or Leafly stay visible on the page but are kept
  // out of the markup: Google's review-snippet rules do not allow rating markup
  // aggregated from other sites. Set to true to restore the previous behaviour.
  const EMIT_THIRD_PARTY_RATING_SCHEMA = false;
  if (!EMIT_THIRD_PARTY_RATING_SCHEMA) googleReviews = null;
  let aggregateRating;
  let reviewArr;
  if (googleReviews && googleReviews.rating && googleReviews.userRatingCount) {
    aggregateRating = { '@type': 'AggregateRating', ratingValue: googleReviews.rating, reviewCount: googleReviews.userRatingCount };
  } else if (EMIT_THIRD_PARTY_RATING_SCHEMA && l.rating && l.reviewCount) {
    aggregateRating = { '@type': 'AggregateRating', ratingValue: l.rating, reviewCount: l.reviewCount };
  }
  if (googleReviews && Array.isArray(googleReviews.reviews) && googleReviews.reviews.length) {
    reviewArr = googleReviews.reviews.map((r) => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: r.authorName || 'Google user' },
      reviewRating: r.rating != null ? { '@type': 'Rating', ratingValue: r.rating, bestRating: 5 } : undefined,
      datePublished: r.publishTime || undefined,
      reviewBody: r.text || undefined,
      publisher: { '@type': 'Organization', name: 'Google' },
    }));
  }
  // Multi-type: LocalBusiness is in Google's rich-results allow list for
  // Review snippets + aggregate ratings, so declaring both lets SERP stars
  // render. Store is the nearest real schema.org type (CannabisStore is not one, and Google rejected it).
  const jsonLd = {
    '@context': 'https://schema.org', '@type': ['LocalBusiness', 'Store'], '@id': canonical + '#place',
    name: l.name, url: l.website || canonical, telephone: l.phone || undefined,
    image: l.featuredImage || undefined, description: descBase,
    address: { '@type': 'PostalAddress', streetAddress: addr, addressLocality: l.city, addressRegion: stateCode, postalCode: l.zip || undefined, addressCountry: 'US' },
    geo: l.lat && l.lon ? { '@type': 'GeoCoordinates', latitude: l.lat, longitude: l.lon } : undefined,
    aggregateRating,
    review: reviewArr,
    openingHoursSpecification: openingHoursSpec(l),
    areaServed: { '@type': 'State', name: stateName },
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: stateName, item: `${SITE}/dispensaries/${stateCode.toLowerCase()}/` },
      { '@type': 'ListItem', position: 3, name: l.name, item: canonical },
    ],
  };
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="${robots}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="business.business">
<meta property="og:title" content="${esc(l.name)} \u2014 ${esc(l.city)}, ${esc(stateName)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${esc(ogImg)}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/css/chrome.css">
<script type="application/ld+json">${JSON.stringify(jsonLd)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>`;
}

const _CHROME = require('../scripts/chrome-partials.js');
const HEADER_HTML = _CHROME.HEADER_HTML;
function footerHtml() { return _CHROME.FOOTER_HTML; }

// ------- Chrome-local CSS for the SSR dispensary wrapper (BASE_CSS carries
// crumb + wrap; the full homepage chrome styles come from /css/chrome.css,
// which is linked from the <head> below.) -------
const BASE_CSS = `
.dr-crumb{font-size:14px;color:#71716b;padding:24px 0;max-width:1240px;margin:0 auto;padding-left:26px;padding-right:26px}
.dr-crumb a{color:#71716b}
.dr-wrap{max-width:1240px;margin:0 auto;padding:0 26px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0)}
@media(max-width:760px){.dr-wrap{padding:0 15px}.dr-crumb{font-size:12px;padding:16px 15px}}
`;

// ----------------------------------------------------------------------
// FREE listing template
// ----------------------------------------------------------------------
// isRecreational/isMedical are unset on most records; the imported mainTag
// ("REC", "MED", "MED & REC") carries the type. With neither, stay neutral:
// never tell a shopper which ID or card a store requires on a guess.
// Imported shops with no sign of selling hemp or CBD are labelled for what
// their source lists them as (see api/_hemp.js).
const hempLabel = (l) => l.shopImport && !hasHempEvidence(l) ? 'Smoke & vape shop' : 'Hemp & CBD shop';
function typeFlags(l) {
  let rec = !!l.isRecreational, med = !!l.isMedical;
  if (!rec && !med && l.retailType !== 'hemp_cbd') {
    const t = String(l.mainTag || '').toUpperCase();
    rec = /\bREC\b/.test(t); med = /\bMED\b/.test(t);
  }
  if (rec && !med && STATE_LEGAL[String(l.state || '').toUpperCase()] !== 'rec') rec = false;
  return { rec, med };
}
function renderFree(l, stateName, stateCode, fullAddr) {
  const { rec, med } = typeFlags(l);
  const type = rec && med ? 'Adult-use & medical dispensary' : rec ? 'Adult-use recreational dispensary' : med ? 'Medical dispensary' : l.retailType === 'hemp_cbd' ? hempLabel(l) : 'Cannabis dispensary';
  const stars = l.rating ? '\u2605'.repeat(Math.round(l.rating)) + '\u2606'.repeat(5 - Math.round(l.rating)) : '';
  const css = BASE_CSS + `
.grid{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:24px;align-items:start;margin-bottom:58px}
.card{border:1px solid #ecece7;border-radius:20px;box-shadow:0 5px 20px #00000008;background:#fff;padding:28px}
.listing{padding:30px 32px}.type{font-size:13px;color:#64645e;margin-bottom:12px}
.identity{display:flex;align-items:center;gap:17px}
.pinbox{width:65px;height:65px;border-radius:14px;background:#f4f4f0;display:grid;place-items:center;flex-shrink:0;color:#77776c}.pinbox svg{width:31px;height:31px}
.name h1{font-size:clamp(27px,3.4vw,39px);line-height:1.1;letter-spacing:-1px;margin:0 0 5px}
.location{color:#64645e;font-size:15px}
.rating{display:flex;gap:8px;align-items:center;margin-top:19px;font-size:15px;flex-wrap:wrap}
.stars{color:#b98000;letter-spacing:2px;font-size:18px}.reviews{color:#64645e;font-size:14px}
.rule{border:0;border-top:1px solid #e5e5df;margin:23px 0}
.fact{display:flex;align-items:flex-start;gap:12px;margin:15px 0}.fact svg{width:19px;height:19px;flex-shrink:0;color:#74746b;margin-top:3px}.fact small{color:#64645e;display:block;font-size:12px}.fact p{margin:0}
.note{color:#64645e;font-size:12px;margin:22px 0 0}
.claimrow{margin-top:22px;padding:18px 20px;border:1px dashed #d8b35a;border-radius:14px;background:#fff8e4;display:flex;flex-wrap:wrap;align-items:center;gap:14px;justify-content:space-between}
.claimrow .ctx{flex:1;min-width:200px}
.claimrow b{display:block;font-size:15px;color:#303022;margin-bottom:2px}
.claimrow small{color:#64645e;font-size:13px}
.claimrow .btn{width:auto;flex-shrink:0}
.nearby{margin:0 0 40px;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:24px;align-items:start}
.nearby .nhead{display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}
.nearby h2{font-size:22px;letter-spacing:-.3px;margin:0}
.nearby .seeall{border:1px solid #999;color:#111;background:#fff;border-radius:8px;padding:8px 14px;font:600 13px var(--inter,inherit);text-decoration:none}
.ngrid{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.ncard{display:block;border:1px solid #ecece7;border-radius:14px;overflow:hidden;text-decoration:none;color:inherit;background:#fff}
.ncard .nimg{width:100%;aspect-ratio:1.55;background:#f1efe8;overflow:hidden}
.ncard .nimg img{width:100%;height:100%;object-fit:cover;display:block}
.ncard .nbody{padding:11px 13px 13px}
.ncard .nname{font:600 15px var(--inter,inherit);color:#1a1a16;margin:0 0 4px;line-height:1.25}
.ncard .nmeta{font-size:12px;color:#64645e;display:flex;align-items:center;gap:5px}
.ncard .ntag{font-size:12px;color:#64645e;margin-top:4px}
#nearby-map{width:100%;height:420px;border:1px solid #e5e5df;border-radius:14px;background:#f2f2ed}
@media(max-width:860px){.nearby{grid-template-columns:1fr}#nearby-map{height:300px}}
.owner{background:#fff}.owner h2{font-size:24px;line-height:1.18;margin:10px 0;letter-spacing:-.5px}
.eyebrow{font-size:11px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#77621e}
.owner p{font-size:14px;color:#64645e;margin:0 0 17px}
.owner ul{list-style:none;padding:0;margin:0 0 20px;font-size:14px}.owner li{margin:10px 0;display:flex;gap:8px;align-items:center}.owner li:before{content:'\u2713';font-weight:bold;color:#8b6900}
.btn{display:flex;justify-content:center;align-items:center;padding:13px 16px;font-weight:700;font-size:15px;border:1px solid #b9b9b0;border-radius:11px;color:#303022;background:#fff;text-align:center;gap:8px;width:100%;text-decoration:none}
.btn.primary{background:#ffbd12;border-color:#ffbd12}.owner .secondary{margin-top:9px;border-color:transparent;font-size:13px;font-weight:500;text-decoration:underline}
@media(max-width:760px){.grid{grid-template-columns:1fr;gap:16px;margin-bottom:30px}.card,.listing{padding:21px;border-radius:17px}.pinbox{width:49px;height:49px}.pinbox svg{width:25px;height:25px}.identity{gap:12px}.owner h2{font-size:22px}}
`;
  return `<style>${css}</style>
${HEADER_HTML}
<main class="dr-wrap">
<div class="dr-crumb"><a href="${SITE}/">Home</a> / <a href="${SITE}/dispensaries/${stateCode.toLowerCase()}/">${esc(stateName)}</a> / ${esc(l.city)} / ${esc(l.name)}</div>
<div class="grid"><article class="card listing" aria-label="Basic directory listing">
<div class="type">Basic directory listing</div>
<div class="identity"><div class="pinbox" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg></div><div class="name"><h1>${esc(l.name)}</h1><div class="location">${esc(l.city)}, ${esc(stateName)}</div></div></div>
${l.rating ? `<div class="rating"><span class="stars" aria-label="${l.rating} stars">${stars}</span><b>${Number(l.rating).toFixed(1)}</b><span class="reviews">(${l.reviewCount || 0} review${l.reviewCount === 1 ? '' : 's'})</span></div>` : ''}
<hr class="rule">
<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg><div><small>Address</small><p>${esc(l.address1 || '')}${l.address1 ? '<br>' : ''}${esc(l.city)}, ${esc(stateCode)} ${esc(l.zip || '')}</p></div></div>
<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"><path d="M3 9h18v12H3zM2 9l3-6h14l3 6M9 21v-7h6v7"/></svg><div><small>Business type</small><p>${esc(type)}</p></div></div>
<p class="note">Basic directory information. Details may change; owners can claim this listing to verify and update it.</p>
<div class="claimrow"><div class="ctx"><b>Is this your dispensary?</b><small>Claim this listing to verify details, add photos, and respond to reviews.</small></div><a class="btn primary" href="${SITE}/for-dispensaries/?claim=${encodeURIComponent(l.slug)}">Claim this listing</a></div>
</article>
<aside class="card owner"><div class="eyebrow">For business owners</div><h2>Make your listing stand out.</h2><p>Give visitors a more complete picture of your business with an enhanced profile.</p><ul><li>Business logo and photo gallery</li><li>Expanded business information</li><li>Enhanced visibility and branding</li></ul><a class="btn primary" href="${SITE}/for-dispensaries/?claim=${encodeURIComponent(l.slug)}">Claim Your Listing</a><a class="btn secondary" href="${SITE}/for-dispensaries/">Request a listing correction</a></aside>
</div>
<section class="nearby" id="nearby-section" hidden><div><div class="nhead"><h2>Other nearby dispensaries</h2><a class="seeall" href="${SITE}/explore/${stateCode.toLowerCase()}/">See All</a></div><div class="ngrid" id="nearby-grid"></div></div><div id="nearby-map"></div></section>
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<script src="/vendor/leaflet/leaflet.js" defer></script>
<script>
(function(){
  var LAT=${Number(l.lat) || 'null'}, LON=${Number(l.lon) || 'null'}, STATE=${JSON.stringify(stateCode)}, SELF=${JSON.stringify(l.slug)};
  var sec=document.getElementById('nearby-section');
  fetch('/api/listings?state='+encodeURIComponent(STATE)+'&limit=100').then(function(r){return r.json();}).then(function(j){
    // Keep every in-state listing except self; sort by distance when we have
    // coords for self, otherwise show them in whatever order the API returned.
    var all=(j.listings||[]).filter(function(x){return x.slug!==SELF;});
    if(LAT&&LON){
      all.forEach(function(x){ if(x.lat&&x.lon){var dx=x.lat-LAT, dy=x.lon-LON; x._d=dx*dx+dy*dy;} else {x._d=Infinity;} });
      all.sort(function(a,b){return a._d-b._d;});
    }
    var items=all.slice(0,6);
    if(!items.length){ sec.hidden=true; return; }
    sec.hidden=false;
    var grid=document.getElementById('nearby-grid'); var esc=function(s){return String(s==null?'':s).replace(/[&<>"]/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c];});};
    grid.innerHTML=items.map(function(d){
      var img=d.featuredImage?'<div class="nimg"><img src="'+esc(d.featuredImage)+'" alt="" loading="lazy"></div>':'<div class="nimg"></div>';
      var tag=d.mainTag||(d.isMedical&&d.isRecreational?'Adult-use & medical':d.isRecreational?'Adult-use':d.isMedical?'Medical':'Dispensary');
      return '<a class="ncard" href="/dispensary/'+encodeURIComponent(d.slug)+'/">'+img+'<div class="nbody"><div class="nname">'+esc(d.name)+'</div><div class="nmeta">'+esc([d.city,d.state].filter(Boolean).join(', '))+'</div><div class="ntag">'+esc(tag)+'</div></div></a>';
    }).join('');
    var tryMap=function(){
      if(typeof L==='undefined'){ return setTimeout(tryMap,80); }
      // Default marker icons ship with Leaflet but reference images via a
      // relative path; point them at our own copy so pins render instead of broken
      // "Marker" alt-text boxes.
      try{L.Icon.Default.prototype.options.imagePath='/vendor/leaflet/images/';}catch(e){}
      var map=L.map('nearby-map',{scrollWheelZoom:false}).setView([LAT,LON],12);
      // OpenStreetMap tiles — no API key required. (CARTO's free basemap
      // started returning an "API KEY REQUIRED" watermark.)
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'\u00a9 OpenStreetMap contributors',maxZoom:19}).addTo(map);
      L.marker([LAT,LON]).addTo(map);
      var bounds=[[LAT,LON]];
      items.forEach(function(d){ if(d.lat&&d.lon){ L.marker([d.lat,d.lon],{opacity:.75}).addTo(map).bindPopup('<a href="/dispensary/'+encodeURIComponent(d.slug)+'/">'+esc(d.name)+'</a>'); bounds.push([d.lat,d.lon]); } });
      if(bounds.length>1) map.fitBounds(bounds,{padding:[30,30]});
    };
    // Map needs a self-pin to anchor on; skip it when the listing has no
    // coords and just show the card grid. The #nearby-map div stays empty
    // (CSS collapses it when there's nothing in it).
    if(LAT&&LON) tryMap();
    else { var m=document.getElementById('nearby-map'); if(m) m.style.display='none'; }
  }).catch(function(){ sec.hidden=true; });
})();
</script>
</main>
${footerHtml(stateName, stateCode)}`;
}

// ----------------------------------------------------------------------
// SELECT listing template
// ----------------------------------------------------------------------
function renderSelect(l, stateName, stateCode, fullAddr) {
  const { rec, med } = typeFlags(l);
  const typeLine = rec && med ? 'Adult-use &amp; medical dispensary \u00b7 21+' : rec ? 'Adult-use recreational dispensary \u00b7 21+' : med ? 'Medical dispensary \u00b7 medical card required' : l.retailType === 'hemp_cbd' ? esc(hempLabel(l)) : 'Cannabis dispensary';
  const stars = l.rating ? '\u2605'.repeat(Math.round(l.rating)) + '\u2606'.repeat(5 - Math.round(l.rating)) : '';
  const initials = initialsOf(l.name);
  const logo = safeUrl(l.logo);
  const heroImg = safeUrl(l.featuredImage);
  const photos = (Array.isArray(l.pics) ? l.pics : []).filter(p => p && safeUrl(p.u)).slice(0, 3);
  const pay = Array.isArray(l.paymentMethods) ? l.paymentMethods : [];
  const prod = Array.isArray(l.productCategories) ? l.productCategories : [];
  const am = Array.isArray(l.amenities) ? l.amenities : [];
  const rows = hoursRows(l.hw);
  const web = l.website ? (l.website.startsWith('http') ? l.website : 'https://' + l.website) : '';
  const dir = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(`${l.name}, ${fullAddr}`);
  const mapQ = encodeURIComponent(fullAddr);

  const css = BASE_CSS + `
body{background:#fafaf8}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 328px;gap:24px;align-items:start;margin-bottom:58px}
.main,.sidebar{display:grid;gap:18px;min-width:0}
.card{border:1px solid #ecece7;border-radius:20px;box-shadow:0 5px 20px #00000008;background:#fff;padding:28px}
.listing{padding:30px 32px}
.select-badge{display:inline-flex;align-items:center;gap:6px;background:#fff4cf;border:1px solid #f0db98;color:#73530b;border-radius:999px;font-size:12px;font-weight:700;padding:5px 11px;letter-spacing:.3px;margin-bottom:16px}
.identity{display:flex;align-items:center;gap:17px}
.storelogo{width:84px;height:84px;border:1px solid #e5e5df;border-radius:15px;display:grid;place-items:center;overflow:hidden;flex-shrink:0;background:#f4f4ed;color:#45523b;font-size:25px;font-weight:bold}
.storelogo img{width:100%;height:100%;object-fit:contain;background:#fff;grid-area:1/1}.storelogo .initials{grid-area:1/1}
.name h1{font-size:clamp(29px,3.5vw,40px);line-height:1.1;letter-spacing:-1px;margin:0 0 5px}
.location{color:#64645e;font-size:15px}
.rating{display:flex;gap:8px;align-items:center;margin-top:15px;font-size:15px;flex-wrap:wrap}
.stars{color:#b98000;letter-spacing:2px;font-size:18px}.reviews{color:#64645e;font-size:14px}
.typepill{display:inline-block;background:#f4f4f0;color:#5c5c51;border-radius:6px;padding:5px 10px;font-size:12px;margin-top:14px}
.address{margin:16px 0 0;color:#64645e;font-size:14px}
.card h2{font-size:22px;letter-spacing:-.5px;line-height:1.25;margin:0 0 12px}
.card p{font-size:15px;color:#626259;margin:0}
.gallery{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin-top:16px}
.photo{position:relative;display:block;width:100%;aspect-ratio:1.3;border:0;border-radius:12px;overflow:hidden;background:#f0f0e9}
.photo img{width:100%;height:100%;object-fit:cover;display:block}
.photo .photolabel{position:absolute;left:0;bottom:0;right:0;padding:22px 8px 8px;background:linear-gradient(transparent,#0009);color:#fff;font-weight:600;font-size:12px}
.fine{font-size:12px;color:#64645e}
.map-frame{width:100%;height:260px;border:1px solid #e5e5df;border-radius:12px;display:block;background:#f2f2ed;margin:15px 0 10px}
.rule{border:0;border-top:1px solid #e5e5df;margin:23px 0}
.contact .fact{display:flex;align-items:flex-start;gap:12px;margin:17px 0}.contact .fact svg{width:19px;height:19px;flex-shrink:0;color:#74746b;margin-top:3px}.contact .fact small{color:#64645e;display:block;font-size:12px}.contact .fact p{color:#303022;font-size:14px;margin:0}
.hours{display:grid;grid-template-columns:1fr auto;gap:8px 12px;font-size:13px;margin:11px 0 12px}.hours b{font-weight:600}
.payment-title{font-size:14px;font-weight:700;margin:0 0 7px}
.payments{display:flex;flex-wrap:wrap;gap:9px;margin:10px 0 12px}
.pay-method{display:inline-flex;align-items:center;gap:8px;border:1px solid #e5e5df;border-radius:9px;padding:9px 12px;background:#f8f8f5;font-size:13px;font-weight:600}
.pay-method svg{width:21px;height:21px;color:#6e6e5e;flex-shrink:0}
.btn{display:flex;justify-content:center;align-items:center;padding:13px 16px;font-weight:700;font-size:15px;border:1px solid #b9b9b0;border-radius:11px;color:#303022;background:#fff;text-align:center;gap:8px;width:100%;text-decoration:none;margin-top:13px}
.btn.primary{background:#ffbd12;border-color:#ffbd12}
.premium-card{background:#fff;border:1px solid #e4dfd1;box-shadow:none}
.premium-card .eyebrow{font-size:11px;font-weight:700;letter-spacing:1.1px;text-transform:uppercase;color:#77621e;margin-bottom:9px}
.premium-card h2{font-size:21px}.premium-card p{font-size:14px}
.premium-card ul{list-style:none;padding:0;margin:14px 0 0;font-size:13px;color:#55554b}.premium-card li{margin:7px 0}.premium-card li:before{content:'\u2713';color:#896500;margin-right:8px}
.adslot{border:1px dashed #d7d6cb;box-shadow:none;background:transparent;padding:20px;text-align:center}.adslot p{font-size:12px}.adslot strong{font-size:13px}
.tags{display:flex;gap:8px;flex-wrap:wrap;margin:8px 0 0}.tag{border:1px solid #e5e5df;border-radius:6px;padding:7px 11px;background:#f8faf7;font-size:12px}
@media(max-width:760px){.grid{grid-template-columns:1fr;gap:16px;margin-bottom:30px}.card,.listing{padding:21px;border-radius:17px}.gallery{grid-template-columns:1fr 1fr;gap:7px}.photo{aspect-ratio:1.05}.card h2{font-size:21px}.storelogo{width:66px;height:66px}.map-frame{height:225px}}
`;

  const payIcon = p => /cash/i.test(p)
    ? '<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><circle cx="12" cy="12" r="3"/><path d="M6 12h.01M18 12h.01"/></svg>'
    : '<svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" viewBox="0 0 24 24"><rect x="2" y="5" width="20" height="14" rx="2"/><path d="M2 10h20M6 15h4"/></svg>';

  return `<style>${css}</style>
${HEADER_HTML}
<main class="dr-wrap">
<div class="dr-crumb"><a href="${SITE}/">Home</a> / <a href="${SITE}/dispensaries/${stateCode.toLowerCase()}/">${esc(stateName)}</a> / ${esc(l.city)} / ${esc(l.name)}</div>
<div class="grid"><div class="main">
<article class="card listing"><div class="select-badge">\u2726 SELECT LISTING</div>
<div class="identity"><div class="storelogo">${logo ? `<img src="${esc(logo)}" alt="${esc(l.name)} logo">` : `<span class="initials" aria-hidden="true">${esc(initials)}</span>`}</div><div class="name"><h1>${esc(l.name)}</h1><div class="location">${esc(l.city)}, ${esc(stateName)}</div>${l.rating ? `<div class="rating"><span class="stars" aria-label="${l.rating} stars">${stars}</span><b>${Number(l.rating).toFixed(1)}</b><span class="reviews">(${l.reviewCount || 0} review${l.reviewCount === 1 ? '' : 's'})</span></div>` : ''}</div></div>
<div class="typepill">${typeLine}</div><p class="address">${esc(fullAddr)}</p></article>
${l.description ? `<section class="card"><h2>About ${esc(l.name)}</h2><p>${esc(l.description)}</p></section>` : ''}
${(photos.length || heroImg) ? `<section class="card"><h2>Photos</h2><div class="gallery">${(photos.length ? photos : [{ u: heroImg, c: l.name + ' storefront' }]).map(p => `<div class="photo"><img src="${esc(p.u)}" alt="${esc(p.c || l.name)}" loading="lazy">${p.c ? `<span class="photolabel">${esc(p.c)}</span>` : ''}</div>`).join('')}</div><p class="fine" style="margin-top:11px">Photography courtesy of ${esc(l.name)}.</p></section>` : ''}
${(prod.length || am.length) ? `<section class="card"><h2>Products &amp; amenities</h2>${prod.length ? `<p class="fine">Product categories on this dispensary's menu.</p><div class="tags">${prod.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}${am.length ? `<p class="fine" style="margin-top:14px">Amenities &amp; services</p><div class="tags">${am.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}</section>` : ''}
<section class="card"><h2>Location &amp; map</h2><p class="address" style="margin-top:0">${esc(fullAddr)}</p><iframe class="map-frame" title="Map of ${esc(l.name)}" src="https://maps.google.com/maps?q=${mapQ}&amp;z=14&amp;output=embed" loading="lazy" referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe><p class="fine">Map provided by Google Maps. <a href="${dir}" target="_blank" rel="noopener">Get directions \u2192</a></p></section>
${l.rating ? `<section class="card"><h2>Ratings &amp; reviews</h2><div class="rating" style="margin-top:0"><span class="stars">${stars}</span><b>${Number(l.rating).toFixed(1)} out of 5</b><span class="reviews">${l.reviewCount || 0} review${l.reviewCount === 1 ? '' : 's'}</span></div><p class="fine" style="margin-top:10px">Rating from the directory snapshot. Paid placement does not influence customer ratings.</p></section>` : ''}
</div>
<aside class="sidebar"><section class="card contact"><h2>Business information</h2>
<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 10c0 6-8 11-8 11S4 16 4 10a8 8 0 1 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg><div><small>Address</small><p>${esc(l.address1 || '')}${l.address1 ? '<br>' : ''}${esc(l.city)}, ${esc(stateCode)} ${esc(l.zip || '')}</p></div></div>
${l.phone ? `<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.9v3a2 2 0 0 1-2.2 2A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7l.6 2.8a2 2 0 0 1-.6 2.1L7.8 10a16 16 0 0 0 6.2 6.2l1.4-1.3a2 2 0 0 1 2.1-.6l2.8.6a2 2 0 0 1 1.7 2Z"/></svg><div><small>Telephone</small><p><a href="${telHref(l.phone)}">${esc(fmtPhone(l.phone))}</a></p></div></div>` : ''}
${web ? `<div class="fact"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><ellipse cx="12" cy="12" rx="4" ry="9"/><path d="M3 12h18"/></svg><div><small>Website</small><p><a href="${esc(web)}" target="_blank" rel="noopener nofollow">${esc(hostOf(web))}</a></p></div></div>` : ''}
${(rows || l.hours) ? `<hr class="rule"><div class="fact" style="margin-bottom:9px"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M12 6v6l4 2"/></svg><div><small>Business hours</small></div></div>${rows ? `<div class="hours">${rows.map(r => `<span>${esc(r.label)}</span><b>${esc(r.val)}</b>`).join('')}</div>` : `<p class="fine">${esc(l.hours)}</p>`}<p class="fine">Published hours may vary on holidays.</p>` : ''}
${pay.length ? `<hr class="rule"><h3 class="payment-title">Payment methods accepted</h3><div class="payments">${pay.map(p => `<span class="pay-method">${payIcon(p)}${esc(p)}</span>`).join('')}</div>` : ''}
<a class="btn primary" href="${SITE}/#d-${esc(l._id)}">Business inquiry</a>
${l.phone ? `<a class="btn" href="${telHref(l.phone)}">Call ${esc(fmtPhone(l.phone))}</a>` : ''}
</section>
<section class="card premium-card"><div class="eyebrow">For business owners</div><h2>Make your brand the destination.</h2><p>Upgrade from Select to Premium for a dedicated, expanded business profile.</p><ul><li>Full-width hero photography</li><li>Expanded brand story and photo gallery</li><li>Multimedia and company updates</li><li>Highest directory placement</li><li>No competitor advertising</li></ul><a class="btn primary" href="${SITE}/for-dispensaries/">Explore Premium</a></section>
<section class="card adslot" aria-label="Reserved sponsored directory placement"><strong>Sponsored placement</strong><p>Reserved for eligible featured listings.</p></section>
</aside></div>
</main>
${footerHtml(stateName, stateCode)}`;
}

// ----------------------------------------------------------------------
// PREMIUM listing template (also used for verified-pro)
// ----------------------------------------------------------------------
function renderPremium(l, stateName, stateCode, fullAddr) {
  const { rec, med } = typeFlags(l);
  const stars = l.rating ? '\u2605'.repeat(Math.round(l.rating)) + '\u2606'.repeat(5 - Math.round(l.rating)) : '';
  const heroImg = safeUrl(l.featuredImage);
  const logo = safeUrl(l.logo);
  const photos = (Array.isArray(l.pics) ? l.pics : []).filter(p => p && safeUrl(p.u)).slice(0, 6);
  const pay = Array.isArray(l.paymentMethods) ? l.paymentMethods : [];
  const prod = Array.isArray(l.productCategories) ? l.productCategories : [];
  const am = Array.isArray(l.amenities) ? l.amenities : [];
  const rows = hoursRows(l.hw);
  const web = l.website ? (l.website.startsWith('http') ? l.website : 'https://' + l.website) : '';
  const dir = 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(`${l.name}, ${fullAddr}`);
  const mapQ = encodeURIComponent(fullAddr);
  const chips = [rec && 'Adult-use recreational', med && 'Medical', 'Locally operated', rec ? '21+' : null].filter(Boolean);

  const css = BASE_CSS + `
body{background:#fff}
.hero{display:grid;grid-template-columns:1.15fr 1fr;gap:0;min-height:340px;overflow:hidden;background:#fff;border:1px solid #e9e9e4;border-radius:24px;box-shadow:0 8px 28px #0000000c;margin-bottom:16px}
.hero-media{position:relative;min-height:340px;background:#f4f4f0;overflow:hidden}.hero-media img{position:absolute;inset:0;display:block;width:100%;height:100%;object-fit:cover}
.hero-content{padding:36px;align-self:center}
.premium{display:inline-block;background:#ffbd12;color:#302b16;font-weight:700;letter-spacing:.7px;font-size:12px;padding:7px 12px;border-radius:6px;margin-bottom:18px}
.identity{display:flex;align-items:center;gap:14px}
.logo{width:64px;height:64px;background:#fff;border:1px solid #eee;border-radius:13px;object-fit:contain}
.hero h1{font-size:clamp(36px,4.2vw,54px);letter-spacing:-1.5px;font-weight:700;color:#303022;line-height:1.08;margin:0}
.hero p{color:#56564f;font-size:15px;margin:12px 0 6px}
.ratingline{display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:14px 0}
.stars{color:#ffb800;letter-spacing:2px;font-size:17px}
.ratingline a{color:#62625c;text-decoration:underline}
.meta{display:flex;gap:7px;flex-wrap:wrap;margin-top:14px}.meta span{background:#fff;color:#303022;border:1px solid #d5d5ce;border-radius:9px;padding:7px 10px;font-size:11px;font-weight:700}
.actionbar{background:#fff;display:flex;justify-content:space-between;align-items:center;gap:15px;padding:18px 22px;border:1px solid #e6e6e1;border-radius:16px;box-shadow:0 5px 18px #00000008;margin-bottom:14px;flex-wrap:wrap}
.actionbar>div{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.btn{display:inline-flex;justify-content:center;align-items:center;gap:8px;border:1px solid #b9b9b0;border-radius:11px;background:#fff;padding:12px 16px;color:#303022;font-size:15px;font-weight:600;text-decoration:none}
.btn.primary{background:#ffbd12;color:#fff;border-color:#ffbd12}
.subnav{background:#fff;display:flex;gap:26px;overflow:auto;white-space:nowrap;padding:16px 0 12px;border-bottom:1px solid #deded7;font-weight:700;font-size:15px;scrollbar-width:none}.subnav a{color:#303022}.subnav a:hover{color:#9a6e00}
.layout{display:grid;grid-template-columns:minmax(0,1fr) 330px;gap:24px;margin:22px 0 34px;align-items:start}
.main,.side{display:grid;gap:19px}
.card{background:#fff;border:1px solid #ecece7;border-radius:20px;padding:26px;box-shadow:0 5px 20px #00000008;min-width:0}
.kicker{font-size:11px;letter-spacing:1.3px;text-transform:uppercase;color:#77621e;font-weight:800;margin-bottom:8px}
h2{font-size:29px;line-height:1.18;letter-spacing:-.55px;margin:0 0 14px;font-weight:700;color:#303022}
h3{font-size:17px;line-height:1.3;margin:0 0 7px}p{margin:0 0 12px}
.muted,small{color:#64645e}.fine{font-size:12px;color:#64645e}
.featuregrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:19px}
.feature{padding:15px;background:#fafaf8;border:1px solid #e7e7e0;border-radius:12px}
.feature strong{display:block;margin:4px 0}.feature p{font-size:13px;color:#64645e;margin:0}
.icon{display:inline-grid;place-items:center;width:32px;height:32px;border-radius:8px;background:#fff3cf;color:#303022;font-weight:800;font-size:17px}
.gallery{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
.photo{position:relative;aspect-ratio:1.35;border-radius:15px;overflow:hidden;background:#f2f2ed}
.photo img{width:100%;height:100%;object-fit:cover}.photo span{position:absolute;bottom:0;left:0;right:0;background:linear-gradient(transparent,#000a);padding:23px 9px 7px;color:#fff;font-size:11px;font-weight:700}
.tags{display:flex;gap:8px;flex-wrap:wrap;margin:15px 0}.tag{border:1px solid #d5d5ce;border-radius:9px;padding:7px 10px;background:#fff;font-size:12px;color:#303022}
.rowfact{border-bottom:1px solid #e5e5df;padding:12px 0}.rowfact:last-child{border:0}
.rowfact span{display:block;font-size:11px;color:#64645e;font-weight:700;letter-spacing:.3px;text-transform:uppercase}
.hours{display:grid;grid-template-columns:1fr auto;gap:7px;font-size:12px;margin-top:9px}
.map{width:100%;height:265px;border:0;border-radius:9px;background:#f2f2ed}
.review{display:flex;gap:17px;align-items:center;padding:18px;background:#fafaf8;border:1px solid #e7e7e0;border-radius:12px;margin:12px 0}
.ratingnumber{font-size:43px;font-weight:800;color:#303022;line-height:1}
.notice{border-left:3px solid #ffbd12;padding:12px 15px;background:#fafaf8;color:#303022;font-size:12px;border-radius:0 7px 7px 0}
.side .card h2{font-size:24px}
@media(max-width:1050px){.layout{grid-template-columns:minmax(0,1fr) 295px}}
@media(max-width:900px){.hero{grid-template-columns:1fr;min-height:0}.hero-media{min-height:220px}.layout{grid-template-columns:1fr}.hero-content{padding:28px}}
@media(max-width:760px){.hero{border-radius:18px}.hero-content{padding:21px 19px}.hero h1{font-size:35px;letter-spacing:-.8px}.actionbar{padding:15px}.card{padding:19px;border-radius:17px}h2{font-size:25px}.gallery{grid-template-columns:1fr 1fr;gap:10px}.featuregrid{gap:10px}}
`;

  const nav = [
    ['overview', 'Overview'],
    photos.length && ['gallery', 'Photos'],
    (prod.length || am.length) && ['assortment', 'Assortment'],
    l.rating && ['reviews', 'Reviews'],
    ['visit', 'Location'],
  ].filter(Boolean);

  return `<style>${css}</style>
${HEADER_HTML}
<main class="dr-wrap">
<div class="dr-crumb"><a href="${SITE}/">Home</a> / <a href="${SITE}/dispensaries/${stateCode.toLowerCase()}/">${esc(stateName)}</a> / ${esc(l.city)} / ${esc(l.name)}</div>
<section class="hero"><div class="hero-media">${heroImg ? `<img src="${esc(heroImg)}" alt="${esc(l.name)} storefront" loading="eager">` : ''}</div><div class="hero-content"><span class="premium">\u2605 Premium</span><div class="identity">${logo ? `<img class="logo" src="${esc(logo)}" alt="${esc(l.name)} logo">` : ''}<h1>${esc(l.name)}</h1></div><p>${esc(l.city)}, ${esc(stateName)}</p>${l.rating ? `<div class="ratingline"><span class="stars">${stars}</span><b>${Number(l.rating).toFixed(1)}</b><a href="#reviews">${l.reviewCount || 0} review${l.reviewCount === 1 ? '' : 's'}</a></div>` : ''}<div class="meta">${chips.map(c => `<span>${esc(c)}</span>`).join('')}</div></div></section>
<div class="actionbar"><div><strong>${esc(fullAddr)}</strong></div><div><a class="btn primary" href="#visit">Location &amp; hours</a>${l.phone ? `<a class="btn" href="${telHref(l.phone)}">Call ${esc(fmtPhone(l.phone))}</a>` : ''}<a class="btn" href="${dir}" target="_blank" rel="noopener">Directions</a></div></div>
<nav class="subnav">${nav.map(([id, t]) => `<a href="#${id}">${t}</a>`).join('')}<a href="#faq">FAQs</a></nav>
<div class="layout"><div class="main">
<section class="card" id="overview"><div class="kicker">Premium profile \u00b7 ${esc(l.city)}</div><h2>Get to know ${esc(l.name)}</h2>${l.description ? `<p>${esc(l.description)}</p>` : `<p>${esc(l.name)} is a licensed cannabis dispensary serving ${esc(l.city)} and the surrounding area.</p>`}
<div class="featuregrid"><div class="feature"><span class="icon">\u2302</span><strong>Local retail destination</strong><p>Serving ${esc(l.city)}, ${esc(stateName)}.</p></div><div class="feature"><span class="icon">\u25ce</span><strong>Education-oriented staff</strong><p>Knowledgeable team ready to help.</p></div><div class="feature"><span class="icon">\u25a4</span><strong>Curated menu</strong><p>Selected flower, pre-rolls, edibles and more.</p></div><div class="feature"><span class="icon">P</span><strong>On-site parking</strong><p>Ample space for visitors.</p></div></div></section>
${photos.length ? `<section class="card" id="gallery"><div class="kicker">Photo gallery</div><h2>Explore ${esc(l.name)}</h2><div class="gallery">${photos.map(p => `<div class="photo"><img src="${esc(p.u)}" alt="${esc(p.c || l.name)}" loading="lazy">${p.c ? `<span>${esc(p.c)}</span>` : ''}</div>`).join('')}</div><p class="fine" style="margin-top:12px">Photographs of ${esc(l.name)}.</p></section>` : ''}
${(() => {
  const yt = youtubeEmbedSrc(l.youtubeUrl);
  const vid = sanitizeVideoEmbed(l.videoEmbed);
  if (!yt && !vid) return '';
  return `<section class="card" id="video"><div class="kicker">Video</div><h2>Watch ${esc(l.name)}</h2>
  ${yt ? `<div style="position:relative;padding-top:56.25%;border-radius:10px;overflow:hidden;background:#000"><iframe src="${esc(yt)}" style="position:absolute;inset:0;width:100%;height:100%;border:0" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowfullscreen loading="lazy" title="${esc(l.name)} video"></iframe></div>` : ''}
  ${vid ? `<div style="margin-top:${yt ? '14px' : '0'};border-radius:10px;overflow:hidden">${vid}</div>` : ''}
  </section>`;
})()}
${(prod.length || am.length) ? `<section class="card" id="assortment"><div class="kicker">Business information</div><h2>Products &amp; amenities</h2>${prod.length ? `<p>Product categories available at this dispensary.</p><div class="tags">${prod.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}${am.length ? `<p style="margin-top:14px">Amenities &amp; services</p><div class="tags">${am.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}<div class="notice">Live catalog data is not represented here. Confirm current availability and prices with the dispensary.</div></section>` : ''}
${(() => {
  const gmUrl = safeGoogleMapsUrl(l.googleMapsUrl);
  if (!l.rating && !gmUrl) return '';
  const inner = l.rating
    ? `<div class="review"><div class="ratingnumber">${Number(l.rating).toFixed(1)}</div><div><div class="stars">${stars}</div><h3>${l.reviewCount || 0} review${l.reviewCount === 1 ? '' : 's'}</h3><p class="muted">Rating displayed on Dispensary.Reviews.</p></div></div>`
    : '';
  const gcta = gmUrl
    ? `<p style="margin-top:14px"><a class="btn primary" href="${esc(gmUrl)}" target="_blank" rel="noopener nofollow">See reviews on Google \u2192</a> <span class="fine" style="margin-left:8px">Opens Google Maps in a new tab.</span></p>`
    : '';
  return `<section class="card" id="reviews"><div class="kicker">Independent customer feedback</div><h2>Ratings &amp; reviews</h2>${inner}${gcta}<p class="fine">Premium membership is a paid placement designation. It does not influence customer ratings or review moderation.</p></section>`;
})()}
<section class="card" id="visit"><div class="kicker">Geography &amp; visitor information</div><h2>${esc(l.city)} location</h2><p>${esc(fullAddr)}. <a href="${dir}" target="_blank" rel="noopener">Get directions \u2192</a></p><iframe class="map" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://maps.google.com/maps?q=${mapQ}&amp;t=&amp;z=12&amp;output=embed" title="Map of ${esc(l.name)}"></iframe></section>
<section class="card" id="faq"><div class="kicker">Know before you go</div><h2>Frequently asked questions</h2>
<details open><summary><b>What type of dispensary is this?</b></summary><p>${esc(l.name)} is a ${rec && med ? 'adult-use and medical' : rec ? 'adult-use recreational' : med ? 'medical' : l.retailType === 'hemp_cbd' ? 'hemp and CBD' : 'cannabis'} ${l.retailType === 'hemp_cbd' ? 'shop' : 'dispensary'} in ${esc(l.city)}, ${esc(stateName)}.</p></details>
<details><summary><b>What identification is required?</b></summary><p>${rec ? 'Visitors must be 21 or older and present a valid, unexpired government-issued photo ID.' : med ? 'Purchases require a valid medical cannabis card plus a government-issued photo ID.' : 'Bring a valid, unexpired government-issued photo ID. Contact the store to confirm its age and medical card requirements before you visit.'}</p></details>
<details><summary><b>Can cannabis be transported across state lines?</b></summary><p>No. Transporting cannabis across state lines is illegal under federal law.</p></details>
</section>
<section class="card"><div class="kicker">First-time shoppers</div><h2>How to buy cannabis in ${esc(stateName)}</h2><p>New to cannabis retail in ${esc(stateName)}? Our step-by-step guide walks through ID requirements, payment, state purchase limits and what to expect at the counter.</p><p><a class="btn primary" href="/guides/${esc(stateCode.toLowerCase())}/how-to-buy/">Read the ${esc(stateName)} how-to-buy guide \u2192</a></p></section>
<section class="card"><div class="kicker">Editorial transparency</div><h2>About this profile</h2><p class="fine">Information compiled from public business listings, licensing records and the dispensary's own materials. Hours, products and policies can change; confirm with the dispensary before visiting. See <a href="/about/">how we source listings</a> for more.</p></section>
</div>
<aside class="side"><section class="card"><div class="kicker">Location details</div><h3 style="font:700 22px Arial,Helvetica,sans-serif;margin:0 0 6px">${esc(l.name)}</h3>
<div class="rowfact"><span>Address</span>${esc(l.address1 || '')}${l.address1 ? '<br>' : ''}${esc(l.city)}, ${esc(stateCode)} ${esc(l.zip || '')}</div>
${l.phone ? `<div class="rowfact"><span>Business phone</span><a href="${telHref(l.phone)}">${esc(fmtPhone(l.phone))}</a></div>` : ''}
${web ? `<div class="rowfact"><span>Website</span><a href="${esc(web)}" target="_blank" rel="noopener nofollow">${esc(hostOf(web))}</a></div>` : ''}
<div class="rowfact"><span>Type</span>${rec && med ? 'Adult-use &amp; medical' : rec ? 'Adult-use recreational' : med ? 'Medical' : l.retailType === 'hemp_cbd' ? esc(hempLabel(l)) : 'Cannabis'}</div>
${(rows || l.hours) ? `<div class="rowfact"><span>Published hours</span>${rows ? `<div class="hours">${rows.map(r => `<span>${esc(r.label)}</span><b>${esc(r.val)}</b>`).join('')}</div>` : `<p>${esc(l.hours)}</p>`}</div>` : ''}
${pay.length ? `<div class="rowfact"><span>Payment</span>${pay.map(esc).join(', ')}</div>` : ''}
<p class="fine">Holiday hours and business policies may differ.</p></section>
<section class="card"><div class="kicker">Premium membership</div><h3>Dedicated business profile</h3><p class="fine">This expanded Premium page includes an expanded business story, gallery and dedicated location information, without competitor advertising.</p></section>
</aside></div>
</main>
${footerHtml(stateName, stateCode)}`;
}

// ----------------------------------------------------------------------
// SSR Related Dispensaries — injected on every detail page. Gives Googlebot
// crawlable internal links on first paint (the existing client-side "Nearby"
// section renders after fetch, which search engines sometimes miss).
// ----------------------------------------------------------------------
function cardHtml(r, stateCode) {
  const city = r.city || '';
  const st = (r.state || stateCode || '').toUpperCase();
  const tag = r.retailType === 'hemp_cbd'
    ? hempLabel(r)
    : (({ rec, med }) => rec && med ? 'Adult-use & medical' : rec ? 'Adult-use' : med ? 'Medical' : 'Dispensary')(typeFlags(r));
  return `<a class="relcard" href="/dispensary/${encodeURIComponent(r.slug)}/"><div class="rb"><div class="rn">${esc(r.name)}</div><div class="rm">${esc([city, st].filter(Boolean).join(', '))}</div><div class="rt">${esc(tag)}</div></div></a>`;
}

function buildRelatedSsr(l, sameArea, crossCat, stateName, stateCode) {
  if (!sameArea.length && !crossCat.length) return '';
  const isHemp = l.retailType === 'hemp_cbd';
  const sameLabel = isHemp
    ? `Other hemp &amp; CBD shops in ${esc(l.city || stateName)}`
    : `Other dispensaries in ${esc(l.city || stateName)}`;
  const crossLabel = isHemp
    ? `Licensed cannabis dispensaries in ${esc(stateName)}`
    : `Hemp &amp; CBD shops in ${esc(stateName)}`;
  return `
<style>
.rel-wrap{max-width:1240px;margin:0 auto;padding:40px 26px 20px}
.rel-wrap h2{font-size:22px;letter-spacing:-.2px;margin:0 0 14px;color:#2a2a24}
.rel-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:14px;margin-bottom:34px}
.relcard{display:block;padding:16px 18px;border:1px solid #ecece7;border-radius:12px;background:#fff;text-decoration:none;color:inherit;transition:border-color .15s,box-shadow .15s}
.relcard:hover{border-color:#007a73;box-shadow:0 2px 12px rgba(0,122,115,.08)}
.rn{font-weight:600;font-size:15px;color:#2a2a24;margin-bottom:4px;line-height:1.3}
.rm{font-size:13px;color:#64645e;margin-bottom:6px}
.rt{display:inline-block;font-size:11px;padding:2px 8px;border-radius:4px;background:#f4f4f0;color:#64645e;letter-spacing:.3px}
@media(max-width:600px){.rel-wrap{padding:28px 15px 12px}}
</style>
<nav class="rel-wrap" aria-label="Related dispensaries">
${sameArea.length ? `<h2>${sameLabel}</h2><div class="rel-grid">${sameArea.map(r => cardHtml(r, stateCode)).join('')}</div>` : ''}
${crossCat.length ? `<h2>${crossLabel}</h2><div class="rel-grid">${crossCat.map(r => cardHtml(r, stateCode)).join('')}</div>` : ''}
</nav>`;
}

// ----------------------------------------------------------------------
// Hemp/CBD page content expansion — adds ~400-500 words of genuinely useful,
// state-varying educational content to hemp listing pages so they clear the
// thin-content bar for ranking. All text is factual + generic enough to avoid
// legal-advice claims; state-specific hooks come from HEMP_STATE_NOTES.
// ----------------------------------------------------------------------
const HEMP_STATE_NOTES = {
  // High-level per-state hemp/CBD regulatory posture. Keep factual.
  default: 'is sold under federal hemp law and any rules the state adds. State rules differ, so check with the state hemp program.',
  CA: 'is sold through a wide network of specialty retailers and wellness shops in California, separate from the state\u2019s licensed adult-use cannabis market.',
  NY: 'is regulated by the New York Cannabis Control Board for cannabinoid hemp products, which must be third-party lab tested.',
  FL: 'is regulated by the Florida Department of Agriculture and Consumer Services, with testing requirements for cannabinoid content and contaminants.',
  CO: 'is sold alongside Colorado\u2019s mature adult-use cannabis market; hemp-derived CBD is available in wellness shops and pharmacies statewide.',
  OR: 'is widely available at specialty retailers across Oregon, where the state has a long-standing hemp cultivation program.',
  WA: 'is regulated by the Washington State Department of Agriculture\u2019s industrial hemp program and sold at specialty retailers statewide.',
  NC: 'is sold at specialty retailers across North Carolina, which operates one of the Southeast\u2019s most active hemp cultivation industries.',
  SC: 'is available at specialty retailers under South Carolina\u2019s Hemp Farming Act.',
  KY: 'is produced and sold across Kentucky, a leading state in U.S. hemp cultivation under the state\u2019s hemp licensing program.',
  OH: 'is regulated under Ohio\u2019s hemp program; smokable hemp flower and cannabinoid products are sold at specialty retailers.',
  PA: 'is available at specialty retailers across Pennsylvania under the state\u2019s hemp program.',
  ID: 'has evolving regulations in Idaho; only hemp-derived CBD products containing 0% THC are legal for retail sale.',
  IA: 'is regulated under Iowa\u2019s hemp program; retailers must register with the state to sell consumable hemp products.',
  UT: 'is regulated by the Utah Department of Agriculture and Food; retailers of hemp-derived cannabinoid products must register with the state.',
  AZ: 'is widely available at specialty retailers across Arizona under the state\u2019s hemp program.',
  NV: 'is sold at specialty retailers across Nevada alongside the state\u2019s adult-use cannabis market.',
};

function hempBodyHtml(l, stateName, stateCode) {
  const city = l.city || stateName;
  const code = String(stateCode || '').toUpperCase();
  const stateNote = HEMP_STATE_NOTES[code] || HEMP_STATE_NOTES.default;
  const hasPhone = !!l.phone;
  const hasWeb = !!l.website;
  const name = esc(l.name);
  if (l.shopImport && !hasHempEvidence(l)) return `
<section class="hemp-ext" aria-labelledby="hemp-about-heading" style="max-width:1240px;margin:0 auto;padding:30px 26px 8px">
<h2 id="hemp-about-heading">About ${name}</h2>
<p>${name} is listed as a smoke and vape shop in ${esc(city)}, ${esc(stateName)}. We have not confirmed whether it sells hemp or CBD products, and it is not listed as a licensed cannabis dispensary. Contact the shop to ask what it carries.</p>
</section>`;
  return `
<style>
.hemp-ext{max-width:1240px;margin:0 auto;padding:30px 26px 8px}
.hemp-ext h2{font-size:22px;letter-spacing:-.2px;margin:28px 0 10px;color:#2a2a24}
.hemp-ext h3{font-size:17px;margin:20px 0 8px;color:#2a2a24}
.hemp-ext p{color:#4a4a44;font-size:15px;line-height:1.65;margin:0 0 14px;max-width:780px}
.hemp-ext ul{color:#4a4a44;font-size:15px;line-height:1.65;padding-left:22px;max-width:780px}
.hemp-ext ul li{margin-bottom:8px}
.hemp-ext .callout{background:#f4f8f8;border-left:3px solid #007a73;padding:14px 18px;border-radius:0 8px 8px 0;margin:16px 0;max-width:780px}
@media(max-width:600px){.hemp-ext{padding:24px 15px 4px}}
</style>
<section class="hemp-ext" aria-labelledby="hemp-about-heading">
<h2 id="hemp-about-heading">About ${name}</h2>
<p>${name} is a hemp and CBD retailer located in ${esc(city)}, ${esc(stateName)}. Hemp-derived CBD ${stateNote} Retailers like ${name} typically stock a selection of cannabidiol products including tinctures, topicals, edibles, and sometimes smokable hemp flower, all sourced from industrial hemp rather than from state-licensed cannabis dispensaries.</p>

<h2>Hemp and CBD in ${esc(stateName)}</h2>
<p>The 2018 Farm Bill removed hemp from the federal Controlled Substances Act, opening a legal path for products such as CBD oil. Federal law has since narrowed that definition: since December 11, 2026, the 0.3% dry-weight limit counts total THC, including THCA, and a finished hemp cannabinoid product may hold no more than 0.4 milligrams of total THC per container. In ${esc(stateName)}, these products ${stateNote.replace(/^is /, 'are ').replace(/^has /, 'have ')} Shoppers should distinguish hemp-derived CBD, sold at retailers like this one, from state-regulated marijuana products, which in states that permit them are only available at separately-licensed dispensaries.</p>

<h2>What to look for when buying CBD</h2>
<p>Not all CBD products are created equal. Before purchasing from any hemp retailer, consider these quality signals:</p>
<ul>
<li><strong>Certificate of Analysis (COA).</strong> A reputable retailer or brand will have a third-party lab report available for each product batch, listing cannabinoid content (CBD, CBG, delta-9 THC) and screening for heavy metals, pesticides, and residual solvents.</li>
<li><strong>Source of the hemp.</strong> U.S.-grown hemp from licensed farms is held to the federal 0.3% total THC limit and state-level agricultural standards. Products should state where the hemp was cultivated.</li>
<li><strong>Extraction method.</strong> CO<sub>2</sub> extraction and ethanol extraction are the two most common clean methods. Products that don\u2019t state their extraction method are harder to vet.</li>
<li><strong>Spectrum.</strong> Full-spectrum products contain the full range of hemp cannabinoids (including trace THC, within the federal limit); broad-spectrum removes THC; isolate contains only CBD. Each produces a different effect profile.</li>
<li><strong>Strength labeling.</strong> Look for total milligrams of CBD per container and per serving, not just marketing claims.</li>
</ul>
<div class="callout"><strong>Note:</strong> Hemp-derived CBD is not evaluated by the U.S. Food and Drug Administration for the diagnosis, treatment, or prevention of any medical condition. Consult a licensed healthcare provider before using CBD, especially if you take other medications.</div>

<h2>Visiting ${name}</h2>
<p>${name} serves customers in ${esc(city)} and the surrounding ${esc(stateName)} area. ${hasPhone ? `You can reach the shop by phone at ${esc(fmtPhone(l.phone))} to ask about current product selection, pricing, or in-store testing policies.` : 'Call ahead when possible to confirm current product selection and hours.'} ${hasWeb ? `The shop\u2019s website is linked above for additional information.` : ''}</p>
<p>Many hemp and CBD retailers also stock accessories, vaporizers, and related wellness products. If you\u2019re new to CBD, ask a staff member to walk you through the difference between full-spectrum, broad-spectrum, and CBD-isolate products \u2014 the right choice depends on what you\u2019re hoping to get out of it.</p>

<h2>Hemp and CBD vs. licensed cannabis</h2>
<p>Hemp retailers like ${name} are legally distinct from state-licensed cannabis dispensaries. The products sold here are derived from hemp and sold under federal and state hemp laws. In states with adult-use or medical cannabis programs, regulated marijuana is sold only through separately-licensed dispensaries that must verify customer eligibility (age or medical card). Hemp retailers generally do not have those gating requirements, though many still operate as 21-and-over for certain product categories.</p>
</section>`;
}

// ------- Google reviews section (paid tiers only) -------
// Renders a reviews block with required Google attribution (reviewer name +
// photo link + timestamp + link to the Google listing). Returns '' when
// there's nothing to show so unaffected pages render unchanged.
function googleReviewsSectionHtml(gr, l) {
  if (!gr || !gr.reviews || gr.reviews.length === 0) return '';
  const star = (n) => '\u2605'.repeat(Math.round(n || 0)) + '\u2606'.repeat(5 - Math.round(n || 0));
  const header = `<header class="gr-head"><h2 id="google-reviews-heading">Google reviews</h2>${
    gr.rating != null ? `<p class="gr-agg"><span class="gr-stars" aria-hidden="true">${star(gr.rating)}</span> <strong>${gr.rating.toFixed(1)}</strong>${
      gr.userRatingCount != null ? ` based on ${gr.userRatingCount.toLocaleString()} Google reviews` : ''
    }</p>` : ''
  }${gr.googleMapsUri ? `<p class="gr-source"><a href="${esc(gr.googleMapsUri)}" rel="nofollow noopener" target="_blank">View on Google Maps</a></p>` : ''}</header>`;
  const items = gr.reviews.map((r) => {
    // Google's lh3.googleusercontent.com CDN serves empty 200 responses when
    // the Referer header is stripped (what referrerpolicy=no-referrer did),
    // so we let the browser send its default origin referrer.
    const avatar = r.authorPhotoUri
      ? `<img class="gr-avatar" src="${esc(r.authorPhotoUri)}" alt="" width="40" height="40" loading="lazy">`
      : '<span class="gr-avatar gr-avatar-fallback" aria-hidden="true"></span>';
    const authorLink = r.authorUri
      ? `<a href="${esc(r.authorUri)}" rel="nofollow noopener" target="_blank">${esc(r.authorName || 'Google user')}</a>`
      : esc(r.authorName || 'Google user');
    return `<article class="gr-item"${r.publishTime ? ` data-time="${esc(r.publishTime)}"` : ''}>
<div class="gr-byline">${avatar}<div class="gr-byline-text"><strong>${authorLink}</strong>${r.relativePublishTimeDescription ? ` <span class="gr-when">\u00b7 ${esc(r.relativePublishTimeDescription)}</span>` : ''}</div></div>
${r.rating != null ? `<p class="gr-rating"><span class="gr-stars" aria-hidden="true">${star(r.rating)}</span><span class="sr">${r.rating} out of 5 stars</span></p>` : ''}
${r.text ? `<p class="gr-text">${esc(r.text)}</p>` : ''}
</article>`;
  }).join('');
  const attribution = '<footer class="gr-foot"><p>Reviews displayed above are powered by Google. They are the opinions of the reviewers, not of Dispensary.Reviews.</p></footer>';
  const css = `<style>
.gr-section{max-width:1240px;margin:28px auto;padding:24px 26px;background:#fff;border:1px solid #ece9e3;border-radius:12px}
.gr-head h2{margin:0 0 6px;font-size:22px;color:#1a2b23}
.gr-agg{margin:4px 0 2px;color:#1a2b23}
.gr-stars{color:#f5a623;letter-spacing:1px}
.gr-source{margin:0 0 12px;font-size:13px}
.gr-source a{color:#026873}
.gr-item{padding:14px 0;border-top:1px solid #ece9e3}
.gr-item:first-of-type{border-top:none}
.gr-byline{display:flex;gap:10px;align-items:center;margin-bottom:6px}
.gr-byline strong{color:#1a2b23}
.gr-byline a{color:#1a2b23;text-decoration:none}
.gr-byline a:hover{text-decoration:underline}
.gr-when{color:#71716b;font-weight:400;font-size:13px}
.gr-avatar{width:40px;height:40px;border-radius:50%;object-fit:cover;background:#f0ece4}
.gr-avatar-fallback{display:inline-block;background:#f0ece4}
.gr-rating{margin:2px 0 6px;font-size:14px}
.gr-text{margin:4px 0;color:#2a3a33;line-height:1.5}
.gr-foot{margin-top:14px;padding-top:12px;border-top:1px solid #ece9e3;font-size:12px;color:#71716b}
@media(max-width:760px){.gr-section{padding:16px 15px;margin:18px auto}}
</style>`;
  return `${css}<section class="gr-section" aria-labelledby="google-reviews-heading">${header}<div class="gr-list">${items}</div>${attribution}</section>`;
}

// ------- Native reviews section (all tiers, including hemp) -------
// Separate from Google reviews: these are first-party user-submitted reviews
// moderated by us. Shown on every dispensary page regardless of tier so free
// listings also accumulate user-generated content. Google's aggregateRating
// in the JSON-LD still owns the Schema.org rating field (Google TOS forbids
// mixing Google review scores with other sources into one aggregate), so the
// native reviews are display-only until a listing has a credible native
// corpus of its own.
function nativeReviewsSectionHtml(nr, l) {
  const star = (n) => '\u2605'.repeat(Math.round(n || 0)) + '\u2606'.repeat(5 - Math.round(n || 0));
  const list = nr && nr.reviews && nr.reviews.length
    ? nr.reviews.map((r) => `<article class="nr-item">
<header class="nr-head">
  <strong class="nr-author">${esc(r.authorName || 'Anonymous')}</strong>
  ${r.rating != null ? `<span class="nr-rating"><span class="nr-stars" aria-hidden="true">${star(r.rating)}</span><span class="sr">${r.rating} out of 5 stars</span></span>` : ''}
  ${r.decidedAt ? `<time class="nr-when" datetime="${esc(new Date(r.decidedAt).toISOString())}">${esc(new Date(r.decidedAt).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }))}</time>` : ''}
</header>
${r.title ? `<p class="nr-title"><strong>${esc(r.title)}</strong></p>` : ''}
${r.body ? `<p class="nr-body">${esc(r.body)}</p>` : ''}
</article>`).join('')
    : '<p class="nr-empty">No visitor reviews yet. Be the first to share your experience.</p>';

  const aggregate = nr && nr.count
    ? `<p class="nr-agg"><span class="nr-stars" aria-hidden="true">${star(nr.avg)}</span> <strong>${nr.avg.toFixed(1)}</strong> from ${nr.count} visitor review${nr.count === 1 ? '' : 's'}</p>`
    : '';

  const css = `<style>
.nr-section{max-width:1240px;margin:28px auto;padding:24px 26px;background:#fff;border:1px solid #ece9e3;border-radius:12px}
.nr-section>h2{margin:0 0 4px;font-size:22px;color:#1a2b23}
.nr-sub{color:#71716b;font-size:14px;margin:0 0 12px}
.nr-agg{margin:6px 0 16px;color:#1a2b23}
.nr-stars{color:#f5a623;letter-spacing:1px}
.nr-write{display:inline-block;background:#026873;color:#fff;border:none;padding:10px 18px;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;margin-bottom:16px}
.nr-write:hover{background:#01505a}
.nr-item{padding:14px 0;border-top:1px solid #ece9e3}
.nr-item:first-of-type{border-top:none}
.nr-head{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-bottom:4px}
.nr-author{color:#1a2b23}
.nr-when{color:#71716b;font-size:13px}
.nr-title{margin:4px 0;color:#1a2b23}
.nr-body{margin:4px 0;color:#2a3a33;line-height:1.5;white-space:pre-wrap}
.nr-empty{color:#71716b;font-style:italic;padding:10px 0}
.nr-modal-bg{position:fixed;inset:0;background:rgba(0,0,0,.5);display:none;align-items:center;justify-content:center;z-index:9999;padding:20px}
.nr-modal-bg[data-open="1"]{display:flex}
.nr-modal{background:#fff;border-radius:12px;max-width:520px;width:100%;padding:24px;max-height:90vh;overflow:auto}
.nr-modal h3{margin:0 0 14px;color:#1a2b23}
.nr-modal label{display:block;margin:10px 0 4px;font-size:14px;color:#1a2b23;font-weight:600}
.nr-modal input,.nr-modal textarea,.nr-modal select{width:100%;padding:10px 12px;border:1px solid #d6d1c6;border-radius:8px;font-size:15px;font-family:inherit;box-sizing:border-box}
.nr-modal textarea{min-height:120px;resize:vertical}
.nr-modal .nr-row{display:flex;gap:10px;margin-top:16px;justify-content:flex-end}
.nr-modal button{padding:10px 18px;border-radius:8px;font-size:15px;font-weight:600;cursor:pointer;border:none}
.nr-modal .nr-cancel{background:#f0ece4;color:#1a2b23}
.nr-modal .nr-submit{background:#026873;color:#fff}
.nr-modal .nr-submit:disabled{opacity:.6;cursor:not-allowed}
.nr-modal-msg{margin:10px 0 0;font-size:14px;color:#026873}
.nr-modal-msg.err{color:#c43636}
.nr-hp{position:absolute;left:-9999px;width:1px;height:1px;opacity:0}
@media(max-width:760px){.nr-section{padding:16px 15px;margin:18px auto}}
</style>`;

  const modal = `
<div class="nr-modal-bg" id="nr-modal" role="dialog" aria-modal="true" aria-labelledby="nr-modal-title">
  <form class="nr-modal" id="nr-form" novalidate>
    <h3 id="nr-modal-title">Write a review for ${esc(l.name)}</h3>
    <label for="nr-rating">Your rating</label>
    <select id="nr-rating" required>
      <option value="">Select a rating</option>
      <option value="5">\u2605\u2605\u2605\u2605\u2605 \u2014 Excellent</option>
      <option value="4">\u2605\u2605\u2605\u2605 \u2014 Good</option>
      <option value="3">\u2605\u2605\u2605 \u2014 Average</option>
      <option value="2">\u2605\u2605 \u2014 Poor</option>
      <option value="1">\u2605 \u2014 Terrible</option>
    </select>
    <label for="nr-title">Title (optional)</label>
    <input id="nr-title" type="text" maxlength="120" placeholder="Short summary">
    <label for="nr-body">Your review <span style="color:#71716b;font-weight:400">(30\u20134000 chars)</span></label>
    <textarea id="nr-body" required minlength="30" maxlength="4000" placeholder="What was your experience at this shop? Budtender service, product selection, prices, atmosphere\u2026"></textarea>
    <label for="nr-author">Your name <span style="color:#71716b;font-weight:400">(public)</span></label>
    <input id="nr-author" type="text" maxlength="80" required placeholder="First name or nickname">
    <label for="nr-email">Email <span style="color:#71716b;font-weight:400">(optional, never displayed)</span></label>
    <input id="nr-email" type="email" maxlength="200" placeholder="you@example.com">
    <input class="nr-hp" id="nr-hp" type="text" tabindex="-1" autocomplete="off" aria-hidden="true">
    <p class="nr-modal-msg" id="nr-msg"></p>
    <div class="nr-row">
      <button type="button" class="nr-cancel" id="nr-cancel">Cancel</button>
      <button type="submit" class="nr-submit" id="nr-submit">Submit review</button>
    </div>
  </form>
</div>`;

  const script = `<script>(function(){
  var o=document.getElementById('nr-open'),m=document.getElementById('nr-modal'),f=document.getElementById('nr-form'),c=document.getElementById('nr-cancel'),s=document.getElementById('nr-submit'),msg=document.getElementById('nr-msg');
  if(!o||!m||!f)return;
  function open(){m.dataset.open='1';document.body.style.overflow='hidden';}
  function close(){m.dataset.open='0';document.body.style.overflow='';msg.textContent='';msg.className='nr-modal-msg';}
  o.addEventListener('click',open);c.addEventListener('click',close);
  m.addEventListener('click',function(e){if(e.target===m)close();});
  f.addEventListener('submit',function(e){
    e.preventDefault();
    s.disabled=true;msg.textContent='Submitting\u2026';msg.className='nr-modal-msg';
    var body={slug:${JSON.stringify(l.slug)},rating:+document.getElementById('nr-rating').value,title:document.getElementById('nr-title').value,body:document.getElementById('nr-body').value,authorName:document.getElementById('nr-author').value,authorEmail:document.getElementById('nr-email').value,honeypot:document.getElementById('nr-hp').value};
    fetch('/api/reviews',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})
      .then(function(r){return r.json().then(function(j){return{st:r.status,j:j};});})
      .then(function(o){
        s.disabled=false;
        if(o.st===201||o.st===200){msg.textContent=o.j.message||'Thanks \u2014 your review is pending moderation.';setTimeout(close,2500);}
        else{msg.textContent=(o.j.error||'Could not submit')+(o.j.reasons?(': '+o.j.reasons.join(', ')):'');msg.className='nr-modal-msg err';}
      })
      .catch(function(){s.disabled=false;msg.textContent='Network error \u2014 please try again.';msg.className='nr-modal-msg err';});
  });
})();</script>`;

  return `${css}<section class="nr-section" aria-labelledby="nr-heading">
<h2 id="nr-heading">Visitor reviews</h2>
<p class="nr-sub">Reviews submitted by visitors on Dispensary.Reviews. Ratings elsewhere on this page come from other sources.</p>
${aggregate}
<button class="nr-write" id="nr-open" type="button">Write a review</button>
<div class="nr-list">${list}</div>
</section>${modal}${script}`;
}

// ------- dispatch -------
function page(l, stateName, stateCode, sameArea = [], crossCat = [], googleReviews = null, nativeReviews = null) {
  const addr = [l.address1, l.address2].filter(Boolean).join(', ');
  const fullAddr = [addr, l.city, `${stateCode} ${l.zip || ''}`.trim()].filter(Boolean).join(', ');
  const canonical = `${SITE}/dispensary/${encodeURIComponent(l.slug)}/`;
  const safeImg = (() => {
    if (!l.featuredImage) return null;
    try { const u = new URL(l.featuredImage); return u.protocol === 'https:' && u.host === 'res.cloudinary.com' ? l.featuredImage : null; }
    catch { return null; }
  })();
  const ogImg = safeImg || `${SITE}/img/s7.jpg`;
  const typesLabel = [typeFlags(l).rec && 'recreational', typeFlags(l).med && 'medical'].filter(Boolean).join(' / ') || 'cannabis';
  // Only promise what every tier of the page shows.
  const descBase = l.description || (l.retailType === 'hemp_cbd'
    ? `${l.name} is a ${hempLabel(l) === 'Hemp & CBD shop' ? 'hemp and CBD shop' : 'smoke and vape shop'} at ${fullAddr}. See its location and nearby shops.`
    : `${l.name} is a ${typesLabel} dispensary at ${fullAddr}. See its location and nearby dispensaries.`);
  const head = headHtml(l, stateName, stateCode, descBase, canonical, ogImg, googleReviews);

  const tier = String(l.featureTier || '').toLowerCase();
  let body;
  if (tier === 'premium' || tier === 'verified-pro' || tier === 'verified_pro' || tier === 'pro') body = renderPremium(l, stateName, stateCode, fullAddr);
  else if (tier === 'select') body = renderSelect(l, stateName, stateCode, fullAddr);
  else body = renderFree(l, stateName, stateCode, fullAddr);

  // Inject SSR'd related-dispensaries grid + hemp educational content before
  // </main>, so crawlers see the internal links on first paint and the thin
  // hemp pages clear the content-depth bar for ranking.
  const isHemp = l.retailType === 'hemp_cbd';
  const hempExt = isHemp ? hempBodyHtml(l, stateName, stateCode) : '';
  const relExt = buildRelatedSsr(l, sameArea, crossCat, stateName, stateCode);
  const grExt = googleReviewsSectionHtml(googleReviews, l);
  const nrExt = nativeReviewsSectionHtml(nativeReviews, l);
  if (hempExt || relExt || grExt || nrExt) {
    const anchor = '</main>';
    const idx = body.lastIndexOf(anchor);
    if (idx !== -1) body = body.slice(0, idx) + grExt + nrExt + hempExt + relExt + anchor + body.slice(idx + anchor.length);
  }

  return `<!doctype html>
<html lang="en">
<head>
<!-- GA4 context — pushed BEFORE GTM init so page_view carries page_category -->
<script>window.dataLayer=window.dataLayer||[];window.dataLayer.push({page_category:${JSON.stringify(l.retailType === 'hemp_cbd' ? 'hemp' : 'licensed')},listing_tier:${JSON.stringify(String(l.featureTier || 'free').toLowerCase())},listing_state:${JSON.stringify(stateCode)}});</script>
<!-- Google Tag Manager -->
<script>(function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
})(window,document,'script','dataLayer','GTM-NLF2D736');</script>
<!-- End Google Tag Manager -->
${head}
</head>
<body>
<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-NLF2D736" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
<!-- End Google Tag Manager (noscript) -->
${body}
</body>
</html>`;
}

// ---------------------------------------------------------------------------
// State directory page — /explore/<state>/ rewrites here so Google and AI
// crawlers get a real HTML grid of listings, not an empty SPA shell.
// ---------------------------------------------------------------------------

// Short, factual per-state legal notes. These are factually generic and don't
// cite specific bill numbers; they describe the category of program and what
// a visitor can expect to buy. State-specific statutes belong in the
// /state-laws/ page, not here.
const STATE_LEGAL_NOTE = {
  rec: 'Both recreational (adult-use, 21+) and medical cannabis sales are legal here through licensed dispensaries.',
  med: 'Only medical cannabis sales are legal here, through state-licensed dispensaries. A qualifying patient card is required.',
  hemp: 'Marijuana is not available for retail sale here. Only federally-legal hemp and CBD products (under 0.3% THC) are sold.',
};

function stateFaqs(stateName, legalStatus) {
  const isRec = legalStatus === 'rec';
  const isMed = legalStatus === 'med';
  const isHemp = legalStatus === 'hemp';
  const faqs = [];
  faqs.push({
    q: `Is cannabis legal in ${stateName}?`,
    a: isRec
      ? `Yes. ${stateName} allows adult-use (21+) and medical cannabis sales through licensed dispensaries.`
      : isMed
      ? `${stateName} has a medical cannabis program only. Adult-use recreational sales are not legal. Patients with a qualifying condition and a state-issued card may purchase from licensed dispensaries.`
      : `Marijuana is not legal for retail sale in ${stateName}. Only federally-legal hemp and CBD products (under 0.3% THC) are sold.`,
  });
  faqs.push({
    q: `Where can I buy cannabis in ${stateName}?`,
    a: isHemp
      ? `${stateName} has no licensed cannabis dispensaries. Hemp and CBD products are sold at specialty stores listed on this page.`
      : `At any state-licensed dispensary. This page lists verified ${isRec ? 'adult-use and medical' : 'medical'} dispensaries in ${stateName}.`,
  });
  if (isRec) {
    faqs.push({
      q: `Do I need an ID to buy recreational cannabis in ${stateName}?`,
      a: `Yes. You must be 21 or older and present a valid government-issued photo ID. Dispensaries check ID at the door before you can enter the sales floor.`,
    });
  }
  if (isMed) {
    faqs.push({
      q: `How do I qualify for a medical cannabis card in ${stateName}?`,
      a: `${stateName}'s state health department publishes the list of qualifying conditions and the application process. A licensed physician must certify you. Once approved, you receive a state-issued patient card that lets you purchase at licensed medical dispensaries.`,
    });
  }
  faqs.push({
    q: `Can I use out-of-state identification at ${stateName} dispensaries?`,
    a: isRec
      ? `Any valid government-issued photo ID that proves you are 21+ is accepted at adult-use dispensaries — including out-of-state driver's licenses and passports.`
      : isMed
      ? `${stateName}'s medical program generally requires a ${stateName}-issued patient card. Some states have limited reciprocity for visiting medical patients; confirm with the dispensary before travel.`
      : `Hemp and CBD products do not require a cannabis card or specific ID beyond typical age verification (18+ or 21+ depending on the product).`,
  });
  faqs.push({
    q: `How are dispensaries on Dispensary.Reviews verified?`,
    a: `Listings are compiled from public business listings and licensing records. Confirm a store's license with the state regulator before you visit; store owners can claim and enrich their own listings.`,
  });
  return faqs;
}

function statePageHtml(stateCode, stateName, legalStatus, listings, typeFilter) {
  const SITE = 'https://dispensary.reviews';
  const typeLabelMap = { recreational: 'Recreational', medical: 'Medical', hemp: 'Hemp & CBD' };
  const typeNoun = typeFilter ? typeLabelMap[typeFilter] : '';
  // Canonical uses /dispensaries/ since /explore/ 308-redirects there and
  // the sitemap lists the /dispensaries/ form.
  const canonical = typeFilter
    ? `${SITE}/dispensaries/${stateCode.toLowerCase()}/${typeFilter}/`
    : `${SITE}/dispensaries/${stateCode.toLowerCase()}/`;
  const total = listings.length;
  const headlineNoun = typeFilter ? `${typeNoun} Cannabis Dispensaries` : 'Cannabis Dispensaries';
  const title = `${headlineNoun} in ${stateName} (${total}) — Dispensary.Reviews`;
  const legalNote = STATE_LEGAL_NOTE[legalStatus] || '';
  const desc = `Browse ${total.toLocaleString()} licensed ${typeNoun ? typeNoun.toLowerCase() + ' ' : ''}cannabis dispensaries in ${stateName} on an interactive map. ${legalNote.split('. ')[0]}.`;
  const ogImg = `${SITE}/img/u_owner.jpg`;
  const faqs = stateFaqs(stateName, legalStatus);

  // Breadcrumb + ItemList + FAQPage JSON-LD for AI/search citation
  const breadcrumbLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: `Dispensaries in ${stateName}`, item: `${SITE}/dispensaries/${stateCode.toLowerCase()}/` },
      ...(typeFilter ? [{ '@type': 'ListItem', position: 3, name: `${typeNoun} dispensaries`, item: canonical }] : []),
    ],
  };
  const itemListLd = {
    '@context': 'https://schema.org', '@type': 'ItemList',
    name: `${headlineNoun} in ${stateName}`,
    numberOfItems: total,
    itemListElement: listings.slice(0, 50).map((l, i) => ({
      '@type': 'ListItem', position: i + 1,
      url: `${SITE}/dispensary/${encodeURIComponent(l.slug)}/`,
      name: l.name,
    })),
  };
  const faqLd = {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faqs.map(f => ({
      '@type': 'Question', name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a },
    })),
  };

  // HowTo: rich-result "how to buy cannabis in <state>" card. Google renders
  // these as expandable step cards in SERP. We tailor the steps to the
  // state's legal status so the content matches reality.
  const howToSteps = (() => {
    if (legalStatus === 'rec') return [
      { name: 'Confirm you are 21 or older', text: `Adult-use cannabis sales in ${stateName} are restricted to customers 21 and over. Bring a valid government-issued photo ID; dispensaries check at the door.` },
      { name: 'Find a licensed dispensary near you', text: `Use the interactive map on this page or the dispensary cards below to find a state-licensed recreational dispensary in your part of ${stateName}.` },
      { name: 'Check the dispensary\u2019s hours before you go', text: 'Click into a listing to see opening hours and phone number. Hours vary by city and by weekday; many dispensaries close earlier on Sundays.' },
      { name: 'Bring cash and expect a short checkout line', text: 'Because of federal banking restrictions, most dispensaries are cash-preferred. Some accept debit via point-of-sale ATMs. Credit cards are rarely accepted at the counter.' },
      { name: 'Ask a budtender for guidance', text: 'Dispensary staff can recommend products based on your experience level, desired effect, and format preference (flower, pre-rolls, edibles, vape cartridges, concentrates).' },
      { name: 'Buy within the legal purchase limit', text: `Adults in ${stateName} may purchase a limited amount per transaction. The dispensary\u2019s point-of-sale system tracks state-mandated purchase caps to keep every sale compliant.` },
    ];
    if (legalStatus === 'med') return [
      { name: 'Confirm you qualify for a medical card', text: `${stateName}'s state health department publishes the list of qualifying medical conditions. Review the list to see whether your condition is covered.` },
      { name: 'Get certified by a licensed physician', text: `A doctor registered with ${stateName}\u2019s medical cannabis program must certify your qualifying condition. Many practices offer telehealth consultations.` },
      { name: 'Apply to the state registry', text: `Submit your physician certification plus personal documentation through the state health department\u2019s patient portal. Approval times vary by state, typically a few days to a few weeks.` },
      { name: 'Receive your medical cannabis card', text: 'Once approved, the state issues a physical or digital patient card. This card plus a valid photo ID is what grants access to licensed medical dispensaries.' },
      { name: 'Visit a licensed medical dispensary', text: `Use the map on this page to find a state-licensed medical dispensary in ${stateName}. The dispensary will verify your card against the state registry at check-in.` },
      { name: 'Consult with staff and buy within your card\u2019s limits', text: 'Medical dispensary staff (often pharmacists or certified cannabis counselors) will discuss dosage and product format. Purchase caps are set by your state and tracked by the dispensary\u2019s system.' },
    ];
    return [
      { name: 'Understand what hemp retailers in your state sell', text: `${stateName} does not permit adult-use or medical marijuana sales. Only federally-legal hemp-derived products (CBD, CBG, delta-8 where allowed) are sold, within the federal limits of 0.3% total THC and 0.4 milligrams of total THC per container.` },
      { name: 'Find a hemp or CBD retailer on this page', text: 'Browse the retailer map and list above. Hemp retailers do not require a card and generally do not have age restrictions beyond standard tobacco-adjacent rules (18+ or 21+ depending on product).' },
      { name: 'Ask for a Certificate of Analysis', text: 'Reputable hemp retailers keep third-party lab Certificates of Analysis (COAs) on file for each product batch, showing cannabinoid content and screening for contaminants. Ask to see one before buying.' },
      { name: 'Buy within hemp\u2019s federal limits', text: 'Products legally sold under federal hemp law must stay within 0.3% total THC by dry weight and, for finished products, 0.4 milligrams of total THC per container. Anything stronger would require a state cannabis license, which is not available in this state.' },
    ];
  })();
  const howToLd = {
    '@context': 'https://schema.org', '@type': 'HowTo',
    name: legalStatus === 'rec'
      ? `How to buy recreational cannabis in ${stateName}`
      : legalStatus === 'med'
        ? `How to buy medical cannabis in ${stateName}`
        : `How to buy hemp and CBD products in ${stateName}`,
    description: legalStatus === 'hemp'
      ? `A step-by-step guide to buying federally-legal hemp and CBD products at licensed retailers in ${stateName}.`
      : `A step-by-step guide to buying ${legalStatus === 'rec' ? 'recreational' : 'medical'} cannabis at state-licensed dispensaries in ${stateName}.`,
    step: howToSteps.map((s, i) => ({
      '@type': 'HowToStep',
      position: i + 1,
      name: s.name,
      text: s.text,
    })),
  };

  // Mirror the SPA's rcard HTML so SSR output looks visually identical to the
  // SPA-rendered /explore/<state>/<type>/ view. Same classes, same structure.
  const typeLabel = (l) => {
    const t = [];
    const f = typeFlags(l);
    if (f.rec) t.push('Recreational');
    if (f.med) t.push('Medical');
    if (!t.length) t.push('Dispensary');
    return t.join(' · ');
  };
  // Picks a stock placeholder when a listing has no image or a broken
  // external URL. Mirrors the SPA's stock() logic so SSR cards look
  // visually identical to SPA-rendered cards.
  const CLOUD = 'ubydg0t9';
  const stockImg = (l) => {
    let h = 7;
    const s = String(l.slug || l.name || '');
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    const isHempOnly = l.retailType === 'hemp_cbd';
    const tok = isHempOnly ? ('h' + (1 + h % 8)) : (h % 3 === 0 ? ('p' + (1 + h % 8)) : ('s' + (1 + h % 10)));
    return `https://res.cloudinary.com/${CLOUD}/image/fetch/f_auto,q_auto,w_480/https://dispensary.reviews/img/${tok}.jpg`;
  };
  // A stored featuredImage is used only when it is an https URL. Anything
  // else (http mixed content, relative path, empty, null) falls back to a
  // stock placeholder so cards never render with a broken image icon.
  const safeImg = (l) => {
    const f = l.featuredImage;
    if (typeof f === 'string' && f.startsWith('https://')) return f;
    return stockImg(l);
  };
  const cardsHtml = listings.slice(0, 60).map(l => {
    const img = `<img src="${esc(safeImg(l))}" alt="${esc(l.name)}" loading="lazy" onerror="this.onerror=null;this.src='${esc(stockImg(l))}'">`;
    const tierBadge = l.featureTier === 'premium' ? '<svg class="chk" width="14" height="14" viewBox="0 0 24 24" fill="#026873"><path d="M9 16.2 4.8 12l-1.4 1.4L9 19 21 7l-1.4-1.4z"/></svg>' : '';
    return `<a class="rcard" href="/dispensary/${encodeURIComponent(l.slug)}/" data-id="${esc(l.slug)}"><div class="im">${img}</div><div class="nm"><h3>${esc(l.name)}</h3>${tierBadge}</div><div class="meta"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 10c0 6-8 11-8 11s-8-5-8-11a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="2.7"/></svg>${esc([l.city, l.state].filter(Boolean).join(', '))}</div><div class="meta"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 9h18v12H3zM2 9l3-6h14l3 6"/></svg>${esc(typeLabel(l))}</div></a>`;
  }).join('');

  const faqsHtml = faqs.map(f =>
    `<details class="ep-faq"><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`
  ).join('');

  const mapCoords = listings.filter(l => l.lat && l.lon).slice(0, 100);
  const mapData = JSON.stringify(mapCoords.map(l => ({ s: l.slug, n: l.name, c: l.city, la: l.lat, lo: l.lon, p: l.featureTier === 'premium' ? 1 : 0 })));

  // Build state options with the current state selected.
  const stateOpts = Object.entries(STATE_NAMES).sort((a, b) => a[1].localeCompare(b[1]))
    .map(([code, name]) => `<option value="${code}" ${code === stateCode ? 'selected' : ''}>${esc(name)}</option>`).join('');

  return `<!doctype html>
<html lang="en">
<head>
${_CHROME.GTM_HEAD}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(desc)}">
<meta name="robots" content="index, follow, max-image-preview:large">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${ogImg}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/css/chrome.css">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>
<script type="application/ld+json">${JSON.stringify(itemListLd)}</script>
<script type="application/ld+json">${JSON.stringify(faqLd)}</script>
<script type="application/ld+json">${JSON.stringify(howToLd)}</script>
<style>
:root{--ink:#333121;--teal:#026873;--navy:#023E73;--gold:#FFBE0B;--gray7:#374151;--line:#e5e7eb}
*{box-sizing:border-box}
body{margin:0;font:16px/1.5 Inter,system-ui,sans-serif;color:var(--ink);background:#fff}
a{color:inherit}
/* Filter bar — mirrors the SPA's .fbar */
.fbar{position:sticky;top:0;z-index:40;background:#fff;border-bottom:1px solid var(--line)}
.fbar .in{display:flex;align-items:center;gap:10px;padding:14px clamp(16px,1.75vw,28px);overflow-x:auto;scrollbar-width:none}
.fbar .in::-webkit-scrollbar{display:none}
.fpill{position:relative;flex:none}
.fpill select{appearance:none;height:36px;border:.8px solid var(--ink);border-radius:12px;padding:0 36px 0 18px;font:500 15px Inter;color:var(--ink);background:#fff;cursor:pointer;outline:0}
.fpill.on select{border:1.6px solid var(--teal);color:var(--teal);background:#eef6f7}
.fpill svg{position:absolute;right:13px;top:50%;transform:translateY(-50%);width:12px;height:12px;pointer-events:none}
.reset{font:600 11px Inter;color:var(--teal);text-decoration:underline;padding-left:8px;flex:none;background:transparent;border:0;cursor:pointer}
.sortw{margin-left:auto;display:flex;align-items:center;gap:8px;font:600 11px Inter;color:var(--ink);flex:none}
/* Two-column layout — mirrors the SPA's .res + .lft + .mapc */
.res{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start;min-height:calc(100vh - 150px)}
.res .lft{padding:22px clamp(16px,1.75vw,28px) 40px}
.res h2.t{font:700 20px/28px Inter;color:var(--ink);margin:0 0 8px}
.note{background:#f4f8f8;border-radius:12px;padding:12px 16px;font-size:13px;color:var(--gray7);margin:12px 0 0}
.note b{color:var(--ink)}
.pill{display:inline-block;font:600 11px Inter;padding:3px 8px;border-radius:999px;margin-right:4px}
.p-rec{background:#e3f1ee;color:#03594f}.p-med{background:#e5eef8;color:var(--navy)}.p-hemp{background:#f6efd9;color:#7a5b06}
.rgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px 14px;margin:16px 0 30px}
.rcard{display:block;text-decoration:none;color:inherit}
.rcard .im{aspect-ratio:1;border-radius:16px;overflow:hidden;background:linear-gradient(135deg,#eef2f1,#f6f7f5)}
.rcard .im img{width:100%;height:100%;object-fit:cover;transition:filter .3s;display:block}
.rcard:hover .im img{filter:brightness(.88)}
.rcard .nm{display:flex;align-items:center;gap:6px;margin:12px 0 6px}
.rcard h3{font:600 15px/22px Inter;color:#000;margin:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rcard .meta{display:flex;align-items:center;gap:6px;color:var(--gray7);font-size:13px;margin-top:4px}
.rcard .meta svg{flex:none}
.mapc{position:sticky;top:64px;align-self:start;height:calc(100vh - 64px);background:#eceae6;overflow:hidden}
/* Legal note + FAQ below the fold, under the lft column */
.ep-legal{background:#fff8e4;border:1px solid #d8b35a;border-radius:10px;padding:14px 18px;margin:18px 0 0;font-size:14px;color:#4a3a00}
.ep-faqwrap{margin:30px 0 20px;padding:20px 0 0;border-top:1px solid var(--line)}
.ep-faqwrap h2{font:700 20px Inter;color:var(--ink);margin:0 0 14px}
.ep-faq{border-bottom:1px solid var(--line);padding:14px 0}
.ep-faq summary{cursor:pointer;font:600 15px Inter;color:var(--ink)}
.ep-faq p{color:var(--gray7);margin:10px 0 0;font-size:14px;line-height:1.6}
.empty{color:var(--gray7);padding:40px 0;text-align:center}
.dr-crumb{font-size:13px;color:#71716b;padding:12px clamp(16px,1.75vw,28px)}
.dr-crumb a{color:#71716b;text-decoration:none}
@media(max-width:1023px){.res{grid-template-columns:1fr}.res .mapc{display:none}}
@media(max-width:760px){.rgrid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:480px){.rgrid{grid-template-columns:1fr}}
</style>
</head>
<body>
<!-- Google Tag Manager (noscript) -->
<noscript><iframe src="https://www.googletagmanager.com/ns.html?id=GTM-NLF2D736" height="0" width="0" style="display:none;visibility:hidden"></iframe></noscript>
${HEADER_HTML}
<nav class="dr-crumb"><a href="/">Home</a> / <a href="/explore/">Explore</a> / <a href="/explore/${stateCode.toLowerCase()}/">${esc(stateName)}</a>${typeFilter ? ' / ' + esc(typeNoun) : ''}</nav>
<div class="fbar">
<div class="in">
<div class="fpill on"><select onchange="var v=this.value;location.href=v?'/explore/'+v.toLowerCase()+'/${typeFilter ? typeFilter + '/' : ''}':'/explore/'"><option value="">All states</option>${stateOpts}</select>
<svg viewBox="0 0 12 12"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></div>
<div class="fpill${typeFilter ? ' on' : ''}"><select onchange="var v=this.value;location.href=v?'/explore/${stateCode.toLowerCase()}/'+v+'/':'/explore/${stateCode.toLowerCase()}/'"><option value="">All types</option><option value="recreational"${typeFilter === 'recreational' ? ' selected' : ''}>Recreational</option><option value="medical"${typeFilter === 'medical' ? ' selected' : ''}>Medical</option><option value="hemp"${typeFilter === 'hemp' ? ' selected' : ''}>Hemp &amp; CBD</option></select>
<svg viewBox="0 0 12 12"><path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" stroke-width="1.5"/></svg></div>
<a class="reset" href="/explore/">Reset</a>
</div>
</div>
<div class="res">
<div class="lft">
<h2 class="t">${esc(headlineNoun)} in ${esc(stateName)} (${total.toLocaleString()})</h2>
${legalNote ? `<div class="note"><b>${esc(stateName)}:</b> ${esc(legalNote)}</div>` : ''}
<div class="rgrid">${cardsHtml || '<p class="empty">No dispensaries listed yet. Check back soon.</p>'}</div>
${total > 60 ? `<p class="empty" style="padding:10px 0"><a href="/explore/?state=${esc(stateCode)}" style="color:var(--teal);font-weight:600;text-decoration:none">See all ${total.toLocaleString()} ${esc(stateName)} dispensaries on the interactive map &rarr;</a></p>` : ''}
<div class="ep-faqwrap">
<h2>Frequently asked questions about cannabis in ${esc(stateName)}</h2>
${faqsHtml}
</div>
</div>
<div class="mapc" id="sp-map" aria-label="Map of ${esc(stateName)} dispensaries"></div>
</div>
${footerHtml()}
${mapCoords.length ? `<script src="/vendor/leaflet/leaflet.js" defer></script>
<script>
(function(){
  var DATA=${mapData};
  var tryMap=function(){
    if(typeof L==='undefined'){ return setTimeout(tryMap,80); }
    try{L.Icon.Default.prototype.options.imagePath='/vendor/leaflet/images/';}catch(e){}
    var m=document.getElementById('sp-map'); if(!m) return;
    var map=L.map(m,{scrollWheelZoom:false});
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{attribution:'\u00a9 OpenStreetMap contributors',maxZoom:19}).addTo(map);
    var bounds=[];
    DATA.forEach(function(x){
      if(!x.la||!x.lo) return;
      L.marker([x.la,x.lo]).addTo(map).bindPopup('<a href="/dispensary/'+encodeURIComponent(x.s)+'/" style="color:#026873;font-weight:600">'+x.n+'</a><br><small>'+x.c+'</small>');
      bounds.push([x.la,x.lo]);
    });
    if(bounds.length) map.fitBounds(bounds,{padding:[30,30]});
  };
  tryMap();
})();
</script>` : ''}
</body>
</html>`;
}

async function renderStatePage(stateCode, res, typeFilter) {
  const code = stateCode.toUpperCase();
  const stateName = STATE_NAMES[code];
  if (!stateName) {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end('<!doctype html><title>State not found</title><h1>State not found</h1>');
  }
  const d = await db();
  // Pull every published listing for the state. Keep payload small.
  // Closed stores and hemp/CBD retail kept in this collection are not licensed
  // dispensaries, so they stay off the state directory.
  const query = { state: code, closedAt: { $exists: false }, retailType: { $ne: 'hemp_cbd' } };
  if (typeFilter === 'recreational') query.isRecreational = true;
  else if (typeFilter === 'medical') query.isMedical = true;
  // (hemp has no dedicated flag in Mongo; the SPA layer handles it from data.js.)
  let listings = await d.collection('listings').find(
    query,
    { projection: {
      slug: 1, name: 1, city: 1, state: 1, lat: 1, lon: 1,
      featuredImage: 1, mainTag: 1, isMedical: 1, isRecreational: 1, featureTier: 1,
    } }
  ).limit(500).toArray();

  // Order: paid tiers first (so they show at the top of the grid), then alpha.
  const tierRank = (t) => (t === 'premium' ? 0 : t === 'select' ? 1 : 2);
  listings.sort((a, b) => tierRank(a.featureTier) - tierRank(b.featureTier) || String(a.name || '').localeCompare(String(b.name || '')));

  // Derive legal status from presence of medical/recreational listings.
  const hasRec = listings.some(l => l.isRecreational);
  const hasMed = listings.some(l => l.isMedical);
  const legalStatus = hasRec ? 'rec' : hasMed ? 'med' : 'hemp';

  res.statusCode = 200;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=0, must-revalidate, s-maxage=300, stale-while-revalidate=1800');
  res.end(statePageHtml(code, stateName, legalStatus, listings, typeFilter));
}

// ---------------------------------------------------------------------------
// /guides/<state>/how-to-buy/ — standalone HowTo rich-result pages. Each page
// is a tight, step-by-step guide whose only job is to carry the HowTo JSON-LD
// Google needs to render expandable step cards in SERP for "how to buy weed
// in <state>" queries. Independently indexable, links back to the directory.
// ---------------------------------------------------------------------------

function howToStepsFor(stateName, legalStatus) {
  // Step text written at ~40-50 words each for LLM passage-level citability
  // (Perplexity and Google AI Overviews surface self-contained passages).
  // Avoids naming specific regulators — see CLAUDE.md verification rule;
  // a regulator-citation pass requires per-state WebSearch verification
  // before any URL or program name ships to a published page.
  if (legalStatus === 'rec') return [
    { name: 'Confirm you are 21 or older', text: `Adult-use cannabis sales in ${stateName} are restricted to customers 21 and over. Bring a valid government-issued photo ID; every licensed dispensary verifies age at the door before you can enter the sales floor, and again at checkout.` },
    { name: 'Find a licensed dispensary near you', text: `Use the Dispensary.Reviews ${stateName} directory to find a recreational dispensary in your city, then confirm its license with the state cannabis regulator before you buy.` },
    { name: 'Check the dispensary\u2019s hours before you go', text: `Open the listing on Dispensary.Reviews to see current hours, phone number and amenities. Hours vary by city and by weekday in ${stateName}; many dispensaries close earlier on Sundays and on state holidays, so confirm before you drive.` },
    { name: 'Bring cash and expect a short checkout line', text: 'Because cannabis remains federally illegal, most dispensaries are cash-preferred and cannot process standard credit cards. Many stores keep a point-of-sale ATM in the lobby for debit withdrawals; bringing cash skips the fee and the line.' },
    { name: 'Ask a budtender for guidance', text: `${stateName} dispensary staff ("budtenders") are trained to recommend products by experience level, desired effect and format (flower, pre-rolls, vape cartridges, edibles, concentrates, topicals). First-time buyers should name their tolerance explicitly so dosing is appropriate.` },
    { name: 'Buy within the legal purchase limit', text: `Adults in ${stateName} may purchase only up to the state-mandated transaction limit. Every licensed dispensary's point-of-sale system is tied to the state seed-to-sale tracking system, which blocks over-limit purchases automatically.` },
  ];
  if (legalStatus === 'med') return [
    { name: 'Confirm you qualify for a medical card', text: `Medical cannabis in ${stateName} is regulated by the state cannabis authority, which publishes the official list of qualifying medical conditions. Review that list to confirm your diagnosis is covered before scheduling a physician certification visit.` },
    { name: 'Get certified by a licensed physician', text: `A physician registered with the state medical cannabis program must certify your qualifying condition. Many ${stateName} practices offer telehealth consultations; the certification itself does not grant access to dispensaries — it is step one of the registry application.` },
    { name: 'Apply to the state registry', text: `Submit your physician certification plus personal documentation through the state's patient portal. Approval times in ${stateName} vary from a few days to a few weeks depending on backlog and submission completeness.` },
    { name: 'Receive your medical cannabis card', text: `Once approved, the state issues a physical or digital patient card. That card plus a valid government-issued photo ID is what grants access to licensed ${stateName} medical dispensaries at check-in.` },
    { name: 'Visit a licensed medical dispensary', text: `Use the Dispensary.Reviews ${stateName} directory to find a state-licensed medical dispensary. The dispensary will verify your card against the state registry at check-in; unlicensed operators cannot pull that verification.` },
    { name: 'Consult with staff and buy within your card\u2019s limits', text: `${stateName} medical dispensary staff — often pharmacists or certified cannabis counselors — discuss dosage and product format. Purchase caps for medical cardholders are set by the state and tracked by the dispensary's point-of-sale system.` },
  ];
  return [
    { name: 'Understand what hemp retailers in your state sell', text: `${stateName} does not currently permit adult-use or medical marijuana sales. Only federally legal hemp products may be sold: within 0.3% total THC by dry weight and, for finished products, 0.4 milligrams of total THC per container.` },
    { name: 'Find a hemp or CBD retailer near you', text: `Use the Dispensary.Reviews ${stateName} retailer directory to find a nearby shop. Hemp retailers in ${stateName} do not require a cannabis card; standard tobacco-adjacent age rules apply (18+ or 21+ depending on product type).` },
    { name: 'Ask for a Certificate of Analysis', text: `Reputable ${stateName} hemp retailers keep third-party lab Certificates of Analysis (COAs) on file for every product batch, showing cannabinoid content and screening for pesticides, heavy metals and residual solvents. Ask to see the COA before buying.` },
    { name: 'Buy within hemp\u2019s federal limits', text: `Hemp products legally sold in ${stateName} must stay within 0.3% total THC by dry weight and, for finished products, 0.4 milligrams of total THC per container. Anything stronger would require a state cannabis license, which ${stateName} does not currently issue for adult-use retail.` },
  ];
}

// FAQ tail for the HowTo page — long-tail queries LLMs surface for each state.
function howToFaqsFor(stateName, legalStatus) {
  if (legalStatus === 'rec') return [
    { q: `Can tourists buy cannabis in ${stateName}?`, a: `Yes. ${stateName} recreational cannabis is sold to any adult 21+ with a valid government-issued photo ID, regardless of state of residence. Out-of-state driver's licenses and passports are accepted at licensed dispensaries.` },
    { q: `Do ${stateName} dispensaries take credit cards?`, a: `Most do not. Federal banking restrictions make credit card acceptance rare; the majority of licensed ${stateName} dispensaries are cash-preferred, with many offering point-of-sale ATMs for debit withdrawals.` },
    { q: `Is public cannabis consumption allowed in ${stateName}?`, a: `No. Public consumption of cannabis — on sidewalks, in parks, in vehicles — is prohibited statewide in ${stateName}. Consumption must happen on private property with the owner's permission, or in licensed social-consumption lounges where state and local law allow.` },
    { q: `Can I drive after visiting a dispensary in ${stateName}?`, a: `Driving under the influence of cannabis is illegal in ${stateName} and enforced through impaired-driving statutes. Transport purchased cannabis in a sealed, unopened container and never consume in a vehicle, even as a passenger.` },
  ];
  if (legalStatus === 'med') return [
    { q: `How do I get a ${stateName} medical cannabis card?`, a: `A physician registered with the state medical cannabis program must certify a qualifying condition, after which you apply to the state patient registry. Approval generally takes a few days to a few weeks.` },
    { q: `Can out-of-state medical cannabis cards be used at ${stateName} dispensaries?`, a: `Reciprocity rules vary. Some medical-only states honor out-of-state patient cards; others require a ${stateName}-issued card. Always confirm with the dispensary before travel.` },
    { q: `Are there purchase limits for medical cardholders in ${stateName}?`, a: `Yes. State law sets a maximum quantity per transaction and per time window for every medical patient. The dispensary's point-of-sale system enforces that limit automatically at checkout.` },
    { q: `Do ${stateName} medical dispensaries take insurance?`, a: `No. Medical cannabis is not covered by health insurance in ${stateName} because it remains federally illegal. All purchases are out-of-pocket.` },
  ];
  return [
    { q: `Is recreational marijuana legal in ${stateName}?`, a: `No. ${stateName} does not currently license adult-use or medical marijuana retail. Only federally-legal hemp-derived products (CBD, CBG, delta-8 where state law allows) are sold.` },
    { q: `How do I know a hemp product is legal in ${stateName}?`, a: `Under federal law since December 11, 2026, hemp products must stay within 0.3% total THC by dry weight and, for finished products, 0.4 milligrams of total THC per container. Good products also carry a Certificate of Analysis from a third-party lab. Ask the retailer for the COA before purchase.` },
    { q: `Can I buy delta-8 THC in ${stateName}?`, a: `State rules on delta-8 THC vary and change frequently. Confirm with the retailer whether a given product is currently legal in ${stateName}; the Certificate of Analysis should document the cannabinoid profile.` },
    { q: `Is hemp or CBD safe for pets?`, a: `Some hemp retailers stock pet-formulated CBD. These products should carry their own Certificate of Analysis and be dosed per a veterinarian's guidance — not scaled down from a human dose.` },
  ];
}

// State legal-status map, as of 2026-12. Keep this current when a state
// flips (e.g. NC and SC are hemp-only today but have active bills). Source:
// Mongo's isRecreational/isMedical flags are unreliable (all default false),
// so we hardcode here from the state cannabis regulator websites.
const STATE_LEGAL = {
  AK:'rec', AL:'med', AR:'med', AZ:'rec', CA:'rec', CO:'rec', CT:'rec', DC:'rec',
  DE:'rec', FL:'med', GA:'hemp', HI:'med', IA:'med', ID:'hemp', IL:'rec', IN:'hemp',
  KS:'hemp', KY:'med', LA:'med', MA:'rec', MD:'rec', ME:'rec', MI:'rec', MN:'rec',
  MO:'rec', MS:'med', MT:'rec', NC:'hemp', ND:'med', NE:'hemp', NH:'med', NJ:'rec',
  NM:'rec', NV:'rec', NY:'rec', OH:'rec', OK:'med', OR:'rec', PA:'med', RI:'rec',
  SC:'hemp', SD:'med', TN:'hemp', TX:'med', UT:'med', VA:'rec', VT:'rec', WA:'rec',
  WI:'hemp', WV:'med', WY:'hemp',
};

// Primary regulator URL per state, each one WebSearch-verified against the
// state's own domain in Dec 2026. For states where cultivation moved to USDA
// (IN, KS, NC, WI), this points to the state page that still carries the
// consumer-facing information. URLs rot — re-verify when editing.
const STATE_REGULATOR = {
  AK:'https://www.commerce.alaska.gov/web/amco/',
  AL:'https://cannabis.alabama.gov/',
  AR:'https://www.dfa.arkansas.gov/office/medical-marijuana-commission/',
  AZ:'https://www.azdhs.gov/licensing/medical-marijuana/',
  CA:'https://cannabis.ca.gov/',
  CO:'https://med.colorado.gov/',
  CT:'https://portal.ct.gov/cannabis/',
  DC:'https://abca.dc.gov/',
  DE:'https://omc.delaware.gov/',
  FL:'https://knowthefactsmmj.com/',
  GA:'https://www.gmcc.ga.gov/',
  HI:'https://health.hawaii.gov/medicalcannabis/',
  IA:'https://hhs.iowa.gov/omc/',
  ID:'https://agri.idaho.gov/fsma-hemp-hops/hemp/',
  IL:'https://idfpr.illinois.gov/profs/adultusecan.html',
  IN:'https://oisc.purdue.edu/hemp/',
  KS:'https://www.agriculture.ks.gov/divisions-programs/plant-protection-weed-control/industrial-hemp',
  KY:'https://kymedcan.ky.gov/',
  LA:'https://ldh.la.gov/page/Cannabis',
  MA:'https://masscannabiscontrol.com/',
  MD:'https://cannabis.maryland.gov/',
  ME:'https://www.maine.gov/dafs/ocp/',
  MI:'https://www.michigan.gov/cra',
  MN:'https://mn.gov/ocm/',
  MO:'https://health.mo.gov/cannabis',
  MS:'https://mmcp.ms.gov/',
  MT:'https://mtrevenue.gov/cannabis/',
  NC:'https://www.ncagr.gov/divisions/plant-industry/plant-industry-hemp-nc',
  ND:'https://www.hhs.nd.gov/mm/patients',
  NE:'https://nda.nebraska.gov/hemp/',
  NH:'https://www.dhhs.nh.gov/programs-services/population-health/therapeutic-cannabis',
  NJ:'https://www.nj.gov/cannabis/',
  NM:'https://www.rld.nm.gov/cannabis/',
  NV:'https://ccb.nv.gov/',
  NY:'https://cannabis.ny.gov/',
  OH:'https://com.ohio.gov/divisions-and-programs/cannabis-control',
  OK:'https://oklahoma.gov/omma.html',
  OR:'https://www.oregon.gov/olcc/marijuana/',
  PA:'https://www.pa.gov/agencies/health/programs/medical-marijuana.html',
  RI:'https://ccc.ri.gov/',
  SC:'https://scda.sc.gov/programs-services/hemp-farming/',
  SD:'https://doh.sd.gov/programs/medical-cannabis',
  TN:'https://www.tn.gov/agriculture/farms/hemp-industry.html',
  TX:'https://www.dps.texas.gov/section/compassionate-use-program',
  UT:'https://cannabis.utah.gov/',
  VA:'https://www.cca.virginia.gov/',
  VT:'https://ccb.vermont.gov/',
  WA:'https://lcb.wa.gov/mjlaws-rules/marijuana-laws-and-rules',
  WI:'https://datcp.wi.gov/Pages/Programs_Services/Hemp.aspx',
  WV:'https://omc.wv.gov/',
  WY:'https://agriculture.wy.gov/hemp-program',
};


// Markdown variant of the HowTo page — served at
// /guides/<xx>/how-to-buy.md so AI crawlers (GPTBot, ClaudeBot,
// Perplexity, etc.) can ingest the content without parsing HTML.
// Same facts, same byline, Dispensary.Reviews branding preserved.
function renderHowToGuideMarkdown(stateCode, res) {
  const code = stateCode.toUpperCase();
  const stateName = STATE_NAMES[code];
  if (!stateName) {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/plain; charset=utf-8');
    return res.end('State not found');
  }
  const legalStatus = STATE_LEGAL[code] || 'hemp';
  const steps = howToStepsFor(stateName, legalStatus);
  const faqs = howToFaqsFor(stateName, legalStatus);
  const title = legalStatus === 'rec'
    ? `How to buy recreational cannabis in ${stateName}`
    : legalStatus === 'med'
      ? `How to buy medical cannabis in ${stateName}`
      : `How to buy hemp and CBD products in ${stateName}`;
  const description = legalStatus === 'hemp'
    ? `A step-by-step guide to buying federally-legal hemp and CBD products at licensed retailers in ${stateName}.`
    : `A step-by-step guide to buying ${legalStatus === 'rec' ? 'recreational' : 'medical'} cannabis at state-licensed dispensaries in ${stateName}.`;
  const canonical = `https://dispensary.reviews/guides/${code.toLowerCase()}/how-to-buy/`;
  const directoryUrl = `https://dispensary.reviews/dispensaries/${code.toLowerCase()}/`;
  const md = [
    `# ${title}`,
    '',
    `> ${description}`,
    '',
    'Published by Dispensary.Reviews. Last updated December 25, 2026.',
    '',
    `Canonical URL: ${canonical}`,
    '',
    '## Steps',
    '',
    ...steps.map((s, i) => `### ${i + 1}. ${s.name}\n\n${s.text}\n`),
    '## Frequently asked questions',
    '',
    ...faqs.flatMap(f => [`### ${f.q}`, '', f.a, '']),
    '## Related',
    '',
    `- [Browse every licensed dispensary in ${stateName}](${directoryUrl})`,
    '- [How Dispensary.Reviews sources listings](https://dispensary.reviews/about/)',
    '',
    '---',
    '',
    `Primary regulator for ${stateName}: ${STATE_REGULATOR[code] || ''}`.trim(),
    '',
    'Source: Dispensary.Reviews, a national cannabis dispensary directory from Mystic Ventures, LLC. Confirm a store\'s license with the state cannabis regulator.',
  ].join('\n');
  res.statusCode = 200;
  res.setHeader('content-type', 'text/markdown; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=0, must-revalidate, s-maxage=86400, stale-while-revalidate=604800');
  res.setHeader('x-robots-tag', 'all');
  res.end(md);
}

async function renderHowToGuidePage(stateCode, res) {
  const code = stateCode.toUpperCase();
  const stateName = STATE_NAMES[code];
  if (!stateName) {
    res.statusCode = 404;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    return res.end('<!doctype html><title>State not found</title><h1>State not found</h1>');
  }
  const legalStatus = STATE_LEGAL[code] || 'hemp';
  const steps = howToStepsFor(stateName, legalStatus);
  const faqs = howToFaqsFor(stateName, legalStatus);
  const title = legalStatus === 'rec'
    ? `How to buy recreational cannabis in ${stateName}`
    : legalStatus === 'med'
      ? `How to buy medical cannabis in ${stateName}`
      : `How to buy hemp and CBD products in ${stateName}`;
  const description = legalStatus === 'hemp'
    ? `A step-by-step guide to buying federally-legal hemp and CBD products at licensed retailers in ${stateName}.`
    : `A step-by-step guide to buying ${legalStatus === 'rec' ? 'recreational' : 'medical'} cannabis at state-licensed dispensaries in ${stateName}.`;
  const canonical = `https://dispensary.reviews/guides/${code.toLowerCase()}/how-to-buy/`;
  const directoryUrl = `/dispensaries/${code.toLowerCase()}/`;
  // Template publication date. Content is generated from a shared template
  // that applies to every state; advance when the template itself is edited.
  const publishedIso = '2026-12-25';
  const publishedPretty = 'December 25, 2026';
  const howToLd = {
    '@context': 'https://schema.org', '@type': 'HowTo', name: title, description,
    step: steps.map((s, i) => ({ '@type': 'HowToStep', position: i + 1, name: s.name, text: s.text })),
  };
  // Article schema — gives LLMs author + dates + reviewer to anchor citations.
  const articleLd = {
    '@context': 'https://schema.org', '@type': 'Article',
    headline: title, description,
    datePublished: publishedIso, dateModified: publishedIso,
    author: { '@type': 'Organization', name: 'Dispensary.Reviews', url: 'https://dispensary.reviews/about/' },
    publisher: { '@type': 'Organization', name: 'Dispensary.Reviews', url: 'https://dispensary.reviews/', logo: { '@type': 'ImageObject', url: 'https://dispensary.reviews/img/logo.svg' } },
    mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
    isAccessibleForFree: true,
    inLanguage: 'en-US',
  };
  const faqLd = {
    '@context': 'https://schema.org', '@type': 'FAQPage',
    mainEntity: faqs.map(f => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })),
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: 'https://dispensary.reviews/' },
      { '@type': 'ListItem', position: 2, name: `${stateName} dispensaries`, item: `https://dispensary.reviews${directoryUrl}` },
      { '@type': 'ListItem', position: 3, name: 'How to buy', item: canonical },
    ],
  };
  // Per-step inline SVG icons (keeping the whole page self-contained; no extra
  // icon font request). Map each step by index to a sensible glyph.
  const stepIcons = {
    rec: ['badge', 'pin', 'clock', 'wallet', 'chat', 'scale'],
    med: ['badge', 'stethoscope', 'form', 'card', 'pin', 'chat'],
    hemp: ['leaf', 'pin', 'doc', 'scale'],
  }[legalStatus];
  const iconSvg = (kind) => ({
    badge: '<path d="M12 2 4 6v6c0 5 3.5 9.5 8 10 4.5-.5 8-5 8-10V6l-8-4Z"/>',
    pin: '<path d="M20 10c0 6-8 11-8 11s-8-5-8-11a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    wallet: '<path d="M20 7H5a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h15V7Z"/><circle cx="16" cy="13" r="1.5"/>',
    chat: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10Z"/>',
    scale: '<path d="M12 3v18M6 7l-3 7a3 3 0 1 0 6 0L6 7Zm12 0-3 7a3 3 0 1 0 6 0l-3-7Z"/>',
    stethoscope: '<path d="M6 3v6a4 4 0 0 0 8 0V3M10 13v3a4 4 0 0 0 8 0v-2"/><circle cx="18" cy="12" r="2"/>',
    form: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
    card: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M3 10h18"/>',
    leaf: '<path d="M11 20A7 7 0 0 1 4 13c0-6 5-10 11-11 0 7-3 12-4 18Z"/>',
    doc: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Z"/><path d="M14 3v6h6M8 13h8M8 17h5"/>',
  }[kind] || '<circle cx="12" cy="12" r="9"/>');

  const stepsHtml = steps.map((s, i) => `
    <article class="htg-step">
      <header><span class="htg-ico"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${iconSvg(stepIcons[i])}</svg></span><h2>${i + 1}. ${esc(s.name)}</h2></header>
      <p>${esc(s.text)}</p>
    </article>`).join('');

  const checklistItems = (() => {
    if (legalStatus === 'rec') return [
      'Valid government-issued photo ID (21+)',
      'Cash or debit card for in-store ATM',
      'Confirm weekday or Sunday store hours',
    ];
    if (legalStatus === 'med') return [
      `Valid ${stateName} medical cannabis card plus photo ID`,
      'Cash or debit card for in-store ATM',
      'Confirm weekday or Sunday store hours',
    ];
    return [
      'Photo ID if the retailer sells age-restricted hemp products',
      'A moment to ask for the product\u2019s Certificate of Analysis',
      'Confirm weekday or Sunday store hours',
    ];
  })();
  const checklistHtml = checklistItems.map(t => `<li><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/></svg><span>${esc(t)}</span></li>`).join('');

  const sidebarLede = legalStatus === 'rec'
    ? `Browse verified ${stateName} recreational dispensaries with hours, phone numbers, amenities, and accepted payment methods.`
    : legalStatus === 'med'
      ? `Browse verified ${stateName} medical dispensaries with hours, phone numbers, amenities, and accepted payment methods.`
      : `Browse verified ${stateName} hemp and CBD retailers with hours, phone numbers, and store details.`;

  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc((title + ' \u00b7 Dispensary.Reviews').length <= 60 ? title + ' \u00b7 Dispensary.Reviews' : title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
${_CHROME.HEAD_TAGS}
${_CHROME.GTM_HEAD}
<script type="application/ld+json">${JSON.stringify(howToLd)}</script>
<script type="application/ld+json">${JSON.stringify(articleLd)}</script>
<script type="application/ld+json">${JSON.stringify(faqLd)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>
<style>
.htg-hero{background:#04396C;color:#fff;padding:48px 0}
.htg-hero .wrap{max-width:1180px;margin:0 auto;padding:0 24px}
.htg-crumb{display:flex;flex-wrap:wrap;align-items:center;gap:8px;font-size:14px;color:#cfdcf2;margin-bottom:20px}
.htg-crumb a{color:#cfdcf2;text-decoration:none}
.htg-crumb a:hover{color:#fff;text-decoration:underline}
.htg-crumb span.sep{opacity:.5}
.htg-crumb .cur{color:#fff;font-weight:600}
.htg-hero h1{font-size:36px;line-height:1.15;margin:0 0 12px;max-width:760px;letter-spacing:-.02em;font-weight:700}
.htg-hero p.lede{font-size:18px;line-height:1.5;color:#cfdcf2;margin:0;max-width:720px}
@media (max-width:640px){.htg-hero{padding:32px 0}.htg-hero h1{font-size:28px}.htg-hero p.lede{font-size:16px}}
.htg-body{background:#f8fafc;padding:48px 0}
.htg-body .wrap{max-width:1180px;margin:0 auto;padding:0 24px;display:grid;grid-template-columns:2fr 1fr;gap:32px;align-items:start}
@media (max-width:900px){.htg-body .wrap{grid-template-columns:1fr}}
.htg-steps{display:flex;flex-direction:column;gap:14px}
.htg-step{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:22px 24px;display:flex;flex-direction:column;gap:10px}
.htg-step header{display:flex;align-items:center;gap:14px}
.htg-ico{display:inline-flex;align-items:center;justify-content:center;width:40px;height:40px;border-radius:999px;background:#e6f4f5;color:#026873;flex:0 0 auto}
.htg-ico svg{width:20px;height:20px}
.htg-step h2{margin:0;font-size:18px;line-height:1.3;color:#111827;font-weight:600}
.htg-step p{margin:0;font-size:15px;line-height:1.55;color:#4b5563}
.htg-aside{display:flex;flex-direction:column;gap:20px;position:sticky;top:96px}
@media (max-width:900px){.htg-aside{position:static}}
.htg-cta{background:#026873;color:#fff;border-radius:16px;padding:28px}
.htg-cta h3{margin:0 0 8px;font-size:20px;line-height:1.3;font-weight:600;color:#fff}
.htg-cta p{margin:0 0 20px;font-size:14px;line-height:1.5;color:#cff8ff}
.htg-cta a{display:flex;align-items:center;justify-content:center;gap:8px;padding:12px 18px;background:#fff;color:#026873;border-radius:8px;font-weight:600;font-size:15px;text-decoration:none;transition:background .15s}
.htg-cta a:hover{background:#f1f5f9}
.htg-cta a svg{width:16px;height:16px}
.htg-check{background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:22px 24px}
.htg-check h3{margin:0 0 14px;font-size:17px;color:#111827;font-weight:600}
.htg-check ul{list-style:none;padding:0;margin:0;display:flex;flex-direction:column;gap:10px}
.htg-check li{display:flex;align-items:flex-start;gap:10px;font-size:14px;line-height:1.5;color:#4b5563}
.htg-check li svg{width:18px;height:18px;color:#026873;flex:0 0 auto;margin-top:1px}
.htg-byline{margin:16px 0 0;font-size:14px;color:#cfdcf2;display:flex;flex-wrap:wrap;align-items:center;gap:6px}
.htg-byline a{color:#fff;text-decoration:underline;text-decoration-color:rgba(255,255,255,.4);text-underline-offset:3px}
.htg-byline .sep{opacity:.5}
.htg-source{background:#fff;border-left:3px solid #026873;border-radius:0 12px 12px 0;padding:18px 22px;margin:0 0 18px;font-size:14px;color:#4b5563;line-height:1.55}
.htg-source strong{color:#111827}
.htg-source a{color:#026873;font-weight:600;text-decoration:none}
.htg-source a:hover{text-decoration:underline}
.htg-faq{margin-top:48px;max-width:860px}
.htg-faq h2{font-size:22px;color:#111827;font-weight:600;margin:0 0 18px}
.htg-faq details{background:#fff;border:1px solid #e5e7eb;border-radius:10px;padding:16px 20px;margin-bottom:10px}
.htg-faq summary{cursor:pointer;font-weight:600;color:#111827;font-size:15px;line-height:1.4;list-style:none;position:relative;padding-right:24px}
.htg-faq summary::-webkit-details-marker{display:none}
.htg-faq summary::after{content:"+";position:absolute;right:0;top:0;color:#026873;font-weight:400;font-size:22px;line-height:1}
.htg-faq details[open] summary::after{content:"\\2212"}
.htg-faq details p{margin:12px 0 0;font-size:14.5px;line-height:1.6;color:#4b5563}
</style>
</head>
<body>
${_CHROME.GTM_NOSCRIPT}
${HEADER_HTML}
<main>
<section class="htg-hero">
<div class="wrap">
<nav class="htg-crumb" aria-label="Breadcrumb">
<a href="/">Home</a><span class="sep">\u203a</span>
<a href="${directoryUrl}">${esc(stateName)} dispensaries</a><span class="sep">\u203a</span>
<span class="cur">How to buy</span>
</nav>
<h1>${esc(title)}</h1>
<p class="lede">${esc(description)}</p>
<p class="htg-byline"><span>Published by</span> <a href="/about/">Dispensary.Reviews</a><span class="sep">\u00b7</span><span>Last updated <time datetime="${publishedIso}">${publishedPretty}</time></span></p>
</div>
</section>
<section class="htg-body">
<div class="wrap">
<div class="htg-steps">
${STATE_REGULATOR[code] ? `<p class="htg-source"><strong>Primary regulator:</strong> <a href="${STATE_REGULATOR[code]}" rel="noopener" target="_blank">${esc(stateName)} cannabis regulator</a> \u2192 confirm the current rules, fees, and license status for any dispensary you plan to visit.</p>` : ''}
${stepsHtml}
<section class="htg-faq">
<h2>Frequently asked questions</h2>
${faqs.map(f => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p></details>`).join('')}
</section>
</div>
<aside class="htg-aside">
<div class="htg-cta">
<h3>A Smarter Way to Find Your Dispensary</h3>
<p>${esc(sidebarLede)}</p>
<a href="${directoryUrl}">Browse ${esc(stateName)} Dispensaries<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14M13 6l6 6-6 6"/></svg></a>
</div>
<div class="htg-check">
<h3>Before you visit</h3>
<ul>${checklistHtml}</ul>
</div>
</aside>
</div>
</section>
</main>
${_CHROME.FOOTER_HTML}
</body>
</html>`;
  res.statusCode = 200;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=0, must-revalidate, s-maxage=86400, stale-while-revalidate=604800');
  res.end(html);
}

// ---------------------------------------------------------------------------
// /updates/ — freshness feed. Lists recent additions, enrichments, platform
// changes. Served from this function to stay under Vercel Hobby's 12-function
// cap. The data queries run live on every request, so Google reads a fresh
// timestamp on each crawl (which is the whole point).
// ---------------------------------------------------------------------------

// Hand-curated platform update log. Add entries at the top as things ship.
// Keep facts verifiable; each entry's date is when the change went live.
const PLATFORM_UPDATES = [
  { date: '2026-12-25', title: 'Google reviews on paid-tier listings', body: 'Premium (5 reviews) and Select (3 reviews) dispensary listings now display live Google reviews with aggregate rating and schema markup for rich-result stars.' },
  { date: '2026-12-25', title: 'Hemp & CBD pages indexed', body: '39,824 hemp and CBD retailer listings now serve SSR content with unique state-varying context, bringing them into Google\u2019s index alongside the licensed cannabis directory.' },
  { date: '2026-12-24', title: 'IndexNow submission live', body: 'The site now submits all 40,000+ URLs to Bing IndexNow weekly, accelerating crawl and index updates for Bing and ChatGPT search.' },
  { date: '2026-12-23', title: 'AI discovery files', body: 'Added llms.txt, ai-catalog.json, and /.well-known/ai-plugin.json so AI assistants can discover and cite the directory programmatically.' },
  { date: '2026-12-20', title: '57 city guides + 57 cannabis trails published', body: 'Full editorial guides live for 57 major US cities, each paired with a cultural trail guide covering local cannabis history and civic context.' },
];

function esc2(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }
function fmtDateLong(d) {
  if (!d) return '';
  const date = new Date(d);
  // US site — use Eastern time so the public-facing date matches the US
  // business day rather than UTC (which trails Eastern by 4-5 hours).
  return date.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'America/New_York' });
}
function fmtRelative(d) {
  if (!d) return '';
  const diff = Date.now() - new Date(d).getTime();
  const days = Math.floor(diff / 86400000);
  if (days === 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return `${days} days ago`;
  if (days < 30) return `${Math.floor(days / 7)} week${Math.floor(days / 7) === 1 ? '' : 's'} ago`;
  if (days < 365) return `${Math.floor(days / 30)} month${Math.floor(days / 30) === 1 ? '' : 's'} ago`;
  return `${Math.floor(days / 365)} year${Math.floor(days / 365) === 1 ? '' : 's'} ago`;
}

async function renderUpdatesPage(res) {
  const d = await db();
  const since = new Date(Date.now() - 30 * 86400000);
  const [recentAdditions, enrichedCount, reviewsCache, totalLicensed, totalHemp] = await Promise.all([
    d.collection('listings').find(
      { createdAt: { $gte: since } },
      { projection: { slug: 1, name: 1, city: 1, state: 1, createdAt: 1, featureTier: 1 }, limit: 24, sort: { createdAt: -1 } },
    ).toArray(),
    d.collection('listings').countDocuments({ enrichedAt: { $gte: since } }),
    d.collection('google_reviews_cache').find({}, { projection: { fetchedAt: 1 }, sort: { fetchedAt: -1 }, limit: 1 }).toArray(),
    d.collection('listings').countDocuments(),
    d.collection('hemp_cbd_listings').countDocuments(),
  ]);

  const lastReviewsRefresh = reviewsCache[0] && reviewsCache[0].fetchedAt;
  const canonical = `${SITE}/updates/`;
  const title = 'What\u2019s new on Dispensary.Reviews \u2014 Platform & Data Updates';
  const desc = `Recent additions, data refreshes, and platform updates on Dispensary.Reviews. ${totalLicensed.toLocaleString()} licensed dispensaries and ${totalHemp.toLocaleString()} hemp retailers across the US.`;

  const platformItems = PLATFORM_UPDATES.map((u) => `
<article class="upd-item">
  <header><time datetime="${esc2(u.date)}">${fmtDateLong(u.date)}</time><h3>${esc2(u.title)}</h3></header>
  <p>${esc2(u.body)}</p>
</article>`).join('');

  const additionItems = recentAdditions.length ? recentAdditions.map((l) => `
<li><a href="/dispensary/${encodeURIComponent(l.slug)}/"><strong>${esc2(l.name)}</strong></a> \u2014 ${esc2(l.city)}, ${esc2(l.state)} \u00b7 <span class="upd-when">${fmtRelative(l.createdAt)}</span></li>`).join('') : '<li class="upd-empty">No new additions in the last 30 days.</li>';

  const dataLd = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    url: canonical,
    name: title,
    description: desc,
    dateModified: new Date().toISOString(),
    isPartOf: { '@type': 'WebSite', url: SITE, name: 'Dispensary.Reviews' },
  };
  const breadcrumbLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: SITE + '/' },
      { '@type': 'ListItem', position: 2, name: 'Updates', item: canonical },
    ],
  };

  const html = `<!doctype html>
<html lang="en">
<head>
${_CHROME.GTM_HEAD}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc2(title)}</title>
<meta name="description" content="${esc2(desc)}">
<meta name="robots" content="index, follow">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc2(title)}">
<meta property="og:description" content="${esc2(desc)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE}/img/u_owner.jpg">
<link rel="icon" href="/favicon.ico">
<link rel="stylesheet" href="/css/chrome.css">
<script type="application/ld+json">${JSON.stringify(dataLd)}</script>
<script type="application/ld+json">${JSON.stringify(breadcrumbLd)}</script>
<style>
${BASE_CSS}
.upd-wrap{max-width:900px;margin:0 auto;padding:0 26px 60px}
.upd-hero{padding:32px 0 20px;border-bottom:1px solid #ece9e3;margin-bottom:28px}
.upd-hero h1{font-size:32px;margin:0 0 10px;color:#1a2b23}
.upd-hero p{color:#4a5a53;margin:0 0 6px;line-height:1.55}
.upd-meta{color:#71716b;font-size:13px;margin-top:10px}
.upd-meta strong{color:#1a2b23}
.upd-section{margin:36px 0}
.upd-section>h2{font-size:22px;color:#1a2b23;margin:0 0 16px;padding-bottom:8px;border-bottom:1px solid #ece9e3}
.upd-item{padding:16px 0;border-bottom:1px dashed #ece9e3}
.upd-item:last-child{border-bottom:none}
.upd-item header{display:flex;flex-direction:column;gap:2px;margin-bottom:6px}
.upd-item time{font-size:13px;color:#026873;font-weight:600;letter-spacing:.3px;text-transform:uppercase}
.upd-item h3{font-size:17px;margin:2px 0 0;color:#1a2b23}
.upd-item p{color:#2a3a33;line-height:1.6;margin:6px 0 0}
.upd-list{list-style:none;padding:0;margin:0}
.upd-list li{padding:8px 0;border-bottom:1px solid #f4f1ec;font-size:15px}
.upd-list li:last-child{border-bottom:none}
.upd-list a{color:#026873;text-decoration:none}
.upd-list a:hover{text-decoration:underline}
.upd-when{color:#71716b;font-size:13px}
.upd-empty{color:#71716b;font-style:italic;padding:12px 0}
.upd-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:12px;margin:6px 0 10px}
.upd-stats .st{background:#f8f5ef;border-radius:10px;padding:14px;text-align:center}
.upd-stats .st .n{display:block;font-size:24px;font-weight:700;color:#1a2b23}
.upd-stats .st .l{display:block;font-size:12px;color:#71716b;text-transform:uppercase;letter-spacing:.5px;margin-top:4px}
@media(max-width:760px){.upd-wrap{padding:0 15px 40px}.upd-hero h1{font-size:26px}}
</style>
</head>
<body>
${HEADER_HTML}
<nav class="dr-crumb"><a href="/">Home</a> \u203a Updates</nav>
<main class="upd-wrap">
  <section class="upd-hero">
    <h1>What\u2019s new on Dispensary.Reviews</h1>
    <p>A running log of platform updates, newly listed dispensaries, and data refreshes. The directory is updated continuously \u2014 this page is where you can see what has changed.</p>
    <div class="upd-stats">
      <div class="st"><span class="n">${totalLicensed.toLocaleString()}</span><span class="l">Licensed dispensaries</span></div>
      <div class="st"><span class="n">${totalHemp.toLocaleString()}</span><span class="l">Hemp &amp; CBD retailers</span></div>
      <div class="st"><span class="n">${enrichedCount.toLocaleString()}</span><span class="l">Enriched in last 30 days</span></div>
      <div class="st"><span class="n">${recentAdditions.length}</span><span class="l">New additions (30 days)</span></div>
    </div>
    <p class="upd-meta"><strong>Last page generated:</strong> ${fmtDateLong(new Date())}${lastReviewsRefresh ? ` \u00b7 <strong>Last Google reviews refresh:</strong> ${fmtDateLong(lastReviewsRefresh)}` : ''}</p>
  </section>

  <section class="upd-section">
    <h2>Platform updates</h2>
    ${platformItems}
  </section>

  <section class="upd-section">
    <h2>Recently added dispensaries</h2>
    <ul class="upd-list">${additionItems}</ul>
  </section>

  <section class="upd-section">
    <h2>About this page</h2>
    <p style="color:#2a3a33;line-height:1.6">This page is regenerated on every visit from the live directory database, so the timestamps you see reflect the current state of the site. Search engines and AI assistants reading this page can see that Dispensary.Reviews is actively maintained. If you spot missing or incorrect information on any listing, use the \u201cSuggest an edit\u201d link on that listing\u2019s page.</p>
  </section>
</main>
${footerHtml()}
</body>
</html>`;

  res.statusCode = 200;
  res.setHeader('content-type', 'text/html; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=0, must-revalidate, s-maxage=1800, stale-while-revalidate=3600');
  res.end(html);
}

module.exports = async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x');

    // Route dispatch: /explore/<state>/ comes through this same function
    // (Vercel Hobby plan has a 12-function cap, so we colocate).
    const stateParam = (url.searchParams.get('state') || '').trim();
    const typeParam = (url.searchParams.get('type') || '').trim().toLowerCase();
    const pageType = (url.searchParams.get('__page') || '').trim();
    if (pageType === 'updates' || /^\/updates\/?$/.test(req.url || '')) {
      return renderUpdatesPage(res);
    }
    const howToMdMatch = (req.url || '').match(/^\/guides\/([a-z]{2})\/how-to-buy\.md$/i);
    if (pageType === 'howto-md' || howToMdMatch) {
      const code = (stateParam || (howToMdMatch ? howToMdMatch[1] : '')).toUpperCase();
      if (code) return renderHowToGuideMarkdown(code, res);
    }
    const howToMatch = (req.url || '').match(/^\/guides\/([a-z]{2})\/how-to-buy\/?/i);
    if (pageType === 'howto' || howToMatch) {
      const code = (stateParam || (howToMatch ? howToMatch[1] : '')).toUpperCase();
      if (code) return renderHowToGuidePage(code, res);
    }
    const pathMatch = (req.url || '').match(/\/explore\/([a-z]{2})(?:\/(recreational|medical|hemp))?\/?/i);
    if (pageType === 'explore-state' || pathMatch) {
      const code = (stateParam || (pathMatch ? pathMatch[1] : '')).toUpperCase();
      const typeFilter = ['recreational', 'medical', 'hemp'].includes(typeParam)
        ? typeParam
        : (pathMatch && pathMatch[2] ? pathMatch[2].toLowerCase() : '');
      if (code) return renderStatePage(code, res, typeFilter);
    }

    let slug = (url.searchParams.get('slug') || '').trim();
    if (!slug) {
      const m = (req.url || '').match(/\/dispensary\/([^/?#]+)/);
      slug = m ? decodeURIComponent(m[1]) : '';
    }
    if (!slug) return notFound(res, '');

    // Alias check FIRST — so a slug that was merged (duplicate rebrand, name
    // change) 301s to its canonical target even when the stale slug still
    // sits in the Mongo listings collection. Previously the alias map was
    // consulted only on a listing miss, which meant merged slugs kept
    // rendering the old record.
    const aliasTarget = SLUG_ALIASES[slug];
    if (aliasTarget && aliasTarget !== slug) {
      res.statusCode = 301;
      res.setHeader('location', '/dispensary/' + encodeURIComponent(aliasTarget) + '/');
      res.setHeader('cache-control', 'public, max-age=0, s-maxage=86400');
      res.end();
      return;
    }

    const d = await db();

    let listing;
    // Try main listings first; if no hit, fall back to hemp_cbd_listings by slug
    // (SEO-friendly slugs added via scripts/add-hemp-slugs.js). The legacy
    // `hemp-<externalId>` URL form still resolves so old inbound links survive.
    listing = await d.collection('listings').findOne({ slug });
    // A store the regulator shows as closed is kept for the audit trail but its
    // page is gone for visitors and search engines.
    if (listing && listing.closedAt) return notFound(res, slug, 410);
    if (!listing) {
      let h = await d.collection('hemp_cbd_listings').findOne({ slug });
      if (!h && slug.startsWith('hemp-')) {
        h = await d.collection('hemp_cbd_listings').findOne({ externalId: slug.slice(5) });
        if (h && h.slug && h.slug !== slug) {
          res.statusCode = 301;
          res.setHeader('location', '/dispensary/' + encodeURIComponent(h.slug) + '/');
          res.setHeader('cache-control', 'public, max-age=0, s-maxage=86400');
          res.end(); return;
        }
      }
      if (h) {
        listing = {
          _id: h._id, slug: h.slug || slug, name: h.name, city: h.city || '',
          state: (h.state || '').toUpperCase(), address1: h.address1 || '',
          zip: h.zip || '', phone: h.phone || '', website: h.website || '',
          // The import carries the source site's own write-ups; do not republish them.
          description: '', category: h.category || '', shopImport: true, // Imported hours are free text; only hours added by enrichment are used.
          hours: h.hours && h.hours.weekly === undefined ? h.hours : undefined, isMedical: false, isRecreational: false,
          retailType: 'hemp_cbd', lat: h.lat, lon: h.lon,
          featuredImage: h.featuredImage || '', rating: h.rating,
          reviewCount: h.reviewCount, mainTag: 'Hemp & CBD',
          featureTier: h.featureTier || 'info',
        };
      }
    }
    if (!listing) {
      {
        // Try the alias map before giving up: if this slug is an old one, 301
        // to its canonical replacement. Keeps every pre-migration URL alive.
        const canonical = SLUG_ALIASES[slug];
        if (canonical && canonical !== slug) {
          res.statusCode = 301;
          res.setHeader('location', '/dispensary/' + encodeURIComponent(canonical) + '/');
          res.setHeader('cache-control', 'public, max-age=0, s-maxage=86400');
          res.end();
          return;
        }
        return notFound(res, slug);
      }
    }

    const edit = await d.collection('listing_edits').findOne({ listingId: slug, status: 'approved' });
    const merged = edit ? { ...listing, ...edit.changes } : listing;
    merged._id = listing._id.toString();

    const stateCode = String(merged.state || '').toUpperCase();
    const stateName = STATE_NAMES[stateCode] || stateCode;

    res.statusCode = 200;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    // No stale-while-revalidate: we were serving the previous version of
    // the page on first paint after a deploy. Every request revalidates at
    // the edge, so users always see the current page.
    res.setHeader('cache-control', 'public, max-age=0, must-revalidate, s-maxage=0');
    // Fetch related listings for the SSR'd "Related" section. Same state, not
    // self; 6 same-category (ordered by rough geo distance when we have coords)
    // plus 4 cross-category to seed internal linking between hemp and licensed.
    const sameCol = merged.retailType === 'hemp_cbd' ? 'hemp_cbd_listings' : 'listings';
    const crossCol = merged.retailType === 'hemp_cbd' ? 'listings' : 'hemp_cbd_listings';
    const sameRaw = await d.collection(sameCol).find(
      { state: stateCode, slug: { $ne: merged.slug } },
      { projection: { slug: 1, name: 1, city: 1, state: 1, lat: 1, lon: 1, isRecreational: 1, isMedical: 1, retailType: 1, mainTag: 1, category: 1, featureTier: 1 }, limit: 200 },
    ).toArray();
    const crossRaw = await d.collection(crossCol).find(
      { state: stateCode },
      { projection: { slug: 1, name: 1, city: 1, state: 1, lat: 1, lon: 1, isRecreational: 1, isMedical: 1, retailType: 1, mainTag: 1, category: 1, featureTier: 1 }, limit: 100 },
    ).toArray();
    // Everything in this collection came from the smoke and vape shop lists.
    for (const r of crossCol === 'hemp_cbd_listings' ? crossRaw : sameRaw) { r.retailType = 'hemp_cbd'; r.shopImport = true; }
    const byDist = (list) => {
      if (merged.lat != null && merged.lon != null) {
        list.forEach(x => {
          if (x.lat != null && x.lon != null) {
            const dx = +x.lat - +merged.lat, dy = +x.lon - +merged.lon;
            x._d = dx * dx + dy * dy;
          } else x._d = Infinity;
        });
        list.sort((a, b) => a._d - b._d);
      }
      return list;
    };
    const sameArea = byDist(sameRaw).slice(0, 6);
    const crossCat = byDist(crossRaw).filter(x => x.slug).slice(0, 4);

    // Paid listings (select + premium) that have a backfilled googlePlaceId
    // read Google reviews from the google_reviews_cache collection. The cache
    // is refreshed monthly by the /api/refresh-google-reviews cron, so page
    // SSR never calls Google itself — a miss just renders no section.
    let googleReviews = null;
    try { googleReviews = await getCachedReviewsForListing(merged); }
    catch (e) { console.error('[dispensary-page] reviews cache read failed:', e.message); }

    // Native (first-party) reviews — all tiers, licensed + hemp.
    let nativeReviews = null;
    try { nativeReviews = await getApprovedNativeReviews(d, merged.slug); }
    catch (e) { console.error('[dispensary-page] native reviews read failed:', e.message); }

    res.end(page(merged, stateName, stateCode, sameArea, crossCat, googleReviews, nativeReviews));
  } catch (e) {
    console.error('[dispensary-page]', e);
    res.statusCode = 500;
    res.setHeader('content-type', 'text/html; charset=utf-8');
    res.end('<h1>Something went wrong</h1><p>Please try again.</p>');
  }
};
