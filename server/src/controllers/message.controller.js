import { Message, normalizeAttachments } from '../models/Message.js';
import { Conversation } from '../models/Conversation.js';
import { areFriends } from '../models/Friendship.js';
import { isValidObjectId } from '../middleware/validate.js';
import { checkBlockBetweenUsers } from './user.controller.js';
import { checkAndRecordMessageSend } from '../services/antiSpam.service.js';

const ALLOWED_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '😡'];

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

    // 2. Xử lý Cursor Pagination & Lọc tin nhắn đã xóa ở phía cá nhân (Delete for me)
    limit = Math.min(Math.max(parseInt(limit, 10) || 30, 1), 100);

    const query = {
      conversationId,
      deletedForUsers: { $ne: req.user._id },
    };

    // Kiểm tra nếu người dùng từng xóa cuộc trò chuyện này ở phía cá nhân
    const userCleared = (conversation.clearedBy || []).find(
      (c) => c.userId?.toString() === req.user._id.toString()
    );
    if (userCleared?.clearedAt) {
      query.createdAt = { $gt: userCleared.clearedAt };
    }

    if (cursor) {
      const cursorDate = new Date(cursor);
      if (!isNaN(cursorDate.getTime())) {
        if (direction === 'after') {
          query.createdAt = { ...(query.createdAt || {}), $gt: cursorDate };
        } else {
          query.createdAt = { ...(query.createdAt || {}), $lt: cursorDate };
        }
      }
    }

    // Lấy thêm 1 phần tử (limit + 1) để xác định hasMore
    const rawMessages = await Message.find(query)
      .sort({ createdAt: -1 })
      .limit(limit + 1)
      .populate('senderId', 'username displayName avatarUrl')
      .populate('callInfo.callerId', 'username displayName avatarUrl')
      .populate('callInfo.receiverId', 'username displayName avatarUrl')
      .populate({
        path: 'replyTo',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      })
      .populate('reactions.userId', 'username displayName avatarUrl');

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
    // Ưu tiên kiểm tra trước để trả về tin nhắn đã gửi thành công nếu client gửi lại (retry)
    if (clientTempId && typeof clientTempId === 'string' && clientTempId.trim().length > 0) {
      const existingMessage = await Message.findOne({
        conversationId,
        senderId: req.user._id,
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
        return res.status(200).json({
          success: true,
          message: 'Tin nhắn đã tồn tại (idempotent response)',
          data: existingMessage,
        });
      }
    }

    // 3. Kiểm tra trạng thái chặn (Blocking) & Phân quyền liên lạc đối với cuộc trò chuyện 1-1
    if (conversation.type === 'private') {
      const otherMemberId = conversation.members.find(
        (m) => m.toString() !== req.user._id.toString()
      );
      if (otherMemberId) {
        const blockStatus = await checkBlockBetweenUsers(req.user._id, otherMemberId);
        if (blockStatus.isBlockedByA) {
          return res.status(403).json({
            success: false,
            code: 'BLOCKED_BY_ME',
            message: 'Bạn đã chặn người dùng này. Hãy bỏ chặn để tiếp tục nhắn tin.',
          });
        }
        if (blockStatus.isBlockedByB) {
          return res.status(403).json({
            success: false,
            code: 'BLOCKED_BY_OTHER',
            message: 'Bạn không thể gửi tin nhắn cho người dùng này do cài đặt chặn.',
          });
        }

        // 1.2 Phân quyền liên lạc: Bạn bè hoặc Yêu cầu tin nhắn (Message Request)
        const isFriend = await areFriends(req.user._id, otherMemberId);
        const reqStatus = conversation.messageRequest?.status || 'none';
        const isLegacyAccepted = reqStatus === 'none' && Boolean(conversation.lastMessageId);

        if (isFriend || reqStatus === 'accepted' || isLegacyAccepted) {
          if (reqStatus === 'none') {
            conversation.messageRequest = {
              status: 'accepted',
              acceptedAt: new Date(),
            };
            await conversation.save();
          }
        } else if (reqStatus === 'rejected') {
          return res.status(403).json({
            success: false,
            code: 'MESSAGE_REQUEST_REJECTED',
            message: 'Yêu cầu tin nhắn đã bị từ chối.',
          });
        } else if (reqStatus === 'pending') {
          const isRequester =
            conversation.messageRequest.requesterId?.toString() === req.user._id.toString();
          if (isRequester) {
            // Chống spam: người gửi chỉ được gửi 1 tin nhắn ban đầu trong lúc chờ duyệt
            const msgCount = await Message.countDocuments({
              conversationId,
              senderId: req.user._id,
              deletedForEveryoneAt: null,
            });
            if (msgCount >= 1) {
              return res.status(403).json({
                success: false,
                code: 'MESSAGE_REQUEST_PENDING',
                message: 'Tin nhắn đang chờ đối phương chấp nhận. Bạn không thể gửi thêm tin nhắn trước khi được duyệt.',
              });
            }
          } else {
            // Người nhận gửi tin nhắn -> tự động chấp nhận yêu cầu tin nhắn!
            conversation.messageRequest.status = 'accepted';
            conversation.messageRequest.acceptedAt = new Date();
            await conversation.save();
          }
        } else {
          // reqStatus === 'none' và chưa từng nhắn tin -> Khởi tạo Message Request!
          conversation.messageRequest = {
            status: 'pending',
            requesterId: req.user._id,
            recipientId: otherMemberId,
            createdAt: new Date(),
          };
          await conversation.save();

          const io = req.app?.get('io');
          if (io) {
            io.to(`user:${otherMemberId.toString()}`).emit('message:request-received', {
              conversationId,
              requesterId: req.user._id,
            });
          }
        }
      }
    }

    // 4. Validation dữ liệu tin nhắn
    if (type === 'text' && (!content || typeof content !== 'string' || content.trim().length === 0)) {
      return res.status(400).json({
        success: false,
        message: 'Nội dung tin nhắn văn bản không được để trống.',
      });
    }

    if (
      (type === 'image' || type === 'file' || type === 'audio') &&
      (!Array.isArray(attachments) || attachments.length === 0)
    ) {
      return res.status(400).json({
        success: false,
        message: 'Tin nhắn loại hình ảnh, tệp hoặc thoại cần ít nhất một tệp đính kèm.',
      });
    }

    // Kiểm tra chống spam tin nhắn nguyên tử theo userId
    const spamCheck = await checkAndRecordMessageSend({
      userId: req.user._id,
      conversationId,
      content,
      type,
      attachments,
      clientTempId,
      io: req.app?.get('io') || null,
    });
    if (!spamCheck.allowed) {
      return res.status(spamCheck.statusCode || 429).json({
        success: false,
        code: spamCheck.code,
        message: spamCheck.message,
        retryAfterSeconds: spamCheck.retryAfterSeconds ?? null,
      });
    }

    // 4. Kiểm tra tin nhắn được trả lời (Reply To Validation)
    if (replyTo) {
      if (!isValidObjectId(replyTo)) {
        return res.status(400).json({
          success: false,
          message: 'replyTo ID không hợp lệ.',
        });
      }

      const originalMessage = await Message.findById(replyTo);
      if (!originalMessage) {
        return res.status(404).json({
          success: false,
          message: 'Tin nhắn được trả lời không tồn tại.',
        });
      }

      if (originalMessage.conversationId.toString() !== conversationId.toString()) {
        return res.status(400).json({
          success: false,
          message: 'Không thể trả lời tin nhắn của một cuộc trò chuyện khác.',
        });
      }

      if (originalMessage.deletedForEveryoneAt) {
        return res.status(400).json({
          success: false,
          message: 'Không thể trả lời tin nhắn đã bị thu hồi.',
        });
      }
    }

    // 5. Lưu tin nhắn vào MongoDB
    let newMessage = await Message.create({
      conversationId,
      senderId: req.user._id,
      content: content ? content.trim() : '',
      type,
      attachments: normalizeAttachments(attachments),
      replyTo: replyTo || null,
      clientTempId: clientTempId ? clientTempId.trim() : null,
      readBy: [{ userId: req.user._id, readAt: new Date() }],
    });

    // 6. Cập nhật lastMessageId & lastMessageAt của Conversation
    conversation.lastMessageId = newMessage._id;
    conversation.lastMessageAt = newMessage.createdAt;
    await conversation.save();

    newMessage = await Message.findById(newMessage._id)
      .populate('senderId', 'username displayName avatarUrl')
      .populate({
        path: 'replyTo',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      })
      .populate('reactions.userId', 'username displayName avatarUrl');

    // Phát sự kiện Socket.IO nếu có instance io
    const io = req.app?.get('io');
    if (io) {
      // Dùng chained .to() để tự động khử trùng lặp: gửi tới room cuộc trò chuyện VÀ tới từng user socket room của thành viên
      let messageEmitter = io.to(`conversation:${conversationId}`);
      for (const memberId of conversation.members) {
        messageEmitter = messageEmitter.to(`user:${memberId.toString()}`);
      }
      messageEmitter.emit('message:new', {
        conversationId,
        message: newMessage,
      });

      for (const memberId of conversation.members) {
        io.to(`user:${memberId.toString()}`).emit('conversation:updated', {
          conversationId,
          lastMessageId: newMessage,
          lastMessageAt: newMessage.createdAt,
          senderId: req.user._id,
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
        message: 'Không thể chỉnh sửa tin nhắn đã bị thu hồi.',
      });
    }

    message.content = content.trim();
    message.editedAt = new Date();
    await message.save();

    const updated = await Message.findById(id)
      .populate('senderId', 'username displayName avatarUrl')
      .populate({
        path: 'replyTo',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt',
        populate: { path: 'senderId', select: 'username displayName avatarUrl' },
      })
      .populate('reactions.userId', 'username displayName avatarUrl');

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

/**
 * Thu hồi tin nhắn đối với mọi người (Recall for everyone)
 * Chỉ người gửi mới được phép thu hồi.
 */
export const recallMessage = async (req, res, next) => {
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

    if (message.deletedForEveryoneAt) {
      return res.status(400).json({
        success: false,
        message: 'Tin nhắn này đã được thu hồi trước đó.',
      });
    }

    // Soft delete: Đánh dấu thời điểm xóa cho mọi người
    message.deletedForEveryoneAt = new Date();
    message.content = 'Tin nhắn đã được thu hồi';
    if (message.attachments && message.attachments.length > 0) {
      message.recalledAttachments = message.attachments.map((a) => (a.toObject ? a.toObject() : a));
    }
    message.attachments = [];
    message.markModified('recalledAttachments');
    message.markModified('attachments');
    await message.save();

    const populated = await Message.findById(id)
      .populate('senderId', 'username displayName avatarUrl')
      .populate('reactions.userId', 'username displayName avatarUrl');

    const io = req.app?.get('io');
    if (io) {
      io.to(`conversation:${message.conversationId}`).emit('message:recalled', {
        conversationId: message.conversationId,
        messageId: message._id,
        deletedForEveryoneAt: message.deletedForEveryoneAt,
      });
      // Backward compatibility event
      io.to(`conversation:${message.conversationId}`).emit('message:deleted', {
        conversationId: message.conversationId,
        messageId: message._id,
        deletedForEveryoneAt: message.deletedForEveryoneAt,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã thu hồi tin nhắn cho mọi người thành công',
      data: populated,
    });
  } catch (error) {
    next(error);
  }
};

// Alias deleteMessage cho tương thích ngược
export const deleteMessage = recallMessage;

/**
 * Xóa tin nhắn chỉ ở phía tôi (Delete for me)
 * Bất kỳ thành viên nào trong cuộc trò chuyện đều có thể ẩn tin nhắn phía họ.
 */
export const deleteMessageForMe = async (req, res, next) => {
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

    // Kiểm tra quyền: Phải là thành viên của cuộc trò chuyện
    const conversation = await Conversation.findById(message.conversationId);
    if (!conversation || !conversation.members.some((m) => m.toString() === req.user._id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền thực hiện thao tác trên tin nhắn này.',
      });
    }

    // Thêm userId vào mảng deletedForUsers nếu chưa có (Atomic operation)
    await Message.updateOne(
      { _id: id },
      { $addToSet: { deletedForUsers: req.user._id } }
    );

    // Phát sự kiện real-time tới riêng các tab của người dùng này
    const io = req.app?.get('io');
    if (io) {
      io.to(`user:${req.user._id}`).emit('message:deleted-for-me', {
        conversationId: message.conversationId,
        messageId: message._id,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã xóa tin nhắn ở phía bạn',
      data: { messageId: message._id },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Thả cảm xúc hoặc thay đổi cảm xúc vào tin nhắn (Message Reactions)
 */
export const getMessageReactions = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Message ID không hợp lệ.',
      });
    }

    const message = await Message.findById(id)
      .select('conversationId reactions deletedForEveryoneAt')
      .populate('reactions.userId', 'username displayName avatarUrl')
      .lean();

    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy tin nhắn.',
      });
    }

    const conversation = await Conversation.findById(message.conversationId).select('members').lean();
    if (!conversation || !conversation.members.some((m) => m.toString() === req.user._id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền xem cảm xúc của tin nhắn này.',
      });
    }

    // Chống đếm trùng cùng user cho cùng emoji
    const seen = new Set();
    const reactions = [];
    for (const r of message.reactions || []) {
      const uid = r.userId?._id ? r.userId._id.toString() : r.userId?.toString();
      if (!uid || !r.emoji) continue;
      const key = `${uid}:${r.emoji}`;
      if (seen.has(key)) continue;
      seen.add(key);
      reactions.push({
        user: r.userId && typeof r.userId === 'object' ? r.userId : { _id: uid },
        emoji: r.emoji,
        createdAt: r.createdAt || null,
      });
    }

    res.status(200).json({
      success: true,
      messageId: id,
      totalCount: reactions.length,
      reactions,
    });
  } catch (error) {
    next(error);
  }
};

