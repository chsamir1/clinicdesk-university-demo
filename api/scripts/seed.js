// Seed script (Section 12.5): loads fake data set S0, S1, S2 or S3.
//   npm run seed -- S0          base data (clinic, doctors, accounts)
//   npm run seed -- S1          S0 plus 40 bookings for the report tests
//   npm run seed -- S2          S0 plus 1,000 bookings for report timing
//   npm run seed -- S3          S0 plus a fully booked Monday and 4 waitlist entries
// Add --keep to keep existing bookings. Accounts are never deleted by a seed.
// Passwords come from SEED_ADMIN_PASSWORD and SEED_DOCTOR_PASSWORD; if they are
// empty a random password is generated and printed once.
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDb } from '../src/config/db.js';
import { resetData, seedS0, seedS1, seedS2, seedS3 } from '../src/services/seedData.js';
import { createIndexes } from './create-indexes.js';

const args = process.argv.slice(2);
const set = (args.find((a) => /^S[0-3]$/i.test(a)) || 'S0').toUpperCase();
const keep = args.includes('--keep');

if (env.isProduction && env.dbName !== 'clinicdesk_test' && env.dbName !== 'clinicdesk_demo') {
  console.error('Refusing to seed: DB_NAME must be clinicdesk_test or clinicdesk_demo.');
  process.exit(1);
}

try {
  await connectDb(env.mongoUri, env.dbName);
  console.log(`Database: ${env.dbName}. Loading ${set}${keep ? ' (keeping existing data)' : ''}.`);
  await createIndexes({ quiet: true });
  if (!keep) await resetData({ users: false });
  const s0 = await seedS0();
  console.log(`S0: ${s0.doctors} doctors (3 active, 1 inactive).`);
  for (const a of s0.accounts) {
    if (a.created && a.generatedPassword) console.log(`  account ${a.email}  password: ${a.generatedPassword}  (shown once; change it after login)`);
    else console.log(`  account ${a.email} ${a.created ? 'created (password from .env)' : 'already exists'}`);
  }
  if (set === 'S1') {
    const e = await seedS1();
    console.log('S1 loaded. Expected report values:');
    console.log(JSON.stringify(e, null, 2));
  }
  if (set === 'S2') {
    const e = await seedS2();
    console.log(`S2 loaded: ${e.total} bookings from ${e.range.from} to ${e.range.to}.`);
  }
  if (set === 'S3') {
    const e = await seedS3();
    console.log(`S3 loaded: Dr. Aamir Sheikh fully booked on ${e.monday} (${e.bookings} bookings), ${e.waitlist} waitlist entries.`);
  }
  await mongoose.disconnect();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
