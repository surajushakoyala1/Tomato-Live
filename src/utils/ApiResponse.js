export function sendSuccess(res, { statusCode = 200, data = null, message, meta } = {}) {
  const payload = {
    success: true,
    ...(message !== undefined ? { message } : {}),
    data,
    ...(meta !== undefined ? { meta } : {}),
  };

  return res.status(statusCode).json(payload);
}

export function buildErrorBody({ code, message, details = null, requestId, stack } = {}) {
  return {
    success: false,
    message,
    code,
    ...(details !== null && details !== undefined ? { details } : {}),
    ...(requestId ? { requestId } : {}),
    ...(stack ? { stack } : {}),
  };
}
