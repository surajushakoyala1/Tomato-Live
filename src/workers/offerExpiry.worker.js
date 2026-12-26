import { Worker } from 'bullmq';
import { loadEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { connectMongo, disconnectMongo } from '../config/db.js';
import { connectRedis, createBullMQConnection, disconnectRedis } from '../config/redis.js';
import { closeDispatchQueues } from '../queues/dispatch.queue.js';
import {
  OFFER_EXPIRY_QUEUE_NAME,
  OFFER_EXPIRY_SWEEP_INTERVAL_MS,
} from '../modules/dispatch/dispatch.constants.js';
import { dispatchService } from '../modules/dispatch/dispatch.service.js';

let worker = null;
let workerConnection = null;
let sweepInterval = null;
let isShuttingDown = false;
let isSweepRunning = false;

async function runRecoverySweep() {
  if (isSweepRunning || isShuttingDown) {
    return null;
  }

  isSweepRunning = true;
  try {
    const result = await dispatchService.sweepExpiredOffers();
    if (result.expiredCount > 0) {
      logger.info(result, 'Offer expiry recovery sweep expired pending offers');
    }
    return result;
  } catch (err) {
    logger.error({ err }, 'Offer expiry recovery sweep failed');
    return null;
  } finally {
    isSweepRunning = false;
  }
}

async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, 'Offer expiry worker shutting down');

  if (sweepInterval) {
    clearInterval(sweepInterval);
    sweepInterval = null;
  }
  if (worker) {
    await worker.close().catch(() => {});
    worker = null;
  }
  await closeDispatchQueues().catch(() => {});
  if (workerConnection) {
    await workerConnection.quit().catch(() => workerConnection.disconnect());
    workerConnection = null;
  }
  await disconnectRedis().catch(() => {});
  await disconnectMongo().catch(() => {});
  process.exit(exitCode);
}

async function start() {
  const env = loadEnv();
  const runOnce = process.argv.includes('--once');

  await connectMongo(env.MONGODB_URI);
  await connectRedis(env.REDIS_URL);

  await runRecoverySweep();

  if (runOnce) {
    await shutdown('ONCE_COMPLETE', 0);
    return;
  }

  workerConnection = createBullMQConnection(env.REDIS_URL);

  worker = new Worker(
    OFFER_EXPIRY_QUEUE_NAME,
    async (job) => {
      const { offerId, orderId } = job.data;
      logger.info({ jobId: job.id, offerId, orderId }, 'Processing offer expiry job');
      const result = await dispatchService.expireOffer({ offerId });
      logger.info({ jobId: job.id, result }, 'Offer expiry job completed');
      return result;
    },
    {
      connection: workerConnection,
      concurrency: 5,
    }
  );

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, offerId: job?.data?.offerId, err }, 'Offer expiry job failed');
  });

  worker.on('error', (err) => {
    logger.error({ err }, 'Offer expiry worker error');
  });

  // Periodic DB recovery sweep ensures expired offers are still processed if a delayed job is missed.
  sweepInterval = setInterval(() => {
    runRecoverySweep();
  }, OFFER_EXPIRY_SWEEP_INTERVAL_MS);

  logger.info(
    { queue: OFFER_EXPIRY_QUEUE_NAME, sweepIntervalMs: OFFER_EXPIRY_SWEEP_INTERVAL_MS },
    'Offer expiry worker started'
  );
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

start().catch(async (err) => {
  logger.fatal({ err }, 'Offer expiry worker failed to start');
  await shutdown('STARTUP_FAILURE', 1);
});
