export const DISPATCH_QUEUE_NAME = 'order-dispatch';
export const OFFER_EXPIRY_QUEUE_NAME = 'offer-expiry';

export const OFFER_STATUS = Object.freeze({
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  REJECTED: 'REJECTED',
  EXPIRED: 'EXPIRED',
  CANCELLED: 'CANCELLED',
});

export const OFFER_STATUS_VALUES = Object.freeze(Object.values(OFFER_STATUS));

// 30-second offer acceptance window.
export const OFFER_TTL_MS = 30 * 1000;

// Progressive search radius expansion when no eligible riders are found.
export const DISPATCH_RADIUS_STEPS_KM = Object.freeze([3, 5, 10, 15, 25]);

// Controlled retry backoff schedule (ms).
export const DISPATCH_RETRY_BACKOFF_MS = Object.freeze([5_000, 10_000, 20_000, 30_000]);

export const DISPATCH_MAX_ATTEMPTS = 5;
export const DISPATCH_LOCK_TTL_MS = 10 * 1000;
export const DISPATCH_LOCK_PREFIX = 'dispatch:order:lock:';
export const OFFER_EXPIRY_SWEEP_INTERVAL_MS = 5 * 1000;
export const READY_DISPATCH_RECOVERY_GRACE_MS = 15 * 1000;
export const READY_DISPATCH_RECOVERY_INTERVAL_MS = 15 * 1000;
export const READY_DISPATCH_RECOVERY_BUCKET_MS = 60 * 1000;
export const READY_DISPATCH_RECOVERY_BATCH_LIMIT = 100;
export const READY_DISPATCH_RECOVERY_LOCK_KEY = 'dispatch:ready_recovery:lock';
export const READY_DISPATCH_RECOVERY_LOCK_TTL_MS = 12 * 1000;
export const DEFAULT_RIDER_CAPACITY = 2;
export const DISPATCH_GEO_CANDIDATE_LIMIT = 100;

export function getDispatchOrderLockKey(orderId) {
  return `${DISPATCH_LOCK_PREFIX}${orderId}`;
}
