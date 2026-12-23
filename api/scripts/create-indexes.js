// Index script (M-R21, B-T05): creates every index of Section 9 and checks that
// each required unique index exists. Run it on a new database before seeding.
//   npm run db:indexes
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDb } from '../src/config/db.js';
import { ALL_MODELS, REQUIRED_UNIQUE_INDEXES } from '../src/models/index.js';

export async function createIndexes({ quiet = false } = {}) {
  for (const model of Object.values(ALL_MODELS)) {
    await model.createCollection().catch(() => {});
    await model.syncIndexes();
  }
  const missing = [];
  const lines = [];
  for (const [collection, keys] of REQUIRED_UNIQUE_INDEXES) {
    const indexes = await mongoose.connection.db.collection(collection).indexes();
    const found = indexes.find((ix) => ix.unique && JSON.stringify(ix.key) === JSON.stringify(keys));
    lines.push(`${found ? 'OK     ' : 'MISSING'} ${collection} unique ${JSON.stringify(keys)}${found?.sparse ? ' (sparse)' : ''}`);
    if (!found) missing.push(`${collection} ${JSON.stringify(keys)}`);
  }
  if (!quiet) console.log(lines.join('\n'));
  return { missing, lines };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  try {
    if (!env.mongoUri) throw new Error('MONGODB_URI is empty. Copy .env.example to .env first.');
    await connectDb(env.mongoUri, env.dbName);
    console.log(`Database: ${env.dbName}`);
    const { missing } = await createIndexes();
    await mongoose.disconnect();
    if (missing.length) {
      console.error(`Missing unique indexes: ${missing.join('; ')}`);
      process.exit(1);
    }
    console.log('All unique indexes of Section 9 exist.');
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}
