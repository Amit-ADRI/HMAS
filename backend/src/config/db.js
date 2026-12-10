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
      console.error(`[migration] users TTL index drop failed: ${migrationError.message}`);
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

    console.error('Max retries reached. Exiting process.');
    process.exit(1);
  }
};

module.exports = connectDB;
