import { api } from './api';

export const riderService = {
  async updateLocation(riderId, { lat, lng, heading, speed }) {
    const { data } = await api.post(`/api/riders/${encodeURIComponent(riderId)}/location`, {
      lat,
      lng,
      ...(heading !== undefined && heading !== null ? { heading } : {}),
      ...(speed !== undefined && speed !== null ? { speed } : {}),
    });
    return data;
  },

  async getOffers(riderId, { signal } = {}) {
    const { data } = await api.get(`/api/riders/${encodeURIComponent(riderId)}/offers`, {
      signal,
    });
    return data; // { offers: [{ offer_id, order_id }] }
  },

  async acceptOffer(riderId, offerId) {
    const { data } = await api.post(
      `/api/riders/${encodeURIComponent(riderId)}/offers/${encodeURIComponent(offerId)}/accept`
    );
    return data;
  },

  async rejectOffer(riderId, offerId) {
    const { data } = await api.post(
      `/api/riders/${encodeURIComponent(riderId)}/offers/${encodeURIComponent(offerId)}/reject`
    );
    return data;
  },
};
