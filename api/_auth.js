// Better Auth wired to MongoDB.
// Owns: /api/auth/*  (sign up / sign in / sign out / verify / magic link / sessions)
// Collections created automatically in Mongo: user, session, account, verification.
// better-auth ships as ESM only — use dynamic import() from this CJS file
// so it loads on Vercel's Node 26 runtime without ERR_REQUIRE_ESM.
const { getClient, DB_NAME } = require('./_db.js');

// Send a magic-link email via Resend (free tier, 3,000/mo).
// If RESEND_API_KEY is not set, falls back to logging the URL so the
// server operator can retrieve it until the provider is wired up.
async function sendMagicLinkEmail({ email, url }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAGIC_LINK_FROM || 'Dispensary.Reviews <onboarding@resend.dev>';

  if (!key) {
    console.warn('[magic-link] RESEND_API_KEY not set — printing URL to stdout only');
    console.warn('[magic-link] to:', email);
    console.warn('[magic-link] url:', url);
    return;
  }

  const html = `<!doctype html><html><body style="font:16px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:#333121;max-width:520px;margin:40px auto;padding:0 20px">
<h2 style="color:#026873;margin:0 0 10px">Sign in to Dispensary.Reviews</h2>
<p>Click the button below to sign in. This link expires in 15 minutes and can only be used once.</p>
<p style="margin:28px 0"><a href="${url}" style="display:inline-block;background:#026873;color:#fff;padding:14px 26px;border-radius:8px;text-decoration:none;font-weight:600">Sign in</a></p>
<p style="color:#6b7280;font-size:13px">If the button doesn't work, paste this URL into your browser:<br><span style="word-break:break-all">${url}</span></p>
<p style="color:#6b7280;font-size:12px;margin-top:40px">If you didn't request this email, you can safely ignore it.</p>
</body></html>`;
  const text = `Sign in to Dispensary.Reviews\n\nOpen this URL in your browser (expires in 15 minutes):\n${url}\n\nIf you didn't request this email, you can safely ignore it.`;

  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
      body: JSON.stringify({
        from,
        to: [email],
        subject: 'Your Dispensary.Reviews sign-in link',
        html,
        text,
      }),
    });
    if (!r.ok) {
      const body = await r.text().catch(() => '');
      console.error('[magic-link] resend failed', r.status, body.slice(0, 200));
      throw new Error('email provider rejected the request');
    }
  } catch (e) {
    console.error('[magic-link] send failed:', e.message);
    throw e;
  }
}

async function sendResetPasswordEmail({ user, url }) {
  const key = process.env.RESEND_API_KEY;
  const from = process.env.MAGIC_LINK_FROM || 'Dispensary.Reviews <onboarding@resend.dev>';
  const email = user?.email;
  if (!email) return;
  if (!key) {
    console.warn('[reset-password] RESEND_API_KEY not set — printing URL to stdout only');
    console.warn('[reset-password] to:', email);
    console.warn('[reset-password] url:', url);
    return;
  }
  const html = `<!doctype html><html><body style="font:16px/1.6 -apple-system,Segoe UI,Arial,sans-serif;color:#333121;max-width:520px;margin:40px auto;padding:0 20px">
<h2 style="color:#026873;margin:0 0 10px">Set your Dispensary.Reviews password</h2>
<p>Thanks for claiming your listing. Click the button below to set a password and open your dashboard. This link is valid for 24 hours.</p>
<p style="margin:28px 0"><a href="${url}" style="display:inline-block;background:#026873;color:#fff;padding:14px 26px;border-radius:8px;text-decoration:none;font-weight:600">Set my password</a></p>
<p style="color:#6b7280;font-size:13px">If the button doesn't work, paste this URL into your browser:<br><span style="word-break:break-all">${url}</span></p>
<p style="color:#6b7280;font-size:12px;margin-top:40px">If you didn't request this email, you can safely ignore it.</p>
</body></html>`;
  const text = `Set your Dispensary.Reviews password\n\nOpen this URL in your browser (valid 24 hours):\n${url}\n\nIf you didn't request this email, you can safely ignore it.`;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${key}` },
      body: JSON.stringify({ from, to: [email], subject: 'Set your Dispensary.Reviews password', html, text }),
    });
    if (!r.ok) {
      const body = await r.text().catch(() => '');
      console.error('[reset-password] resend failed', r.status, body.slice(0, 200));
      throw new Error('email provider rejected the request');
    }
  } catch (e) {
    console.error('[reset-password] send failed:', e.message);
    throw e;
  }
}

let authPromise = null;

async function buildAuth() {
  const [{ betterAuth }, { mongodbAdapter }, { magicLink }] = await Promise.all([
    import('better-auth'),
    import('better-auth/adapters/mongodb'),
    import('better-auth/plugins'),
  ]);
  const client = await getClient();
  const db = client.db(DB_NAME);

  return betterAuth({
    appName: 'Dispensary.Reviews',
    database: mongodbAdapter(db),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:3000',
    trustedOrigins: (() => {
      const base = process.env.BETTER_AUTH_URL;
      if (base) {
        // Production/preview: only the deployed origin (+ bare apex / www).
        const o = base.replace(/\/+$/, '');
        const host = new URL(o).host.replace(/^www\./, '');
        return [o, `https://${host}`, `https://www.${host}`];
      }
      return ['http://localhost:3000', 'http://localhost:3361', 'http://127.0.0.1:3000'];
    })(),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false, // flip on once email provider is wired
      minPasswordLength: 8,
      maxPasswordLength: 128,
      resetPasswordTokenExpiresIn: 60 * 60 * 24, // 24h — plenty of time to open the "set your password" email
      sendResetPassword: sendResetPasswordEmail,
    },
    plugins: [
      magicLink({
        expiresIn: 60 * 15, // 15 min
        sendMagicLink: sendMagicLinkEmail,
      }),
    ],
    session: {
      expiresIn: 60 * 60 * 24 * 14, // 14 days (was 30 — tighter TTL per security audit)
      updateAge: 60 * 60 * 24,      // refresh daily
      cookieCache: { enabled: true, maxAge: 60 * 5 },
    },
    rateLimit: {
      enabled: true,
      window: 60,          // 1 minute window
      max: 100,            // 100 requests per window per IP overall
      customRules: {
        '/sign-in/magic-link': { window: 60, max: 5 },     // 5 magic-link requests / min / IP
        '/sign-in/email':      { window: 60, max: 10 },    // email+password login attempts
        '/sign-up/email':      { window: 60 * 60, max: 10 }, // sign-ups
      },
    },
    user: {
      additionalFields: {
        // We'll use a separate `profiles` collection for app-specific data
        // (role, phone, etc.) so Better Auth's own user doc stays clean.
      },
    },
  });
}

async function getAuth() {
  if (!authPromise) authPromise = buildAuth();
  return authPromise;
}

module.exports = { getAuth };
