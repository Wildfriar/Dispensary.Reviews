// Admin API — password-protected moderation.
//   POST /api/admin         { password }                   → sets cookie, returns ok
//   GET  /api/admin         (cookie)                        → lists pending reviews
//   PATCH /api/admin        (cookie) { id, status }         → approve/reject/spam
//   DELETE /api/admin       (cookie)                        → logout
const { sb, isConfigured, isAdmin, adminCookieValue, json, badReq, unauthorized, serverError, readJson, ADMIN_PASSWORD } = require('./_lib.js');

module.exports = async (req, res) => {
  if (!isConfigured()) return json(res, 503, { error: 'Supabase not configured' });
  if (!ADMIN_PASSWORD)  return json(res, 503, { error: 'ADMIN_PASSWORD not configured' });

  // Login
  if (req.method === 'POST') {
    let body; try { body = await readJson(req); } catch { return badReq(res, 'bad json'); }
    if (!body.password || body.password !== ADMIN_PASSWORD) return unauthorized(res);
    res.setHeader('Set-Cookie', `dr_admin=${adminCookieValue()}; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=86400`);
    return json(res, 200, { ok: true });
  }

  // Everything below requires the cookie.
  if (!isAdmin(req)) return unauthorized(res);

  if (req.method === 'DELETE') {
    res.setHeader('Set-Cookie', 'dr_admin=; Path=/; HttpOnly; SameSite=Strict; Secure; Max-Age=0');
    return json(res, 200, { ok: true });
  }

  if (req.method === 'GET') {
    try {
      const rows = await sb('reviews', {
        query: {
          select: 'id,listing_id,rating,text,reviewer_name,reviewer_email,status,created_at',
          status: 'eq.pending',
          order: 'created_at.asc',
          limit: '200',
        },
      });
      return json(res, 200, { pending: rows });
    } catch (e) { return serverError(res, e); }
  }

  if (req.method === 'PATCH') {
    let body; try { body = await readJson(req); } catch { return badReq(res, 'bad json'); }
    const id = String(body.id || '').trim();
    const status = String(body.status || '').trim();
    if (!id) return badReq(res, 'id required');
    if (!['approved', 'rejected', 'spam'].includes(status)) return badReq(res, 'bad status');
    try {
      const patch = { status };
      if (status === 'approved') patch.approved_at = new Date().toISOString();
      await sb('reviews?id=eq.' + id, { method: 'PATCH', prefer: 'return=minimal', body: patch });
      return json(res, 200, { ok: true, id, status });
    } catch (e) { return serverError(res, e); }
  }

  res.status(405).end();
};
