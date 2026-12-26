import { z } from 'zod';
import { ORDER_STATUS_VALUES } from '../orders/order.constants.js';
import { objectIdSchema } from '../orders/order.validator.js';

export const restaurantIdParamsSchema = z.object({
  id: objectIdSchema,
});

export const listRestaurantsQuerySchema = z.object({
  page: z.coerce.number().int('page must be an integer').min(1, 'page must be >= 1').default(1),
  limit: z.coerce
    .number()
    .int('limit must be an integer')
    .min(1, 'limit must be between 1 and 50')
    .max(50, 'limit must be between 1 and 50')
    .default(12),
  search: z.string().trim().max(120, 'search must not exceed 120 characters').optional(),
});

export const getRestaurantMenuQuerySchema = z.object({
  availableOnly: z
    .enum(['true', 'false'])
    .optional()
    .default('false')
    .transform((value) => value === 'true'),
});

export const listRestaurantOrdersQuerySchema = z.object({
  page: z.coerce.number().int('page must be an integer').min(1, 'page must be >= 1').default(1),
  limit: z.coerce
    .number()
    .int('limit must be an integer')
    .min(1, 'limit must be between 1 and 50')
    .max(50, 'limit must be between 1 and 50')
    .default(20),
  status: z
    .enum(ORDER_STATUS_VALUES, {
      errorMap: () => ({
        message: `status must be one of: ${ORDER_STATUS_VALUES.join(', ')}`,
      }),
    })
    .optional(),
});
