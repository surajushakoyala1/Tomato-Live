import axios from 'axios';
import { API_BASE_URL, IS_API_URL_MISSING_IN_PROD } from '../constants';
import { getStoredToken, clearStoredToken } from '../utils/storage';

let onUnauthorizedCallback = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

export function triggerUnauthorized() {
  clearStoredToken();
  if (typeof onUnauthorizedCallback === 'function') {
    onUnauthorizedCallback();
  }
}

export const api = axios.create({
  baseURL: API_BASE_URL,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  if (IS_API_URL_MISSING_IN_PROD && !config.baseURL) {
    return Promise.reject(
      new Error(
        'Frontend API URL is not configured (VITE_API_BASE_URL missing in production build).'
      )
    );
  }

  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  if (import.meta.env.DEV || config.url?.includes('/api/orders')) {
    const hasIdempotencyKey = Boolean(
      config.headers?.['Idempotency-Key'] ?? config.headers?.['idempotency-key']
    );
    // Safe diagnostic log: never logs JWTs, credentials, or secrets.
    console.info('[Tomato Live API] request', {
      method: (config.method || 'GET').toUpperCase(),
      url: config.url,
      baseURL: config.baseURL || '(relative)',
      hasAuth: Boolean(token),
      hasIdempotencyKey,
    });
  }

  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const code = error.response?.data?.code;
    const url = error.config?.url || '';
    const requestId = error.response?.headers?.['x-request-id'] || null;

    // Safe diagnostic log: never logs JWTs, credentials, or secrets.
    console.warn('[Tomato Live API] error', {
      method: (error.config?.method || 'GET').toUpperCase(),
      url,
      status: status ?? 'NETWORK_OR_CORS_ERROR',
      code: code ?? error.code ?? null,
      requestId,
      message: error.response?.data?.message ?? error.message,
    });

    const isAuthAttempt = url.includes('/api/auth/login') || url.includes('/api/auth/register');

    if (
      status === 401 &&
      !isAuthAttempt &&
      (code === 'UNAUTHORIZED' || code === 'TOKEN_EXPIRED' || code === 'INVALID_TOKEN')
    ) {
      clearStoredToken();
      if (typeof onUnauthorizedCallback === 'function') {
        onUnauthorizedCallback();
      }
    }

    return Promise.reject(error);
  }
);
