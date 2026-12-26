import { api } from './api';
import { extractCreatedOrder } from '../utils/apiConfig';
import { buildOrdersListParams } from '../utils/orderHistory';

export const orderService = {
  async createOrder({ restaurantId, items, deliveryLocation, idempotencyKey }) {
    if (!idempotencyKey || !String(idempotencyKey).trim()) {
      throw new Error('Idempotency-Key is required to create an order.');
    }

    const response = await api.post(
      '/api/orders',
      {
        restaurantId,
        items,
        deliveryLocation,
      },
      {
        headers: {
          'Idempotency-Key': String(idempotencyKey).trim(),
        },
      }
    );

    const parsed = extractCreatedOrder(response);

    // Safe diagnostic log: never logs JWTs, credentials, or secrets.
    console.info('[Tomato Live API] order created', {
      orderId: parsed.order.id,
      status: parsed.order.status,
      replayed: parsed.replayed,
      httpStatus: response.status,
    });

    return parsed;
  },

  async listOrders({ page = 1, limit = 20, status = 'ALL', signal } = {}) {
    const params = buildOrdersListParams({ page, limit, status });
    const { data } = await api.get('/api/orders', { params, signal });
    return data; // { orders, pagination }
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
