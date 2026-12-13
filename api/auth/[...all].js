// Catch-all Better Auth handler for Vercel + the local dev server.
const { getAuth } = require('../_auth.js');

module.exports = async (req, res) => {
  try {
    const auth = await getAuth();
    // Build the URL from BETTER_AUTH_URL in production so the magic-link
    // handler never trusts a client-controlled Host header. Fall back to
    // the request's own host only when the env is unset (local dev).
    const base = process.env.BETTER_AUTH_URL;
    let url;
    if (base) {
      url = base.replace(/\/+$/, '') + req.url;
    } else {
      const host = req.headers.host || 'localhost:3000';
      const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
      url = `${proto}://${host}${req.url}`;
    }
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
    const response = await auth.handler(request);

    res.statusCode = response.status;
    // Set-Cookie can appear multiple times; forEach() collapses duplicates
    // into one comma-joined value which Node then serializes as a single
    // malformed cookie. Pull them out as an array first.
    const setCookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : [];
    if (setCookies.length) res.setHeader('Set-Cookie', setCookies);
    response.headers.forEach((v, k) => {
      if (k.toLowerCase() === 'set-cookie') return;
      res.setHeader(k, v);
    });
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (e) {
    console.error('[auth handler]', e);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'auth handler error' }));
  }
};
