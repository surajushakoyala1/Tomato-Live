import { api } from './api';

export const supportService = {
  async ask({ question, orderId }) {
    const { data } = await api.post('/api/support/ask', { question, orderId });
    return data;
  },
};
