// Native (first-party) reviews for Dispensary.Reviews. Shared helpers for:
//   - the public /api/reviews endpoint (submit + list approved)
//   - the admin /api/admin/reviews endpoint (list pending, approve, reject)
//   - server-side rendering inside /api/dispensary-page
//
// Reviews collection schema (dispensary_reviews):
//   slug              listing slug this review belongs to (hemp or licensed)
//   listingType       'licensed' | 'hemp'
//   rating            1..5 integer
//   title             short (<=120 chars)
//   body              long  (>=30, <=4000 chars)
//   authorName        display name (<=80 chars)
//   authorEmail       optional, not displayed, kept for moderation
//   status            'pending' | 'approved' | 'rejected'
//   createdAt         Date
//   decidedAt         Date (when approved/rejected)
//   decidedBy         admin user id (when approved/rejected)
//   ipHash            sha256 of IP + salt (for rate-limit dedupe without
//                     storing raw IP)
//   userAgent         truncated UA
//   flagReasons       string[] produced by validate()
//
// Google reviews live in google_reviews_cache and drive the Schema.org
// aggregateRating. Native reviews are display-only until a listing has
// enough first-party ratings to be a credible signal on their own; that
// policy is a separate decision.

const crypto = require('crypto');

const IP_HASH_SALT = process.env.REVIEWS_IP_SALT || 'dr-reviews-v1';

function hashIp(ip) {
  return crypto.createHash('sha256').update(String(ip) + '|' + IP_HASH_SALT).digest('hex').slice(0, 32);
}

function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

// Forbidden-term checks. Cannabis marketing law in several states bans
// medical / curative claims in reviews, and basic profanity gets cleaned
// so we never surface slurs on a listing page.
const BLOCKED_HEALTH_CLAIMS = /\b(cures?|treats?|heals?|cancer|tumor|diabetes|seizure|epilepsy|parkinsons?|alzheimer|PTSD guarantee)\b/i;
const BLOCKED_SLURS = /\b(n[i1!]gg[ae3]r|f[a@]gg?[o0]t|k[1i]ke|ch[1i]nk|sp[1i]ck|retard(ed|s)?)\b/i;
// Link spam: more than 2 URLs is almost always promotional.
function countUrls(s) { return (String(s).match(/https?:\/\/|www\.|\.(com|org|net|co|io|shop)\b/gi) || []).length; }

function validate({ rating, title, body, authorName, authorEmail, honeypot }) {
  const reasons = [];
  if (honeypot) reasons.push('honeypot');
  const r = Number(rating);
  if (!Number.isInteger(r) || r < 1 || r > 5) reasons.push('bad_rating');
  const t = String(title || '').trim();
  if (t.length > 120) reasons.push('title_too_long');
  const b = String(body || '').trim();
  if (b.length < 30) reasons.push('body_too_short');
  if (b.length > 4000) reasons.push('body_too_long');
  const a = String(authorName || '').trim();
  if (a.length < 2 || a.length > 80) reasons.push('bad_author_name');
  if (authorEmail) {
    const e = String(authorEmail).trim();
    if (e.length > 200 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) reasons.push('bad_email');
  }
  const combined = (t + ' ' + b).toLowerCase();
  if (BLOCKED_HEALTH_CLAIMS.test(combined)) reasons.push('health_claims');
  if (BLOCKED_SLURS.test(combined)) reasons.push('slurs');
  if (countUrls(combined) > 2) reasons.push('link_spam');
  return reasons;
}

function sanitize(s) {
  // Allow plain text only; strip control chars; collapse whitespace.
  return String(s || '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
}

module.exports = {
  hashIp,
  clientIp,
  validate,
  sanitize,
};
