import { z } from 'zod';

export const createEvalActorsSchema = z.object({
  riders: z
    .number({ required_error: 'riders count is required' })
    .int('riders must be an integer')
    .min(0, 'riders must be >= 0')
    .max(500, 'riders must not exceed 500'),
  restaurants: z
    .number({ required_error: 'restaurants count is required' })
    .int('restaurants must be an integer')
    .min(0, 'restaurants must be >= 0')
    .max(100, 'restaurants must not exceed 100'),
  customers: z
    .number({ required_error: 'customers count is required' })
    .int('customers must be an integer')
    .min(0, 'customers must be >= 0')
    .max(500, 'customers must not exceed 500'),
  near: z.object({
    lat: z
      .number({ required_error: 'near.lat is required' })
      .finite()
      .min(-90, 'lat must be between -90 and 90')
      .max(90, 'lat must be between -90 and 90'),
    lng: z
      .number({ required_error: 'near.lng is required' })
      .finite()
      .min(-180, 'lng must be between -180 and 180')
      .max(180, 'lng must be between -180 and 180'),
  }),
  rider_capacity: z
    .number()
    .int('rider_capacity must be an integer')
    .min(1, 'rider_capacity must be at least 1')
    .max(20, 'rider_capacity must not exceed 20')
    .optional()
    .default(2),
});
