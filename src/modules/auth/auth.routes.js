import { Router } from 'express';
import { validate } from '../../middleware/validate.js';
import { authenticate as defaultAuthenticate } from '../../middleware/auth.js';
import { registerSchema, loginSchema } from './auth.validator.js';
import { createAuthController } from './auth.controller.js';
import { authService as defaultAuthService } from './auth.service.js';

export function createAuthRouter({
  service = defaultAuthService,
  authenticate = defaultAuthenticate,
} = {}) {
  const router = Router();
  const controller = createAuthController(service);

  router.post('/register', validate({ body: registerSchema }), controller.register);
  router.post('/login', validate({ body: loginSchema }), controller.login);
  router.get('/me', authenticate, controller.me);

  return router;
}
