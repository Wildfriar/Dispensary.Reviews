// POST /api/helpful  { review_id }  → increments helpful_count, de-duped per browser.
const { sb, isConfigured, json, badReq, serverError, voterHash, readJson } = require('./_lib.js');

module.exports = async (req, res) => {
  if (!isConfigured()) return json(res, 200, { ok: false, reason: 'disabled' });
  if (req.method !== 'POST') { res.status(405).end(); return; }
  let body; try { body = await readJson(req); } catch { return badReq(res, 'bad json'); }
  const review_id = String(body.review_id || '').trim();
  if (!review_id) return badReq(res, 'review_id required');
  const voter_hash = voterHash(req);
  try {
    // Insert vote; if one already exists for this (review, voter) pair, Postgres
    // returns a 409 unique_violation and we skip the counter bump.
    try {
      await sb('review_votes', { method: 'POST', prefer: 'return=minimal', body: [{ review_id, voter_hash }] });
    } catch (e) {
      if (/duplicate|unique|conflict/i.test(e.message)) return json(res, 200, { ok: true, already: true });
      throw e;
    }
    // Bump the denormalized counter via rpc isn't needed — read + write.
    const rows = await sb('reviews', { query: { select: 'helpful_count', id: 'eq.' + review_id, limit: '1' } });
    const n = (rows[0]?.helpful_count || 0) + 1;
    await sb('reviews?id=eq.' + review_id, { method: 'PATCH', prefer: 'return=minimal', body: { helpful_count: n } });
    return json(res, 200, { ok: true, helpful_count: n });
  } catch (e) { return serverError(res, e); }
};
