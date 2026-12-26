import { createRequire } from 'node:module';
import pino from 'pino';

const require = createRequire(import.meta.url);

function isPinoPrettyAvailable() {
  try {
    require.resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

export function createLogger(options = {}) {
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const isDev = nodeEnv === 'development';
  const isTest = nodeEnv === 'test';
  const usePretty = isDev && isPinoPrettyAvailable();

  return pino({
    level: options.level ?? (isTest ? 'silent' : 'info'),
    base: { service: 'tomato-live' },
    timestamp: pino.stdTimeFunctions.isoTime,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'req.headers["x-signature"]',
        '*.password',
        '*.token',
        '*.secret',
        '*.jwt',
      ],
      censor: '[REDACTED]',
    },
    ...(usePretty
      ? {
          transport: {
            target: 'pino-pretty',
            options: {
              colorize: true,
              translateTime: 'SYS:standard',
              ignore: 'pid,hostname',
            },
          },
        }
      : {}),
  });
}

export const logger = createLogger();
