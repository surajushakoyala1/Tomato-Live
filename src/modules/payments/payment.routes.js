import express, { Router } from 'express';
import { createPaymentController } from './payment.controller.js';

export function createPaymentRouter(options = {}) {
  const router = Router();
  const controller = createPaymentController(options);

  // Capture exact raw bytes for HMAC-SHA256 signature verification.
  router.post('/webhook', express.raw({ type: '*/*', limit: '1mb' }), controller.handleWebhook);

  return router;
}
