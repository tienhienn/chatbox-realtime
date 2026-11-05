import api from './api';

export const authService = {
  async register({ username, email, password, displayName }) {
    const res = await api.post('/auth/register', { username, email, password, displayName });
    return res.data;
  },

  async login({ login, password }) {
    const res = await api.post('/auth/login', { login, password });
    return res.data;
  },

  async logout() {
    const res = await api.post('/auth/logout');
    return res.data;
  },

  async getMe() {
    const res = await api.get('/auth/me');
    return res.data;
  },

  async updateProfile(updates) {
    const res = await api.patch('/users/me', updates);
    return res.data;
  },

  async searchUsers(query, options = {}) {
    const res = await api.get(`/users/search?q=${encodeURIComponent(query)}`, options);
    return res.data;
  },

  async getBlockedUsers() {
    const res = await api.get('/users/blocked');
    return res.data;
  },

  async blockUser(userId) {
    const res = await api.post(`/users/${userId}/block`);
    return res.data;
  },

  async unblockUser(userId) {
    const res = await api.delete(`/users/${userId}/block`);
    return res.data;
  },
};
