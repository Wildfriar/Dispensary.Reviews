// Shared mapping for the detail fields that Select / Premium profiles render.
//
// Mongo `listings` is the source of truth. These helpers turn web-research
// results + Leafly baseline flags into the Mongo fields, and the Mongo fields
// into the compact SPA shape stored in site/data.js. Used by:
//   scripts/apply-enrichment.js        (research results -> Mongo)
//   scripts/inject-details-into-data.js (Mongo -> data.js, no full regen)
//   scripts/generate-data-from-mongo.js (full regen keeps the same fields)

const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const DAY_LABEL = { mon: 'Mon', tue: 'Tue', wed: 'Wed', thu: 'Thu', fri: 'Fri', sat: 'Sat', sun: 'Sun' };
const RANGE = /^([01]\d|2[0-4]):([0-5]\d)-([01]\d|2[0-4]):([0-5]\d)$/;

const PRODUCT_VOCAB = ['Flower', 'Pre-Rolls', 'Vapes', 'Edibles', 'Concentrates', 'Tinctures', 'Topicals', 'CBD', 'Beverages', 'Accessories'];

// Display labels match the SPA's PAY / AMEN vocabularies in site/index.html.
const PAY_LABEL = { cash: 'Cash', debit: 'Debit', credit: 'Credit Card', ach: 'ACH / Pay-by-Bank', loyalty: 'Loyalty Rewards' };
const AMEN_LABEL = {
  onlineOrdering: 'Online Ordering', curbside: 'Curbside Pickup', delivery: 'Delivery',
  veteranDiscount: 'Veteran Discount', ada: 'ADA Accessible', atm: 'ATM On-Site',
  openLate: 'Open Late', firstTimeDeal: 'First-Time Deals', petFriendly: 'Pet Friendly',
};

const SRC_LINE = "Dispensary website and public business listings, updated December 2026";

function normDay(v) {
  if (v == null) return null;
  const s = String(v).trim().toLowerCase().replace(/\s+/g, '');
  if (s === 'closed') return 'closed';
  if (s === '24h' || s === '00:00-24:00' || s === '00:00-23:59') return '00:00-24:00';
  return RANGE.test(s) ? s : null;
}

// A weekly schedule is kept only when all seven days are valid.
function cleanWeekly(w) {
  if (!w || typeof w !== 'object') return null;
  const out = {};
  for (const d of DAYS) {
    const v = normDay(w[d]);
    if (!v) return null;
    out[d] = v;
  }
  if (DAYS.every(d => out[d] === 'closed')) return null;
  return out;
}

const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };

function fmtTime(t) {
  let [h, m] = t.split(':').map(Number);
  if (h === 24) h = 0;
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + (m ? ':' + String(m).padStart(2, '0') : '') + (h < 12 ? 'am' : 'pm');
}

function fmtRange(v) {
  if (v === 'closed') return 'closed';
  if (v === '00:00-24:00') return '24 hours';
  const [a, b] = v.split('-');
  return fmtTime(a) + '–' + fmtTime(b);
}

// {mon:'09:00-21:00',...} -> "Mon–Sat 9am–9pm · Sun 10am–6pm" / "Daily 9am–9pm"
function hoursText(w) {
  if (!w) return '';
  const groups = [];
  for (const d of DAYS) {
    const g = groups[groups.length - 1];
    if (g && g.v === w[d]) g.end = d;
    else groups.push({ start: d, end: d, v: w[d] });
  }
  if (groups.length === 1) return groups[0].v === '00:00-24:00' ? 'Open 24 hours, 7 days' : 'Daily ' + fmtRange(groups[0].v);
  return groups.map(g => {
    const days = g.start === g.end ? DAY_LABEL[g.start] : DAY_LABEL[g.start] + '–' + DAY_LABEL[g.end];
    return days + ' ' + fmtRange(g.v);
  }).join(' · ');
}

// Open past 10pm on at least one day (or overnight / 24h).
function opensLate(w) {
  if (!w) return false;
  return DAYS.some(d => {
    const v = w[d];
    if (v === 'closed') return false;
    if (v === '00:00-24:00') return true;
    const [a, b] = v.split('-');
    const open = toMin(a), close = toMin(b);
    return close <= open || close >= 22 * 60;
  });
}

// Research value wins when it is explicitly true/false; otherwise the Leafly flag.
const pick = (found, base) => (found === true || found === false) ? found : base === true;

function paymentLabels(found = {}, flags = {}) {
  const v = {
    cash: pick(found.cash, flags.acceptsCash),
    debit: pick(found.debit, flags.acceptsDebit),
    credit: pick(found.credit, flags.acceptsCredit),
    ach: found.ach === true,
    loyalty: found.loyalty === true,
  };
  return Object.keys(PAY_LABEL).filter(k => v[k]).map(k => PAY_LABEL[k]);
}

