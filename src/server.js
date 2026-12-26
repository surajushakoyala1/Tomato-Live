import { pathToFileURL } from 'node:url';
import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { connectMongo, disconnectMongo } from './config/db.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { closeDispatchQueues } from './queues/dispatch.queue.js';
import { trackingGateway as defaultTrackingGateway } from './realtime/trackingGateway.js';
import { startDispatchWorker as defaultStartDispatchWorker } from './workers/dispatch.worker.js';
import { startOfferExpiryWorker as defaultStartOfferExpiryWorker } from './workers/offerExpiry.worker.js';
import { startRiderPresenceWorker as defaultStartRiderPresenceWorker } from './workers/riderPresence.worker.js';
import { createApp as defaultCreateApp } from './app.js';

export async function startServer({
  env = loadEnv(),
  includeWorkers = env.RUN_WORKERS_IN_PROCESS ?? true,
  connectMongoFn = connectMongo,
  disconnectMongoFn = disconnectMongo,
  connectRedisFn = connectRedis,
  disconnectRedisFn = disconnectRedis,
  createAppFn = defaultCreateApp,
  trackingGateway = defaultTrackingGateway,
  closeQueuesFn = closeDispatchQueues,
  startDispatchWorkerFn = defaultStartDispatchWorker,
  startOfferExpiryWorkerFn = defaultStartOfferExpiryWorker,
  startRiderPresenceWorkerFn = defaultStartRiderPresenceWorker,
  shutdownTimeoutMs = 10_000,
  exitOnShutdown = true,
} = {}) {
  let server = null;
  const startedWorkers = [];
  let isShuttingDown = false;

  async function stopAllResources() {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      }).catch((err) => {
        logger.warn({ err }, 'Error closing HTTP server');
      });
      logger.info('HTTP server closed');
      server = null;
    }

    // Stop workers in reverse startup order so timers and BullMQ consumers drain cleanly.
    for (const workerHandle of [...startedWorkers].reverse()) {
      try {
        await workerHandle.stop();
        logger.info({ worker: workerHandle.name }, 'Background worker stopped');
      } catch (err) {
        logger.warn({ err, worker: workerHandle.name }, 'Error stopping background worker');
      }
    }
    startedWorkers.length = 0;

    await trackingGateway.shutdown().catch((err) => {
      logger.warn({ err }, 'Error shutting down tracking gateway');
    });
    await closeQueuesFn().catch((err) => {
      logger.warn({ err }, 'Error closing dispatch queues');
    });
    await disconnectRedisFn().catch((err) => {
      logger.warn({ err }, 'Error disconnecting Redis');
    });
    await disconnectMongoFn().catch((err) => {
      logger.warn({ err }, 'Error disconnecting MongoDB');
    });
  }

  async function shutdown(signal, exitCode = 0) {
    if (isShuttingDown) {
      return;
    }
    isShuttingDown = true;

    logger.info({ signal, workerCount: startedWorkers.length }, 'Graceful shutdown initiated');

    const forceExitTimer = setTimeout(() => {
      logger.error('Graceful shutdown timed out, forcing exit');
      if (exitOnShutdown) {
        process.exit(1);
      }
    }, shutdownTimeoutMs);
    if (typeof forceExitTimer.unref === 'function') {
      forceExitTimer.unref();
    }

    try {
      await stopAllResources();
      clearTimeout(forceExitTimer);
      logger.info('Shutdown complete');
      if (exitOnShutdown) {
        process.exit(exitCode);
      }
    } catch (err) {
      logger.error({ err }, 'Error during graceful shutdown');
      clearTimeout(forceExitTimer);
      if (exitOnShutdown) {
        process.exit(1);
      }
    }
  }

  try {
    await connectMongoFn(env.MONGODB_URI);
    await connectRedisFn(env.REDIS_URL);

    if (includeWorkers) {
      const workerDefs = [
        { name: 'dispatch', start: () => startDispatchWorkerFn({ redisUrl: env.REDIS_URL }) },
        {
          name: 'offer-expiry',
          start: () => startOfferExpiryWorkerFn({ redisUrl: env.REDIS_URL }),
        },
        { name: 'rider-presence', start: () => startRiderPresenceWorkerFn() },
      ];

      for (const def of workerDefs) {
        try {
          const handle = await def.start();
          startedWorkers.push(handle);
        } catch (err) {
          logger.fatal(
            { err, worker: def.name },
            'In-process background worker failed to start; aborting startup'
          );
          throw err;
        }
      }
    }

    const app = createAppFn({ corsOrigin: env.CORS_ORIGIN, nodeEnv: env.NODE_ENV });

    server = await new Promise((resolve, reject) => {
      const httpServer = app.listen(env.PORT, () => {
        logger.info(
          {
            port: env.PORT,
            env: env.NODE_ENV,
            evalEnabled: env.ENABLE_EVAL_ENDPOINT,
            inProcessWorkers: includeWorkers ? startedWorkers.map((w) => w.name) : [],
          },
          'Tomato Live server listening'
        );
        resolve(httpServer);
      });
      httpServer.once('error', reject);
    });

    server.on('error', (err) => {
      logger.error({ err }, 'HTTP server error');
      shutdown('SERVER_ERROR', 1);
    });

    return {
      app,
      server,
      workers: [...startedWorkers],
      shutdown,
    };
  } catch (err) {
    logger.fatal({ err }, 'Application failed to start; cleaning up initialized resources');
    await stopAllResources().catch(() => {});
    throw err;
  }
}

async function runMain() {
  let instance = null;

  const handleSignal = (signal, exitCode) => {
    if (instance) {
      instance.shutdown(signal, exitCode);
    } else {
      process.exit(exitCode);
    }
  };

  process.on('SIGINT', () => handleSignal('SIGINT', 0));
  process.on('SIGTERM', () => handleSignal('SIGTERM', 0));

  process.on('unhandledRejection', (reason) => {
    logger.fatal({ err: reason }, 'Unhandled promise rejection');
    handleSignal('unhandledRejection', 1);
  });

  process.on('uncaughtException', (err) => {
    logger.fatal({ err }, 'Uncaught exception');
    handleSignal('uncaughtException', 1);
  });

  try {
    instance = await startServer();
  } catch {
    process.exit(1);
  }
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  runMain();
}
