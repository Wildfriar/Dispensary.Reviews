// Dev server for the built site (dist/) with API route support.
// Usage: npm run build && npm start   (PORT env var, default 3000)
//
// Routes:
//   /api/auth/*  → Better Auth (sign up, sign in, magic link, session, sign out)
//   everything else → static file from dist/ (or site/ if dist/ doesn't exist)
require('dotenv').config();
const http = require('http');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, fs.existsSync(path.join(__dirname, 'dist')) ? 'dist' : 'site');
const port = Number(process.env.PORT) || 3000;
const types = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.webp': 'image/webp', '.ico': 'image/x-icon', '.txt': 'text/plain; charset=utf-8',
};

// Lazy-loaded Vercel-style API handlers keyed by their mount path.
// Order matters: more-specific prefixes first.
const apiRoutes = [
  { prefix: '/api/auth/', module: './api/auth/[...all].js' },
  { exact: '/api/listings', module: './api/listings.js' },
  { exact: '/api/dispensary', module: './api/dispensary.js' },
  { exact: '/api/profile', module: './api/profile.js' },
  { exact: '/api/claims', module: './api/claims.js' },
  { exact: '/api/admin/stats', module: './api/admin/stats.js' },
  { exact: '/api/admin/claims', module: './api/admin/claims.js' },
  { exact: '/api/admin/listings', module: './api/admin/listings.js' },
  { exact: '/api/admin/users', module: './api/admin/users.js' },
  { exact: '/api/admin/edits', module: './api/admin/edits.js' },
  { exact: '/api/owner/listing', module: './api/owner/listing.js' },
];
const handlerCache = new Map();
function loadHandler(mod) {
  if (!handlerCache.has(mod)) handlerCache.set(mod, require(mod));
  return handlerCache.get(mod);
}

// Adapt a Node res so Vercel-style `res.status().setHeader().end()` chains work.
function enrichRes(res) {
  res.status = function (code) { this.statusCode = code; return this; };
  return res;
}

http.createServer(async (req, res) => {
  const pathname = (() => {
    try { return decodeURIComponent(new URL(req.url, 'http://x').pathname); }
    catch { return '/'; }
  })();

  // API routes
  const route = apiRoutes.find(r =>
    (r.prefix && pathname.startsWith(r.prefix)) ||
    (r.exact && (pathname === r.exact || pathname === r.exact + '/'))
  );
  if (route) {
    try {
      const handler = loadHandler(path.resolve(__dirname, route.module));
      enrichRes(res);
      await handler(req, res);
    } catch (e) {
      console.error('[api]', e);
      if (!res.headersSent) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'server error', detail: e.message }));
      }
    }
    return;
  }

  // Static files
  let rel = pathname;
  if (rel.endsWith('/')) rel += 'index.html';
  const file = path.join(root, path.normalize(rel));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }

  fs.stat(file, (err, st) => {
    // Unknown paths fall back to the home page (the site uses #hash routing).
    const target = !err && st.isFile() ? file : path.join(root, 'index.html');
    const ext = path.extname(target).toLowerCase();
    res.writeHead(200, {
      'Content-Type': types[ext] || 'application/octet-stream',
      'Cache-Control': 'no-store, no-cache, must-revalidate, max-age=0',
      'Pragma': 'no-cache',
      'Expires': '0',
    });
    fs.createReadStream(target).pipe(res);
  });
}).listen(port, () => console.log(`Dispensary.Reviews running at http://localhost:${port} (serving ${path.basename(root)}/, /api/auth/* → Better Auth)`));
