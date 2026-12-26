import { Router } from 'express';
import { getEnv } from '../../config/env.js';
import { ApiError } from '../../utils/ApiError.js';
import { validate } from '../../middleware/validate.js';
import { createEvalActorsSchema } from './eval.validator.js';
import { createEvalController } from './eval.controller.js';
import { evalService as defaultEvalService } from './eval.service.js';

function defaultIsEvalEnabled() {
  try {
    return getEnv().ENABLE_EVAL_ENDPOINT === true;
  } catch {
    return process.env.ENABLE_EVAL_ENDPOINT === 'true';
  }
}

export function createEvalRouter({
  service = defaultEvalService,
  isEnabled = defaultIsEvalEnabled,
} = {}) {
  const router = Router();
  const controller = createEvalController(service);

  // Feature-flag gate: return 404 when ENABLE_EVAL_ENDPOINT is not true.
  router.use((req, _res, next) => {
    if (!isEnabled()) {
      return next(
        ApiError.notFound(`Route ${req.method} ${req.originalUrl} not found`, 'ROUTE_NOT_FOUND')
      );
    }
    return next();
  });

  router.post('/actors', validate({ body: createEvalActorsSchema }), controller.createActors);

  return router;
}
