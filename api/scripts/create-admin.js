// Creates the first admin from environment variables (D-R09). The repository
// holds no default password.
//   SEED_ADMIN_EMAIL=... SEED_ADMIN_PASSWORD=... npm run create-admin
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { connectDb } from '../src/config/db.js';
import { User } from '../src/models/index.js';

const email = (process.env.SEED_ADMIN_EMAIL || '').trim().toLowerCase();
const password = process.env.SEED_ADMIN_PASSWORD || '';
if (!email || password.length < 10) {
  console.error('Set SEED_ADMIN_EMAIL and SEED_ADMIN_PASSWORD (10+ characters) first.');
  process.exit(1);
}
try {
  await connectDb(env.mongoUri, env.dbName);
  if (await User.exists({ email })) {
    console.log(`An account for ${email} already exists. Nothing changed.`);
  } else {
    await User.create({ name: 'Clinic Admin', email, role: 'admin', passwordHash: await bcrypt.hash(password, 12), mustChangePassword: false });
    console.log(`Admin ${email} created in ${env.dbName}.`);
  }
  await mongoose.disconnect();
} catch (err) {
  console.error(err.message);
  process.exit(1);
}
