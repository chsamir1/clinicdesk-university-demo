import mongoose from 'mongoose';

mongoose.set('strictQuery', true);

/**
 * Connect to MongoDB. MONGODB_URI is the only database setting; moving from a
 * local MongoDB to Atlas changes only that value (Section 6.6, rule 6).
 */
export async function connectDb(uri, dbName) {
  await mongoose.connect(uri, {
    dbName,
    serverSelectionTimeoutMS: 8000,
    autoIndex: false, // indexes are created by scripts/create-indexes.js
  });
  return mongoose.connection;
}

export async function pingDb(timeoutMs = 2000) {
  if (mongoose.connection.readyState !== 1) return false;
  try {
    await Promise.race([
      mongoose.connection.db.admin().ping(),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), timeoutMs)),
    ]);
    return true;
  } catch {
    return false;
  }
}

export async function disconnectDb() {
  await mongoose.disconnect();
}
