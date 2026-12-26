import { Queue } from 'bullmq';
import { createBullMQConnection } from '../config/redis.js';
import { logger } from '../config/logger.js';
import {
  DISPATCH_QUEUE_NAME,
  OFFER_EXPIRY_QUEUE_NAME,
  OFFER_TTL_MS,
} from '../modules/dispatch/dispatch.constants.js';

let producerConnection = null;
let dispatchQueue = null;
let offerExpiryQueue = null;

function getProducerConnection() {
  if (!producerConnection) {
    producerConnection = createBullMQConnection();
  }
  return producerConnection;
}

export function getDispatchQueue() {
  if (!dispatchQueue) {
    dispatchQueue = new Queue(DISPATCH_QUEUE_NAME, {
      connection: getProducerConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 2000,
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 1000 },
      },
    });
  }
  return dispatchQueue;
}

export function getOfferExpiryQueue() {
  if (!offerExpiryQueue) {
    offerExpiryQueue = new Queue(OFFER_EXPIRY_QUEUE_NAME, {
      connection: getProducerConnection(),
      defaultJobOptions: {
        attempts: 3,
        backoff: {
          type: 'exponential',
          delay: 1000,
        },
        removeOnComplete: { count: 1000 },
        removeOnFail: { count: 1000 },
      },
    });
  }
  return offerExpiryQueue;
}

export async function enqueueDispatchJob({
  orderId,
  radiusStep = 0,
  retryAttempt = 0,
  delayMs = 0,
  reason = 'order_ready',
  jobIdSuffix = '',
}) {
  const queue = getDispatchQueue();
  const safeSuffix = jobIdSuffix ? `-${String(jobIdSuffix).replace(/[^a-zA-Z0-9_-]/g, '')}` : '';
  // BullMQ disallows ':' in custom job IDs; use hyphens.
  const jobId = `dispatch-${orderId}-r${radiusStep}-a${retryAttempt}${safeSuffix}`;

  const job = await queue.add(
    'dispatch-order',
    {
      orderId: String(orderId),
      radiusStep,
      retryAttempt,
      reason,
      enqueuedAt: new Date().toISOString(),
    },
    {
      jobId,
      delay: Math.max(0, delayMs),
    }
  );

  logger.info(
    { jobId: job.id, orderId: String(orderId), radiusStep, retryAttempt, delayMs, reason },
    'Enqueued order dispatch job'
  );

  return job;
}

export async function enqueueOfferExpiryJob({ offerId, orderId, delayMs = OFFER_TTL_MS }) {
  const queue = getOfferExpiryQueue();
  const jobId = `expire-offer-${offerId}`;

  const job = await queue.add(
    'expire-offer',
    {
      offerId: String(offerId),
      orderId: String(orderId),
      scheduledAt: new Date().toISOString(),
    },
    {
      jobId,
      delay: Math.max(0, delayMs),
    }
  );

  logger.info(
    { jobId: job.id, offerId: String(offerId), orderId: String(orderId), delayMs },
    'Scheduled offer expiry job'
  );
  return job;
}

export async function closeDispatchQueues() {
  const tasks = [];
  if (dispatchQueue) {
    tasks.push(dispatchQueue.close().catch(() => {}));
    dispatchQueue = null;
  }
  if (offerExpiryQueue) {
    tasks.push(offerExpiryQueue.close().catch(() => {}));
    offerExpiryQueue = null;
  }
  await Promise.all(tasks);

  if (producerConnection) {
    const conn = producerConnection;
    producerConnection = null;
    await conn.quit().catch(() => conn.disconnect());
  }
}
