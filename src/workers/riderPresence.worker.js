import { pathToFileURL } from 'node:url';
import { loadEnv } from '../config/env.js';
import { logger } from '../config/logger.js';
import { connectRedis, disconnectRedis } from '../config/redis.js';
import {
  OFFLINE_SWEEP_INTERVAL_MS,
  RIDER_OFFLINE_THRESHOLD_MS,
} from '../modules/riders/rider.constants.js';
import { riderLocationService as defaultRiderLocationService } from '../modules/riders/riderLocation.service.js';

export async function startRiderPresenceWorker({
  sweepIntervalMs = OFFLINE_SWEEP_INTERVAL_MS,
  offlineThresholdMs = RIDER_OFFLINE_THRESHOLD_MS,
  runInitialSweep = true,
  locationService = defaultRiderLocationService,
} = {}) {
  let intervalHandle = null;
  let stopped = false;
  let isSweepRunning = false;

  async function runSweep() {
    if (isSweepRunning || stopped) {
      return null;
    }

    isSweepRunning = true;
    try {
      const result = await locationService.markInactiveRidersOffline();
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

  logger.info(
    {
      sweepIntervalMs,
      offlineThresholdMs,
    },
    'Rider presence worker started'
  );

  if (runInitialSweep) {
    await runSweep();
  }

  intervalHandle = setInterval(() => {
    runSweep();
  }, sweepIntervalMs);
  if (typeof intervalHandle.unref === 'function') {
    intervalHandle.unref();
  }

  async function stop() {
    if (stopped) {
      return;
    }
    stopped = true;
    logger.info('Rider presence worker stopping');

    if (intervalHandle) {
      clearInterval(intervalHandle);
      intervalHandle = null;
    }
  }

  return {
    name: 'rider-presence',
    runSweep,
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

    logger.info({ signal }, 'Rider presence worker shutting down');
    if (handle) {
      await handle.stop().catch(() => {});
    }
    await disconnectRedis().catch(() => {});
    process.exit(exitCode);
  }

  process.on('SIGINT', () => shutdown('SIGINT', 0));
  process.on('SIGTERM', () => shutdown('SIGTERM', 0));

  try {
    await connectRedis(env.REDIS_URL);

    if (runOnce) {
      const result = await defaultRiderLocationService.markInactiveRidersOffline();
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
      await disconnectRedis().catch(() => {});
      process.exit(0);
    }

    handle = await startRiderPresenceWorker();
  } catch (err) {
    logger.fatal({ err }, 'Rider presence worker failed to start');
    await disconnectRedis().catch(() => {});
    process.exit(1);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runStandalone();
}
