// Catch-all Better Auth handler for Vercel + the local dev server.
// Imports are deferred inside the handler so an import-time failure returns
// a readable JSON error instead of Vercel's opaque FUNCTION_INVOCATION_FAILED.
module.exports = async (req, res) => {
  const diag = {
    env: {
      MONGODB_URI: !!process.env.MONGODB_URI,
      MONGODB_DB: !!process.env.MONGODB_DB,
      BETTER_AUTH_SECRET: !!process.env.BETTER_AUTH_SECRET,
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL || '(unset)',
    },
    node: process.version,
    step: 'start',
  };
  try {
    diag.step = 'require _auth';
    const { getAuth } = require('../_auth.js');
    diag.step = 'build auth';
    const auth = await getAuth();
    diag.step = 'build request';
    const host = req.headers.host || 'localhost:3000';
    const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
    const url = `${proto}://${host}${req.url}`;
    const headers = new Headers();
    for (const [k, v] of Object.entries(req.headers)) {
      if (v == null) continue;
      if (Array.isArray(v)) v.forEach(x => headers.append(k, x));
      else headers.set(k, v);
    }
    const hasBody = !['GET', 'HEAD'].includes(req.method);
    let body;
    if (hasBody) {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      body = Buffer.concat(chunks);
    }
    const request = new Request(url, { method: req.method, headers, body });
    diag.step = 'call auth.handler';
    const response = await auth.handler(request);
    res.statusCode = response.status;
    // Set-Cookie can appear multiple times; forEach() collapses them into one
    // comma-joined value which Node then serializes as a single malformed
    // cookie. Pull them out as an array first, then copy the rest.
    const setCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [];
    if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
    response.headers.forEach((v, k) => {
      if (k.toLowerCase() === 'set-cookie') return;
      res.setHeader(k, v);
    });
    const buf = Buffer.from(await response.arrayBuffer());
    res.end(buf);
  } catch (e) {
    console.error('[auth handler]', diag, e);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({
      error: 'auth handler error',
      detail: e && e.message ? e.message : String(e),
      stack: (e && e.stack ? String(e.stack).split('\n').slice(0, 6) : null),
      diag,
    }));
  }
};
