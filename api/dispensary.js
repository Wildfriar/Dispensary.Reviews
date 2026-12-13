// GET /api/dispensary?slug=<slug>
// Returns the full listing document plus owner-editable overlay if one exists.
const { db } = require('./_db.js');

module.exports = async (req, res) => {
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  const url = new URL(req.url, 'http://x');
  const slug = (url.searchParams.get('slug') || '').trim();
  if (!slug) { res.statusCode = 400; return res.end(JSON.stringify({ error: 'slug required' })); }

  const d = await db();
  const listing = await d.collection('listings').findOne({ slug });
  if (!listing) { res.statusCode = 404; return res.end(JSON.stringify({ error: 'not found' })); }

  // Apply owner-approved edits overlay (if one exists)
  const edit = await d.collection('listing_edits').findOne({ listingId: listing._id.toString(), status: 'approved' });
  const merged = edit ? { ...listing, ...edit.changes, _editAppliedAt: edit.decidedAt } : listing;

  // Expose ownership (no PII)
  const own = await d.collection('listing_ownership').findOne({ listingId: listing._id.toString() });
  merged.isClaimed = !!own;

  res.statusCode = 200;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'public, max-age=60, stale-while-revalidate=300');
  res.end(JSON.stringify({ listing: merged }));
};
