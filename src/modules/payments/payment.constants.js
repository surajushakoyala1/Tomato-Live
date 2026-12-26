export const PAYMENT_RECORD_STATUS = Object.freeze({
  PENDING: 'PENDING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
});

export const PAYMENT_RECORD_STATUS_VALUES = Object.freeze(Object.values(PAYMENT_RECORD_STATUS));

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
