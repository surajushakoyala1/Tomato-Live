import { z } from 'zod';
import { WEBHOOK_EVENT_TYPE_VALUES } from './payment.constants.js';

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
