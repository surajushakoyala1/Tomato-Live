export const ROLES = Object.freeze({
  ADMIN: 'ADMIN',
  CUSTOMER: 'CUSTOMER',
  RESTAURANT: 'RESTAURANT',
  RIDER: 'RIDER',
});

export const ORDER_STATUS = Object.freeze({
  PLACED: 'PLACED',
  ACCEPTED: 'ACCEPTED',
  READY: 'READY',
  PICKED_UP: 'PICKED_UP',
  DELIVERED: 'DELIVERED',
  CANCELLED: 'CANCELLED',
});

export const ORDER_LIFECYCLE = [
  ORDER_STATUS.PLACED,
  ORDER_STATUS.ACCEPTED,
  ORDER_STATUS.READY,
  ORDER_STATUS.PICKED_UP,
  ORDER_STATUS.DELIVERED,
];

export const PAYMENT_STATUS = Object.freeze({
  PENDING: 'PENDING',
  PAID: 'PAID',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
});

export const DELAY_LABELS = Object.freeze({
  RESTAURANT_PREPARATION_DELAY: 'Restaurant Preparation Delay',
  RIDER_ASSIGNMENT_DELAY: 'Rider Assignment Delay',
  RIDER_TRAVEL_DELAY: 'Rider Travel Delay',
  PAYMENT_DELAY: 'Payment Delay',
  LOCATION_UPDATE_DELAY: 'Location Update Delay',
  UNKNOWN: 'No Active Delay Detected',
});

export const ROLE_HOME_ROUTE = Object.freeze({
  [ROLES.ADMIN]: '/admin',
  [ROLES.CUSTOMER]: '/customer',
  [ROLES.RESTAURANT]: '/restaurant',
  [ROLES.RIDER]: '/rider',
});

export const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL?.replace(/\/+$/, '') || 'http://localhost:5000';

export const RIDER_LOCATION_INTERVAL_MS = 5000;
export const OFFER_EXPIRY_FALLBACK_SECONDS = 30;
