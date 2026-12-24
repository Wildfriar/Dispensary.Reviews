// GET /api/admin/stats → dashboard home KPIs
const { requireAdmin, json } = require('../../api/_session.js');
const { db } = require('../../api/_db.js');

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  const d = await db();

  const [listingsTotal, hempTotal, claimsPending, editsPending, usersTotal, ownersTotal,
         premiumCount, selectCount, claimedListingIds,
         duplicatesFlagged, googleReviewsCached, googleReviewsRejected, nativeReviewsPending,
         topCitiesAgg, topStatesAgg, topTiersAgg] = await Promise.all([
    d.collection('listings').countDocuments(),
    d.collection('hemp_cbd_listings').countDocuments(),
    d.collection('listing_claims').countDocuments({ status: 'pending' }),
    d.collection('listing_edits').countDocuments({ status: 'pending' }),
    d.collection('user').countDocuments(),
    d.collection('profiles').countDocuments({ role: 'owner' }),
    d.collection('listings').countDocuments({ featureTier: 'premium' }),
    d.collection('listings').countDocuments({ featureTier: 'select' }),
    d.collection('listing_ownership').distinct('listingId'),
    d.collection('listings').countDocuments({ duplicateOf: { $exists: true, $ne: null, $ne: '' } }),
    d.collection('google_reviews_cache').countDocuments({}),
    d.collection('listings').countDocuments({ googlePlaceMatchConfidence: 'rejected' }),
    d.collection('dispensary_reviews').countDocuments({ status: 'pending' }),
    d.collection('listings').aggregate([
      { $match: { city: { $type: 'string', $ne: '' } } },
      { $group: { _id: '$city', count: { $sum: 1 } } },
      { $sort: { count: -1 } }, { $limit: 8 },
    ]).toArray(),
    d.collection('listings').aggregate([
      { $match: { state: { $type: 'string', $ne: '' } } },
      { $group: { _id: '$state', count: { $sum: 1 } } },
      { $sort: { count: -1 } }, { $limit: 8 },
    ]).toArray(),
    d.collection('listings').aggregate([
      { $group: { _id: { $ifNull: ['$featureTier', 'free'] }, count: { $sum: 1 } } },
      { $sort: { count: -1 } },
    ]).toArray(),
  ]);
  const claimedTotal = claimedListingIds.length;
  // Free-claimed = ownership rows minus the paying ones; approximate by pulling tiers for owned ids
  const paidOwnedIds = await d.collection('listings')
    .find({ slug: { $in: claimedListingIds }, featureTier: { $in: ['select', 'premium'] } })
    .project({ slug: 1 }).toArray();
  const freeClaimed = Math.max(0, claimedTotal - paidOwnedIds.length);
  const freeUnclaimed = Math.max(0, listingsTotal - claimedTotal - premiumCount - selectCount);

  const topCities = topCitiesAgg.map(r => ({ name: r._id, count: r.count }));
  const topStates = topStatesAgg.map(r => ({ name: r._id, count: r.count }));
  const topTiers = topTiersAgg.map(r => ({ tier: r._id || 'free', count: r.count }));

  return json(res, 200, {
    listings: listingsTotal,
    hemp: hempTotal,
    totalShops: listingsTotal + hempTotal,
    claimsPending, editsPending,
    users: usersTotal, owners: ownersTotal,
    tiers: { freeUnclaimed, freeClaimed, select: selectCount, premium: premiumCount },
    reviewsPending: nativeReviewsPending,
    dataQuality: {
      duplicatesFlagged,
      googleReviewsCached,
      googleReviewsRejected,
      nativeReviewsPending,
    },
    topCities, topStates, topTiers,
  });
};
