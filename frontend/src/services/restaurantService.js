import { api } from './api';
import { buildRestaurantOrdersParams } from '../utils/restaurantOrders';

export const restaurantService = {
  isListEndpointAvailable: true,
  isOrdersFeedAvailable: true,

  async listRestaurants({ page = 1, limit = 12, search = '', signal } = {}) {
    const params = { page, limit };
    if (search && search.trim()) {
      params.search = search.trim();
    }
    const { data } = await api.get('/api/restaurants', { params, signal });
    return data; // { restaurants, pagination }
  },

  async getMyRestaurants({ signal } = {}) {
    const { data } = await api.get('/api/restaurants/mine', { signal });
    return data; // { restaurants }
  },

  async getRestaurantMenu(restaurantId, { availableOnly = false, signal } = {}) {
    const params = availableOnly ? { availableOnly: 'true' } : undefined;
    const { data } = await api.get(`/api/restaurants/${encodeURIComponent(restaurantId)}/menu`, {
      params,
      signal,
    });
    return data; // { restaurant, menu }
  },

  async getRestaurantOrders(restaurantId, { page = 1, limit = 10, status = 'ALL', signal } = {}) {
    const params = buildRestaurantOrdersParams({ page, limit, status });
    const { data } = await api.get(`/api/restaurants/${encodeURIComponent(restaurantId)}/orders`, {
      params,
      signal,
    });
    return data; // { restaurant, orders, counts, pagination }
  },
};
