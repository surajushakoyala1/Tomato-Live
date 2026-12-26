import { Worker } from 'bullmq';
import { pathToFileURL } from 'node:url';
import { loadEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { connectMongo, disconnectMongo } from '../config/db.js';
import { connectRedis, createBullMQConnection, disconnectRedis } from '../config/redis.js';
import { closeDispatchQueues } from '../queues/dispatch.queue.js';
import { DISPATCH_QUEUE_NAME } from '../modules/dispatch/dispatch.constants.js';
import { dispatchService as defaultDispatchService } from '../modules/dispatch/dispatch.service.js';

export async function startDispatchWorker({
  redisUrl,
  concurrency = 5,
  dispatchService = defaultDispatchService,
  createConnection = createBullMQConnection,
  WorkerClass = Worker,
} = {}) {
  const workerConnection = createConnection(redisUrl);
  let worker = null;
  let stopped = false;

  try {
    worker = new WorkerClass(
      DISPATCH_QUEUE_NAME,
      async (job) => {
        const { orderId, radiusStep = 0, retryAttempt = 0 } = job.data;
        logger.info(
          { jobId: job.id, orderId, radiusStep, retryAttempt },
          'Processing dispatch job'
        );

        const result = await dispatchService.dispatchOrder({
          orderId,
          radiusStep,
          retryAttempt,
        });

        logger.info({ jobId: job.id, result }, 'Dispatch job completed');
        return result;
      },
      {
        connection: workerConnection,
        concurrency,
      }
    );

    worker.on('failed', (job, err) => {
      logger.error({ jobId: job?.id, orderId: job?.data?.orderId, err }, 'Dispatch job failed');
    });

    worker.on('error', (err) => {
      logger.error({ err }, 'Dispatch worker error');
    });

    logger.info({ queue: DISPATCH_QUEUE_NAME, concurrency }, 'Dispatch worker started');
  } catch (err) {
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
    logger.info({ queue: DISPATCH_QUEUE_NAME }, 'Dispatch worker stopping');

    if (worker) {
      await worker.close().catch(() => {});
      worker = null;
    }
    if (workerConnection) {
      await workerConnection.quit?.().catch(() => workerConnection.disconnect?.());
    }
  }

  return {
    name: 'dispatch',
    worker,
    stop,
  };
}

async function runStandalone() {
  const env = loadEnv();
  let handle = null;
  let isShuttingDown = false;

  async function shutdown(signal, exitCode = 0) {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.info({ signal }, 'Dispatch worker shutting down');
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
    handle = await startDispatchWorker({ redisUrl: env.REDIS_URL });
  } catch (err) {
    logger.fatal({ err }, 'Dispatch worker failed to start');
    await shutdown('STARTUP_FAILURE', 1);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runStandalone();
}
