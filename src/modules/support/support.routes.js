import { Router } from 'express';
import { authenticate as defaultAuthenticate } from '../../middleware/auth.js';
import { validate } from '../../middleware/validate.js';
import { askSupportSchema } from './support.validator.js';
import { createSupportController } from './support.controller.js';
import { supportService as defaultSupportService } from './support.service.js';

export function createSupportRouter({
  service = defaultSupportService,
  authenticate = defaultAuthenticate,
} = {}) {
  const router = Router();
  const controller = createSupportController(service);

  router.post('/ask', authenticate, validate({ body: askSupportSchema }), controller.ask);

  return router;
}
