// JSON body reader with a hard size cap. Prevents a malicious client from
// streaming hundreds of MB into a serverless function and OOMing it before
// JSON.parse ever runs.
const MAX_BYTES = 64 * 1024; // 64 KB — plenty for every POST we take

async function readJson(req) {
  let s = '';
  for await (const c of req) {
    s += c;
    if (s.length > MAX_BYTES) { const e = new Error('body too large'); e.code = 'body_too_large'; throw e; }
  }
  return s ? JSON.parse(s) : {};
}

module.exports = { readJson, MAX_BYTES };
