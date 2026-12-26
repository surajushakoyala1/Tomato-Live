import { Worker } from 'bullmq';
import { pathToFileURL } from 'node:url';
import { loadEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { connectMongo, disconnectMongo } from '../config/db.js';
import { connectRedis, createBullMQConnection, disconnectRedis } from '../config/redis.js';
import { closeDispatchQueues } from '../queues/dispatch.queue.js';
import {
  OFFER_EXPIRY_QUEUE_NAME,
  OFFER_EXPIRY_SWEEP_INTERVAL_MS,
} from '../modules/dispatch/dispatch.constants.js';
import { dispatchService as defaultDispatchService } from '../modules/dispatch/dispatch.service.js';

export async function startOfferExpiryWorker({
  redisUrl,
  sweepIntervalMs = OFFER_EXPIRY_SWEEP_INTERVAL_MS,
  concurrency = 5,
  runInitialSweep = true,
  dispatchService = defaultDispatchService,
  createConnection = createBullMQConnection,
  WorkerClass = Worker,
} = {}) {
  let worker = null;
  let workerConnection = null;
  let sweepInterval = null;
  let stopped = false;
  let isSweepRunning = false;

  async function runRecoverySweep() {
    if (isSweepRunning || stopped) {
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

  try {
    if (runInitialSweep) {
      await runRecoverySweep();
    }

    workerConnection = createConnection(redisUrl);

    worker = new WorkerClass(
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
        concurrency,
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
    }, sweepIntervalMs);
    if (typeof sweepInterval.unref === 'function') {
      sweepInterval.unref();
    }

    logger.info(
      { queue: OFFER_EXPIRY_QUEUE_NAME, sweepIntervalMs, concurrency },
      'Offer expiry worker started'
    );
  } catch (err) {
    if (sweepInterval) {
      clearInterval(sweepInterval);
      sweepInterval = null;
    }
    if (worker) {
      await worker.close().catch(() => {});
    }
    if (workerConnection) {
      await workerConnection.quit?.().catch(() => workerConnection.disconnect?.());
    }
    throw err;
  }

  async function stop() {
    if (stopped) {
      return;
    }
    stopped = true;
    logger.info({ queue: OFFER_EXPIRY_QUEUE_NAME }, 'Offer expiry worker stopping');

    if (sweepInterval) {
      clearInterval(sweepInterval);
      sweepInterval = null;
    }
    if (worker) {
      await worker.close().catch(() => {});
      worker = null;
    }
    if (workerConnection) {
      await workerConnection.quit?.().catch(() => workerConnection.disconnect?.());
    }
  }

  return {
    name: 'offer-expiry',
    worker,
    runRecoverySweep,
    stop,
  };
}

async function runStandalone() {
  const env = loadEnv();
  const runOnce = process.argv.includes('--once');
  let handle = null;
  let isShuttingDown = false;

  async function shutdown(signal, exitCode = 0) {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.info({ signal }, 'Offer expiry worker shutting down');
    if (handle) {
      await handle.stop().catch(() => {});
    }
    await closeDispatchQueues().catch(() => {});
    await disconnectRedis().catch(() => {});
    await disconnectMongo().catch(() => {});
    process.exit(exitCode);
  }

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));

  try {
    await connectMongo(env.MONGODB_URI);
    await connectRedis(env.REDIS_URL);

    if (runOnce) {
      await dispatchServiceSweepOnce();
      await shutdown('ONCE_COMPLETE', 0);
      return;
    }

    handle = await startOfferExpiryWorker({ redisUrl: env.REDIS_URL });
  } catch (err) {
    logger.fatal({ err }, 'Offer expiry worker failed to start');
    await shutdown('STARTUP_FAILURE', 1);
  }
}

async function dispatchServiceSweepOnce() {
  const result = await defaultDispatchService.sweepExpiredOffers();
  if (result.expiredCount > 0) {
    logger.info(result, 'Offer expiry recovery sweep expired pending offers');
  }
  return result;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runStandalone();
}
