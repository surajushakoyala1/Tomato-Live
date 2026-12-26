import { loadEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { connectRedis, disconnectRedis } from '../config/redis.js';
import {
  OFFLINE_SWEEP_INTERVAL_MS,
  RIDER_OFFLINE_THRESHOLD_MS,
} from '../modules/riders/rider.constants.js';
import { riderLocationService } from '../modules/riders/riderLocation.service.js';

let intervalHandle = null;
let isShuttingDown = false;
let isSweepRunning = false;

async function runSweep() {
  if (isSweepRunning || isShuttingDown) {
    return null;
  }

  isSweepRunning = true;
  try {
    const result = await riderLocationService.markInactiveRidersOffline();
    if (!result.skipped && result.markedOffline.length > 0) {
      logger.info(
        {
          markedOfflineCount: result.markedOffline.length,
          riderIds: result.markedOffline,
          checkedCount: result.checkedCount,
        },
        'Marked inactive riders offline'
      );
    }
    return result;
  } catch (err) {
    logger.error({ err }, 'Rider offline sweep failed');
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

  logger.info({ signal }, 'Rider presence worker shutting down');
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = null;
  }

  await disconnectRedis().catch(() => {});
  process.exit(exitCode);
}

async function start() {
  const env = loadEnv();
  const runOnce = process.argv.includes('--once');

  await connectRedis(env.REDIS_URL);

  logger.info(
    {
      sweepIntervalMs: OFFLINE_SWEEP_INTERVAL_MS,
      offlineThresholdMs: RIDER_OFFLINE_THRESHOLD_MS,
      runOnce,
    },
    'Rider presence worker started'
  );

  await runSweep();

  if (runOnce) {
    await disconnectRedis().catch(() => {});
    process.exit(0);
  }

  intervalHandle = setInterval(() => {
    runSweep();
  }, OFFLINE_SWEEP_INTERVAL_MS);
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

start().catch(async (err) => {
  logger.fatal({ err }, 'Rider presence worker failed to start');
  await disconnectRedis().catch(() => {});
  process.exit(1);
});
