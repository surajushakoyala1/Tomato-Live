import { Router } from 'express';
import { createHealthController } from './health.controller.js';

export function createHealthRouter(healthCheckers = {}) {
  const router = Router();
  const controller = createHealthController(healthCheckers);

  router.get('/', controller.checkHealth);

  return router;
}
