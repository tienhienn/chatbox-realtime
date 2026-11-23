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

  async loginWithGoogle(idToken) {
    const res = await api.post('/auth/google', { idToken });
    return res.data;
  },

  async linkGoogle({ idToken, currentPassword }) {
    const res = await api.post('/auth/google/link', { idToken, currentPassword });
    return res.data;
  },

  async unlinkGoogle({ currentPassword }) {
    const res = await api.post('/auth/google/unlink', { currentPassword });
    return res.data;
  },

  async changePassword({ currentPassword, newPassword }) {
    const res = await api.post('/auth/change-password', { currentPassword, newPassword });
    return res.data;
  },

  async requestSetPasswordOtp({ turnstileToken = '' } = {}) {
    const res = await api.post('/auth/set-password/request-otp', { turnstileToken });
    return res.data;
  },

  async confirmSetPassword({ challengeId, otp, newPassword }) {
    const res = await api.post('/auth/set-password/confirm', { challengeId, otp, newPassword });
    return res.data;
  },

  async requestForgotPasswordOtp({ email, turnstileToken = '' }) {
    const res = await api.post('/auth/forgot-password/request-otp', { email, turnstileToken });
    return res.data;
  },

  async verifyForgotPasswordOtp({ challengeId, otp }) {
    const res = await api.post('/auth/forgot-password/verify-otp', { challengeId, otp });
    return res.data;
  },

  async resetForgotPassword({ challengeId, resetToken, newPassword }) {
    const res = await api.post('/auth/forgot-password/reset', {
      challengeId,
      resetToken,
      newPassword,
    });
    return res.data;
  },

  async requestEmailLinkOtp({ email, currentPassword = '', googleIdToken = '', turnstileToken = '' }) {
    const res = await api.post('/auth/email/request-otp', {
      email,
      currentPassword,
      googleIdToken,
      turnstileToken,
    });
    return res.data;
  },

  async confirmEmailLinkOtp({ challengeId, otp }) {
    const res = await api.post('/auth/email/confirm', { challengeId, otp });
    return res.data;
  },

  async unlinkEmail({ currentPassword = '', googleIdToken = '' }) {
    const res = await api.post('/auth/email/unlink', { currentPassword, googleIdToken });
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

  async updateWallpaper(payload) {
    const res = await api.patch('/users/me/wallpaper', payload);
    return res.data;
  },

  async updateRingtone(ringtoneId) {
    const res = await api.patch('/users/me/ringtone', { ringtoneId });
    return res.data;
  },

  async getFriendSuggestions() {
    const res = await api.get('/users/suggestions');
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
