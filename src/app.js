import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { openApiSpec } from './config/openapi.js';
import { requestId } from './middleware/requestId.js';
import { httpLogger } from './middleware/httpLogger.js';
import { notFound } from './middleware/notFound.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createHealthRouter } from './modules/health/health.routes.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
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

export function createApp({
  healthCheckers = {},
  authRouterOptions,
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
  app.use(
    cors({
      origin: true,
      credentials: true,
    })
  );
  app.use(httpLogger);

  // Preserve unconsumed raw request stream for HMAC-verified payment webhooks (Phase 4).
  app.use(conditionalParser(express.json({ limit: '1mb' })));
  app.use(conditionalParser(express.urlencoded({ extended: true, limit: '1mb' })));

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
