import { Message } from '../models/Message.js';
import { Conversation } from '../models/Conversation.js';
import { isValidObjectId } from '../middleware/validate.js';

export const getMessages = async (req, res, next) => {
  try {
    const { id: conversationId } = req.params;
    let { limit = 30, cursor, direction = 'before' } = req.query;

    if (!isValidObjectId(conversationId)) {
      return res.status(400).json({
        success: false,
        message: 'Conversation ID không hợp lệ.',
      });
    }

    // 1. Kiểm tra quyền truy cập của người dùng đối với cuộc trò chuyện
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc trò chuyện.',
      });
    }

    const isMember = conversation.members.some((m) => m.toString() === req.user._id.toString());
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền xem tin nhắn trong cuộc trò chuyện này.',
      });
    }

    // 2. Xử lý Cursor Pagination
    limit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);

    const query = { conversationId };

    if (cursor) {
      const cursorDate = new Date(cursor);
      if (!isNaN(cursorDate.getTime())) {
        query.createdAt = direction === 'after' ? { $gt: cursorDate } : { $lt: cursorDate };
      }
    }

    // Lấy thêm 1 phần tử (limit + 1) để xác định hasMore
    const rawMessages = await Message.find(query)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .populate('senderId', 'username displayName avatarUrl')
      .populate({
        path: 'replyTo',
        select: 'content senderId type createdAt deletedForEveryoneAt',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    const hasMore = rawMessages.length > limit;
    const messages = hasMore ? rawMessages.slice(0, limit) : rawMessages;

    // Sắp xếp lại theo thứ tự thời gian tăng dần để frontend hiển thị từ cũ đến mới
    const sortedMessages = [...messages].reverse();

    const nextCursor = hasMore && messages.length > 0 ? messages[messages.length - 1].createdAt.toISOString() : null;

    res.status(200).json({
      success: true,
      count: messages.length,
      hasMore,
      nextCursor,
      messages: sortedMessages,
    });
  } catch (error) {
    next(error);
  }
};

export const createMessage = async (req, res, next) => {
  try {
    const { id: conversationId } = req.params;
    const { content, type = 'text', attachments = [], replyTo = null, clientTempId } = req.body;

    if (!isValidObjectId(conversationId)) {
      return res.status(400).json({
        success: false,
        message: 'Conversation ID không hợp lệ.',
      });
    }

    // 1. Kiểm tra thành viên cuộc trò chuyện
    const conversation = await Conversation.findById(conversationId);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc trò chuyện.',
      });
    }

    const isMember = conversation.members.some((m) => m.toString() === req.user._id.toString());
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền gửi tin nhắn vào cuộc trò chuyện này.',
      });
    }

    // 2. Cơ chế chống lưu trùng khi client retry (Idempotency check qua clientTempId)
    if (clientTempId && typeof clientTempId === 'string' && clientTempId.trim().length > 0) {
      const existingMessage = await Message.findOne({
        conversationId,
        senderId: req.user._id,
        clientTempId: clientTempId.trim(),
      })
        .populate('senderId', 'username displayName avatarUrl')
        .populate('replyTo');

      if (existingMessage) {
        return res.status(200).json({
          success: true,
          message: 'Tin nhắn đã tồn tại (idempotent response)',
          data: existingMessage,
        });
      }
    }

    // 3. Validation dữ liệu tin nhắn
    if (type === 'text' && (!content || typeof content !== 'string' || content.trim().length === 0)) {
      return res.status(400).json({
        success: false,
        message: 'Nội dung tin nhắn văn bản không được để trống.',
      });
    }

    if ((type === 'image' || type === 'file') && (!Array.isArray(attachments) || attachments.length === 0)) {
      return res.status(400).json({
        success: false,
        message: 'Tin nhắn loại hình ảnh hoặc tệp cần ít nhất một đường dẫn tệp đính kèm.',
      });
    }

    if (replyTo && !isValidObjectId(replyTo)) {
      return res.status(400).json({
        success: false,
        message: 'replyTo ID không hợp lệ.',
      });
    }

    // 4. Lưu tin nhắn vào MongoDB
    let newMessage = await Message.create({
      conversationId,
      senderId: req.user._id,
      content: content ? content.trim() : '',
      type,
      attachments,
      replyTo: replyTo || null,
      clientTempId: clientTempId ? clientTempId.trim() : null,
      readBy: [{ userId: req.user._id, readAt: new Date() }],
    });

    // 5. Cập nhật lastMessageId & lastMessageAt của Conversation
    conversation.lastMessageId = newMessage._id;
    conversation.lastMessageAt = newMessage.createdAt;
    await conversation.save();

    newMessage = await Message.findById(newMessage._id)
      .populate('senderId', 'username displayName avatarUrl')
      .populate({
        path: 'replyTo',
        select: 'content senderId type createdAt deletedForEveryoneAt',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    // Phát sự kiện Socket.IO nếu có instance io
    const io = req.app?.get('io');
    if (io) {
      io.to(`conversation:${conversationId}`).emit('message:new', {
        conversationId,
        message: newMessage,
      });
      for (const memberId of conversation.members) {
        io.to(`user:${memberId.toString()}`).emit('conversation:updated', {
          conversationId,
          lastMessageId: newMessage,
          lastMessageAt: newMessage.createdAt,
        });
      }
    }

    res.status(201).json({
      success: true,
      message: 'Gửi tin nhắn thành công',
      data: newMessage,
    });
  } catch (error) {
    next(error);
  }
};

export const editMessage = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { content } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Message ID không hợp lệ.',
      });
    }

    if (!content || typeof content !== 'string' || content.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Nội dung chỉnh sửa không được để trống.',
      });
    }

    const message = await Message.findById(id);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy tin nhắn.',
      });
    }

    // Chỉ người gửi mới được sửa tin nhắn
    if (message.senderId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền chỉnh sửa tin nhắn của chính mình.',
      });
    }

    if (message.deletedForEveryoneAt) {
      return res.status(400).json({
        success: false,
        message: 'Không thể chỉnh sửa tin nhắn đã bị xóa.',
      });
    }

    message.content = content.trim();
    message.editedAt = new Date();
    await message.save();

    const updated = await Message.findById(id).populate('senderId', 'username displayName avatarUrl');

    const io = req.app?.get('io');
    if (io) {
      io.to(`conversation:${message.conversationId}`).emit('message:updated', {
        conversationId: message.conversationId,
        message: updated,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Chỉnh sửa tin nhắn thành công',
      data: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const deleteMessage = async (req, res, next) => {
  try {
    const { id } = req.params;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Message ID không hợp lệ.',
      });
    }

    const message = await Message.findById(id);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy tin nhắn.',
      });
    }

    // Chỉ người gửi mới được thu hồi tin nhắn
    if (message.senderId.toString() !== req.user._id.toString()) {
      return res.status(403).json({
        success: false,
        message: 'Bạn chỉ có quyền thu hồi tin nhắn của chính mình.',
      });
    }

    // Soft delete: Đánh dấu thời điểm xóa cho mọi người
    message.deletedForEveryoneAt = new Date();
    message.content = 'Tin nhắn này đã bị xóa';
    message.attachments = [];
    await message.save();

    const io = req.app?.get('io');
    if (io) {
      io.to(`conversation:${message.conversationId}`).emit('message:deleted', {
        conversationId: message.conversationId,
        messageId: message._id,
        deletedForEveryoneAt: message.deletedForEveryoneAt,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã thu hồi tin nhắn thành công',
      data: message,
    });
  } catch (error) {
    next(error);
  }
};