export const addOrUpdateReaction = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { emoji } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Message ID không hợp lệ.',
      });
    }

    if (!emoji || typeof emoji !== 'string' || !ALLOWED_REACTIONS.includes(emoji.trim())) {
      return res.status(400).json({
        success: false,
        message: `Reaction không hợp lệ. Chỉ chấp nhận một trong các biểu cảm: ${ALLOWED_REACTIONS.join(', ')}`,
      });
    }

    const message = await Message.findById(id);
    if (!message) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy tin nhắn.',
      });
    }

    // Không cho phép reaction vào tin nhắn đã bị thu hồi
    if (message.deletedForEveryoneAt) {
      return res.status(400).json({
        success: false,
        message: 'Không thể bày tỏ cảm xúc trên tin nhắn đã bị thu hồi.',
      });
    }

    // Kiểm tra quyền thành viên
    const conversation = await Conversation.findById(message.conversationId);
    if (!conversation || !conversation.members.some((m) => m.toString() === req.user._id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền tương tác với tin nhắn này.',
      });
    }

    // Cập nhật nguyên tử (Atomic Update): Xóa reaction cũ của user này trước (nếu có), sau đó đẩy reaction mới
    await Message.updateOne(
      { _id: id },
      { $pull: { reactions: { userId: req.user._id } } }
    );

    const now = new Date();
    await Message.updateOne(
      { _id: id },
      { $push: { reactions: { userId: req.user._id, emoji: emoji.trim(), createdAt: now } } }
    );

    const updatedMessage = await Message.findById(id)
      .populate('reactions.userId', 'username displayName avatarUrl');

    const io = req.app?.get('io');
    if (io) {
      io.to(`conversation:${message.conversationId}`).emit('message:reaction', {
        conversationId: message.conversationId,
        messageId: id,
        reactions: updatedMessage.reactions,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã cập nhật cảm xúc tin nhắn',
      data: {
        messageId: id,
        reactions: updatedMessage.reactions,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Xóa cảm xúc đã thả khỏi tin nhắn
 */
export const removeReaction = async (req, res, next) => {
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

    const conversation = await Conversation.findById(message.conversationId);
    if (!conversation || !conversation.members.some((m) => m.toString() === req.user._id.toString())) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền tương tác với tin nhắn này.',
      });
    }

    await Message.updateOne(
      { _id: id },
      { $pull: { reactions: { userId: req.user._id } } }
    );

    const updatedMessage = await Message.findById(id)
      .populate('reactions.userId', 'username displayName avatarUrl');

    const io = req.app?.get('io');
    if (io) {
      io.to(`conversation:${message.conversationId}`).emit('message:reaction', {
        conversationId: message.conversationId,
        messageId: id,
        reactions: updatedMessage.reactions,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã xóa cảm xúc khỏi tin nhắn',
      data: {
        messageId: id,
        reactions: updatedMessage.reactions,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Tìm kiếm tin nhắn trong một cuộc trò chuyện (Message Search)
 */
export const searchMessages = async (req, res, next) => {
  try {
    const { id: conversationId } = req.params;
    let { q, page = 1, limit = 20 } = req.query;

    if (!isValidObjectId(conversationId)) {
      return res.status(400).json({
        success: false,
        message: 'Conversation ID không hợp lệ.',
      });
    }

    if (!q || typeof q !== 'string' || q.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Từ khóa tìm kiếm không được để trống.',
      });
    }

    if (q.trim().length > 100) {
      return res.status(400).json({
        success: false,
        message: 'Từ khóa tìm kiếm tối đa 100 ký tự.',
      });
    }

    // Kiểm tra quyền thành viên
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
        message: 'Bạn không có quyền tìm kiếm tin nhắn trong cuộc trò chuyện này.',
      });
    }

    page = Math.max(parseInt(page, 10) || 1, 1);
    limit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 50);

    // Escape regex an toàn chống injection
    const escapedQuery = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

    const filter = {
      conversationId,
      deletedForEveryoneAt: null,
      deletedForUsers: { $ne: req.user._id },
      content: { $regex: escapedQuery, $options: 'i' },
    };

    const userCleared = (conversation.clearedBy || []).find(
      (c) => c.userId?.toString() === req.user._id.toString()
    );
    if (userCleared?.clearedAt) {
      filter.createdAt = { $gt: userCleared.clearedAt };
    }

    const total = await Message.countDocuments(filter);
    const messages = await Message.find(filter)
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate('senderId', 'username displayName avatarUrl')
      .populate('callInfo.callerId', 'username displayName avatarUrl')
      .populate('callInfo.receiverId', 'username displayName avatarUrl')
      .populate({
        path: 'replyTo',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt',
        populate: { path: 'senderId', select: 'username displayName avatarUrl' },
      })
      .populate('reactions.userId', 'username displayName avatarUrl');

    res.status(200).json({
      success: true,
      query: q.trim(),
      count: messages.length,
      total,
      page,
      totalPages: Math.ceil(total / limit) || 1,
      messages,
    });
  } catch (error) {
    next(error);
  }
};
