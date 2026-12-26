import { z } from 'zod';

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const offerActionParamsSchema = z.object({
  id: z
    .string()
    .trim()
    .regex(/^[a-zA-Z0-9_-]{1,64}$/, 'Invalid rider identifier format'),
  offerId: z.string().trim().regex(objectIdRegex, 'Invalid offer identifier format'),
});
