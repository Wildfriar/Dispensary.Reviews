// Google Places reviews fetch + cache helpers.
//
// Policy:
//  - Only fetch for paid tiers: 'premium' → 5 reviews, 'select' → 3.
//  - Google's Place Details API returns up to 5 reviews per call; we slice.
//  - Google TOS: cache at most ~30 days. We refresh monthly via cron.
//  - Required display: reviewer name, profile photo link, review time,
//    link back to Google listing (we store authorAttribution for this).
//
// Cost per month at full paid-tier coverage:
//   313 listings × 1 Place Details (Enterprise SKU) call
//   = 313 × $25/1000 ≈ $7.83/month, inside the $200 free credit.

const { db } = require('./_db.js');

const API_KEY = process.env.GOOGLE_PLACES_API_KEY;
const DETAILS_URL = 'https://places.googleapis.com/v1/places/';
const REVIEWS_FIELD_MASK = 'id,displayName,rating,userRatingCount,googleMapsUri,reviews';
const CACHE_TTL_MS = 28 * 24 * 3600 * 1000; // 28 days (safe inside 30-day TOS window)
const CACHE_COLLECTION = 'google_reviews_cache';

function reviewsLimitForTier(tier) {
  if (tier === 'premium') return 5;
  if (tier === 'select') return 3;
  return 0;
}

async function fetchReviewsFromGoogle(placeId) {
  if (!API_KEY) throw new Error('GOOGLE_PLACES_API_KEY missing');
  const res = await fetch(DETAILS_URL + encodeURIComponent(placeId), {
    headers: { 'X-Goog-Api-Key': API_KEY, 'X-Goog-FieldMask': REVIEWS_FIELD_MASK },
  });
  if (!res.ok) throw new Error('Places details ' + res.status + ': ' + (await res.text()).slice(0, 200));
  const j = await res.json();
  return {
    placeId: j.id || placeId,
    displayName: (j.displayName && j.displayName.text) || '',
    rating: typeof j.rating === 'number' ? j.rating : null,
    userRatingCount: typeof j.userRatingCount === 'number' ? j.userRatingCount : null,
    googleMapsUri: j.googleMapsUri || null,
    reviews: Array.isArray(j.reviews) ? j.reviews.map(normalizeReview) : [],
  };
}

function normalizeReview(r) {
  const a = r.authorAttribution || {};
  return {
    name: r.name || null,
    rating: typeof r.rating === 'number' ? r.rating : null,
    text: (r.text && r.text.text) || (r.originalText && r.originalText.text) || '',
    languageCode: (r.text && r.text.languageCode) || null,
    relativePublishTimeDescription: r.relativePublishTimeDescription || '',
    publishTime: r.publishTime || null,
    authorName: a.displayName || '',
    authorUri: a.uri || null,
    authorPhotoUri: a.photoUri || null,
  };
}

async function readCached(placeId) {
  const database = await db();
  return database.collection(CACHE_COLLECTION).findOne({ placeId });
}

async function writeCached(placeId, payload) {
  const database = await db();
  await database.collection(CACHE_COLLECTION).updateOne(
    { placeId },
    { $set: { placeId, ...payload, fetchedAt: new Date() } },
    { upsert: true },
  );
}

function isFresh(cacheDoc) {
  if (!cacheDoc || !cacheDoc.fetchedAt) return false;
  return Date.now() - new Date(cacheDoc.fetchedAt).getTime() < CACHE_TTL_MS;
}

// Returns the cached review payload for a listing, or null if the listing
// isn't eligible (no googlePlaceId, or non-paid tier).
// Does NOT fetch on cache miss — the cron handler does that.
async function getCachedReviewsForListing(listing) {
  if (!listing || !listing.googlePlaceId) return null;
  const limit = reviewsLimitForTier(listing.featureTier);
  if (limit === 0) return null;
  const cached = await readCached(listing.googlePlaceId);
  if (!cached || !cached.reviews) return null;
  return {
    rating: cached.rating,
    userRatingCount: cached.userRatingCount,
    googleMapsUri: cached.googleMapsUri,
    reviews: cached.reviews.slice(0, limit),
    fetchedAt: cached.fetchedAt,
    stale: !isFresh(cached),
  };
}

// Fetch + write one listing's reviews. Returns { ok, placeId, cached }.
async function refreshOneListingReviews(listing) {
  if (!listing || !listing.googlePlaceId) return { ok: false, reason: 'no-place-id' };
  try {
    const payload = await fetchReviewsFromGoogle(listing.googlePlaceId);
    await writeCached(listing.googlePlaceId, payload);
    return { ok: true, placeId: listing.googlePlaceId, reviewCount: payload.reviews.length };
  } catch (err) {
    return { ok: false, placeId: listing.googlePlaceId, reason: err.message };
  }
}

module.exports = {
  CACHE_COLLECTION,
  CACHE_TTL_MS,
  reviewsLimitForTier,
  getCachedReviewsForListing,
  refreshOneListingReviews,
  fetchReviewsFromGoogle,
  isFresh,
};
