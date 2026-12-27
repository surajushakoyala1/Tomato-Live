import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from './config/openapi.js';
import { logger } from './config/logger.js';
import { requestId } from './middleware/requestId.js';
import { httpLogger } from './middleware/httpLogger.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createRestaurantRouter } from './modules/restaurants/restaurant.routes.js';
import { createOrderRouter } from './modules/orders/order.routes.js';
import { createPaymentRouter } from './modules/payments/payment.routes.js';
import { createRiderRouter } from './modules/riders/rider.routes.js';
import { createSupportRouter } from './modules/support/support.routes.js';
import { createEvalRouter } from './modules/eval/eval.routes.js';

export const RAW_BODY_PATHS = new Set(['/api/payments/webhook']);

function isRawBodyPath(req) {
  const pathname = (req.originalUrl ?? req.url ?? '').split('?')[0].replace(/\/+$/, '') || '/';
  return RAW_BODY_PATHS.has(pathname);
}

function conditionalParser(parser) {
  return (req, res, next) => {
    if (isRawBodyPath(req)) {
      return next();
    }
    return parser(req, res, next);
  };
}

export function parseCorsOrigins(raw = '') {
  return String(raw)
    .split(',')
    .map((entry) => entry.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

export function buildCorsOptions({ corsOrigin, nodeEnv } = {}) {
  const rawOrigin = corsOrigin ?? process.env.CORS_ORIGIN ?? '';
  const envName = nodeEnv ?? process.env.NODE_ENV ?? 'development';
  const allowedOrigins = parseCorsOrigins(rawOrigin);
  const exposedHeaders = ['X-Idempotent-Replay', 'X-Request-Id'];

  if (allowedOrigins.includes('*')) {
    return { origin: true, credentials: true, exposedHeaders };
  }

  if (allowedOrigins.length > 0) {
    const allowSet = new Set(allowedOrigins);
    return {
      origin(origin, callback) {
        if (!origin) {
          return callback(null, true);
        }
        const normalized = origin.trim().replace(/\/+$/, '');
        const allowed = allowSet.has(normalized);
        if (!allowed) {
          logger.warn({ origin: normalized, env: envName }, 'CORS origin rejected by allowlist');
        }
        return callback(null, allowed);
      },
      credentials: true,
      exposedHeaders,
    };
  }

  if (envName === 'production') {
    logger.warn(
      'CORS_ORIGIN is not configured in production; cross-origin browser requests will be blocked'
    );
    return {
      origin(origin, callback) {
        if (origin) {
          logger.warn({ origin, env: envName }, 'CORS origin blocked because CORS_ORIGIN is empty');
        }
        return callback(null, !origin);
      },
      credentials: true,
      exposedHeaders,
    };
  }

  return { origin: true, credentials: true, exposedHeaders };
}

export function createApp({
  healthCheckers = {},
  corsOrigin,
  nodeEnv,
  authRouterOptions,
  restaurantRouterOptions,
  orderRouterOptions,
  paymentRouterOptions,
  riderRouterOptions,
  supportRouterOptions,
  evalRouterOptions,
  customRoutes,
} = {}) {
  const app = express();

  app.disable('x-powered-by');
  app.use(requestId);
  app.use(helmet());
  app.use(cors(buildCorsOptions({ corsOrigin, nodeEnv })));
  app.use(httpLogger);

  // Preserve unconsumed raw request stream for HMAC-verified payment webhooks (Phase 4).
  app.use(conditionalParser(express.json({ limit: '1mb' })));
  app.use(conditionalParser(express.urlencoded({ extended: true, limit: '1mb' })));

  app.get('/', (_req, res) => {
    res.status(200).json({
      success: true,
      service: 'tomato-live-api',
      status: 'up',
      health: '/api/health',
      docs: '/docs',
      openapi: '/docs.json',
    });
  });

  app.get('/docs.json', (_req, res) => res.status(200).json(openApiSpec));
  app.use(
    '/docs',
    helmet({
      contentSecurityPolicy: false,
    }),
    swaggerUi.serve,
    swaggerUi.setup(openApiSpec, {
      explorer: true,
      customSiteTitle: 'Tomato Live API Docs',
    })
  );

  app.use('/api/health', createHealthRouter(healthCheckers));
  app.use('/api/auth', createAuthRouter(authRouterOptions));
  app.use('/api/restaurants', createRestaurantRouter(restaurantRouterOptions));
  app.use('/api/orders', createOrderRouter(orderRouterOptions));
  app.use('/api/payments', createPaymentRouter(paymentRouterOptions));
  app.use('/api/riders', createRiderRouter(riderRouterOptions));
  app.use('/api/support', createSupportRouter(supportRouterOptions));
  app.use('/api/eval', createEvalRouter(evalRouterOptions));

  if (typeof customRoutes === 'function') {
    customRoutes(app);
  }

  app.use(notFound);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
export default app;
