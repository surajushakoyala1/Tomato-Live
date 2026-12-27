export const TERMINAL_ORDER_STATUSES = Object.freeze(['DELIVERED', 'CANCELLED']);
export const MAX_RECONNECT_ATTEMPTS = 8;
export const HEARTBEAT_TIMEOUT_MS = 45_000;
export const RIDER_LOCATION_STALE_MS = 60_000;

export function isTerminalOrderStatus(status) {
  return TERMINAL_ORDER_STATUSES.includes(status);
}

export function computeReconnectDelayMs(attempt, { baseMs = 1500, maxMs = 15_000 } = {}) {
  const safeAttempt = Math.max(1, Number(attempt) || 1);
  return Math.min(maxMs, baseMs * 2 ** Math.min(safeAttempt - 1, 4));
}

export function isNewerLocationEvent(incoming, current) {
  if (!incoming || typeof incoming.lat !== 'number' || typeof incoming.lng !== 'number') {
    return false;
  }
  if (!current) return true;

  const incomingMs = incoming.updatedAt ? new Date(incoming.updatedAt).getTime() : NaN;
  const currentMs = current.updatedAt ? new Date(current.updatedAt).getTime() : NaN;

  if (Number.isFinite(incomingMs) && Number.isFinite(currentMs)) {
    return incomingMs >= currentMs;
  }

  return true;
}

export function isFreshRiderLocation(
  locationEvent,
  { nowMs = Date.now(), staleMs = RIDER_LOCATION_STALE_MS } = {}
) {
  if (
    !locationEvent ||
    typeof locationEvent.lat !== 'number' ||
    typeof locationEvent.lng !== 'number'
  ) {
    return false;
  }
  if (locationEvent.isOnline === false) {
    return false;
  }
  if (!locationEvent.updatedAt) {
    return true;
  }
  const updatedMs = new Date(locationEvent.updatedAt).getTime();
  if (!Number.isFinite(updatedMs)) {
    return false;
  }
  return nowMs - updatedMs <= staleMs;
}

export function getConnectionDisplay(connectionState, { isTerminal = false } = {}) {
  if (isTerminal) {
    return { label: 'Disconnected', tone: 'idle', subtitle: 'Order complete — tracking ended.' };
  }
  if (connectionState === 'connected') {
    return { label: 'Live', tone: 'connected', subtitle: 'Receiving live stream updates.' };
  }
  if (connectionState === 'connecting') {
    return { label: 'Connecting', tone: 'connecting', subtitle: 'Opening live tracking stream…' };
  }
  if (connectionState === 'reconnecting') {
    return { label: 'Reconnecting', tone: 'reconnecting', subtitle: 'Attempting to restore stream…' };
  }
  return { label: 'Disconnected', tone: 'error', subtitle: 'Live stream is not connected.' };
}
