export const TRACKING_CHANNEL_PREFIX = 'tracking:order:';
export const TRACKING_CHANNEL_PATTERN = `${TRACKING_CHANNEL_PREFIX}*`;

export function getTrackingChannel(orderId) {
  return `${TRACKING_CHANNEL_PREFIX}${orderId}`;
}

export const TRACKING_EVENTS = Object.freeze({
  RIDER_LOCATION: 'rider.location',
  ORDER_STATUS: 'order.status',
  DELIVERY_ETA: 'delivery.eta',
  RIDER_ASSIGNED: 'rider.assigned',
});

export const SSE_HEARTBEAT_INTERVAL_MS = 15 * 1000;
export const SSE_RETRY_MS = 3000;

// Approximate urban road-circuity multiplier applied to straight-line Haversine distance.
export const ETA_DEFAULT_ROAD_FACTOR = 1.35;
// Fallback average city delivery speed when rider speed is missing or near zero.
export const ETA_DEFAULT_SPEED_KMH = 22;
export const ETA_MIN_VALID_SPEED_KMH = 5;
export const ETA_MAX_VALID_SPEED_KMH = 60;
