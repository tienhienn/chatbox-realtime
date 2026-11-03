import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { isValidObjectId } from '../middleware/validate.js';

export const createPrivateConversation = async (req, res, next) => {
  try {
    const { recipientId } = req.body;

    if (!recipientId || !isValidObjectId(recipientId)) {
      return res.status(400).json({
        success: false,
        message: 'recipientId không hợp lệ.',
      });
    }

    if (recipientId.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'Không thể tạo cuộc trò chuyện với chính mình.',
      });
    }

    // Kiểm tra người nhận có tồn tại không
    const recipient = await User.findById(recipientId);
    if (!recipient) {
      return res.status(404).json({
        success: false,
        message: 'Người dùng được chọn không tồn tại.',
      });
    }

    // Tính toán privateKey để kiểm tra sự tồn tại (chống tạo trùng)
    const sortedIds = [req.user._id.toString(), recipientId.toString()].sort();
    const privateKey = `${sortedIds[0]}:${sortedIds[1]}`;

    // Tìm kiếm hội thoại 1-1 đã có
    let conversation = await Conversation.findOne({
      type: 'private',
      privateKey,
    })
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt',
      });

    if (conversation) {
      return res.status(200).json({
        success: true,
        message: 'Cuộc trò chuyện đã tồn tại',
        conversation,
      });
    }

    // Tạo mới nếu chưa tồn tại
    conversation = await Conversation.create({
      type: 'private',
      members: [req.user._id, recipientId],
      createdBy: req.user._id,
      privateKey,
    });

    conversation = await Conversation.findById(conversation._id).populate(
      'members',
      'username displayName avatarUrl lastSeen bio'
    );

    res.status(201).json({
      success: true,
      message: 'Tạo cuộc trò chuyện 1-1 thành công',
      conversation,
    });
  } catch (error) {
    // Nếu xảy ra race condition trùng unique index privateKey
    if (error.code === 11000) {
      const existing = await Conversation.findOne({
        type: 'private',
        privateKey: error.keyValue?.privateKey,
      }).populate('members', 'username displayName avatarUrl lastSeen bio');
      return res.status(200).json({
        success: true,
        message: 'Cuộc trò chuyện đã tồn tại',
        conversation: existing,
      });
    }
    next(error);
  }
};

