// One-shot connectivity test for MongoDB Atlas.
// Run: node scripts/mongo-ping.js
// Writes one doc to a `_ping` collection, reads it back, prints summary, exits.
require('dotenv').config();
const { db, getClient, DB_NAME } = require('../api/_db.js');

(async () => {
  const start = Date.now();
  try {
    const d = await db();
    const col = d.collection('_ping');
    const now = new Date();
    const r = await col.insertOne({ at: now, from: 'mongo-ping.js' });
    const back = await col.findOne({ _id: r.insertedId });
    const count = await col.countDocuments({});
    console.log('✓ connected to', DB_NAME);
    console.log('✓ inserted id:', r.insertedId.toString());
    console.log('✓ read back at:', back.at.toISOString());
    console.log('  total _ping docs:', count);
    console.log('  elapsed:', (Date.now() - start) + 'ms');
  } catch (e) {
    console.error('✗ FAILED:', e.message);
    process.exitCode = 1;
  } finally {
    const client = await getClient().catch(() => null);
    if (client) await client.close();
  }
})();
