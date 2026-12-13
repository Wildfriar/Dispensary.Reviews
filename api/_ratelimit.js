// Minimal in-memory per-IP rate limiter.
//
// This is NOT distributed — on Vercel each serverless instance has its own
// Map, so bursts across instances can exceed the limit. It still cuts the
// per-instance blast radius of credential stuffing, claim spam, and search
// hammering by ~90% and costs nothing. Upgrade to @upstash/ratelimit when a
// Redis-backed limit is justified.
const buckets = new Map();
const MAX_KEYS = 20000;

function clientIp(req) {
  const xff = req.headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return req.socket?.remoteAddress || 'unknown';
}

// Returns { ok: bool, remaining: number, resetAt: number }. ok=false → reject.
function check(key, limit, windowMs) {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b || now > b.resetAt) {
    b = { count: 0, resetAt: now + windowMs };
    buckets.set(key, b);
  }
  b.count++;
  if (buckets.size > MAX_KEYS) {
    // Opportunistic sweep of stale buckets so Map doesn't grow unbounded.
    for (const [k, v] of buckets) if (v.resetAt < now) buckets.delete(k);
  }
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count), resetAt: b.resetAt };
}

// Apply a limit and, if exceeded, send 429. Returns true when caller should proceed.
function limit(req, res, { bucket, limit: max, windowMs }) {
  const ip = clientIp(req);
  const key = `${bucket}:${ip}`;
  const { ok, remaining, resetAt } = check(key, max, windowMs);
  res.setHeader('X-RateLimit-Limit', String(max));
  res.setHeader('X-RateLimit-Remaining', String(remaining));
  res.setHeader('X-RateLimit-Reset', String(Math.ceil(resetAt / 1000)));
  if (!ok) {
    const retryAfter = Math.max(1, Math.ceil((resetAt - Date.now()) / 1000));
    res.setHeader('Retry-After', String(retryAfter));
    res.statusCode = 429;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ error: 'rate limit exceeded', retryAfter }));
    return false;
  }
  return true;
}

module.exports = { limit, check, clientIp };
