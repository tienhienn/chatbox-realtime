import api from './api';

export const chatService = {
  // Conversations
  async getConversations() {
    const res = await api.get('/conversations');
    return res.data;
  },

  async getConversationById(id) {
    const res = await api.get(`/conversations/${id}`);
    return res.data;
  },

  // Tin nhắn chờ (Message Requests)
  async getMessageRequests() {
    const res = await api.get('/conversations/requests');
    return res.data;
  },

  async acceptMessageRequest(id) {
    const res = await api.post(`/conversations/${id}/accept-request`);
    return res.data;
  },

  async rejectMessageRequest(id) {
    const res = await api.post(`/conversations/${id}/reject-request`);
    return res.data;
  },

  async createPrivateConversation(recipientId) {
    const res = await api.post('/conversations/private', { recipientId });
    return res.data;
  },

  async createGroupConversation(name, memberIds, avatarUrl, clientRequestId) {
    const res = await api.post('/conversations/group', {
      name,
      memberIds,
      avatarUrl,
      clientRequestId,
    });
    return res.data;
  },

  async updateConversation(id, data) {
    const res = await api.patch(`/conversations/${id}`, data);
    return res.data;
  },

  async addMembers(id, memberIds) {
    const res = await api.post(`/conversations/${id}/members`, { memberIds });
    return res.data;
  },

  async removeMember(id, userId) {
    const res = await api.delete(`/conversations/${id}/members/${userId}`);
    return res.data;
  },

  async markAsRead(id) {
    const res = await api.post(`/conversations/${id}/read`);
    return res.data;
  },

  // Bật / Tắt thông báo cho cuộc trò chuyện
  async setConversationMute(id, muted) {
    if (muted) {
      const res = await api.post(`/conversations/${id}/mute`, { muted: true });
      return res.data;
    } else {
      const res = await api.delete(`/conversations/${id}/mute`);
      return res.data;
    }
  },

  // Lấy danh sách phương tiện (image) hoặc tệp đính kèm (file) đã chia sẻ trong cuộc trò chuyện
  async getConversationAttachments(id, type = 'image', page = 1, limit = 12) {
    const params = new URLSearchParams({ type, page, limit });
    const res = await api.get(`/conversations/${id}/attachments?${params.toString()}`);
    return res.data;
  },

  // Upload hình ảnh (Multipart form-data) hỗ trợ theo dõi tiến trình tải lên
  async uploadImage(file, onProgress, type = 'attachment') {
    const formData = new FormData();
    formData.append('image', file);
    const query =
      type === 'avatar' || type === 'wallpaper' ? `?type=${encodeURIComponent(type)}` : '';
    const res = await api.post(`/upload/image${query}`, formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
    });
    return res.data;
  },

  // Upload tệp tài liệu (Multipart form-data) hỗ trợ theo dõi tiến trình tải lên
  async uploadFile(file, onProgress) {
    const formData = new FormData();
    formData.append('file', file);
    const res = await api.post('/upload/file', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
    });
    return res.data;
  },

  // Upload tin nhắn thoại (Voice Messages)
  async uploadAudio(file, onProgress) {
    const formData = new FormData();
    formData.append('audio', file);
    const res = await api.post('/upload/audio', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      onUploadProgress: (progressEvent) => {
        if (onProgress && progressEvent.total) {
          const percent = Math.round((progressEvent.loaded * 100) / progressEvent.total);
          onProgress(percent);
        }
      },
    });
    return res.data;
  },

  // Messages
  async getMessages(conversationId, params = {}) {
    const searchParams = new URLSearchParams();
    if (params.limit) searchParams.append('limit', params.limit);
    if (params.cursor) searchParams.append('cursor', params.cursor);
    if (params.direction) searchParams.append('direction', params.direction);

    const queryString = searchParams.toString() ? `?${searchParams.toString()}` : '';
    const res = await api.get(`/conversations/${conversationId}/messages${queryString}`);
    return res.data;
  },

  async sendMessage(conversationId, data) {
    const res = await api.post(`/conversations/${conversationId}/messages`, data);
    return res.data;
  },

  async editMessage(messageId, content) {
    const res = await api.patch(`/messages/${messageId}`, { content });
    return res.data;
  },

  // Thu hồi tin nhắn đối với mọi người (Recall for everyone)
  async recallMessage(messageId) {
    const res = await api.post(`/messages/${messageId}/recall`);
    return res.data;
  },

  async deleteMessage(messageId) {
    const res = await api.delete(`/messages/${messageId}`);
    return res.data;
  },

  // Xóa tin nhắn chỉ ở phía tôi (Delete for me)
  async deleteMessageForMe(messageId) {
    const res = await api.delete(`/messages/${messageId}/me`);
    return res.data;
  },

  // Bày tỏ cảm xúc (Reactions)
  async getMessageReactions(messageId) {
    const res = await api.get(`/messages/${messageId}/reactions`);
    return res.data;
  },

  async getGroupInvitations() {
    const res = await api.get('/conversations/group-invitations');
    return res.data;
  },

  async acceptGroupInvitation(invitationId) {
    const res = await api.post(`/conversations/group-invitations/${invitationId}/accept`);
    return res.data;
  },

  async rejectGroupInvitation(invitationId) {
    const res = await api.post(`/conversations/group-invitations/${invitationId}/reject`);
    return res.data;
  },

  async cancelGroupInvitation(invitationId) {
    const res = await api.post(`/conversations/group-invitations/${invitationId}/cancel`);
    return res.data;
  },

  async createOrGetGroupInviteLink(conversationId, regenerate = false) {
    const res = await api.post(`/conversations/${conversationId}/invite-link`, { regenerate });
    return res.data;
  },

  async revokeGroupInviteLink(conversationId) {
    const res = await api.delete(`/conversations/${conversationId}/invite-link`);
    return res.data;
  },

  async getGroupInvitePreview(code) {
    const res = await api.get(`/conversations/invite/${encodeURIComponent(code)}`);
    return res.data;
  },

  async joinGroupByInviteCode(code) {
    const res = await api.post(`/conversations/invite/${encodeURIComponent(code)}/join`);
    return res.data;
  },

  async addOrUpdateReaction(messageId, emoji) {
    const res = await api.post(`/messages/${messageId}/reactions`, { emoji });
    return res.data;
  },

  async removeReaction(messageId) {
    const res = await api.delete(`/messages/${messageId}/reactions`);
    return res.data;
  },

  // Tìm kiếm tin nhắn trong cuộc trò chuyện (Message Search)
  async searchMessages(conversationId, query, page = 1, limit = 20) {
    const params = new URLSearchParams({ q: query, page, limit });
    const res = await api.get(`/conversations/${conversationId}/messages/search?${params.toString()}`);
    return res.data;
  },

  // Xóa cuộc trò chuyện khỏi danh sách của riêng tôi (Delete for me)
  async deleteConversationForMe(conversationId) {
    const res = await api.delete(`/conversations/${conversationId}/for-me`);
    return res.data;
  },

  // Lấy cấu hình STUN/TURN servers cho WebRTC từ Backend
  async getIceServers() {
    const res = await api.get('/webrtc/ice-servers');
    return res.data;
  },
};
