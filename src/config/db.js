import mongoose from 'mongoose';
import { logger } from './logger.js';

const READY_STATES = {
  0: 'disconnected',
  1: 'connected',
  2: 'connecting',
  3: 'disconnecting',
};

let listenersRegistered = false;

function registerMongoListeners() {
  if (listenersRegistered) {
    return;
  }

  const connection = mongoose.connection;

  connection.on('connected', () => {
    logger.info('MongoDB connection established');
  });

  connection.on('error', (err) => {
    logger.error({ err }, 'MongoDB connection error');
  });

  connection.on('disconnected', () => {
    logger.warn('MongoDB disconnected');
  });

  connection.on('reconnected', () => {
    logger.info('MongoDB reconnected');
  });

  listenersRegistered = true;
}

export async function connectMongo(uri, options = {}) {
  if (!uri) {
    throw new Error('MONGODB_URI must be provided to connect to MongoDB');
  }

  registerMongoListeners();

  mongoose.set('strictQuery', true);

  await mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    socketTimeoutMS: 45000,
    maxPoolSize: 20,
    ...options,
  });

  return mongoose.connection;
}

export async function disconnectMongo() {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
    logger.info('MongoDB connection closed');
  }
}

export async function getMongoHealth() {
  const readyState = mongoose.connection.readyState;
  const state = READY_STATES[readyState] ?? 'unknown';

  if (readyState !== 1 || !mongoose.connection.db) {
    return { status: 'down', state };
  }

  const startedAt = Date.now();
  try {
    await mongoose.connection.db.admin().ping();
    return {
      status: 'up',
      state,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    logger.error({ err }, 'MongoDB health ping failed');
    return {
      status: 'down',
      state,
      latencyMs: Date.now() - startedAt,
      error: 'Ping failed',
    };
  }
}