function amenityLabels(found = {}, flags = {}, { weekly = null, hasMenu = false } = {}) {
  const v = {
    onlineOrdering: pick(found.onlineOrdering, flags.pickupEnabled || flags.hasReservations || hasMenu),
    curbside: found.curbside === true,
    delivery: pick(found.delivery, flags.deliveryEnabled),
    veteranDiscount: pick(found.veteranDiscount, flags.hasVeteranDiscount),
    ada: pick(found.ada, flags.isAdaAccessible),
    atm: pick(found.atm, flags.hasAtm),
    openLate: opensLate(weekly),
    firstTimeDeal: found.firstTimeDeal === true,
    petFriendly: found.petFriendly === true,
  };
  return Object.keys(AMEN_LABEL).filter(k => v[k]).map(k => AMEN_LABEL[k]);
}

function cleanText(s) {
  if (!s) return '';
  return String(s)
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&#39;|&apos;/g, "'").replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

function cleanProducts(list) {
  if (!Array.isArray(list)) return [];
  const want = new Set(list.map(x => String(x).trim().toLowerCase()));
  return PRODUCT_VOCAB.filter(p => want.has(p.toLowerCase()));
}

function normPhone(p) {
  const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
  return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : null;
}

function normUrl(u) {
  if (!u) return null;
  try {
    const x = new URL(/^https?:\/\//i.test(u) ? u : 'https://' + u);
    return /^https?:$/.test(x.protocol) ? x.href : null;
  } catch { return null; }
}

// Mongo listing doc -> compact SPA detail fields for site/data.js.
function toSpaFields(doc) {
  const o = {};
  if (doc.phone) o.ph = String(doc.phone).trim();
  if (doc.website) o.web = String(doc.website).trim();
  const desc = cleanText(doc.description);
  if (desc) o.desc = desc.length > 900 ? desc.slice(0, 897).replace(/\s+\S*$/, '') + '…' : desc;
  if (doc.hours) o.hrs = doc.hours + (doc.hoursNote ? ' · ' + doc.hoursNote : '');
  const hw = cleanWeekly(doc.hoursWeekly);
  if (hw) o.hw = hw; // per-day hours for the Select/Premium hours table and open-now status
  if (Array.isArray(doc.paymentMethods)) o.pay = doc.paymentMethods;
  if (Array.isArray(doc.amenities)) o.am = doc.amenities;
  if (Array.isArray(doc.productCategories) && doc.productCategories.length) o.prod = doc.productCategories;
  if (doc.dutchieSlug) o.dutchie = doc.dutchieSlug;
  else if (doc.janeId) o.jane = doc.janeId;
  if (doc.menuUrl && !o.dutchie && !o.jane) o.menu = doc.menuUrl;
  if (doc.enrichment && doc.enrichment.at) { o.v = 1; o.src = SRC_LINE; }
  // Select profile media (Cloudinary URLs from the store's own site); Premium uses /pp/<slug>.json instead.
  const sp = doc.featureTier === 'select' && doc.selectProfile;
  if (sp && sp.logo && /^https:\/\/res\.cloudinary\.com\//.test(sp.logo)) { o.logo = sp.logo; if (sp.logoDark) o.lgd = 1; }
  const pics = sp ? (sp.photos || []).filter(p => p && /^https:\/\/res\.cloudinary\.com\//.test(p.u)).slice(0, 3).map(p => ({ u: p.u, c: p.c || '' })) : [];
  if (pics.length) o.pics = pics;
  return o;
}

// Keys toSpaFields manages (dutchie/jane are left alone when Mongo has none,
// because the menu matchers may have set them).
const SPA_KEYS = ['ph', 'web', 'desc', 'hrs', 'hw', 'logo', 'lgd', 'pics', 'pay', 'am', 'prod', 'menu', 'src', 'v'];

// Projection for the Mongo fields toSpaFields reads.
const DETAIL_PROJECTION = {
  phone: 1, website: 1, description: 1, hours: 1, hoursNote: 1, hoursWeekly: 1, paymentMethods: 1,
  amenities: 1, productCategories: 1, dutchieSlug: 1, janeId: 1, menuUrl: 1, 'enrichment.at': 1,
  featureTier: 1, selectProfile: 1,
};

module.exports = {
  DAYS, PRODUCT_VOCAB, SRC_LINE, SPA_KEYS, DETAIL_PROJECTION,
  cleanWeekly, hoursText, opensLate, paymentLabels, amenityLabels,
  cleanText, cleanProducts, normPhone, normUrl, toSpaFields,
};
