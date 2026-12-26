import mongoose from 'mongoose';
import { loadEnv } from '../src/config/env.js';
import { connectMongo, disconnectMongo, getMongoHealth } from '../src/config/db.js';
import {
  connectRedis,
  disconnectRedis,
  getRedisHealth,
  getRedisClient,
} from '../src/config/redis.js';

function writeLine(text = '') {
  process.stdout.write(`${text}\n`);
}

function writeError(text = '') {
  process.stderr.write(`${text}\n`);
}

async function checkMongo() {
  const health = await getMongoHealth();
  if (health.status !== 'up') {
    throw new Error(`MongoDB health check failed (state: ${health.state})`);
  }

  let replicaSet = null;
  let supportsTransactions = false;
  try {
    const hello = await mongoose.connection.db.admin().command({ hello: 1 });
    replicaSet = hello.setName ?? null;
    supportsTransactions = Boolean(hello.setName || hello.msg === 'isdbgrid');
  } catch {
    // Restricted roles may not allow hello command
  }

  writeLine(
    `[OK] MongoDB connected | state=${health.state} | latency=${health.latencyMs}ms | replicaSet=${
      replicaSet ?? 'unknown/standalone'
    } | transactionsSupported=${supportsTransactions}`
  );

  if (!supportsTransactions) {
    writeLine(
      '     [WARN] Could not confirm replica set/mongos. MongoDB transactions require a replica set (Atlas provides one by default).'
    );
  }
}

async function checkRedis() {
  const health = await getRedisHealth();
  if (health.status !== 'up') {
    throw new Error(`Redis health check failed (state: ${health.state})`);
  }

  let redisVersion = 'unknown';
  try {
    const info = await getRedisClient().info('server');
    const match = info.match(/redis_version:([^\r\n]+)/);
    if (match) {
      redisVersion = match[1];
    }
  } catch {
    // Managed providers may restrict INFO
  }

  writeLine(
    `[OK] Redis connected   | state=${health.state} | latency=${health.latencyMs}ms | version=${redisVersion}`
  );
}

async function main() {
  let env;
  try {
    env = loadEnv();
    writeLine('[OK] Environment configuration valid');
  } catch (err) {
    writeError(`[FAIL] ${err.message}`);
    process.exit(1);
  }

  let failed = false;

  try {
    await connectMongo(env.MONGODB_URI);
    await checkMongo();
  } catch (err) {
    failed = true;
    writeError(`[FAIL] MongoDB connection failed: ${err.message}`);
  }

  try {
    await connectRedis(env.REDIS_URL);
    await checkRedis();
  } catch (err) {
    failed = true;
    writeError(`[FAIL] Redis connection failed: ${err.message}`);
  }

  await disconnectRedis().catch(() => {});
  await disconnectMongo().catch(() => {});

  process.exit(failed ? 1 : 0);
}

main();
