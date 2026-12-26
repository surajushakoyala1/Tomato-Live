import { api } from './api';

export const authService = {
  async register({ name, email, password, role }) {
    const { data } = await api.post('/api/auth/register', { name, email, password, role });
    return data.data; // { user, token }
  },

  async login({ email, password }) {
    const { data } = await api.post('/api/auth/login', { email, password });
    return data.data; // { user, token }
  },

  async me() {
    const { data } = await api.get('/api/auth/me');
    return data.data.user;
  },
};
