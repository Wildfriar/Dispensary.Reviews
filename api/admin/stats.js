// GET /api/admin/stats → dashboard home KPIs
const { requireAdmin, json } = require('../_session.js');
const { db } = require('../_db.js');

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  const d = await db();

  const [listingsTotal, claimsPending, editsPending, usersTotal, ownersTotal] = await Promise.all([
    d.collection('listings').countDocuments(),
    d.collection('listing_claims').countDocuments({ status: 'pending' }),
    d.collection('listing_edits').countDocuments({ status: 'pending' }),
    d.collection('user').countDocuments(),
    d.collection('profiles').countDocuments({ role: 'owner' }),
  ]);

  return json(res, 200, {
    listings: listingsTotal,
    claimsPending,
    editsPending,
    users: usersTotal,
    owners: ownersTotal,
  });
};
