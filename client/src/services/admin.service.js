import api from './api';

export const adminService = {
  async getOverview() {
    const res = await api.get('/admin/overview');
    return res.data;
  },

  async getUsers(params = {}) {
    const query = new URLSearchParams();
    if (params.search) query.set('search', params.search);
    if (params.status) query.set('status', params.status);
    if (params.callPermission) query.set('callPermission', params.callPermission);
    if (params.page) query.set('page', String(params.page));
    if (params.limit) query.set('limit', String(params.limit));
    const res = await api.get(`/admin/users?${query.toString()}`);
    return res.data;
  },

  async updateUserStatus(userId, accountStatus, reason = '') {
    const res = await api.patch(`/admin/users/${userId}/status`, { accountStatus, reason });
    return res.data;
  },

  async updateUserCallPolicy(userId, policy) {
    const res = await api.patch(`/admin/users/${userId}/call-policy`, policy);
    return res.data;
  },

  async getActiveCalls() {
    const res = await api.get('/admin/calls/active');
    return res.data;
  },

  async terminateCall(callId, reason = '') {
    const res = await api.post(`/admin/calls/${callId}/terminate`, { reason });
    return res.data;
  },

  async updateSystemSettings(settings) {
    const res = await api.patch('/admin/system/settings', settings);
    return res.data;
  },

  async getAuditLogs(params = {}) {
    const query = new URLSearchParams();
    query.set('page', String(params.page || 1));
    query.set('limit', String(params.limit || 20));
    if (params.action) query.set('action', params.action);
    if (params.admin) query.set('admin', params.admin);
    if (params.target) query.set('target', params.target);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    const res = await api.get(`/admin/audit-logs?${query.toString()}`);
    return res.data;
  },

  async getActivityOverview(params = {}) {
    const query = new URLSearchParams();
    if (params.range) query.set('range', params.range);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    const res = await api.get(`/admin/activity/overview?${query.toString()}`);
    return res.data;
  },

  async getActivityUsers(params = {}) {
    const query = new URLSearchParams();
    if (params.range) query.set('range', params.range);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.search) query.set('search', params.search);
    if (params.page) query.set('page', String(params.page));
    if (params.limit) query.set('limit', String(params.limit));
    const res = await api.get(`/admin/activity/users?${query.toString()}`);
    return res.data;
  },

  async getUserActivityDetail(userId) {
    const res = await api.get(`/admin/activity/users/${userId}`);
    return res.data;
  },

  async getSpamOverview() {
    const res = await api.get('/admin/spam/overview');
    return res.data;
  },

  async updateUserMessagingPermission(userId, payload) {
    const res = await api.patch(`/admin/users/${userId}/messaging-permission`, payload);
    return res.data;
  },

  async resetUserSpamViolations(userId, reason = '') {
    const res = await api.post(`/admin/users/${userId}/spam-reset`, { reason });
    return res.data;
  },

  async updateSpamSettings(settings) {
    const res = await api.patch('/admin/system/spam-settings', settings);
    return res.data;
  },
};
