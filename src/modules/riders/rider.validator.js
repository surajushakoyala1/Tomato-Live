import { z } from 'zod';

const safeIdRegex = /^[a-zA-Z0-9_-]{1,64}$/;

export const riderIdParamsSchema = z.object({
  id: z
    .string({ required_error: 'Rider id is required' })
    .trim()
    .regex(safeIdRegex, 'Invalid rider identifier format'),
});

export const updateLocationSchema = z.object({
  lat: z
    .number({ required_error: 'lat is required' })
    .finite('lat must be a finite number')
    .min(-90, 'lat must be between -90 and 90')
    .max(90, 'lat must be between -90 and 90'),
  lng: z
    .number({ required_error: 'lng is required' })
    .finite('lng must be a finite number')
    .min(-180, 'lng must be between -180 and 180')
    .max(180, 'lng must be between -180 and 180'),
  heading: z
    .number()
    .finite('heading must be a finite number')
    .min(0, 'heading must be between 0 and 360')
    .max(360, 'heading must be between 0 and 360')
    .optional(),
  speed: z
    .number()
    .finite('speed must be a finite number')
    .min(0, 'speed must be non-negative')
    .max(250, 'speed must not exceed 250')
    .optional(),
});
