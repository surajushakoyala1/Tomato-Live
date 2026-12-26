import { api } from './api';

/**
 * Client service for feature-flagged MOCK_GATEWAY demo checkout sessions.
 * Never calls /api/payments/webhook and never handles webhook secrets.
 */
export const paymentService = {
  async createSession(orderId) {
    const { data } = await api.post('/api/payments/sessions', { orderId });
    return data;
  },

  async getSession(sessionId, { signal } = {}) {
    const { data } = await api.get(`/api/payments/sessions/${encodeURIComponent(sessionId)}`, {
      signal,
    });
    return data;
  },

  async completeSession(sessionId, outcome) {
    const { data } = await api.post(
      `/api/payments/sessions/${encodeURIComponent(sessionId)}/complete`,
      { outcome }
    );
    return data;
  },
};
