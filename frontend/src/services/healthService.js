import { api } from './api';

export const healthService = {
  async getHealth({ signal } = {}) {
    try {
      const { data } = await api.get('/api/health', { signal });
      return { ok: true, payload: data.data };
    } catch (error) {
      if (error.response?.status === 503 && error.response?.data?.data) {
        return { ok: false, payload: error.response.data.data };
      }
      throw error;
    }
  },
};
