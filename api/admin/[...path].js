// Catch-all router for the /api/admin/* surface. Vercel's Hobby plan caps
// a project at 12 serverless functions; collapsing the six admin endpoints
// into one router keeps us well under that limit and leaves room to grow.
//
// Each sub-route's handler module lives under lib/admin/ (outside api/ so
// Vercel does not count them as functions of their own). The router takes
// the first segment after /api/admin/ and dispatches:
//
//   /api/admin/claims     -> lib/admin/claims.js
//   /api/admin/edits      -> lib/admin/edits.js
//   /api/admin/listings   -> lib/admin/listings.js
//   /api/admin/me         -> lib/admin/me.js
//   /api/admin/stats      -> lib/admin/stats.js
//   /api/admin/users      -> lib/admin/users.js

const HANDLERS = {
  analytics: require('../../lib/admin/analytics.js'),
  claims:    require('../../lib/admin/claims.js'),
  edits:     require('../../lib/admin/edits.js'),
  listings:  require('../../lib/admin/listings.js'),
  me:        require('../../lib/admin/me.js'),
  reviews:   require('../../lib/admin/reviews.js'),
  stats:     require('../../lib/admin/stats.js'),
  upload:    require('../../lib/admin/upload.js'),
  users:     require('../../lib/admin/users.js'),
};

module.exports = async (req, res) => {
  // Vercel sets req.query.path to the matched segments (array for catch-all).
  // Also parse req.url as a fallback so direct Node tests work.
  let first = null;
  const q = req.query && req.query.path;
  if (Array.isArray(q) && q.length) first = String(q[0]).toLowerCase();
  else if (typeof q === 'string' && q) first = q.split('/')[0].toLowerCase();
  if (!first) {
    const m = (req.url || '').match(/\/api\/admin\/([^/?#]+)/);
    if (m) first = m[1].toLowerCase();
  }

  const handler = first && HANDLERS[first];
  if (!handler) {
    res.statusCode = 404;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ error: 'unknown admin route', route: first || null }));
    return;
  }
  return handler(req, res);
};
