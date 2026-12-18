// Merge web-research results into the Select / Premium listings in Mongo.
//
// Input: a directory of out-*.jsonl files, one JSON object per listing, written
// by the research pass (fields: slug, status, phone, website, hoursWeekly,
// hoursNote, description, products, payment, amenities, dutchie, jane,
// menuUrl, sources, notes). Unverified fields are null.
//
// For every tiered listing this sets:
//   hours / hoursWeekly / hoursNote   from verified research only
//   paymentMethods / amenities        research value, else the Leafly flag
//   productCategories                 verified research only
//   dutchieSlug / janeId / menuUrl    verified research only
//   phone / website                   replaced only by a verified value (old kept in enrichment.previous)
//   description                       filled only when the listing had none
//   enrichment                        {at, status, sources, notes, previous, researched}
//
// Dry run by default. Pass --apply to write.
// Usage: node scripts/apply-enrichment.js <dir> [--apply] [--report <file>] [--only slug1,slug2]
// --refresh-desc replaces short/boilerplate descriptions with the researched one;
// --refresh-desc-all replaces every description that has a researched replacement.
// --only limits the run to those slugs (e.g. newly tiered listings), leaving the rest untouched.
require('dotenv').config({ quiet: true });
const fs = require('fs');
const path = require('path');
const { MongoClient } = require('mongodb');
const L = require('./lib/listing-details.js');

const args = process.argv.slice(2);
const dir = args.find(a => !a.startsWith('--'));
const REFRESH_DESC = args.includes('--refresh-desc') || args.includes('--refresh-desc-all');
const REFRESH_DESC_ALL = args.includes('--refresh-desc-all');
const APPLY = args.includes('--apply');
const reportIdx = args.indexOf('--report');
const reportFile = reportIdx > -1 ? args[reportIdx + 1] : null;
if (!dir) { console.error('usage: node scripts/apply-enrichment.js <dir> [--apply] [--report <file>]'); process.exit(1); }

const PROBLEM = /\b(dead|defunct|parked|for sale|expired|wrong business|different business|unrelated|no longer|redirects? to|domain)\b/i;

function readResults(d) {
  const bySlug = {};
  let lines = 0, bad = 0;
  for (const f of fs.readdirSync(d).filter(f => /^out-\d+\.jsonl$/.test(f))) {
    for (const line of fs.readFileSync(path.join(d, f), 'utf8').split(/\r?\n/)) {
      if (!line.trim()) continue;
      lines++;
      try { const r = JSON.parse(line); if (r && r.slug) bySlug[r.slug] = r; else bad++; }
      catch { bad++; }
    }
  }
  return { bySlug, lines, bad };
}

// Signals that the listed site is gone or not the store's own. Bot-blocking
// (403 / "blocks fetches") is deliberately NOT here: those sites work for people.
const DEAD = /(doesn'?t|does not|did not|didn'?t|won'?t|no longer|fails? to) (resolve|connect|load|respond)|\b(404|402|dns|dead|parked|placeholder|lander|defunct|expired|for sale|suspended|redirects? to itself|redirect loop|unrelated|different business|another business|gambling|spam|casino|certificate|ssl|tls|coming soon|retired|instagram|facebook|email address|not a url)\b/i;
// True when the notes refer to this listing's own website (by domain, or as
// "input website") alongside a dead-site signal.
function deadSite(website, notes) {
  if (!notes) return false;
  let host = '';
  try { host = new URL(L.normUrl(website)).host.replace(/^www\./, '').toLowerCase(); } catch { host = ''; }
  const n = String(notes).toLowerCase();
  const aboutSite = (host && n.includes(host)) || /input (web)?site|input 'website'|listed website|website in input/i.test(notes);
  return aboutSite && DEAD.test(notes);
}

const digits = p => String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, '');
const hostPath = u => { try { const x = new URL(L.normUrl(u)); return (x.host.replace(/^www\./, '') + x.pathname.replace(/\/$/, '')).toLowerCase(); } catch { return ''; } };

