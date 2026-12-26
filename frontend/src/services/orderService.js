import { api } from './api';

export const orderService = {
  async createOrder({ restaurantId, items, deliveryLocation, idempotencyKey }) {
    const response = await api.post(
      '/api/orders',
      {
        restaurantId,
        items,
        deliveryLocation,
      },
      {
        headers: {
          'Idempotency-Key': idempotencyKey,
        },
      }
    );

    return {
      order: response.data,
      replayed: response.headers['x-idempotent-replay'] === 'true',
    };
  },

  async getOrderById(orderId, { signal } = {}) {
    const { data } = await api.get(`/api/orders/${encodeURIComponent(orderId)}`, { signal });
    return data;
  },

  async updateOrderStatus(orderId, { status, reason, metadata }) {
    const { data } = await api.post(`/api/orders/${encodeURIComponent(orderId)}/status`, {
      status,
      ...(reason ? { reason } : {}),
      ...(metadata ? { metadata } : {}),
    });
    return data;
  },
};
