import { ZodError } from 'zod';
import { logger } from '../config/logger.js';
import { ApiError } from '../utils/ApiError.js';
import { buildErrorBody } from '../utils/ApiResponse.js';

function normalizeError(err) {
  if (err instanceof ApiError) {
    return err;
  }

  if (err instanceof ZodError) {
    const details = err.issues.map((issue) => ({
      field: issue.path.join('.'),
      message: issue.message,
    }));
    return ApiError.badRequest('Validation failed', details, 'VALIDATION_ERROR');
  }

  if (err?.name === 'TokenExpiredError') {
    return ApiError.unauthorized('Token expired', 'TOKEN_EXPIRED');
  }

  if (err?.name === 'JsonWebTokenError' || err?.name === 'NotBeforeError') {
    return ApiError.unauthorized('Invalid token', 'INVALID_TOKEN');
  }

  if (err?.type === 'entity.parse.failed') {
    return ApiError.badRequest('Malformed JSON request body', null, 'INVALID_JSON');
  }

  if (err?.name === 'ValidationError' && err?.errors) {
    const details = Object.values(err.errors).map((issue) => ({
      field: issue.path,
      message: issue.message,
    }));
    return ApiError.badRequest('Database validation failed', details, 'DB_VALIDATION_ERROR');
  }

  if (err?.name === 'CastError') {
    return ApiError.badRequest(`Invalid value for field '${err.path}'`, null, 'INVALID_ID');
  }

  if (err?.code === 11000) {
    const fields = Object.keys(err.keyPattern ?? err.keyValue ?? {});
    return ApiError.conflict(
      'A record with the provided unique value already exists',
      fields.length ? { fields } : null,
      'DUPLICATE_KEY'
    );
  }

  return ApiError.internal('Internal server error', 'INTERNAL_ERROR');
}

export function errorHandler(err, req, res, _next) {
  const normalized = normalizeError(err);
  const isProd = process.env.NODE_ENV === 'production';

  if (normalized.statusCode >= 500) {
    logger.error(
      {
        err,
        requestId: req.id,
        method: req.method,
        url: req.originalUrl,
      },
      'Unhandled server error'
    );
  }

  const body = buildErrorBody({
    code: normalized.code,
    message: isProd && normalized.statusCode >= 500 ? 'Internal server error' : normalized.message,
    details: normalized.details,
    requestId: req.id,
    stack: !isProd && normalized.statusCode >= 500 ? err.stack : undefined,
  });

  return res.status(normalized.statusCode).json(body);
}
