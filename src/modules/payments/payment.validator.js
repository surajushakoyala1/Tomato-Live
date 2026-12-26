import { z } from 'zod';
import { PAYMENT_SESSION_OUTCOME_VALUES, WEBHOOK_EVENT_TYPE_VALUES } from './payment.constants.js';

const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

export const webhookPayloadSchema = z.object({
  id: z
    .string({ required_error: 'Event id is required' })
    .trim()
    .min(1, 'Event id must not be empty')
    .max(255, 'Event id is too long'),
  type: z.enum(WEBHOOK_EVENT_TYPE_VALUES, {
    errorMap: () => ({
      message: `Unsupported webhook event type. Supported types: ${WEBHOOK_EVENT_TYPE_VALUES.join(', ')}`,
    }),
  }),
  data: z.object({
    order_id: z
      .string({ required_error: 'data.order_id is required' })
      .trim()
      .min(1, 'data.order_id must not be empty'),
    amount: z
      .number({ required_error: 'data.amount is required' })
      .finite('data.amount must be a finite number')
      .min(0, 'data.amount must be non-negative'),
  }),
});

export const createPaymentSessionSchema = z.object({
  orderId: z
    .string({ required_error: 'orderId is required' })
    .trim()
    .regex(OBJECT_ID_REGEX, 'orderId must be a valid 24-character ObjectId'),
});

export const sessionIdParamsSchema = z.object({
  sessionId: z
    .string({ required_error: 'sessionId is required' })
    .trim()
    .regex(/^mock_sess_[a-fA-F0-9]{24}$/, 'Invalid payment session ID format'),
});

export const completePaymentSessionSchema = z.object({
  outcome: z.enum(PAYMENT_SESSION_OUTCOME_VALUES, {
    errorMap: () => ({
      message: `outcome must be one of: ${PAYMENT_SESSION_OUTCOME_VALUES.join(', ')}`,
    }),
  }),
});
