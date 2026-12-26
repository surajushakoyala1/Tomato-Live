import { z } from 'zod';
import { ROLES, SELF_REGISTER_ROLE_VALUES } from './auth.constants.js';

export const registerSchema = z.object({
  name: z
    .string({ required_error: 'Name is required' })
    .trim()
    .min(2, 'Name must be at least 2 characters long')
    .max(100, 'Name must be at most 100 characters long'),
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address')
    .max(254, 'Email must be at most 254 characters long'),
  password: z
    .string({ required_error: 'Password is required' })
    .min(8, 'Password must be at least 8 characters long')
    .max(128, 'Password must be at most 128 characters long'),
  role: z
    .enum(SELF_REGISTER_ROLE_VALUES, {
      errorMap: () => ({
        message: `Role must be one of: ${SELF_REGISTER_ROLE_VALUES.join(', ')}`,
      }),
    })
    .optional()
    .default(ROLES.CUSTOMER),
});

export const loginSchema = z.object({
  email: z
    .string({ required_error: 'Email is required' })
    .trim()
    .toLowerCase()
    .email('Please provide a valid email address'),
  password: z.string({ required_error: 'Password is required' }).min(1, 'Password is required'),
});
