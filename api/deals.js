// GET  /api/deals           → { enabled, deals:[…] } for approved, non-expired deals
// POST /api/deals           → submit a new deal (goes to status='pending')
const { sb, isConfigured, json, badReq, serverError, voterHash, spamScore, readJson } = require('./_lib.js');

module.exports = async (req, res) => {
  if (!isConfigured()) {
    return json(res, 200, { enabled: false, deals: [] });
  }

  if (req.method === 'GET') {
    try {
      const today = new Date().toISOString().slice(0, 10);
      const rows = await sb('deals', {
        query: {
          select: 'id,title,biz,loc,cat,pct,details,expires,created_at',
          status: 'eq.approved',
          order: 'created_at.desc',
          limit: '200',
        },
      });
      // Server-side also drops expired (defence in depth; schema may have a trigger too).
      const live = rows.filter(r => !r.expires || r.expires >= today);
      return json(res, 200, { enabled: true, deals: live });
    } catch (e) { return serverError(res, e); }
  }

  if (req.method === 'POST') {
    let body;
    try { body = await readJson(req); } catch { return badReq(res, 'bad json'); }
    const biz     = String(body.biz || '').trim();
    const loc     = String(body.loc || '').trim();
    const title   = String(body.title || '').trim();
    const pct     = body.pct ? parseInt(body.pct, 10) : null;
    const cat     = String(body.cat || 'daily').trim();
    const details = String(body.details || '').trim();
    const expires = String(body.expires || '').trim() || null;
    const contact = String(body.contact || '').trim();
    const email   = String(body.email || '').trim();
    if (biz.length < 2 || biz.length > 120) return badReq(res, 'biz required (2-120 chars)');
    if (loc.length < 3 || loc.length > 80) return badReq(res, 'loc required');
    if (title.length < 3 || title.length > 140) return badReq(res, 'title required');
    if (pct != null && (pct < 1 || pct > 99)) return badReq(res, 'pct 1-99');
    if (!['first','daily','bogo','bulk','senior'].includes(cat)) return badReq(res, 'invalid cat');
    if (details.length > 1200) return badReq(res, 'details too long');
    if (!/^\S+@\S+\.\S+$/.test(email)) return badReq(res, 'valid email required');
    if (body.website) return json(res, 200, { ok: true, pending: true }); // honeypot
    const score = spamScore(title + ' ' + details);
    const ip_hash = voterHash(req);
    try {
      await sb('deals', {
        method: 'POST',
        prefer: 'return=minimal',
        body: [{
          biz, loc, title, pct, cat, details, expires, contact, email,
          status: score >= 5 ? 'spam' : 'pending',
          ip_hash,
        }],
      });
      return json(res, 200, { ok: true, pending: true });
    } catch (e) { return serverError(res, e); }
  }

  res.status(405).end();
};
