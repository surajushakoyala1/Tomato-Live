import express, { Router } from 'express';
import { getEnv } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { authenticate as defaultAuthenticate, authorize } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { ROLES } from '../auth/auth.constants.js';
import { createPaymentController } from './payment.controller.js';
import {
  completePaymentSessionSchema,
  createPaymentSessionSchema,
  sessionIdParamsSchema,
} from './payment.validator.js';

function defaultIsMockPaymentDemoEnabled() {
  try {
    return getEnv().ENABLE_MOCK_PAYMENT_DEMO === true;
  } catch {
    return process.env.ENABLE_MOCK_PAYMENT_DEMO === 'true';
  }
}

export function createPaymentRouter(options = {}) {
  const {
    authenticate = defaultAuthenticate,
    isMockPaymentDemoEnabled = defaultIsMockPaymentDemoEnabled,
    ...controllerOptions
  } = options;

  const router = Router();
  const controller = createPaymentController(controllerOptions);

  // Capture exact raw bytes for HMAC-SHA256 signature verification.
  // This route is ALWAYS active and strictly preserves the assessment webhook contract.
  router.post('/webhook', express.raw({ type: '*/*', limit: '1mb' }), controller.handleWebhook);

  // Feature-flag gate for clearly labelled MOCK_GATEWAY demo checkout sessions.
  // Disabled by default (returns 404 when ENABLE_MOCK_PAYMENT_DEMO is not true).
  const requireMockPaymentDemo = (req, _res, next) => {
    if (!isMockPaymentDemoEnabled()) {
      return next(
        ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`, 'ROUTE_NOT_FOUND')
      );
    }
    return next();
  };

  router.post(
    '/sessions',
    requireMockPaymentDemo,
    authenticate,
    authorize(ROLES.CUSTOMER),
    validate({ body: createPaymentSessionSchema }),
    controller.createSession
  );

  router.get(
    '/sessions/:sessionId',
    requireMockPaymentDemo,
    authenticate,
    authorize(ROLES.CUSTOMER, ROLES.ADMIN),
    validate({ params: sessionIdParamsSchema }),
    controller.getSession
  );

  router.post(
    '/sessions/:sessionId/complete',
    requireMockPaymentDemo,
    authenticate,
    authorize(ROLES.CUSTOMER),
    validate({ params: sessionIdParamsSchema, body: completePaymentSessionSchema }),
    controller.completeSession
  );

  return router;
}
