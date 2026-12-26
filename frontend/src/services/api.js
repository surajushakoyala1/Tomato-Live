import axios from 'axios';
import { API_BASE_URL } from '../constants';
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
  timeout: 20000,
  headers: {
    'Content-Type': 'application/json',
  },
});

api.interceptors.request.use((config) => {
  const token = getStoredToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  (error) => {
    const status = error.response?.status;
    const code = error.response?.data?.code;
    const url = error.config?.url || '';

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
