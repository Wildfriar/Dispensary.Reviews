// Shared helpers for the Dispensary.Reviews serverless API.
// Zero deps — we talk to Supabase through its PostgREST HTTP endpoint.
const crypto = require('crypto');

const SB_URL = process.env.SUPABASE_URL || '';
const SB_KEY = process.env.SUPABASE_SERVICE_KEY || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ADMIN_SECRET = process.env.ADMIN_COOKIE_SECRET || '';

function isConfigured() {
  return !!(SB_URL && SB_KEY);
}

async function sb(path, { method = 'GET', body, prefer, query } = {}) {
  if (!isConfigured()) throw new Error('Supabase is not configured');
  const url = new URL(SB_URL.replace(/\/$/, '') + '/rest/v1/' + path);
  if (query) for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  const res = await fetch(url, {
    method,
    headers: {
      'apikey': SB_KEY,
      'Authorization': 'Bearer ' + SB_KEY,
      'Content-Type': 'application/json',
      ...(prefer ? { 'Prefer': prefer } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`Supabase ${method} ${path} → ${res.status}: ${txt.slice(0, 300)}`);
  }
  if (res.status === 204) return null;
  return res.json();
}

function json(res, status, body) {
  res.status(status)
    .setHeader('Content-Type', 'application/json')
    .setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(body));
}

function badReq(res, msg)     { return json(res, 400, { error: msg }); }
function unauthorized(res)    { return json(res, 401, { error: 'Unauthorized' }); }
function serverError(res, e)  { console.error(e); return json(res, 500, { error: 'Server error' }); }

// Hash the viewer's IP + UA so we can de-dupe one-vote-per-browser without
// storing PII. We use SHA-256 with a salt only this server knows.
function voterHash(req) {
  const ip = (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket?.remoteAddress || '';
  const ua = req.headers['user-agent'] || '';
  return crypto.createHash('sha256').update((ADMIN_SECRET || 'drrv1') + '|' + ip + '|' + ua).digest('hex');
}

// Very light spam checks. Not foolproof — a serious wave of spam needs
// Cloudflare Turnstile added to the POST. These catch obvious cases.
function spamScore(text) {
  const t = String(text || '').trim();
  let s = 0;
  if (!t || t.length < 10) s += 5;
  if (/https?:\/\//i.test(t)) s += 3;             // URLs almost always = spam
  if (/\b(viagra|casino|loan|crypto|bitcoin)\b/i.test(t)) s += 4;
  if (/[A-Z]{15,}/.test(t)) s += 2;               // ALL CAPS screaming
  if ((t.match(/!{2,}/g) || []).length > 3) s += 1;
  return s;
}

// Admin cookie: sha256(ADMIN_SECRET + 'ok'). We don't need stateful sessions.
function adminCookieValue() {
  return crypto.createHash('sha256').update((ADMIN_SECRET || 'drrv1') + '|ok').digest('hex');
}
function isAdmin(req) {
  if (!ADMIN_PASSWORD || !ADMIN_SECRET) return false;
  const cookie = (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith('dr_admin='));
  if (!cookie) return false;
  return cookie.slice('dr_admin='.length) === adminCookieValue();
}

async function readJson(req) {
  if (req.body) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  let data = '';
  for await (const chunk of req) data += chunk;
  return data ? JSON.parse(data) : {};
}

module.exports = {
  sb, isConfigured, isAdmin, adminCookieValue,
  json, badReq, unauthorized, serverError,
  voterHash, spamScore, readJson,
  ADMIN_PASSWORD, ADMIN_SECRET,
};
