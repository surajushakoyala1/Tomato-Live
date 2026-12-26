export const REDIS_KEYS = Object.freeze({
  RIDER_LOCATIONS: 'riders:locations',
  RIDER_LAST_SEEN: 'riders:last_seen',
  RIDER_STATUS: 'riders:status',
  RIDER_META_PREFIX: 'rider:meta:',
  OFFLINE_SWEEP_LOCK: 'riders:offline_sweep:lock',
});

export function getRiderMetaKey(riderId) {
  return `${REDIS_KEYS.RIDER_META_PREFIX}${riderId}`;
}

export const RIDER_STATUS = Object.freeze({
  ONLINE: 'ONLINE',
  OFFLINE: 'OFFLINE',
});

// Riders with no GPS ping for more than 60 seconds are considered offline.
export const RIDER_OFFLINE_THRESHOLD_MS = 60 * 1000;

// Keep last known metadata hash for debugging/tracking after disconnect.
export const RIDER_META_TTL_SECONDS = 60 * 60;

// Default interval for the standalone background offline-detection worker.
export const OFFLINE_SWEEP_INTERVAL_MS = 10 * 1000;
export const OFFLINE_SWEEP_LOCK_TTL_MS = 9 * 1000;
