// Better Auth wired to MongoDB.
// Owns: /api/auth/*  (sign up / sign in / sign out / verify / magic link / sessions)
// Collections created automatically in Mongo: user, session, account, verification.
const { betterAuth } = require('better-auth');
const { mongodbAdapter } = require('better-auth/adapters/mongodb');
const { magicLink } = require('better-auth/plugins');
const { getClient, DB_NAME } = require('../api/_db.js');

// Better Auth needs the Mongo Db object synchronously at construction.
// We lazily resolve one, memoised, and build the auth instance once.
let authPromise = null;

async function buildAuth() {
  const client = await getClient();
  const db = client.db(DB_NAME);

  return betterAuth({
    appName: 'Dispensary.Reviews',
    database: mongodbAdapter(db),
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL || 'http://localhost:3000',
    trustedOrigins: [
      'http://localhost:3000',
      'https://dispensary.reviews',
      'https://www.dispensary.reviews',
    ],
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false, // flip on once email provider is wired
      minPasswordLength: 8,
      maxPasswordLength: 128,
    },
    plugins: [
      magicLink({
        expiresIn: 60 * 15, // 15 min
        sendMagicLink: async ({ email, url, token }) => {
          // Dev stub — logs to server stdout. Swap for Resend/Postmark later.
          console.log('');
          console.log('[magic-link] to:', email);
          console.log('[magic-link] url:', url);
          console.log('[magic-link] token:', token);
          console.log('');
        },
      }),
    ],
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24,      // refresh daily
      cookieCache: { enabled: true, maxAge: 60 * 5 },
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