(async () => {
  const { bySlug, lines, bad } = readResults(dir);
  console.log(`[enrich] read ${lines} result lines (${bad} unparseable) for ${Object.keys(bySlug).length} slugs`);

  const c = new MongoClient(process.env.MONGODB_URI);
  await c.connect();
  const col = c.db(process.env.MONGODB_DB || 'dispensary_reviews').collection('listings');
  const oi = args.indexOf('--only');
  const only = oi >= 0 ? String(args[oi + 1] || '').split(',').filter(Boolean) : null;
  const q = { featureTier: { $in: ['premium', 'select'] } };
  if (only) q.slug = { $in: only };
  const docs = await col.find(q).toArray();
  console.log(`[enrich] ${docs.length} tiered listings in Mongo`);

  const now = new Date();
  const ops = [];
  const R = {
    tiered: docs.length, researched: 0, notResearched: [], hours: 0, products: 0, menus: 0,
    phoneFilled: 0, phoneChanged: 0, websiteFilled: 0, websiteChanged: 0, websiteRemoved: [], descFilled: 0,
    closed: [], unknownStatus: 0, websiteProblems: [], changes: [],
  };

  for (const doc of docs) {
    const r = bySlug[doc.slug];
    const flags = doc.flags || {};
    const set = {};
    const previous = {};

    if (r) R.researched++; else R.notResearched.push(doc.slug);

    const weekly = r ? L.cleanWeekly(r.hoursWeekly) : null;
    if (weekly) {
      set.hoursWeekly = weekly;
      set.hours = L.hoursText(weekly);
      if (r.hoursNote) set.hoursNote = L.cleanText(r.hoursNote).slice(0, 80);
      R.hours++;
    }

    const phone = r && L.normPhone(r.phone);
    if (phone && digits(phone) !== digits(doc.phone)) {
      if (doc.phone) { previous.phone = doc.phone; R.phoneChanged++; } else R.phoneFilled++;
      set.phone = phone;
    }

    const site = r && L.normUrl(r.website);
    const unset = {};
    if (site && hostPath(site) !== hostPath(doc.website)) {
      if (doc.website) { previous.website = doc.website; R.websiteChanged++; } else R.websiteFilled++;
      set.website = site;
    } else if (r && !site && doc.website && deadSite(doc.website, r.notes)) {
      // Research confirmed this exact domain is dead / parked / someone else's.
      previous.website = doc.website;
      unset.website = '';
      R.websiteRemoved.push({ slug: doc.slug, website: doc.website, notes: r.notes });
    }

    // --refresh-desc also replaces a current description that is very short or is a
    // legal/health warning rather than a store description (old text kept in enrichment.previous).
    const curDesc = (doc.description || '').trim();
    const weakDesc = !curDesc || REFRESH_DESC_ALL || (REFRESH_DESC && (curDesc.length < 160 || /keep (out of reach|away from) children|not approved by the fda|for use (only )?by (qualified|registered)|pregnan/i.test(curDesc)));
    if (r && r.description && weakDesc) {
      const d = L.cleanText(r.description);
      if (d.length >= 40) { set.description = d; if (curDesc) previous.description = curDesc; R.descFilled++; }
    }

    const products = r ? L.cleanProducts(r.products) : [];
    if (products.length) { set.productCategories = products; R.products++; }

    const dutchie = r && typeof r.dutchie === 'string' && /^[a-z0-9][a-z0-9-]*$/i.test(r.dutchie) ? r.dutchie : null;
    const jane = r && /^\d+$/.test(String(r.jane || '')) ? String(r.jane) : null;
    const menuUrl = r && L.normUrl(r.menuUrl);
    if (dutchie) set.dutchieSlug = dutchie;
    if (jane) set.janeId = jane;
    if (menuUrl) set.menuUrl = menuUrl;
    if (dutchie || jane || menuUrl) R.menus++;

    set.paymentMethods = L.paymentLabels(r && r.payment, flags);
    set.amenities = L.amenityLabels(r && r.amenities, flags, { weekly, hasMenu: !!(dutchie || jane || menuUrl) });

    const status = r && ['open', 'closed', 'unknown'].includes(r.status) ? r.status : 'unknown';
    if (status === 'closed') R.closed.push({ slug: doc.slug, name: doc.name, state: doc.state, tier: doc.featureTier, notes: r.notes || null, source: r.sources && r.sources.status || null });
    if (status === 'unknown') R.unknownStatus++;
    if (r && r.notes && PROBLEM.test(r.notes)) R.websiteProblems.push({ slug: doc.slug, name: doc.name, website: doc.website || null, notes: r.notes });

    // Keep audit fields from earlier runs (websiteFix, nameFix, older `previous` values, ...).
    const old = doc.enrichment || {};
    set.enrichment = {
      ...old,
      at: now, method: 'web-research', researched: !!r, status,
      sources: { ...(old.sources || {}), ...((r && r.sources) || {}) }, notes: (r && r.notes) || old.notes || null,
      previous: { ...(old.previous || {}), ...previous },
    };
    set.updatedAt = now;

    if (Object.keys(previous).length) R.changes.push({ slug: doc.slug, name: doc.name, previous, now: { phone: set.phone, website: set.website } });
    const update = { $set: set };
    if (Object.keys(unset).length) update.$unset = unset;
    ops.push({ updateOne: { filter: { _id: doc._id }, update } });
  }

  const summary = { ...R, notResearched: R.notResearched.length, changes: R.changes.length, closed: R.closed.length, websiteProblems: R.websiteProblems.length, websiteRemoved: R.websiteRemoved.length };
  console.log('[enrich] summary', JSON.stringify(summary, null, 1));
  if (R.closed.length) console.log('[enrich] reported CLOSED:', R.closed.map(x => `${x.slug} (${x.state}, ${x.tier})`).join(', '));
  if (reportFile) { fs.writeFileSync(reportFile, JSON.stringify(R, null, 1)); console.log('[enrich] full report ->', reportFile); }

  if (!APPLY) { console.log('[enrich] dry run: nothing written. Re-run with --apply to write.'); await c.close(); return; }

  const res = await col.bulkWrite(ops, { ordered: false });
  console.log(`[enrich] wrote: matched=${res.matchedCount} modified=${res.modifiedCount}`);
  const check = await col.countDocuments({ featureTier: { $in: ['premium', 'select'] }, 'enrichment.at': now });
  console.log(`[enrich] verify: ${check}/${docs.length} tiered listings carry this run's enrichment stamp`);
  await c.close();
})().catch(e => { console.error(e); process.exit(1); });
