import { verifyToken } from '../utils/token.js';
import { User } from '../models/User.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { isValidObjectId } from '../middleware/validate.js';

const ALLOWED_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '😡'];

/**
 * Quản lý trạng thái trực tuyến đa tab (multi-tab online tracking)
 * Map<userId, Set<socketId>>
 */
const onlineUsers = new Map();

/**
 * Phân tích cookie string thành object key-value
 */
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(';').map((c) => {
      const [k, ...v] = c.trim().split('=');
      return [k, decodeURIComponent(v.join('='))];
    })
  );
}

/**
 * Cấu hình Socket.IO Server và các sự kiện Real-time
 */
export function setupSocketIO(io) {
  // 1. Socket Authentication Middleware
  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie;
      const cookies = parseCookies(cookieHeader);
      let token = cookies.token;

      // Hỗ trợ auth token từ socket.handshake.auth hoặc Authorization header
      if (!token && socket.handshake.auth?.token) {
        token = socket.handshake.auth.token;
      } else if (!token && socket.handshake.headers.authorization?.startsWith('Bearer ')) {
        token = socket.handshake.headers.authorization.split(' ')[1];
      }

      if (!token) {
        return next(new Error('Authentication error: Không tìm thấy token xác thực'));
      }

      let decoded;
      try {
        decoded = verifyToken(token);
      } catch (err) {
        return next(new Error('Authentication error: Token không hợp lệ hoặc đã hết hạn'));
      }

      const user = await User.findById(decoded.id);
      if (!user) {
        return next(new Error('Authentication error: Người dùng không tồn tại'));
      }

      // Gắn user đã được xác thực an toàn vào socket instance
      socket.user = user;
      next();
    } catch (error) {
      next(new Error(`Authentication error: ${error.message}`));
    }
  });

  // 2. Socket Connection & Event Handlers
  io.on('connection', (socket) => {
    const userId = socket.user._id.toString();
    console.log(`[Socket.IO] User kết nối thành công: ${socket.user.username} (Socket: ${socket.id})`);

    // Tự động gia nhập room cá nhân theo userId để nhận thông báo riêng
    socket.join(`user:${userId}`);

    // --- Quản lý Online / Offline đa tab ---
    let userSockets = onlineUsers.get(userId);
    const isFirstSocket = !userSockets || userSockets.size === 0;

    if (!userSockets) {
      userSockets = new Set();
      onlineUsers.set(userId, userSockets);
    }
    userSockets.add(socket.id);

    // Nếu đây là socket đầu tiên của user (trước đó chưa mở tab nào) -> broadcast Online
    if (isFirstSocket) {
      io.emit('user:status', {
        userId,
        isOnline: true,
      });
    }

    // Gửi danh sách tất cả các user đang online cho socket mới kết nối
    socket.emit('users:online', Array.from(onlineUsers.keys()));

    // Gửi sự kiện chào mừng
    socket.emit('server:welcome', {
      message: 'Chào mừng bạn đến với ChatWeb Real-time Socket Server',
      userId: socket.user._id,
      socketId: socket.id,
      timestamp: new Date().toISOString(),
    });

    // -------------------------------------------------------------
    // EVENT: conversation:join
    // -------------------------------------------------------------
    socket.on('conversation:join', async (payload, callback) => {
      try {
        const conversationId = payload?.conversationId;

        if (!isValidObjectId(conversationId)) {
          const err = { success: false, error: 'conversationId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Kiểm tra quyền: Chỉ thành viên của conversation mới được join room
        const conversation = await Conversation.findOne({
          _id: conversationId,
          members: socket.user._id,
        });

        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền tham gia cuộc trò chuyện này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const roomName = `conversation:${conversationId}`;
        socket.join(roomName);

        if (typeof callback === 'function') {
          callback({ success: true, conversationId });
        }
      } catch (error) {
        console.error('[Socket conversation:join Error]', error);
        if (typeof callback === 'function') {
          callback({ success: false, error: error.message });
        }
      }
    });

    // -------------------------------------------------------------
    // EVENT: conversation:leave
    // -------------------------------------------------------------
    socket.on('conversation:leave', (payload, callback) => {
      try {
        const conversationId = payload?.conversationId;
        if (conversationId) {
          socket.leave(`conversation:${conversationId}`);
        }
        if (typeof callback === 'function') {
          callback({ success: true, conversationId });
        }
      } catch (error) {
        console.error('[Socket conversation:leave Error]', error);
        if (typeof callback === 'function') {
          callback({ success: false, error: error.message });
        }
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:send (Kèm Ack xác nhận sau khi lưu MongoDB)
    // -------------------------------------------------------------
    socket.on('message:send', async (payload, callback) => {
      try {
        const { conversationId, content, type = 'text', attachments = [], replyTo = null, clientTempId } = payload || {};

        if (!isValidObjectId(conversationId)) {
          const err = { success: false, error: 'conversationId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // 1. Kiểm tra quyền thành viên (authorization)
        const conversation = await Conversation.findOne({
          _id: conversationId,
          members: socket.user._id,
        });

        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền gửi tin nhắn vào cuộc trò chuyện này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // 2. Chống lưu trùng khi client retry bằng clientTempId (Idempotency)
        if (clientTempId && typeof clientTempId === 'string' && clientTempId.trim().length > 0) {
          const existingMessage = await Message.findOne({
            conversationId,
            senderId: socket.user._id,
            clientTempId: clientTempId.trim(),
          })
            .populate('senderId', 'username displayName avatarUrl')
            .populate({
              path: 'replyTo',
              select: 'content senderId type attachments createdAt deletedForEveryoneAt',
              populate: { path: 'senderId', select: 'username displayName avatarUrl' },
            })
            .populate('reactions.userId', 'username displayName avatarUrl');

          if (existingMessage) {
            if (typeof callback === 'function') {
              callback({ success: true, data: existingMessage, duplicate: true });
            }
            return;
          }
        }

        // 3. Validation dữ liệu tin nhắn
        if (type === 'text' && (!content || typeof content !== 'string' || content.trim().length === 0)) {
          const err = { success: false, error: 'Nội dung tin nhắn không được để trống' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if ((type === 'image' || type === 'file') && (!Array.isArray(attachments) || attachments.length === 0)) {
          const err = { success: false, error: 'Tin nhắn hình ảnh hoặc tệp cần ít nhất một đường dẫn tệp' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // 4. Kiểm tra ReplyTo (Nếu có)
        let validatedReplyTo = null;
        if (replyTo) {
          if (!isValidObjectId(replyTo)) {
            const err = { success: false, error: 'replyTo ID không hợp lệ' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          const originalMsg = await Message.findById(replyTo);
          if (!originalMsg) {
            const err = { success: false, error: 'Không tìm thấy tin nhắn được trả lời' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          if (originalMsg.conversationId.toString() !== conversationId.toString()) {
            const err = { success: false, error: 'Không thể trả lời tin nhắn của cuộc trò chuyện khác' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          if (originalMsg.deletedForEveryoneAt) {
            const err = { success: false, error: 'Không thể trả lời tin nhắn đã bị thu hồi' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          validatedReplyTo = originalMsg._id;
        }

        // 5. Lưu tin nhắn vào MongoDB (nguồn chân lý chính thức)
        const newMessage = await Message.create({
          conversationId,
          senderId: socket.user._id,
          content: content ? content.trim() : '',
          type,
          attachments,
          replyTo: validatedReplyTo,
          clientTempId: clientTempId ? clientTempId.trim() : null,
          readBy: [{ userId: socket.user._id, readAt: new Date() }],
        });

        // 6. Cập nhật lastMessageId & lastMessageAt của Conversation
        conversation.lastMessageId = newMessage._id;
        conversation.lastMessageAt = newMessage.createdAt;
        await conversation.save();

        // 7. Populate chi tiết để gửi về client
        const populatedMessage = await Message.findById(newMessage._id)
          .populate('senderId', 'username displayName avatarUrl')
          .populate({
            path: 'replyTo',
            select: 'content senderId type attachments createdAt deletedForEveryoneAt',
            populate: { path: 'senderId', select: 'username displayName avatarUrl' },
          })
          .populate('reactions.userId', 'username displayName avatarUrl');

        // 8. Phát sự kiện real-time message:new tới tất cả client trong room cuộc trò chuyện
        io.to(`conversation:${conversationId}`).emit('message:new', {
          conversationId,
          message: populatedMessage,
        });

        // 9. Cập nhật danh sách hội thoại cho tất cả thành viên
        for (const memberId of conversation.members) {
          io.to(`user:${memberId.toString()}`).emit('conversation:updated', {
            conversationId,
            lastMessageId: populatedMessage,
            lastMessageAt: populatedMessage.createdAt,
          });
        }

        // 10. Xác nhận kết quả gửi thành công cho client qua acknowledgement callback
        if (typeof callback === 'function') {
          callback({ success: true, data: populatedMessage });
        }
      } catch (error) {
        console.error('[Socket message:send Error]', error);
        const err = { success: false, error: error.message || 'Lỗi gửi tin nhắn' };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:reaction (Thả/Đổi/Hủy cảm xúc thời gian thực)
    // -------------------------------------------------------------
    socket.on('message:reaction', async (payload, callback) => {
      try {
        const { messageId, emoji } = payload || {};

        if (!isValidObjectId(messageId)) {
          const err = { success: false, error: 'messageId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Kiểm tra quyền thành viên
        const conversation = await Conversation.findOne({
          _id: message.conversationId,
          members: socket.user._id,
        });
        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền tương tác với tin nhắn này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if (message.deletedForEveryoneAt) {
          const err = { success: false, error: 'Không thể thả cảm xúc vào tin nhắn đã thu hồi' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Xóa reaction cũ của người dùng này nếu có (Atomic Pull)
        await Message.updateOne(
          { _id: messageId },
          { $pull: { reactions: { userId: socket.user._id } } }
        );

        // Nếu có emoji hợp lệ thì thêm reaction mới (Atomic Push)
        if (emoji && typeof emoji === 'string' && ALLOWED_REACTIONS.includes(emoji.trim())) {
          await Message.updateOne(
            { _id: messageId },
            { $push: { reactions: { userId: socket.user._id, emoji: emoji.trim(), createdAt: new Date() } } }
          );
        }

        const updated = await Message.findById(messageId)
          .populate('reactions.userId', 'username displayName avatarUrl');

        // Phát sự kiện đồng bộ cho toàn bộ phòng
        io.to(`conversation:${message.conversationId}`).emit('message:reaction', {
          conversationId: message.conversationId,
          messageId,
          reactions: updated.reactions,
        });

        if (typeof callback === 'function') {
          callback({ success: true, reactions: updated.reactions });
        }
      } catch (error) {
        console.error('[Socket message:reaction Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:edit
    // -------------------------------------------------------------
    socket.on('message:edit', async (payload, callback) => {
      try {
        const { messageId, content } = payload || {};

        if (!isValidObjectId(messageId) || !content || typeof content !== 'string' || content.trim().length === 0) {
          const err = { success: false, error: 'Thông tin chỉnh sửa tin nhắn không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Chỉ chính chủ người gửi mới được sửa tin nhắn
        if (message.senderId.toString() !== socket.user._id.toString()) {
          const err = { success: false, error: 'Bạn chỉ có quyền sửa tin nhắn của chính mình' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if (message.deletedForEveryoneAt) {
          const err = { success: false, error: 'Không thể chỉnh sửa tin nhắn đã bị thu hồi' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        message.content = content.trim();
        message.editedAt = new Date();
        await message.save();

        const populatedMessage = await Message.findById(message._id)
          .populate('senderId', 'username displayName avatarUrl')
          .populate({
            path: 'replyTo',
            select: 'content senderId type attachments createdAt deletedForEveryoneAt',
            populate: { path: 'senderId', select: 'username displayName avatarUrl' },
          })
          .populate('reactions.userId', 'username displayName avatarUrl');

        // Phát sự kiện message:updated tới room cuộc trò chuyện
        io.to(`conversation:${message.conversationId}`).emit('message:updated', {
          conversationId: message.conversationId,
          message: populatedMessage,
        });

        if (typeof callback === 'function') {
          callback({ success: true, data: populatedMessage });
        }
      } catch (error) {
        console.error('[Socket message:edit Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:recall & message:delete (Thu hồi cho mọi người)
    // -------------------------------------------------------------
    const handleRecall = async (payload, callback) => {
      try {
        const { messageId } = payload || {};

        if (!isValidObjectId(messageId)) {
          const err = { success: false, error: 'messageId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Chỉ chính chủ người gửi mới được thu hồi tin nhắn
        if (message.senderId.toString() !== socket.user._id.toString()) {
          const err = { success: false, error: 'Bạn chỉ có quyền thu hồi tin nhắn của chính mình' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if (message.deletedForEveryoneAt) {
          const err = { success: false, error: 'Tin nhắn này đã được thu hồi trước đó' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        message.deletedForEveryoneAt = new Date();
        message.content = 'Tin nhắn đã được thu hồi';
        message.attachments = [];
        await message.save();

        // Phát sự kiện message:recalled và message:deleted tới room cuộc trò chuyện
        io.to(`conversation:${message.conversationId}`).emit('message:recalled', {
          conversationId: message.conversationId,
          messageId: message._id,
          deletedForEveryoneAt: message.deletedForEveryoneAt,
        });
        io.to(`conversation:${message.conversationId}`).emit('message:deleted', {
          conversationId: message.conversationId,
          messageId: message._id,
          deletedForEveryoneAt: message.deletedForEveryoneAt,
        });

        if (typeof callback === 'function') {
          callback({ success: true, messageId: message._id });
        }
      } catch (error) {
        console.error('[Socket message:recall Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    };

    socket.on('message:recall', handleRecall);
    socket.on('message:delete', handleRecall);

    // -------------------------------------------------------------
    // EVENT: message:delete-me (Xóa tin nhắn chỉ ở phía tôi)
    // -------------------------------------------------------------
    socket.on('message:delete-me', async (payload, callback) => {
      try {
        const { messageId } = payload || {};

        if (!isValidObjectId(messageId)) {
          const err = { success: false, error: 'messageId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Kiểm tra quyền thành viên
        const conversation = await Conversation.findOne({
          _id: message.conversationId,
          members: socket.user._id,
        });
        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền thực hiện thao tác này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        await Message.updateOne(
          { _id: messageId },
          { $addToSet: { deletedForUsers: socket.user._id } }
        );

        // Phát tới riêng các tab của người dùng này
        io.to(`user:${socket.user._id}`).emit('message:deleted-for-me', {
          conversationId: message.conversationId,
          messageId,
        });

        if (typeof callback === 'function') {
          callback({ success: true, messageId });
        }
      } catch (error) {
        console.error('[Socket message:delete-me Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:read (Đánh dấu đã xem tin nhắn)
    // -------------------------------------------------------------
    socket.on('message:read', async (payload, callback) => {
      try {
        const conversationId = payload?.conversationId;
        if (!isValidObjectId(conversationId)) return;

        const conversation = await Conversation.findOne({
          _id: conversationId,
          members: socket.user._id,
        });
        if (!conversation) return;

        const now = new Date();
        await Message.updateMany(
          {
            conversationId,
            'readBy.userId': { $ne: socket.user._id },
            deletedForEveryoneAt: null,
          },
          {
            $addToSet: {
              readBy: {
                userId: socket.user._id,
                readAt: now,
              },
            },
          }
        );

        // Phát tới tất cả client trong cuộc trò chuyện (bao gồm người gửi) để cập nhật trạng thái "Đã xem"
        io.to(`conversation:${conversationId}`).emit('message:read', {
          conversationId,
          userId: socket.user._id,
          readAt: now,
        });

        if (typeof callback === 'function') {
          callback({ success: true, conversationId });
        }
      } catch (error) {
        console.error('[Socket message:read Error]', error);
      }
    });

    // -------------------------------------------------------------
    // EVENT: typing:start & typing:stop
    // -------------------------------------------------------------
    socket.on('typing:start', async (payload) => {
      try {
        const conversationId = payload?.conversationId;
        if (!isValidObjectId(conversationId)) return;

        socket.to(`conversation:${conversationId}`).emit('typing:update', {
          conversationId,
          userId: socket.user._id,
          displayName: socket.user.displayName,
          username: socket.user.username,
          isTyping: true,
        });
      } catch (error) {
        console.error('[Socket typing:start Error]', error);
      }
    });

    socket.on('typing:stop', async (payload) => {
      try {
        const conversationId = payload?.conversationId;
        if (!isValidObjectId(conversationId)) return;

        socket.to(`conversation:${conversationId}`).emit('typing:update', {
          conversationId,
          userId: socket.user._id,
          displayName: socket.user.displayName,
          username: socket.user.username,
          isTyping: false,
        });
      } catch (error) {
        console.error('[Socket typing:stop Error]', error);
      }
    });

    // -------------------------------------------------------------
    // EVENT: disconnect
    // -------------------------------------------------------------
    socket.on('disconnect', async (reason) => {
      console.log(`[Socket.IO] Client ngắt kết nối: ${socket.user.username} (${reason})`);

      const userSet = onlineUsers.get(userId);
      if (userSet) {
        userSet.delete(socket.id);
        // Chỉ khi TẤT CẢ các tab của user đã đóng thì mới đánh dấu Offline và cập nhật lastSeen
        if (userSet.size === 0) {
          onlineUsers.delete(userId);
          const now = new Date();

          try {
            await User.findByIdAndUpdate(userId, { lastSeen: now });
          } catch (dbErr) {
            console.error('[Socket disconnect DB Error]', dbErr.message);
          }

          io.emit('user:status', {
            userId,
            isOnline: false,
            lastSeen: now,
          });
        }
      }
    });
  });
}