export const createGroupConversation = async (req, res, next) => {
  try {
    const { name, memberIds, avatarUrl } = req.body;

    if (!name || typeof name !== 'string' || name.trim().length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Tên nhóm là bắt buộc.',
      });
    }

    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Danh sách thành viên phải là mảng chứa ít nhất một người khác.',
      });
    }

    // Lọc trùng và kiểm tra ID hợp lệ
    const validMemberIds = [...new Set(memberIds.filter(isValidObjectId))];
    const currentUserIdStr = req.user._id.toString();

    // Thêm người tạo vào danh sách thành viên nếu chưa có
    if (!validMemberIds.includes(currentUserIdStr)) {
      validMemberIds.push(currentUserIdStr);
    }

    if (validMemberIds.length < 2) {
      return res.status(400).json({
        success: false,
        message: 'Cuộc trò chuyện nhóm cần ít nhất 2 thành viên.',
      });
    }

    // Kiểm tra tất cả user có tồn tại
    const existingCount = await User.countDocuments({ _id: { $in: validMemberIds } });
    if (existingCount !== validMemberIds.length) {
      return res.status(400).json({
        success: false,
        message: 'Một hoặc nhiều thành viên được chỉ định không tồn tại.',
      });
    }

    let conversation = await Conversation.create({
      type: 'group',
      name: name.trim().slice(0, 100),
      avatarUrl: avatarUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(name.trim())}`,
      members: validMemberIds,
      admins: [req.user._id],
      createdBy: req.user._id,
    });

    conversation = await Conversation.findById(conversation._id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl');

    res.status(201).json({
      success: true,
      message: 'Tạo nhóm trò chuyện thành công',
      conversation,
    });
  } catch (error) {
    next(error);
  }
};

export const getConversations = async (req, res, next) => {
  try {
    const conversations = await Conversation.find({
      members: req.user._id,
    })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    res.status(200).json({
      success: true,
      count: conversations.length,
      conversations,
    });
  } catch (error) {
    next(error);
  }
};

export const getConversationById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Conversation ID không hợp lệ.',
      });
    }

    const conversation = await Conversation.findById(id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc trò chuyện.',
      });
    }

    // Kiểm tra quyền: Chỉ thành viên mới được xem chi tiết cuộc trò chuyện
    const isMember = conversation.members.some((m) => m._id.toString() === req.user._id.toString());
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền truy cập vào cuộc trò chuyện này.',
      });
    }

    res.status(200).json({
      success: true,
      conversation,
    });
  } catch (error) {
    next(error);
  }
};

export const updateConversation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, avatarUrl } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Conversation ID không hợp lệ.',
      });
    }

    const conversation = await Conversation.findById(id);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc trò chuyện.',
      });
    }

    // Kiểm tra thành viên
    const isMember = conversation.members.some((m) => m.toString() === req.user._id.toString());
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không phải là thành viên của cuộc trò chuyện này.',
      });
    }

    // Nếu là nhóm, chỉ admin hoặc creator mới được đổi tên / avatar
    if (conversation.type === 'group') {
      const isAdmin = conversation.admins.some((a) => a.toString() === req.user._id.toString());
      if (!isAdmin) {
        return res.status(403).json({
          success: false,
          message: 'Chỉ quản trị viên nhóm mới có quyền cập nhật thông tin nhóm.',
        });
      }
    }

    if (name !== undefined) conversation.name = name.trim().slice(0, 100);
    if (avatarUrl !== undefined) conversation.avatarUrl = avatarUrl.trim();

    await conversation.save();

    const updated = await Conversation.findById(id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl');

    res.status(200).json({
      success: true,
      message: 'Cập nhật cuộc trò chuyện thành công',
      conversation: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const addMembers = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { memberIds } = req.body;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Conversation ID không hợp lệ.',
      });
    }

    if (!Array.isArray(memberIds) || memberIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng cung cấp danh sách memberIds cần thêm.',
      });
    }

    const conversation = await Conversation.findById(id);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc trò chuyện.',
      });
    }

    if (conversation.type !== 'group') {
      return res.status(400).json({
        success: false,
        message: 'Chỉ có thể thêm thành viên vào cuộc trò chuyện nhóm.',
      });
    }

    const isAdmin = conversation.admins.some((a) => a.toString() === req.user._id.toString());
    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ quản trị viên mới có quyền thêm thành viên.',
      });
    }

    const validNewIds = memberIds.filter(isValidObjectId);
    const currentMemberStrs = conversation.members.map((m) => m.toString());

    const toAdd = validNewIds.filter((newId) => !currentMemberStrs.includes(newId.toString()));
    if (toAdd.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Tất cả các thành viên được chọn đã có mặt trong nhóm.',
      });
    }

    conversation.members.push(...toAdd);
    await conversation.save();

    const updated = await Conversation.findById(id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl');

    res.status(200).json({
      success: true,
      message: `Đã thêm ${toAdd.length} thành viên vào nhóm`,
      conversation: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const removeMember = async (req, res, next) => {
  try {
    const { id, userId } = req.params;

    if (!isValidObjectId(id) || !isValidObjectId(userId)) {
      return res.status(400).json({
        success: false,
        message: 'ID không hợp lệ.',
      });
    }

    const conversation = await Conversation.findById(id);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc trò chuyện.',
      });
    }

    if (conversation.type !== 'group') {
      return res.status(400).json({
        success: false,
        message: 'Thao tác chỉ áp dụng cho nhóm chat.',
      });
    }

    const isSelf = req.user._id.toString() === userId.toString();
    const isAdmin = conversation.admins.some((a) => a.toString() === req.user._id.toString());

    // Chỉ Admin mới được xóa thành viên khác, hoặc người dùng tự rời nhóm
    if (!isSelf && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền xóa thành viên này khỏi nhóm.',
      });
    }

    // Xóa khỏi members và admins
    conversation.members = conversation.members.filter((m) => m.toString() !== userId.toString());
    conversation.admins = conversation.admins.filter((a) => a.toString() !== userId.toString());

    // Nếu không còn admin nào nhưng vẫn còn thành viên, phong người đầu tiên làm admin
    if (conversation.admins.length === 0 && conversation.members.length > 0) {
      conversation.admins.push(conversation.members[0]);
    }

    await conversation.save();

    const updated = await Conversation.findById(id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl');

    res.status(200).json({
      success: true,
      message: isSelf ? 'Bạn đã rời nhóm thành công' : 'Đã xóa thành viên khỏi nhóm',
      conversation: updated,
    });
  } catch (error) {
    next(error);
  }
};

