const mongoose = require('mongoose');

const MAX_RETRIES = 5;
const RETRY_DELAY_MS = 5000;

const connectDB = async (retryCount = 0) => {
  try {
    const conn = await mongoose.connect(process.env.MONGODB_URI, {
      serverSelectionTimeoutMS: 10000,
      socketTimeoutMS: 45000,
    });
    console.log(`MongoDB Connected: ${conn.connection.host}`);

    try {
      await require('../utils/migrateFinalSubmission').migrateFinalSubmission();
    } catch (migrationError) {
      console.error(`[migration] final-submission failed: ${migrationError.message}`);
    }

    try {
      // An old TTL index on refreshTokens.createdAt deleted whole user accounts 7 days after login.
      const indexes = await mongoose.connection.collection('users').indexes();
      if (indexes.some((index) => index.name === 'refreshTokens.createdAt_1')) {
        await mongoose.connection.collection('users').dropIndex('refreshTokens.createdAt_1');
        console.log('[migration] dropped users TTL index refreshTokens.createdAt_1');
      }
    } catch (migrationError) {
      // A brand-new database has no users collection yet: nothing to drop.
      if (migrationError.codeName !== 'NamespaceNotFound') console.error(`[migration] users TTL index drop failed: ${migrationError.message}`);
    }

    try {
      await require('../utils/migrateDataConsistency').migrateDataConsistency();
    } catch (migrationError) {
      console.error(`[migration] data-consistency failed: ${migrationError.message}`);
    }

    mongoose.connection.on('disconnected', () => {
      console.warn('MongoDB disconnected. Attempting to reconnect...');
    });

    mongoose.connection.on('reconnected', () => {
      console.log('MongoDB reconnected successfully');
    });

    mongoose.connection.on('error', (err) => {
      console.error(`MongoDB connection error: ${err.message}`);
    });
  } catch (error) {
    console.error(`MongoDB connection failed: ${error.message}`);

    if (retryCount < MAX_RETRIES) {
      console.log(
        `Retrying connection in ${RETRY_DELAY_MS / 1000}s... (attempt ${retryCount + 1}/${MAX_RETRIES})`
      );
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      return connectDB(retryCount + 1);
    }

    // Inside Next.js the web server must keep running; the next request will try to connect again.
    console.error('Max retries reached. Requests will retry the connection.');
    throw error;
  }
};

// One connection (and one run of the startup migrations) per server process. Cached on globalThis
// so Next.js dev reloads reuse it; a failed attempt is forgotten so a later request can retry.
const ensureDB = () => {
  if (!globalThis.__aoBsssDb) {
    globalThis.__aoBsssDb = connectDB().catch((error) => { globalThis.__aoBsssDb = null; throw error; });
  }
  return globalThis.__aoBsssDb;
};

module.exports = connectDB;
module.exports.ensureDB = ensureDB;
