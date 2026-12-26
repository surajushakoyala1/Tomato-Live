import { ORDER_STATUS, PAYMENT_STATUS } from '../orders/order.constants.js';
import { DELAY_CATEGORIES, DELAY_THRESHOLDS } from './support.constants.js';

function minutesBetween(start, endMs) {
  if (!start) {
    return null;
  }
  const startMs = new Date(start).getTime();
  if (!Number.isFinite(startMs)) {
    return null;
  }
  return Math.max(0, Math.round(((endMs - startMs) / 60000) * 10) / 10);
}

function findLatestEventTimestamp(events, targetStatus) {
  if (!Array.isArray(events)) {
    return null;
  }
  for (let i = events.length - 1; i >= 0; i -= 1) {
    if (events[i]?.newStatus === targetStatus && events[i]?.timestamp) {
      return events[i].timestamp;
    }
  }
  return null;
}

/**
 * Deterministic, evidence-based delay classifier.
 * Never fabricates causes — if data is missing or order is within normal thresholds, returns UNKNOWN.
 */
export function classifyOrderDelay({
  order,
  events = [],
  riderLocation = null,
  eta = null,
  nowMs = Date.now(),
}) {
  if (!order) {
    return {
      category: DELAY_CATEGORIES.UNKNOWN,
      delayed: false,
      confidence: 'low',
      evidence: { reason: 'order_data_missing' },
      summary: 'Unable to classify delay because order data is unavailable.',
    };
  }

  if (order.status === ORDER_STATUS.DELIVERED || order.status === ORDER_STATUS.CANCELLED) {
    return {
      category: DELAY_CATEGORIES.UNKNOWN,
      delayed: false,
      confidence: 'high',
      evidence: { status: order.status },
      summary: `Order is already ${order.status}; no active delivery delay is detected.`,
    };
  }

  const placedAt = findLatestEventTimestamp(events, ORDER_STATUS.PLACED) ?? order.createdAt;
  const acceptedAt = findLatestEventTimestamp(events, ORDER_STATUS.ACCEPTED);
  const readyAt = findLatestEventTimestamp(events, ORDER_STATUS.READY);
  const pickedUpAt = findLatestEventTimestamp(events, ORDER_STATUS.PICKED_UP);

  const minutesSincePlaced = minutesBetween(placedAt, nowMs);
  const minutesSinceAccepted = minutesBetween(acceptedAt, nowMs);
  const minutesSinceReady = minutesBetween(readyAt, nowMs);
  const minutesSincePickedUp = minutesBetween(pickedUpAt, nowMs);

  // 1. Payment delay
  if (order.paymentStatus === PAYMENT_STATUS.FAILED) {
    return {
      category: DELAY_CATEGORIES.PAYMENT_DELAY,
      delayed: true,
      confidence: 'high',
      evidence: {
        status: order.status,
        paymentStatus: order.paymentStatus,
        minutesSincePlaced,
      },
      summary: 'Order payment failed, preventing the restaurant from accepting the order.',
    };
  }

  if (
    order.status === ORDER_STATUS.PLACED &&
    order.paymentStatus === PAYMENT_STATUS.PENDING &&
    minutesSincePlaced !== null &&
    minutesSincePlaced >= DELAY_THRESHOLDS.PAYMENT_PENDING_MIN
  ) {
    return {
      category: DELAY_CATEGORIES.PAYMENT_DELAY,
      delayed: true,
      confidence: 'high',
      evidence: {
        status: order.status,
        paymentStatus: order.paymentStatus,
        minutesSincePlaced,
        thresholdMinutes: DELAY_THRESHOLDS.PAYMENT_PENDING_MIN,
      },
      summary: `Order payment has been pending for ${minutesSincePlaced} minutes.`,
    };
  }

  // 2. Restaurant preparation / acceptance delay
  if (
    order.status === ORDER_STATUS.PLACED &&
    order.paymentStatus === PAYMENT_STATUS.PAID &&
    minutesSincePlaced !== null &&
    minutesSincePlaced >= DELAY_THRESHOLDS.RESTAURANT_ACCEPT_MIN
  ) {
    return {
      category: DELAY_CATEGORIES.RESTAURANT_PREPARATION_DELAY,
      delayed: true,
      confidence: 'high',
      evidence: {
        status: order.status,
        paymentStatus: order.paymentStatus,
        minutesWaitingForAcceptance: minutesSincePlaced,
        thresholdMinutes: DELAY_THRESHOLDS.RESTAURANT_ACCEPT_MIN,
      },
      summary: `Payment succeeded, but the restaurant has not accepted the order for ${minutesSincePlaced} minutes.`,
    };
  }

  if (
    order.status === ORDER_STATUS.ACCEPTED &&
    minutesSinceAccepted !== null &&
    minutesSinceAccepted >= DELAY_THRESHOLDS.RESTAURANT_PREP_MIN
  ) {
    return {
      category: DELAY_CATEGORIES.RESTAURANT_PREPARATION_DELAY,
      delayed: true,
      confidence: 'high',
      evidence: {
        status: order.status,
        minutesInPreparation: minutesSinceAccepted,
        thresholdMinutes: DELAY_THRESHOLDS.RESTAURANT_PREP_MIN,
      },
      summary: `The order has been in restaurant preparation (ACCEPTED) for ${minutesSinceAccepted} minutes.`,
    };
  }

  // 3. Rider assignment delay
  if (
    order.status === ORDER_STATUS.READY &&
    !order.riderId &&
    minutesSinceReady !== null &&
    minutesSinceReady >= DELAY_THRESHOLDS.RIDER_ASSIGN_MIN
  ) {
    return {
      category: DELAY_CATEGORIES.RIDER_ASSIGNMENT_DELAY,
      delayed: true,
      confidence: 'high',
      evidence: {
        status: order.status,
        riderAssigned: false,
        minutesWaitingForRider: minutesSinceReady,
        thresholdMinutes: DELAY_THRESHOLDS.RIDER_ASSIGN_MIN,
      },
      summary: `Order is READY, but no rider has been assigned for ${minutesSinceReady} minutes.`,
    };
  }

  // 4. Rider location update delay (assigned rider silent / offline / missing GPS)
  if (
    order.riderId &&
    (order.status === ORDER_STATUS.READY || order.status === ORDER_STATUS.PICKED_UP)
  ) {
    const locationAgeSec =
      riderLocation?.ageMs !== null && riderLocation?.ageMs !== undefined
        ? Math.round(riderLocation.ageMs / 1000)
        : null;

    const missingOrStale =
      !riderLocation ||
      !riderLocation.isOnline ||
      (locationAgeSec !== null && locationAgeSec > DELAY_THRESHOLDS.LOCATION_STALE_SECONDS);

    if (missingOrStale) {
      return {
        category: DELAY_CATEGORIES.LOCATION_UPDATE_DELAY,
        delayed: true,
        confidence: 'medium',
        evidence: {
          status: order.status,
          riderId: String(order.riderId),
          hasLocation: Boolean(riderLocation),
          isOnline: riderLocation?.isOnline ?? false,
          lastSeen: riderLocation?.lastSeen ?? null,
          ageSeconds: locationAgeSec,
          thresholdSeconds: DELAY_THRESHOLDS.LOCATION_STALE_SECONDS,
        },
        summary: riderLocation
          ? `A rider is assigned, but live location updates are stale or offline (last seen ${locationAgeSec ?? 'unknown'}s ago).`
          : 'A rider is assigned, but no recent GPS location update is available.',
      };
    }
  }

  // 5. Rider travel delay
  if (order.status === ORDER_STATUS.PICKED_UP) {
    const exceededTravelTime =
      minutesSincePickedUp !== null && minutesSincePickedUp >= DELAY_THRESHOLDS.RIDER_TRAVEL_MIN;
    const highEta =
      typeof eta?.etaMinutes === 'number' && eta.etaMinutes >= DELAY_THRESHOLDS.HIGH_ETA_MIN;

    if (exceededTravelTime || highEta) {
      return {
        category: DELAY_CATEGORIES.RIDER_TRAVEL_DELAY,
        delayed: true,
        confidence: exceededTravelTime ? 'high' : 'medium',
        evidence: {
          status: order.status,
          minutesInTransit: minutesSincePickedUp,
          etaMinutes: eta?.etaMinutes ?? null,
          etaApproximate: eta?.approximate ?? null,
          thresholdMinutes: DELAY_THRESHOLDS.RIDER_TRAVEL_MIN,
        },
        summary: exceededTravelTime
          ? `Order has been in transit (PICKED_UP) for ${minutesSincePickedUp} minutes.`
          : `Estimated remaining travel time is high (approximately ${eta.etaMinutes} minutes).`,
      };
    }
  }

  return {
    category: DELAY_CATEGORIES.UNKNOWN,
    delayed: false,
    confidence: 'medium',
    evidence: {
      status: order.status,
      paymentStatus: order.paymentStatus,
      riderAssigned: Boolean(order.riderId),
      minutesSincePlaced,
    },
    summary:
      'No specific delay threshold is currently breached based on available operational data.',
  };
}
