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

  async createPrivateConversation(recipientId) {
    const res = await api.post('/conversations/private', { recipientId });
    return res.data;
  },

  async createGroupConversation(name, memberIds, avatarUrl) {
    const res = await api.post('/conversations/group', { name, memberIds, avatarUrl });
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

  // Upload hình ảnh (Multipart form-data) hỗ trợ theo dõi tiến trình tải lên
  async uploadImage(file, onProgress) {
    const formData = new FormData();
    formData.append('image', file);
    const res = await api.post('/upload/image', formData, {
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
};
