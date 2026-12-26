export const PAYMENT_PROVIDERS = Object.freeze({
  MOCK_GATEWAY: 'MOCK_GATEWAY',
});

export const PAYMENT_RECORD_STATUS = Object.freeze({
  PENDING: 'PENDING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
});

export const PAYMENT_RECORD_STATUS_VALUES = Object.freeze(Object.values(PAYMENT_RECORD_STATUS));

export const PAYMENT_SESSION_STATUS = Object.freeze({
  CREATED: 'CREATED',
  PROCESSING: 'PROCESSING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  EXPIRED: 'EXPIRED',
});

export const PAYMENT_SESSION_STATUS_VALUES = Object.freeze(Object.values(PAYMENT_SESSION_STATUS));

export const PAYMENT_SESSION_OUTCOMES = Object.freeze({
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
});

export const PAYMENT_SESSION_OUTCOME_VALUES = Object.freeze(
  Object.values(PAYMENT_SESSION_OUTCOMES)
);

export const WEBHOOK_EVENT_TYPES = Object.freeze({
  PAYMENT_SUCCEEDED: 'payment.succeeded',
  PAYMENT_FAILED: 'payment.failed',
});

export const WEBHOOK_EVENT_TYPE_VALUES = Object.freeze(Object.values(WEBHOOK_EVENT_TYPES));

export const WEBHOOK_PROCESSING_STATUS = Object.freeze({
  PROCESSING: 'PROCESSING',
  PROCESSED: 'PROCESSED',
  FAILED: 'FAILED',
});

// Maximum allowed clock skew between X-Signature timestamp and server time (5 minutes).
export const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300;

// Mock checkout session TTL (15 minutes).
export const PAYMENT_SESSION_TTL_MS = 15 * 60 * 1000;
