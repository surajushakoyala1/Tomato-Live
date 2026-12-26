import { Worker } from 'bullmq';
import { loadEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { connectMongo, disconnectMongo } from '../config/db.js';
import { connectRedis, createBullMQConnection, disconnectRedis } from '../config/redis.js';
import { closeDispatchQueues } from '../queues/dispatch.queue.js';
import { DISPATCH_QUEUE_NAME } from '../modules/dispatch/dispatch.constants.js';
import { dispatchService } from '../modules/dispatch/dispatch.service.js';

let worker = null;
let workerConnection = null;
let isShuttingDown = false;

async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, 'Dispatch worker shutting down');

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

  await connectMongo(env.MONGODB_URI);
  await connectRedis(env.REDIS_URL);

  workerConnection = createBullMQConnection(env.REDIS_URL);

  worker = new Worker(
    DISPATCH_QUEUE_NAME,
    async (job) => {
      const { orderId, radiusStep = 0, retryAttempt = 0 } = job.data;
      logger.info({ jobId: job.id, orderId, radiusStep, retryAttempt }, 'Processing dispatch job');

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
      concurrency: 5,
    }
  );

  worker.on('failed', (job, err) => {
    logger.error({ jobId: job?.id, orderId: job?.data?.orderId, err }, 'Dispatch job failed');
  });

  worker.on('error', (err) => {
    logger.error({ err }, 'Dispatch worker error');
  });

  logger.info({ queue: DISPATCH_QUEUE_NAME, concurrency: 5 }, 'Dispatch worker started');
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

start().catch(async (err) => {
  logger.fatal({ err }, 'Dispatch worker failed to start');
  await shutdown('STARTUP_FAILURE', 1);
});
