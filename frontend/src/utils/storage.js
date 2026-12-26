const TOKEN_KEY = 'tomato_live_token';
const TRACKED_ORDERS_KEY = 'tomato_live_session_orders';

let inMemoryToken = null;

export function getStoredToken() {
  if (inMemoryToken) return inMemoryToken;
  try {
    const val = sessionStorage.getItem(TOKEN_KEY);
    if (val) inMemoryToken = val;
    return val;
  } catch {
    return null;
  }
}

export function setStoredToken(token) {
  inMemoryToken = token || null;
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

export function clearStoredToken() {
  inMemoryToken = null;
  try {
    sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore storage errors
  }
}

// Tracks real order IDs created/fetched in this browser session (no mock data).
export function getSessionOrderIds(userId) {
  if (!userId) return [];
  try {
    const raw = sessionStorage.getItem(`${TRACKED_ORDERS_KEY}:${userId}`);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addSessionOrderId(userId, orderId) {
  if (!userId || !orderId) return;
  try {
    const current = getSessionOrderIds(userId).filter((id) => id !== orderId);
    const next = [orderId, ...current].slice(0, 50);
    sessionStorage.setItem(`${TRACKED_ORDERS_KEY}:${userId}`, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function removeSessionOrderId(userId, orderId) {
  if (!userId || !orderId) return;
  try {
    const next = getSessionOrderIds(userId).filter((id) => id !== orderId);
    sessionStorage.setItem(`${TRACKED_ORDERS_KEY}:${userId}`, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}
