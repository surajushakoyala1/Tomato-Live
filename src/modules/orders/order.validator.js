import { z } from 'zod';
import { ORDER_STATUS } from './order.constants.js';

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const objectIdSchema = z
  .string({ required_error: 'ID is required' })
  .trim()
  .regex(objectIdRegex, 'Invalid identifier format');

export const orderIdParamsSchema = z.object({
  id: objectIdSchema,
});

const orderItemInputSchema = z.object({
  itemId: z
    .string({ required_error: 'itemId is required' })
    .trim()
    .min(1, 'itemId must not be empty'),
  quantity: z
    .number({ required_error: 'quantity is required' })
    .int('quantity must be an integer')
    .min(1, 'quantity must be at least 1')
    .max(50, 'quantity must not exceed 50'),
});

const deliveryLocationSchema = z.object({
  lat: z
    .number({ required_error: 'deliveryLocation.lat is required' })
    .finite()
    .min(-90, 'lat must be between -90 and 90')
    .max(90, 'lat must be between -90 and 90'),
  lng: z
    .number({ required_error: 'deliveryLocation.lng is required' })
    .finite()
    .min(-180, 'lng must be between -180 and 180')
    .max(180, 'lng must be between -180 and 180'),
  address: z.string().trim().max(300).optional(),
});

// Explicitly strips/ignores client-supplied price/total fields; backend calculates from trusted menu.
export const createOrderSchema = z.object({
  restaurantId: objectIdSchema,
  items: z
    .array(orderItemInputSchema, { required_error: 'items is required' })
    .min(1, 'Order must contain at least one item')
    .max(50, 'Order must not contain more than 50 line items'),
  deliveryLocation: deliveryLocationSchema,
});

const TRANSITION_TARGET_STATUSES = [
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.READY,
  ORDER_STATUS.PICKED_UP,
  ORDER_STATUS.DELIVERED,
  ORDER_STATUS.CANCELLED,
];

export const updateOrderStatusSchema = z.object({
  status: z.enum(TRANSITION_TARGET_STATUSES, {
    errorMap: () => ({
      message: `status must be one of: ${TRANSITION_TARGET_STATUSES.join(', ')}`,
    }),
  }),
  reason: z.string().trim().max(300).optional(),
  metadata: z.record(z.unknown()).optional(),
});
