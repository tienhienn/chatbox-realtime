import api from './api';

export const friendService = {
  // Lấy danh sách bạn bè chính thức
  async getFriends() {
    const res = await api.get('/friends');
    return res.data;
  },

  // Lấy danh sách lời mời kết bạn nhận được
  async getIncomingRequests() {
    const res = await api.get('/friends/requests/incoming');
    return res.data;
  },

  // Lấy danh sách lời mời kết bạn đã gửi đi
  async getOutgoingRequests() {
    const res = await api.get('/friends/requests/outgoing');
    return res.data;
  },

  // Lấy trạng thái bạn bè với 1 người dùng
  async getFriendshipStatus(targetUserId) {
    const res = await api.get(`/friends/status/${targetUserId}`);
    return res.data;
  },

  // Gửi lời mời kết bạn
  async sendFriendRequest(targetUserId) {
    const res = await api.post(`/friends/request/${targetUserId}`);
    return res.data;
  },

  // Chấp nhận lời mời kết bạn
  async acceptFriendRequest(targetUserId) {
    const res = await api.post(`/friends/request/${targetUserId}/accept`);
    return res.data;
  },

  // Từ chối lời mời kết bạn
  async rejectFriendRequest(targetUserId) {
    const res = await api.post(`/friends/request/${targetUserId}/reject`);
    return res.data;
  },

  // Hủy lời mời kết bạn đã gửi
  async cancelFriendRequest(targetUserId) {
    const res = await api.post(`/friends/request/${targetUserId}/cancel`);
    return res.data;
  },

  // Hủy kết bạn (Xóa bạn bè)
  async removeFriend(targetUserId) {
    const res = await api.delete(`/friends/${targetUserId}`);
    return res.data;
  },
};

