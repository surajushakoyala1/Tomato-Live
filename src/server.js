import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { connectMongo, disconnectMongo } from './config/db.js';
import { connectRedis, disconnectRedis } from './config/redis.js';
import { closeDispatchQueues } from './queues/dispatch.queue.js';
import { trackingGateway } from './realtime/trackingGateway.js';
import { createApp } from './app.js';

let server = null;
let isShuttingDown = false;

async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;

  logger.info({ signal }, 'Graceful shutdown initiated');

  const forceExitTimer = setTimeout(() => {
    logger.error('Graceful shutdown timed out, forcing exit');
    process.exit(1);
  }, 10000);
  forceExitTimer.unref();

  try {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      logger.info('HTTP server closed');
    }

    await trackingGateway.shutdown().catch(() => {});
    await closeDispatchQueues().catch(() => {});
    await disconnectRedis().catch(() => {});
    await disconnectMongo();

    clearTimeout(forceExitTimer);
    logger.info('Shutdown complete');
    process.exit(exitCode);
  } catch (err) {
    logger.error({ err }, 'Error during graceful shutdown');
    clearTimeout(forceExitTimer);
    process.exit(1);
  }
}

async function bootstrap() {
  const env = loadEnv();

  await connectMongo(env.MONGODB_URI);
  await connectRedis(env.REDIS_URL);

  const app = createApp();

  server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, env: env.NODE_ENV, evalEnabled: env.ENABLE_EVAL_ENDPOINT },
      'Tomato Live server listening'
    );
  });

  server.on('error', (err) => {
    logger.error({ err }, 'HTTP server error');
    shutdown('SERVER_ERROR', 1);
  });
}

process.on('SIGINT', () => shutdown('SIGINT', 0));
process.on('SIGTERM', () => shutdown('SIGTERM', 0));

process.on('unhandledRejection', (reason) => {
  logger.fatal({ err: reason }, 'Unhandled promise rejection');
  shutdown('unhandledRejection', 1);
});

process.on('uncaughtException', (err) => {
  logger.fatal({ err }, 'Uncaught exception');
  shutdown('uncaughtException', 1);
});

bootstrap().catch(async (err) => {
  logger.fatal({ err }, 'Application failed to start');
  try {
    await disconnectRedis();
  } catch {
    // ignore cleanup failure on abort
  }
  try {
    await disconnectMongo();
  } catch {
    // ignore cleanup failure on abort
  }
  process.exit(1);
});
