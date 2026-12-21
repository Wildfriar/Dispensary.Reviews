// GET /api/admin/upload?folder=dispensary/<slug>
//
// Returns a short-lived Cloudinary upload signature so the browser can POST
// the file straight to Cloudinary. We never proxy the bytes through our
// serverless function (which would cost CPU and hit the 4.5 MB body limit).
//
// The signature is a SHA-1 of (sorted-params + api_secret). The client sends
// { file, api_key, timestamp, signature, folder } as multipart form data to
//   https://api.cloudinary.com/v1_1/<cloud_name>/image/upload
//
// Admin-only. Requires CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and
// CLOUDINARY_API_SECRET on Vercel.

const crypto = require('crypto');
const { requireAdmin, json } = require('../../api/_session.js');
const rl = require('../../api/_ratelimit.js');

function sanitizeFolder(f) {
  // Allow dispensary/<slug> style paths; strip anything scary.
  const clean = String(f || 'dispensary/misc').replace(/[^a-zA-Z0-9/_-]/g, '').replace(/\/+/g, '/').replace(/^\/|\/$/g, '');
  return clean.startsWith('dispensary/') ? clean : 'dispensary/' + clean;
}

module.exports = async (req, res) => {
  const ctx = await requireAdmin(req, res); if (!ctx) return;
  if (req.method !== 'GET') { res.statusCode = 405; return res.end(); }
  if (!rl.limit(req, res, { bucket: 'admin.upload.sign', limit: 120, windowMs: 60 * 1000 })) return;

  const cloudName = process.env.CLOUDINARY_CLOUD_NAME;
  const apiKey = process.env.CLOUDINARY_API_KEY;
  const apiSecret = process.env.CLOUDINARY_API_SECRET;
  if (!cloudName || !apiKey || !apiSecret) {
    return json(res, 500, { error: 'cloudinary_not_configured', missing: [
      !cloudName && 'CLOUDINARY_CLOUD_NAME',
      !apiKey && 'CLOUDINARY_API_KEY',
      !apiSecret && 'CLOUDINARY_API_SECRET',
    ].filter(Boolean) });
  }

  const url = new URL(req.url, 'http://x');
  const folder = sanitizeFolder(url.searchParams.get('folder'));
  const timestamp = Math.floor(Date.now() / 1000);

  // Params the client WILL also send. Signature must cover exactly these
  // (plus any others you pin here) — Cloudinary ignores params not in the
  // signature for signed uploads, so pinning folder is important to keep
  // callers from uploading to an arbitrary place.
  const params = { folder, timestamp };
  const toSign = Object.keys(params).sort().map(k => `${k}=${params[k]}`).join('&');
  const signature = crypto.createHash('sha1').update(toSign + apiSecret).digest('hex');

  return json(res, 200, {
    cloudName,
    apiKey,
    timestamp,
    folder,
    signature,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
  });
};
