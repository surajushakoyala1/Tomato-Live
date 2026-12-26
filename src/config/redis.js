import Redis from 'ioredis';
import { logger } from './logger.js';

let redisClient = null;
let lastRedisUrl = null;

function attachRedisListeners(client, name) {
  client.on('connect', () => {
    logger.info({ client: name }, 'Redis connecting');
  });

  client.on('ready', () => {
    logger.info({ client: name }, 'Redis connection ready');
  });

  client.on('error', (err) => {
    logger.error({ err, client: name }, 'Redis error');
  });

  client.on('close', () => {
    logger.warn({ client: name }, 'Redis connection closed');
  });

  client.on('reconnecting', (delay) => {
    logger.info({ client: name, delayMs: delay }, 'Redis reconnecting');
  });
}

export function createRedisClient(url, options = {}) {
  if (!url) {
    throw new Error('REDIS_URL must be provided to create a Redis client');
  }

  const { name = 'default', ...redisOptions } = options;

  const client = new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 3,
    connectTimeout: 5000,
    retryStrategy(times) {
      if (times > 10) {
        return null;
      }
      return Math.min(times * 200, 2000);
    },
    ...redisOptions,
  });

  attachRedisListeners(client, name);
  return client;
}

/**
 * Reusable connection factory configured specifically for BullMQ queues/workers.
 * BullMQ requires maxRetriesPerRequest: null and enableReadyCheck: false.
 */
export function createBullMQConnection(url = lastRedisUrl) {
  return createRedisClient(url, {
    name: 'bullmq',
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
  });
}

export async function connectRedis(url) {
  if (!url) {
    throw new Error('REDIS_URL must be provided to connect to Redis');
  }

  lastRedisUrl = url;

  if (redisClient && redisClient.status === 'ready') {
    return redisClient;
  }

  let hasConnected = false;

  const client = createRedisClient(url, {
    name: 'primary',
    retryStrategy(times) {
      if (!hasConnected) {
        return null;
      }
      if (times > 10) {
        return null;
      }
      return Math.min(times * 200, 2000);
    },
  });

  client.once('ready', () => {
    hasConnected = true;
  });

  try {
    await client.connect();
    await client.ping();
    hasConnected = true;
    redisClient = client;
    return redisClient;
  } catch (err) {
    client.disconnect();
    throw err;
  }
}

export function getRedisClient() {
  if (!redisClient) {
    throw new Error('Redis client is not initialized. Call connectRedis() first.');
  }
  return redisClient;
}

export async function disconnectRedis() {
  if (!redisClient) {
    return;
  }

  const client = redisClient;
  redisClient = null;

  try {
    if (client.status !== 'end') {
      await client.quit();
    }
  } catch (err) {
    logger.warn({ err }, 'Redis quit failed, forcing disconnect');
    client.disconnect();
  }
}

export async function getRedisHealth(client = redisClient) {
  if (!client) {
    return { status: 'down', state: 'disconnected' };
  }

  const state = client.status ?? 'unknown';
  if (state !== 'ready') {
    return { status: 'down', state };
  }

  const startedAt = Date.now();
  try {
    const response = await client.ping();
    return {
      status: response === 'PONG' ? 'up' : 'down',
      state,
      latencyMs: Date.now() - startedAt,
    };
  } catch (err) {
    logger.error({ err }, 'Redis health ping failed');
    return {
      status: 'down',
      state,
      latencyMs: Date.now() - startedAt,
      error: 'Ping failed',
    };
  }
}
