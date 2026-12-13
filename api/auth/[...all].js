// Catch-all Better Auth handler for Vercel + the local dev server.
// Converts a Node IncomingMessage into a Fetch-API Request, passes it to
// Better Auth, and streams the Response back.
const { getAuth } = require('../../lib/auth.js');

module.exports = async (req, res) => {
  try {
    const auth = await getAuth();
    const host = req.headers.host || 'localhost:3000';
    const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0].trim();
    const url = `${proto}://${host}${req.url}`;

    // Build a Fetch Request from the Node IncomingMessage.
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
    response.headers.forEach((v, k) => res.setHeader(k, v));
    const buf = Buffer.from(await response.arrayBuffer());
    res.end(buf);
  } catch (e) {
    console.error('[auth handler]', e);
    res.statusCode = 500;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'auth handler error', detail: e.message }));
  }
};
