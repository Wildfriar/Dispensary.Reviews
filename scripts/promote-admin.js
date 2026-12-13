#!/usr/bin/env node
// Flip a user's profiles.role to 'admin' by email.
// Usage: node scripts/promote-admin.js <email>
require('dotenv').config();
const { MongoClient } = require('mongodb');

(async () => {
  const email = (process.argv[2] || '').trim().toLowerCase();
  if (!email) { console.error('usage: node scripts/promote-admin.js <email>'); process.exit(1); }

  const client = new MongoClient(process.env.MONGODB_URI);
  await client.connect();
  const db = client.db(process.env.MONGODB_DB || 'dispensary_reviews');

  const user = await db.collection('user').findOne({ email });
  if (!user) {
    console.error(`no user with email ${email}. sign up at /auth/signup first.`);
    await client.close(); process.exit(2);
  }
  const userId = String(user._id);
  const now = new Date();
  await db.collection('profiles').updateOne(
    { userId },
    { $set: { role: 'admin', email, updatedAt: now }, $setOnInsert: { userId, createdAt: now } },
    { upsert: true },
  );
  console.log(`promoted ${email} (userId=${userId}) → admin`);
  await client.close();
})().catch(e => { console.error(e); process.exit(1); });
