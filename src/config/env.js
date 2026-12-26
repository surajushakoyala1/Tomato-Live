import dotenv from 'dotenv';
import { z } from 'zod';

const booleanStringSchema = z
  .union([z.boolean(), z.enum(['true', 'false'])])
  .transform((value) => (typeof value === 'boolean' ? value : value === 'true'));

export const envSchema = z.object({
  PORT: z.coerce
    .number()
    .int('PORT must be an integer')
    .min(1, 'PORT must be between 1 and 65535')
    .max(65535, 'PORT must be between 1 and 65535')
    .default(5000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  MONGODB_URI: z
    .string({ required_error: 'MONGODB_URI is required' })
    .trim()
    .min(1, 'MONGODB_URI is required')
    .refine(
      (uri) => uri.startsWith('mongodb://') || uri.startsWith('mongodb+srv://'),
      'MONGODB_URI must start with mongodb:// or mongodb+srv://'
    ),
  REDIS_URL: z
    .string({ required_error: 'REDIS_URL is required' })
    .trim()
    .min(1, 'REDIS_URL is required')
    .refine(
      (url) => url.startsWith('redis://') || url.startsWith('rediss://'),
      'REDIS_URL must start with redis:// or rediss://'
    ),
  JWT_SECRET: z
    .string({ required_error: 'JWT_SECRET is required' })
    .min(16, 'JWT_SECRET must be at least 16 characters long'),
  JWT_EXPIRES_IN: z.string().trim().min(1, 'JWT_EXPIRES_IN must not be empty').default('1d'),
  WEBHOOK_SECRET: z
    .string({ required_error: 'WEBHOOK_SECRET is required' })
    .trim()
    .min(1, 'WEBHOOK_SECRET is required'),
  GEMINI_API_KEY: z.string().trim().optional().default(''),
  ENABLE_EVAL_ENDPOINT: booleanStringSchema.optional().default(false),
  ENABLE_MOCK_PAYMENT_DEMO: booleanStringSchema.optional().default(false),
  RUN_WORKERS_IN_PROCESS: booleanStringSchema.optional().default(true),
  CORS_ORIGIN: z.string().trim().optional().default(''),
});

let cachedEnv = null;

export function parseEnv(rawEnv = process.env) {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const details = result.error.issues.map((issue) => ({
      field: issue.path.join('.') || 'env',
      message: issue.message,
    }));

    const summary = details.map((item) => `${item.field}: ${item.message}`).join('; ');
    const error = new Error(`Invalid environment configuration: ${summary}`);
    error.name = 'EnvValidationError';
    error.details = details;
    throw error;
  }

  return Object.freeze(result.data);
}

export function loadEnv({ override = false } = {}) {
  dotenv.config({ override });
  cachedEnv = parseEnv(process.env);
  return cachedEnv;
}

export function getEnv() {
  if (!cachedEnv) {
    cachedEnv = parseEnv(process.env);
  }
  return cachedEnv;
}

export function resetEnvCache() {
  cachedEnv = null;
}
