import { z } from 'zod';

const objectIdRegex = /^[a-fA-F0-9]{24}$/;

export const askSupportSchema = z.object({
  question: z
    .string({ required_error: 'question is required' })
    .trim()
    .min(2, 'question must be at least 2 characters long')
    .max(1000, 'question must not exceed 1000 characters'),
  orderId: z
    .string({ required_error: 'orderId is required' })
    .trim()
    .regex(objectIdRegex, 'Invalid orderId format'),
});
