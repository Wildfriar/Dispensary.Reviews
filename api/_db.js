// MongoDB connection helper for the Dispensary.Reviews serverless API.
// Reuses one MongoClient across invocations (important on Vercel — a fresh
// client per request exhausts Atlas's connection quota).
const { MongoClient } = require('mongodb');

const URI = process.env.MONGODB_URI;
const DB_NAME = process.env.MONGODB_DB || 'dispensary_reviews';

if (!URI) {
  // Don't throw at import time — some non-DB routes shouldn't crash
  // just because the env var is missing. The `db()` call will throw.
  console.warn('[_db] MONGODB_URI is not set');
}

let clientPromise = null;

function getClient() {
  if (!URI) throw new Error('MONGODB_URI is not configured');
  if (!clientPromise) {
    const client = new MongoClient(URI, {
      // Pool sized conservatively for serverless. A warm function can hold
      // a few sockets; a cold one gets a new pool.
      maxPoolSize: 10,
      minPoolSize: 0,
      serverSelectionTimeoutMS: 5000,
    });
    clientPromise = client.connect();
  }
  return clientPromise;
}

async function db() {
  const client = await getClient();
  return client.db(DB_NAME);
}

// Escape user-supplied input for safe use in a `new RegExp(...)`. The hand-
// rolled version was copy-pasted into admin/listings.js (3×) and admin/users.js
// (2×); drift is a ReDoS footgun.
function escapeRegex(s) { return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

module.exports = { db, getClient, DB_NAME, escapeRegex };
