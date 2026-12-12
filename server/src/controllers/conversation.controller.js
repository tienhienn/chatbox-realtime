import crypto from 'crypto';
import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { Message } from '../models/Message.js';
import { Friendship, areFriends } from '../models/Friendship.js';
import { FriendRequest } from '../models/FriendRequest.js';
import { GroupInvitation } from '../models/GroupInvitation.js';
import { isValidObjectId } from '../middleware/validate.js';
import { checkBlockBetweenUsers } from './user.controller.js';

const IMAGE_EXT_REGEX = /\.(jpe?g|png|webp|gif)(\?.*)?$/i;

function isAttachmentImage(att, messageType) {
  if (!att) return false;
  const mime = (att.mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  if (IMAGE_EXT_REGEX.test(att.url || '') || IMAGE_EXT_REGEX.test(att.name || '')) {
    return true;
  }
  return messageType === 'image';
}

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
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
      });

    const blockInfo = await checkBlockBetweenUsers(req.user._id, recipientId);
    const isFriend = await areFriends(req.user._id, recipientId);

    let friendshipStatus = isFriend ? 'friends' : 'none';
    if (blockInfo.isBlocked) {
      friendshipStatus = 'blocked';
    } else if (!isFriend) {
      const pendingReq = await FriendRequest.findOne({
        $or: [
          { requesterId: req.user._id, recipientId, status: 'pending' },
          { requesterId: recipientId, recipientId: req.user._id, status: 'pending' },
        ],
      });
      if (pendingReq) {
        friendshipStatus =
          pendingReq.requesterId.toString() === req.user._id.toString()
            ? 'outgoing_pending'
            : 'incoming_pending';
      }
    }

    if (conversation) {
      const convObj = conversation.toObject();
      convObj.isMuted = (conversation.mutedBy || []).some(
        (id) => id.toString() === req.user._id.toString()
      );
      convObj.blockStatus = {
        isBlockedByMe: blockInfo.isBlockedByA,
        isBlockedByOther: blockInfo.isBlockedByB,
        isBlocked: blockInfo.isBlocked,
      };
      convObj.isFriend = isFriend;
      convObj.friendshipStatus = friendshipStatus;
      return res.status(200).json({
        success: true,
        message: 'Cuộc trò chuyện đã tồn tại',
        conversation: convObj,
      });
    }

    // Tạo mới nếu chưa tồn tại
    conversation = await Conversation.create({
      type: 'private',
      members: [req.user._id, recipientId],
      createdBy: req.user._id,
      privateKey,
      messageRequest: {
        status: isFriend ? 'accepted' : 'none',
        requesterId: req.user._id,
        recipientId,
        acceptedAt: isFriend ? new Date() : null,
      },
    });

    conversation = await Conversation.findById(conversation._id).populate(
      'members',
      'username displayName avatarUrl lastSeen bio'
    );

    const convObj = conversation.toObject();
    convObj.isMuted = false;
    convObj.blockStatus = {
      isBlockedByMe: blockInfo.isBlockedByA,
      isBlockedByOther: blockInfo.isBlockedByB,
      isBlocked: blockInfo.isBlocked,
    };
    convObj.isFriend = isFriend;
    convObj.friendshipStatus = friendshipStatus;

    // Gửi thông báo real-time tới người nhận nếu là bạn bè và đang online
    const io = req.app.get('io');
    if (io && isFriend) {
      io.to(`user:${recipientId}`).emit('conversation:new', convObj);
    }

    res.status(201).json({
      success: true,
      message: 'Tạo cuộc trò chuyện 1-1 thành công',
      conversation: convObj,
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
    const { name, memberIds, avatarUrl, clientRequestId } = req.body;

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

    const normalizedRequestId =
      typeof clientRequestId === 'string' && clientRequestId.trim().length > 0
        ? clientRequestId.trim().slice(0, 100)
        : undefined;

    // 1. Kiểm tra Idempotency key để chống tạo trùng nhóm khi double-click hoặc retry mạng
    if (normalizedRequestId) {
      const existingGroup = await Conversation.findOne({
        type: 'group',
        createdBy: req.user._id,
        clientRequestId: normalizedRequestId,
      })
        .populate('members', 'username displayName avatarUrl lastSeen bio')
        .populate('admins', 'username displayName avatarUrl');

      if (existingGroup) {
        const existingObj = existingGroup.toObject();
        existingObj.isMuted = false;
        existingObj.unreadCount = 0;
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'Nhóm trò chuyện đã được tạo',
          conversation: existingObj,
        });
      }
    }

    // Lọc trùng và kiểm tra ID hợp lệ
    const currentUserIdStr = req.user._id.toString();
    const candidateIds = [
      ...new Set(memberIds.filter(isValidObjectId).map((id) => id.toString())),
    ].filter((id) => id !== currentUserIdStr);

    if (candidateIds.length < 1) {
      return res.status(400).json({
        success: false,
        message: 'Cuộc trò chuyện nhóm cần ít nhất 2 thành viên.',
      });
    }

    // Kiểm tra tất cả user được chọn có tồn tại
    const targetUsers = await User.find({ _id: { $in: candidateIds } })
      .select('_id accountStatus')
      .lean();
    if (targetUsers.length !== candidateIds.length) {
      return res.status(400).json({
        success: false,
        message: 'Một hoặc nhiều thành viên được chỉ định không tồn tại.',
      });
    }
    const targetUserMap = new Map(targetUsers.map((u) => [u._id.toString(), u]));

    const directAddIds = [];
    const pendingInviteIds = [];
    const skippedReasons = [];

    const now = new Date();
    const inviteExpiry = new Date(now.getTime() + 7 * 24 * 3600 * 1000); // 7 ngày

    const pendingOutgoingCount = await GroupInvitation.countDocuments({
      inviterId: req.user._id,
      status: 'pending',
      expiresAt: { $gt: now },
    });

    for (const targetId of candidateIds) {
      const targetUser = targetUserMap.get(targetId);
      if (!targetUser || targetUser.accountStatus === 'suspended') {
        skippedReasons.push({ userId: targetId, reason: 'Tài khoản không khả dụng.' });
        continue;
      }

      const blockInfo = await checkBlockBetweenUsers(currentUserIdStr, targetId);
      if (blockInfo.isBlocked) {
        skippedReasons.push({
          userId: targetId,
          reason: 'Không thể mời người dùng do cài đặt chặn giữa hai bên.',
        });
        continue;
      }

      // Đồng bộ với addMembers: Bạn bè vào thẳng nhóm; chưa kết bạn phải gửi lời mời chờ chấp nhận
      const friends = await areFriends(currentUserIdStr, targetId);
      if (friends) {
        directAddIds.push(targetId);
      } else {
        if (pendingOutgoingCount + pendingInviteIds.length >= 20) {
          skippedReasons.push({
            userId: targetId,
            reason: 'Bạn đã đạt giới hạn 20 lời mời nhóm đang chờ xử lý.',
          });
          continue;
        }
        pendingInviteIds.push(targetId);
      }
    }

    if (directAddIds.length === 0 && pendingInviteIds.length === 0) {
      return res.status(400).json({
        success: false,
        message:
          skippedReasons[0]?.reason || 'Không thể thêm hoặc mời thành viên đã chọn vào nhóm.',
        skippedReasons,
      });
    }

    const initialMembers = [currentUserIdStr, ...directAddIds];

    let conversation = await Conversation.create({
      type: 'group',
      name: name.trim().slice(0, 100),
      avatarUrl:
        avatarUrl ||
        `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(name.trim())}`,
      members: initialMembers,
      admins: [req.user._id],
      createdBy: req.user._id,
      ...(normalizedRequestId ? { clientRequestId: normalizedRequestId } : {}),
    });

    const createdInvitations = [];
    const invitedIds = [];
    for (const targetId of pendingInviteIds) {
      try {
        const inv = await GroupInvitation.create({
          conversationId: conversation._id,
          inviterId: req.user._id,
          inviteeId: targetId,
          status: 'pending',
          expiresAt: inviteExpiry,
        });
        createdInvitations.push(inv);
        invitedIds.push(targetId);
      } catch (dupErr) {
        if (dupErr?.code === 11000) {
          const existingInv = await GroupInvitation.findOne({
            conversationId: conversation._id,
            inviteeId: targetId,
            status: 'pending',
          });
          if (existingInv) {
            createdInvitations.push(existingInv);
            invitedIds.push(targetId);
          }
        } else {
          throw dupErr;
        }
      }
    }

    conversation = await Conversation.findById(conversation._id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl');

    const convObj = conversation.toObject();
    convObj.isMuted = false;
    convObj.unreadCount = 0;

    // Gửi thông báo real-time: thành viên chính thức nhận conversation:new; người chưa kết bạn nhận lời mời
    const io = req.app.get('io');
    if (io) {
      initialMembers.forEach((mId) => {
        io.to(`user:${mId}`).emit('conversation:new', convObj);
      });

      for (const inv of createdInvitations) {
        const invPayload = {
          _id: inv._id,
          conversationId: conversation._id.toString(),
          group: {
            _id: conversation._id,
            name: conversation.name,
            avatarUrl: conversation.avatarUrl,
            membersCount: (conversation.members || []).length,
          },
          inviter: {
            _id: req.user._id,
            username: req.user.username,
            displayName: req.user.displayName,
            avatarUrl: req.user.avatarUrl,
          },
          status: inv.status,
          expiresAt: inv.expiresAt,
          createdAt: inv.createdAt,
        };
        io.to(`user:${inv.inviteeId.toString()}`).emit('group:invitation-received', {
          invitation: invPayload,
        });
      }
    }

    let responseMessage = 'Tạo nhóm trò chuyện thành công';
    if (invitedIds.length > 0) {
      const summaryParts = [];
      if (directAddIds.length > 0) {
        summaryParts.push(`đã thêm ${directAddIds.length} bạn bè`);
      }
      summaryParts.push(`đã gửi ${invitedIds.length} lời mời chờ xác nhận`);
      responseMessage = `Đã tạo nhóm "${convObj.name}" (${summaryParts.join(', ')}).`;
    }

    res.status(201).json({
      success: true,
      message: responseMessage,
      addedMemberIds: directAddIds,
      invitedUserIds: invitedIds,
      invitations: createdInvitations,
      skippedReasons,
      conversation: convObj,
    });
  } catch (error) {
    // Nếu xảy ra race condition trùng unique index (createdBy + clientRequestId)
    if (error.code === 11000 && req.body?.clientRequestId) {
      const existingGroup = await Conversation.findOne({
        type: 'group',
        createdBy: req.user._id,
        clientRequestId: req.body.clientRequestId.trim(),
      })
        .populate('members', 'username displayName avatarUrl lastSeen bio')
        .populate('admins', 'username displayName avatarUrl');

      if (existingGroup) {
        return res.status(200).json({
          success: true,
          duplicate: true,
          message: 'Nhóm trò chuyện đã được tạo',
          conversation: existingGroup,
        });
      }
    }
    next(error);
  }
};

export const getConversations = async (req, res, next) => {
  try {
    const myIdStr = req.user._id.toString();

    const [currentUser, myFriendships, myFriendRequests] = await Promise.all([
      User.findById(req.user._id).select('blockedUsers').lean(),
      Friendship.find({ users: req.user._id }).lean(),
      FriendRequest.find({
        $or: [{ requesterId: req.user._id }, { recipientId: req.user._id }],
        status: 'pending',
      }).lean(),
    ]);

    const myBlockedSet = new Set(
      (currentUser?.blockedUsers || []).map((id) => id.toString())
    );

    const friendIdSet = new Set(
      myFriendships
        .flatMap((f) => (f.users || []).map((id) => id.toString()))
        .filter((id) => id !== myIdStr)
    );

    const outgoingReqSet = new Set(
      myFriendRequests
        .filter((r) => r.requesterId.toString() === myIdStr)
        .map((r) => r.recipientId.toString())
    );
    const incomingReqSet = new Set(
      myFriendRequests
        .filter((r) => r.recipientId.toString() === myIdStr)
        .map((r) => r.requesterId.toString())
    );

    // Loại bỏ các hội thoại 1-1 mà người dùng hiện tại là người nhận và đang ở trạng thái pending (thuộc Tin nhắn chờ)
    // hoặc bị rejected
    const conversations = await Conversation.find({
      members: req.user._id,
      $nor: [
        {
          type: 'private',
          'messageRequest.status': 'pending',
          'messageRequest.recipientId': req.user._id,
        },
        {
          type: 'private',
          'messageRequest.status': 'rejected',
        },
      ],
    })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .populate('members', 'username displayName avatarUrl lastSeen bio blockedUsers')
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    // Lọc bỏ những cuộc trò chuyện đã bị người dùng xóa ở phía cá nhân (Delete for me)
    // mà chưa có tin nhắn mới nào xuất hiện sau thời điểm xóa
    const visibleConversations = conversations.filter((conv) => {
      const clearedEntry = (conv.clearedBy || []).find(
        (c) => c.userId?.toString() === myIdStr
      );
      if (!clearedEntry || !clearedEntry.clearedAt) return true;
      if (!conv.lastMessageAt) return false;
      return new Date(conv.lastMessageAt) > new Date(clearedEntry.clearedAt);
    });

    const conversationIds = visibleConversations.map((c) => c._id);

    // Tính toán số tin nhắn chưa đọc cho từng conversation bằng aggregation tối ưu
    const unreadAgg = await Message.aggregate([
      {
        $match: {
          conversationId: { $in: conversationIds },
          senderId: { $ne: req.user._id },
          'readBy.userId': { $ne: req.user._id },
          deletedForEveryoneAt: null,
        },
      },
      {
        $group: {
          _id: '$conversationId',
          count: { $sum: 1 },
        },
      },
    ]);

    const unreadMap = {};
    unreadAgg.forEach((item) => {
      unreadMap[item._id.toString()] = item.count;
    });

    const conversationsWithUnread = visibleConversations.map((conv) => {
      const convObj = conv.toObject();
      convObj.unreadCount = unreadMap[conv._id.toString()] || 0;
      convObj.isMuted = (conv.mutedBy || []).some((id) => id.toString() === myIdStr);

      if (convObj.type === 'private') {
        const otherMember = (convObj.members || []).find(
          (m) => (m._id || m).toString() !== myIdStr
        );
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        const isBlockedByMe = otherIdStr ? myBlockedSet.has(otherIdStr) : false;
        const isBlockedByOther = otherMember
          ? (otherMember.blockedUsers || []).some((id) => id.toString() === myIdStr)
          : false;

        convObj.blockStatus = {
          isBlockedByMe,
          isBlockedByOther,
          isBlocked: isBlockedByMe || isBlockedByOther,
        };
        convObj.isFriend = otherIdStr ? friendIdSet.has(otherIdStr) : false;
        if (convObj.blockStatus.isBlocked) {
          convObj.friendshipStatus = 'blocked';
        } else if (convObj.isFriend) {
          convObj.friendshipStatus = 'friends';
        } else if (otherIdStr && outgoingReqSet.has(otherIdStr)) {
          convObj.friendshipStatus = 'outgoing_pending';
        } else if (otherIdStr && incomingReqSet.has(otherIdStr)) {
          convObj.friendshipStatus = 'incoming_pending';
        } else {
          convObj.friendshipStatus = 'none';
        }
      }

      // Không trả mảng blockedUsers của thành viên khác về client
      convObj.members = (convObj.members || []).map((m) => {
        if (m && typeof m === 'object') {
          const { blockedUsers, ...rest } = m;
          return rest;
        }
        return m;
      });

      return convObj;
    });

    res.status(200).json({
      success: true,
      count: conversationsWithUnread.length,
      conversations: conversationsWithUnread,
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
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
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
    const myIdStr = req.user._id.toString();
    const isMember = conversation.members.some((m) => m._id.toString() === myIdStr);
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền truy cập vào cuộc trò chuyện này.',
      });
    }

    const convObj = conversation.toObject();
    convObj.isMuted = (conversation.mutedBy || []).some((uId) => uId.toString() === myIdStr);

    if (convObj.type === 'private') {
      const otherMember = convObj.members.find((m) => m._id.toString() !== myIdStr);
      if (otherMember) {
        const blockInfo = await checkBlockBetweenUsers(req.user._id, otherMember._id);
        convObj.blockStatus = {
          isBlockedByMe: blockInfo.isBlockedByA,
          isBlockedByOther: blockInfo.isBlockedByB,
          isBlocked: blockInfo.isBlocked,
        };
        convObj.isFriend = await areFriends(req.user._id, otherMember._id);
        if (convObj.blockStatus.isBlocked) {
          convObj.friendshipStatus = 'blocked';
        } else if (convObj.isFriend) {
          convObj.friendshipStatus = 'friends';
        } else {
          const outgoing = await FriendRequest.findOne({
            requesterId: req.user._id,
            recipientId: otherMember._id,
            status: 'pending',
          }).lean();
          if (outgoing) {
            convObj.friendshipStatus = 'outgoing_pending';
          } else {
            const incoming = await FriendRequest.findOne({
              requesterId: otherMember._id,
              recipientId: req.user._id,
              status: 'pending',
            }).lean();
            convObj.friendshipStatus = incoming ? 'incoming_pending' : 'none';
          }
        }
      }
    }

    // Đếm số tin nhắn chưa đọc
    const unreadCount = await Message.countDocuments({
      conversationId: id,
      senderId: { $ne: req.user._id },
      'readBy.userId': { $ne: req.user._id },
      deletedForEveryoneAt: null,
    });
    convObj.unreadCount = unreadCount;

    res.status(200).json({
      success: true,
      conversation: convObj,
    });
  } catch (error) {
    next(error);
  }
};

export const updateConversation = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { name, avatarUrl, allowMemberInvite } = req.body;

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

    // Phân quyền cập nhật thông tin nhóm (Yêu cầu Phần C):
    // 1. Mọi thành viên đang thuộc nhóm (isMember) đều có quyền thay đổi ảnh đại diện nhóm (avatarUrl)
    // 2. Chỉ quản trị viên nhóm (isAdmin) mới có quyền thay đổi tên nhóm (name)
    if (conversation.type === 'group') {
      const isAdmin = conversation.admins.some((a) => a.toString() === req.user._id.toString());
      if (name !== undefined && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: 'Chỉ quản trị viên nhóm mới có quyền thay đổi tên nhóm.',
        });
      }
      if (allowMemberInvite !== undefined && !isAdmin) {
        return res.status(403).json({
          success: false,
          message: 'Chỉ quản trị viên nhóm mới có quyền thay đổi quyền mời thành viên.',
        });
      }
      if (typeof allowMemberInvite === 'boolean') {
        conversation.allowMemberInvite = allowMemberInvite;
      }
    }

    if (name !== undefined) {
      if (typeof name !== 'string' || name.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Tên nhóm không được để trống.',
        });
      }
      conversation.name = name.trim().slice(0, 100);
    }

    if (avatarUrl !== undefined) {
      if (typeof avatarUrl !== 'string' || avatarUrl.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Đường dẫn ảnh đại diện nhóm không hợp lệ.',
        });
      }
      conversation.avatarUrl = avatarUrl.trim();
    }

    await conversation.save();

    const updated = await Conversation.findById(id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    // Thông báo real-time tới cả phòng hội thoại và từng thành viên để đồng bộ Sidebar & Header
    const io = req.app.get('io');
    if (io) {
      io.to(`conversation:${id}`).emit('conversation:updated', updated);
      (updated.members || []).forEach((m) => {
        const mId = (m._id || m).toString();
        io.to(`user:${mId}`).emit('conversation:updated', updated);
      });
    }

    res.status(200).json({
      success: true,
      message: 'Cập nhật thông tin nhóm thành công',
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

    const currentUserIdStr = req.user._id.toString();
    const isMember = conversation.members.some((m) => m.toString() === currentUserIdStr);
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ thành viên trong nhóm mới có quyền mời người khác.',
      });
    }

    const isAdmin = conversation.admins.some((a) => a.toString() === currentUserIdStr);
    if (conversation.allowMemberInvite === false && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Quản trị viên đã tắt quyền mời thành viên đối với thành viên thường.',
      });
    }

    const validNewIds = [...new Set(memberIds.filter(isValidObjectId).map((m) => m.toString()))];
    const currentMemberStrs = new Set(conversation.members.map((m) => m.toString()));
    const candidateIds = validNewIds.filter((newId) => !currentMemberStrs.has(newId));

    if (candidateIds.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'Tất cả người dùng được chọn đã có mặt trong nhóm.',
      });
    }

    const directAddIds = [];
    const invitedIds = [];
    const createdInvitations = [];
    const skippedReasons = [];

    const now = new Date();
    const inviteExpiry = new Date(now.getTime() + 7 * 24 * 3600 * 1000); // 7 ngày

    // Chống spam lời mời nhóm: giới hạn tối đa 20 lời mời đang chờ cho mỗi người mời
    const pendingOutgoingCount = await GroupInvitation.countDocuments({
      inviterId: req.user._id,
      status: 'pending',
      expiresAt: { $gt: now },
    });

    for (const targetId of candidateIds) {
      const targetUser = await User.findById(targetId).select('_id accountStatus');
      if (!targetUser || targetUser.accountStatus === 'suspended') {
        skippedReasons.push({ userId: targetId, reason: 'Tài khoản không khả dụng.' });
        continue;
      }

      const blockInfo = await checkBlockBetweenUsers(currentUserIdStr, targetId);
      if (blockInfo.isBlocked) {
        skippedReasons.push({
          userId: targetId,
          reason: 'Không thể mời người dùng do cài đặt chặn giữa hai bên.',
        });
        continue;
      }

      const friends = await areFriends(currentUserIdStr, targetId);
      if (friends) {
        directAddIds.push(targetId);
      } else {
        if (pendingOutgoingCount + createdInvitations.length >= 20) {
          skippedReasons.push({
            userId: targetId,
            reason: 'Bạn đã đạt giới hạn 20 lời mời nhóm đang chờ xử lý.',
          });
          continue;
        }

        // Chống spam mời lại liên tục khi đối phương đã từ chối
        const recentRejected = await GroupInvitation.countDocuments({
          conversationId: id,
          inviteeId: targetId,
          status: 'rejected',
          respondedAt: { $gte: new Date(now.getTime() - 24 * 3600 * 1000) },
        });
        if (recentRejected >= 2) {
          skippedReasons.push({
            userId: targetId,
            reason: 'Người dùng đã từ chối lời mời vào nhóm này nhiều lần gần đây.',
          });
          continue;
        }

        let inv = await GroupInvitation.findOne({
          conversationId: id,
          inviteeId: targetId,
          status: 'pending',
          expiresAt: { $gt: now },
        });

        if (!inv) {
          try {
            inv = await GroupInvitation.create({
              conversationId: id,
              inviterId: req.user._id,
              inviteeId: targetId,
              status: 'pending',
              expiresAt: inviteExpiry,
            });
          } catch (dupErr) {
            if (dupErr?.code === 11000) {
              inv = await GroupInvitation.findOne({
                conversationId: id,
                inviteeId: targetId,
                status: 'pending',
              });
            } else {
              throw dupErr;
            }
          }
        }

        if (inv) {
          invitedIds.push(targetId);
          createdInvitations.push(inv);
        }
      }
    }

    if (directAddIds.length === 0 && createdInvitations.length === 0) {
      return res.status(400).json({
        success: false,
        message:
          skippedReasons[0]?.reason || 'Không thể mời người dùng đã chọn vào nhóm.',
        skippedReasons,
      });
    }

    let updated = null;
    if (directAddIds.length > 0) {
      updated = await Conversation.findByIdAndUpdate(
        id,
        { $addToSet: { members: { $each: directAddIds } } },
        { new: true }
      )
        .populate('members', 'username displayName avatarUrl lastSeen bio')
        .populate('admins', 'username displayName avatarUrl')
        .populate({
          path: 'lastMessageId',
          select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
          populate: {
            path: 'senderId',
            select: 'username displayName avatarUrl',
          },
        });
    } else {
      updated = await Conversation.findById(id)
        .populate('members', 'username displayName avatarUrl lastSeen bio')
        .populate('admins', 'username displayName avatarUrl')
        .populate({
          path: 'lastMessageId',
          select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
          populate: {
            path: 'senderId',
            select: 'username displayName avatarUrl',
          },
        });
    }

    const io = req.app.get('io');
    if (io) {
      if (directAddIds.length > 0) {
        io.to(`conversation:${id}`).emit('group:member-added', {
          conversationId: id,
          addedMemberIds: directAddIds,
          conversation: updated,
        });
        (updated.members || []).forEach((m) => {
          const mId = (m._id || m).toString();
          if (directAddIds.includes(mId)) {
            io.to(`user:${mId}`).emit('conversation:new', updated);
          } else {
            io.to(`user:${mId}`).emit('group:member-added', {
              conversationId: id,
              addedMemberIds: directAddIds,
              conversation: updated,
            });
          }
        });
      }

      // Gửi lời mời nhóm realtime cho người chưa kết bạn (KHÔNG join room nhóm)
      for (const inv of createdInvitations) {
        const invPayload = {
          _id: inv._id,
          conversationId: id,
          group: {
            _id: updated._id,
            name: updated.name,
            avatarUrl: updated.avatarUrl,
            membersCount: (updated.members || []).length,
          },
          inviter: {
            _id: req.user._id,
            username: req.user.username,
            displayName: req.user.displayName,
            avatarUrl: req.user.avatarUrl,
          },
          status: inv.status,
          expiresAt: inv.expiresAt,
          createdAt: inv.createdAt,
        };
        io.to(`user:${inv.inviteeId.toString()}`).emit('group:invitation-received', {
          invitation: invPayload,
        });
      }
    }

    const parts = [];
    if (directAddIds.length > 0) parts.push(`đã thêm ${directAddIds.length} bạn bè vào nhóm`);
    if (invitedIds.length > 0) {
      parts.push(`đã gửi ${invitedIds.length} lời mời chờ xác nhận`);
    }

    res.status(200).json({
      success: true,
      message: parts.length > 0 ? `Thành công: ${parts.join(', ')}.` : 'Hoàn tất xử lý.',
      addedMemberIds: directAddIds,
      invitedUserIds: invitedIds,
      invitations: createdInvitations,
      skippedReasons,
      conversation: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/conversations/group-invitations
 * Lấy danh sách lời mời tham gia nhóm đang chờ duyệt (chỉ trả thông tin nhóm cơ bản, không lộ tin nhắn).
 */
export const getGroupInvitations = async (req, res, next) => {
  try {
    const now = new Date();
    const invitations = await GroupInvitation.find({
      inviteeId: req.user._id,
      status: 'pending',
      expiresAt: { $gt: now },
    })
      .sort({ createdAt: -1 })
      .populate('inviterId', 'username displayName avatarUrl')
      .populate('conversationId', 'name avatarUrl members type')
      .lean();

    const formatted = invitations
      .filter((inv) => inv.conversationId && inv.conversationId.type === 'group')
      .map((inv) => ({
        _id: inv._id,
        conversationId: inv.conversationId._id,
        group: {
          _id: inv.conversationId._id,
          name: inv.conversationId.name,
          avatarUrl: inv.conversationId.avatarUrl || '',
          membersCount: Array.isArray(inv.conversationId.members)
            ? inv.conversationId.members.length
            : 0,
        },
        inviter: inv.inviterId,
        status: inv.status,
        expiresAt: inv.expiresAt,
        createdAt: inv.createdAt,
      }));

    res.status(200).json({
      success: true,
      invitations: formatted,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/conversations/group-invitations/:invitationId/accept
 * Chấp nhận lời mời nhóm (nguyên tử, chống race condition) -> thêm vào members & thông báo realtime.
 */
export const acceptGroupInvitation = async (req, res, next) => {
  try {
    const { invitationId } = req.params;
    if (!isValidObjectId(invitationId)) {
      return res.status(400).json({ success: false, message: 'ID lời mời không hợp lệ.' });
    }

    const now = new Date();
    const invitation = await GroupInvitation.findOneAndUpdate(
      {
        _id: invitationId,
        inviteeId: req.user._id,
        status: 'pending',
        expiresAt: { $gt: now },
      },
      {
        $set: { status: 'accepted', respondedAt: now },
      },
      { new: true }
    );

    if (!invitation) {
      return res.status(404).json({
        success: false,
        message: 'Lời mời tham gia nhóm không tồn tại, đã hết hạn hoặc đã được xử lý.',
      });
    }

    const convIdStr = invitation.conversationId.toString();
    const updated = await Conversation.findOneAndUpdate(
      { _id: convIdStr, type: 'group' },
      { $addToSet: { members: req.user._id } },
      { new: true }
    )
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    if (!updated) {
      return res.status(404).json({ success: false, message: 'Nhóm trò chuyện không còn tồn tại.' });
    }

    const io = req.app.get('io');
    if (io) {
      const myIdStr = req.user._id.toString();
      io.to(`user:${myIdStr}`).emit('conversation:new', updated);
      io.to(`conversation:${convIdStr}`).emit('group:member-added', {
        conversationId: convIdStr,
        addedMemberIds: [myIdStr],
        conversation: updated,
      });
      (updated.members || []).forEach((m) => {
        const mId = (m._id || m).toString();
        if (mId !== myIdStr) {
          io.to(`user:${mId}`).emit('group:member-added', {
            conversationId: convIdStr,
            addedMemberIds: [myIdStr],
            conversation: updated,
          });
        }
      });
      io.to(`user:${invitation.inviterId.toString()}`).emit('group:invitation-updated', {
        invitationId: invitation._id.toString(),
        conversationId: convIdStr,
        status: 'accepted',
        inviteeId: myIdStr,
      });
    }

    res.status(200).json({
      success: true,
      message: `Bạn đã tham gia nhóm "${updated.name}".`,
      conversation: updated,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/conversations/group-invitations/:invitationId/reject
 * Từ chối lời mời tham gia nhóm (không thêm vào members, không join room).
 */
export const rejectGroupInvitation = async (req, res, next) => {
  try {
    const { invitationId } = req.params;
    if (!isValidObjectId(invitationId)) {
      return res.status(400).json({ success: false, message: 'ID lời mời không hợp lệ.' });
    }

    const invitation = await GroupInvitation.findOneAndUpdate(
      {
        _id: invitationId,
        inviteeId: req.user._id,
        status: 'pending',
      },
      {
        $set: { status: 'rejected', respondedAt: new Date() },
      },
      { new: true }
    );

    if (!invitation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy lời mời nhóm đang chờ.',
      });
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${invitation.inviterId.toString()}`).emit('group:invitation-updated', {
        invitationId: invitation._id.toString(),
        conversationId: invitation.conversationId.toString(),
        status: 'rejected',
        inviteeId: req.user._id.toString(),
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã từ chối lời mời tham gia nhóm.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/conversations/group-invitations/:invitationId/cancel
 * Thu hồi lời mời nhóm đang pending (người mời hoặc quản trị viên nhóm).
 */
export const cancelGroupInvitation = async (req, res, next) => {
  try {
    const { invitationId } = req.params;
    if (!isValidObjectId(invitationId)) {
      return res.status(400).json({ success: false, message: 'ID lời mời không hợp lệ.' });
    }

    const invitation = await GroupInvitation.findOne({ _id: invitationId, status: 'pending' });
    if (!invitation) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy lời mời đang chờ.' });
    }

    const conversation = await Conversation.findById(invitation.conversationId).select('admins');
    const myIdStr = req.user._id.toString();
    const isInviter = invitation.inviterId.toString() === myIdStr;
    const isGroupAdmin = conversation?.admins?.some((a) => a.toString() === myIdStr);

    if (!isInviter && !isGroupAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền thu hồi lời mời này.',
      });
    }

    invitation.status = 'cancelled';
    invitation.respondedAt = new Date();
    await invitation.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${invitation.inviteeId.toString()}`).emit('group:invitation-updated', {
        invitationId: invitation._id.toString(),
        conversationId: invitation.conversationId.toString(),
        status: 'cancelled',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã thu hồi lời mời tham gia nhóm.',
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
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    // Socket.IO event thông báo
    const io = req.app.get('io');
    if (io) {
      io.to(`conversation:${id}`).emit('group:member-removed', {
        conversationId: id,
        removedUserId: userId,
        isSelf,
        conversation: updated,
      });
      (updated.members || []).forEach((m) => {
        const mId = (m._id || m).toString();
        io.to(`user:${mId}`).emit('group:member-removed', {
          conversationId: id,
          removedUserId: userId,
          isSelf,
          conversation: updated,
        });
      });
      // Gửi riêng thông báo cho người bị kick / đã rời
      io.to(`user:${userId}`).emit('group:removed-you', {
        conversationId: id,
      });
    }

    res.status(200).json({
      success: true,
      message: isSelf ? 'Bạn đã rời nhóm thành công' : 'Đã xóa thành viên khỏi nhóm',
      conversation: updated,
    });
  } catch (error) {
    next(error);
  }
};

export const markConversationAsRead = async (req, res, next) => {
  try {
    const { id } = req.params;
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

    const isMember = conversation.members.some((m) => m.toString() === req.user._id.toString());
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không phải là thành viên của cuộc trò chuyện này.',
      });
    }

    const now = new Date();
    // Cập nhật tất cả các tin nhắn chưa được đọc bởi người dùng này
    const result = await Message.updateMany(
      {
        conversationId: id,
        'readBy.userId': { $ne: req.user._id },
        deletedForEveryoneAt: null,
      },
      {
        $addToSet: {
          readBy: {
            userId: req.user._id,
            readAt: now,
          },
        },
      }
    );

    // Phát sự kiện Socket.IO để các bên cập nhật real-time trạng thái đã xem
    const io = req.app.get('io');
    if (io) {
      io.to(`conversation:${id}`).emit('message:read', {
        conversationId: id,
        userId: req.user._id,
        readAt: now,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã đánh dấu cuộc trò chuyện là đã đọc',
      modifiedCount: result.modifiedCount,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Bật / Tắt thông báo cho một cuộc trò chuyện (Mute / Unmute per user & conversation)
 */
export const setConversationMute = async (req, res, next) => {
  try {
    const { id } = req.params;
    const shouldMute =
      req.method === 'DELETE'
        ? false
        : req.body?.muted !== undefined
          ? Boolean(req.body.muted)
          : true;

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

    const isMember = conversation.members.some((m) => m.toString() === req.user._id.toString());
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không phải là thành viên của cuộc trò chuyện này.',
      });
    }

    if (shouldMute) {
      await Conversation.updateOne({ _id: id }, { $addToSet: { mutedBy: req.user._id } });
    } else {
      await Conversation.updateOne({ _id: id }, { $pull: { mutedBy: req.user._id } });
    }

    const io = req.app?.get('io');
    if (io) {
      io.to(`user:${req.user._id}`).emit('conversation:mute-updated', {
        conversationId: id,
        isMuted: shouldMute,
      });
    }

    res.status(200).json({
      success: true,
      message: shouldMute
        ? 'Đã tắt thông báo cuộc trò chuyện.'
        : 'Đã bật thông báo cuộc trò chuyện.',
      isMuted: shouldMute,
      data: {
        conversationId: id,
        isMuted: shouldMute,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Lấy danh sách phương tiện (Ảnh) hoặc tệp đính kèm đã chia sẻ trong cuộc trò chuyện
 * GET /api/conversations/:id/attachments?type=image|file&page=1&limit=12
 */
export const getConversationAttachments = async (req, res, next) => {
  try {
    const { id: conversationId } = req.params;
    const filterType = req.query.type === 'file' ? 'file' : 'image';
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 12, 1), 50);

    if (!isValidObjectId(conversationId)) {
      return res.status(400).json({
        success: false,
        message: 'Conversation ID không hợp lệ.',
      });
    }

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
        message: 'Bạn không có quyền truy cập phương tiện của cuộc trò chuyện này.',
      });
    }

    const messagesWithAttachments = await Message.find({
      conversationId,
      deletedForEveryoneAt: null,
      deletedForUsers: { $ne: req.user._id },
      'attachments.0': { $exists: true },
    })
      .sort({ createdAt: -1 })
      .select('attachments type senderId createdAt')
      .populate('senderId', 'username displayName avatarUrl')
      .lean();

    const matchedItems = [];
    for (const msg of messagesWithAttachments) {
      for (let i = 0; i < (msg.attachments || []).length; i++) {
        const att = msg.attachments[i];
        if (!att || !att.url) continue;
        const isImg = isAttachmentImage(att, msg.type);
        if ((filterType === 'image' && isImg) || (filterType === 'file' && !isImg)) {
          matchedItems.push({
            _id: `${msg._id}_${i}`,
            messageId: msg._id,
            url: att.url,
            name: att.name || (isImg ? 'Hình ảnh' : 'Tệp đính kèm'),
            size: att.size || 0,
            mimeType: att.mimeType || '',
            storage: att.storage,
            publicId: att.publicId,
            resourceType: att.resourceType,
            deliveryType: att.deliveryType,
            sender: msg.senderId,
            createdAt: msg.createdAt,
          });
        }
      }
    }

    const total = matchedItems.length;
    const startIndex = (page - 1) * limit;
    const paginatedItems = matchedItems.slice(startIndex, startIndex + limit);
    const hasMore = startIndex + limit < total;

    res.status(200).json({
      success: true,
      type: filterType,
      total,
      page,
      limit,
      hasMore,
      items: paginatedItems,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Lấy danh sách các cuộc trò chuyện đang là "Tin nhắn chờ" (Message Requests) gửi tới người dùng
 * GET /api/conversations/requests
 */
export const getMessageRequests = async (req, res, next) => {
  try {
    const myId = req.user._id;
    const myIdStr = myId.toString();

    const currentUser = await User.findById(myId).select('blockedUsers').lean();
    const myBlockedSet = new Set((currentUser?.blockedUsers || []).map((id) => id.toString()));

    const requests = await Conversation.find({
      type: 'private',
      members: myId,
      'messageRequest.status': 'pending',
      'messageRequest.recipientId': myId,
    })
      .sort({ lastMessageAt: -1, updatedAt: -1 })
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    const conversationIds = requests.map((c) => c._id);
    const unreadAgg = await Message.aggregate([
      {
        $match: {
          conversationId: { $in: conversationIds },
          senderId: { $ne: myId },
          'readBy.userId': { $ne: myId },
          deletedForEveryoneAt: null,
        },
      },
      {
        $group: {
          _id: '$conversationId',
          count: { $sum: 1 },
        },
      },
    ]);

    const unreadMap = {};
    unreadAgg.forEach((item) => {
      unreadMap[item._id.toString()] = item.count;
    });

    const result = requests.map((conv) => {
      const convObj = conv.toObject();
      convObj.unreadCount = unreadMap[conv._id.toString()] || 0;
      convObj.isMuted = (conv.mutedBy || []).some((id) => id.toString() === myIdStr);

      const otherMember = (convObj.members || []).find((m) => (m._id || m).toString() !== myIdStr);
      const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
      convObj.blockStatus = {
        isBlockedByMe: otherIdStr ? myBlockedSet.has(otherIdStr) : false,
        isBlockedByOther: false,
        isBlocked: otherIdStr ? myBlockedSet.has(otherIdStr) : false,
      };
      convObj.isFriend = false;
      convObj.friendshipStatus = convObj.blockStatus.isBlocked ? 'blocked' : 'none';
      return convObj;
    });

    res.status(200).json({
      success: true,
      count: result.length,
      requests: result,
      conversations: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Chấp nhận yêu cầu tin nhắn chờ
 * POST /api/conversations/:id/accept-request
 */
export const acceptMessageRequest = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID cuộc trò chuyện không hợp lệ.' });
    }

    const conversation = await Conversation.findById(id);
    if (!conversation) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc trò chuyện.' });
    }

    if (conversation.type !== 'private') {
      return res.status(400).json({ success: false, message: 'Chỉ áp dụng cho cuộc trò chuyện 1-1.' });
    }

    const myIdStr = req.user._id.toString();
    const isMember = conversation.members.some((m) => m.toString() === myIdStr);
    if (!isMember) {
      return res.status(403).json({ success: false, message: 'Bạn không phải là thành viên của cuộc trò chuyện này.' });
    }

    conversation.messageRequest = conversation.messageRequest || {};
    conversation.messageRequest.status = 'accepted';
    conversation.messageRequest.acceptedAt = new Date();
    await conversation.save();

    const updated = await Conversation.findById(id)
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
        populate: { path: 'senderId', select: 'username displayName avatarUrl' },
      });

    const convObj = updated.toObject();
    convObj.unreadCount = 0;

    const io = req.app.get('io');
    if (io) {
      io.to(`conversation:${id}`).emit('message:request-accepted', {
        conversationId: id,
        conversation: convObj,
      });
      (updated.members || []).forEach((m) => {
        io.to(`user:${(m._id || m).toString()}`).emit('message:request-accepted', {
          conversationId: id,
          conversation: convObj,
        });
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã chấp nhận yêu cầu tin nhắn.',
      conversation: convObj,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Từ chối yêu cầu tin nhắn chờ
 * POST /api/conversations/:id/reject-request
 */
export const rejectMessageRequest = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID cuộc trò chuyện không hợp lệ.' });
    }

    const conversation = await Conversation.findById(id);
    if (!conversation || conversation.type !== 'private') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy cuộc trò chuyện.' });
    }

    const myIdStr = req.user._id.toString();
    const isMember = conversation.members.some((m) => m.toString() === myIdStr);
    if (!isMember) {
      return res.status(403).json({ success: false, message: 'Bạn không phải là thành viên.' });
    }

    conversation.messageRequest = conversation.messageRequest || {};
    conversation.messageRequest.status = 'rejected';
    conversation.messageRequest.rejectedAt = new Date();
    await conversation.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`conversation:${id}`).emit('message:request-rejected', {
        conversationId: id,
        rejectedBy: myIdStr,
      });
      conversation.members.forEach((mId) => {
        io.to(`user:${mId.toString()}`).emit('message:request-rejected', {
          conversationId: id,
          rejectedBy: myIdStr,
        });
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã từ chối yêu cầu tin nhắn.',
      conversationId: id,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Xóa cuộc trò chuyện khỏi danh sách của riêng người dùng (Delete conversation for me)
 * - Người dùng A xóa thì chỉ A không thấy, B vẫn thấy bình thường.
 * - Không xóa document Conversation hay Message.
 * - Ẩn lịch sử cũ phía người xóa; khi có tin nhắn mới thì hội thoại xuất hiện lại.
 */
export const deleteConversationForMe = async (req, res, next) => {
  try {
    const { id } = req.params;
    const userId = req.user._id;

    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'ID cuộc trò chuyện không hợp lệ.',
      });
    }

    const conversation = await Conversation.findById(id);
    if (!conversation) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc trò chuyện.',
      });
    }

    const isMember = conversation.members.some(
      (m) => m.toString() === userId.toString()
    );
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền thao tác trên cuộc trò chuyện này.',
      });
    }

    const now = new Date();

    // 1. Cập nhật mốc clearedAt trong Conversation cho riêng userId này
    await Conversation.updateOne(
      { _id: id },
      {
        $pull: { clearedBy: { userId } },
      }
    );

    await Conversation.updateOne(
      { _id: id },
      {
        $push: { clearedBy: { userId, clearedAt: now } },
      }
    );

    // 2. Thêm userId vào deletedForUsers của tất cả tin nhắn hiện có trong hội thoại này
    await Message.updateMany(
      {
        conversationId: id,
        createdAt: { $lte: now },
        deletedForUsers: { $ne: userId },
      },
      {
        $addToSet: { deletedForUsers: userId },
      }
    );

    return res.status(200).json({
      success: true,
      message: 'Đã xóa cuộc trò chuyện khỏi danh sách của bạn.',
      conversationId: id,
      clearedAt: now,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/conversations/:id/invite-link
 * Tạo hoặc lấy mã mời tham gia nhóm (hỗ trợ regenerate để làm mới mã).
 */
export const createOrGetGroupInviteLink = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { regenerate = false } = req.body || {};
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID nhóm không hợp lệ.' });
    }

    const conv = await Conversation.findById(id);
    if (!conv || conv.type !== 'group') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhóm trò chuyện.' });
    }

    const myIdStr = req.user._id.toString();
    const isMember = (conv.members || []).some((m) => m.toString() === myIdStr);
    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không phải thành viên của nhóm này.',
      });
    }

    const isAdmin = (conv.admins || []).some((a) => a.toString() === myIdStr);
    if (conv.allowMemberInvite === false && !isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ quản trị viên nhóm mới có quyền tạo link mời khi đã tắt quyền thành viên mời.',
      });
    }

    if (!conv.inviteCode || regenerate) {
      conv.inviteCode = crypto.randomBytes(12).toString('base64url');
      conv.inviteCodeCreatedAt = new Date();
      conv.inviteCodeCreatedBy = req.user._id;
      await conv.save();
    }

    res.status(200).json({
      success: true,
      inviteCode: conv.inviteCode,
      inviteCodeCreatedAt: conv.inviteCodeCreatedAt,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/conversations/:id/invite-link
 * Thu hồi link/QR mời nhóm (chỉ admin nhóm).
 */
export const revokeGroupInviteLink = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID nhóm không hợp lệ.' });
    }

    const conv = await Conversation.findById(id);
    if (!conv || conv.type !== 'group') {
      return res.status(404).json({ success: false, message: 'Không tìm thấy nhóm trò chuyện.' });
    }

    const myIdStr = req.user._id.toString();
    const isAdmin = (conv.admins || []).some((a) => a.toString() === myIdStr);
    if (!isAdmin) {
      return res.status(403).json({
        success: false,
        message: 'Chỉ quản trị viên nhóm mới có quyền thu hồi link mời.',
      });
    }

    await Conversation.updateOne(
      { _id: id },
      {
        $unset: { inviteCode: 1 },
        $set: { inviteCodeCreatedAt: null, inviteCodeCreatedBy: null },
      }
    );

    res.status(200).json({
      success: true,
      message: 'Đã thu hồi link mời tham gia nhóm.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/conversations/invite/:code
 * Xem thông tin xem trước an toàn của nhóm từ mã mời (không lộ danh sách thành viên hay tin nhắn).
 */
export const getGroupInvitePreview = async (req, res, next) => {
  try {
    const code = String(req.params.code || '').trim();
    if (!code || code.length < 8 || code.length > 64) {
      return res.status(404).json({
        success: false,
        message: 'Link mời nhóm không hợp lệ hoặc đã hết hạn.',
      });
    }

    const conv = await Conversation.findOne({ type: 'group', inviteCode: code })
      .select('name avatarUrl members allowMemberInvite')
      .lean();
    if (!conv) {
      return res.status(404).json({
        success: false,
        message: 'Link mời nhóm không tồn tại hoặc đã bị thu hồi.',
      });
    }

    const myIdStr = req.user._id.toString();
    const isAlreadyMember = (conv.members || []).some((m) => m.toString() === myIdStr);

    res.status(200).json({
      success: true,
      group: {
        _id: conv._id,
        name: conv.name,
        avatarUrl: conv.avatarUrl || '',
        membersCount: (conv.members || []).length,
        isAlreadyMember,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/conversations/invite/:code/join
 * Tham gia nhóm qua mã mời / mã QR.
 */
export const joinGroupByInviteCode = async (req, res, next) => {
  try {
    const code = String(req.params.code || '').trim();
    if (!code || code.length < 8 || code.length > 64) {
      return res.status(404).json({
        success: false,
        message: 'Link mời nhóm không hợp lệ.',
      });
    }

    const conv = await Conversation.findOne({ type: 'group', inviteCode: code });
    if (!conv) {
      return res.status(404).json({
        success: false,
        message: 'Link mời nhóm không tồn tại hoặc đã bị thu hồi.',
      });
    }

    const myIdStr = req.user._id.toString();
    const alreadyMember = (conv.members || []).some((m) => m.toString() === myIdStr);

    const updated = await Conversation.findOneAndUpdate(
      { _id: conv._id, type: 'group' },
      { $addToSet: { members: req.user._id } },
      { new: true }
    )
      .populate('members', 'username displayName avatarUrl lastSeen bio')
      .populate('admins', 'username displayName avatarUrl')
      .populate({
        path: 'lastMessageId',
        select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
        populate: {
          path: 'senderId',
          select: 'username displayName avatarUrl',
        },
      });

    if (!alreadyMember) {
      const io = req.app.get('io');
      if (io) {
        const convIdStr = conv._id.toString();
        if (typeof io.in === 'function') {
          io.in(`user:${myIdStr}`).socketsJoin(`conversation:${convIdStr}`);
        }
        io.to(`user:${myIdStr}`).emit('conversation:new', updated);
        io.to(`conversation:${convIdStr}`).emit('group:member-added', {
          conversationId: convIdStr,
          addedMemberIds: [myIdStr],
          conversation: updated,
        });
      }
    }

    res.status(200).json({
      success: true,
      alreadyMember,
      message: alreadyMember
        ? `Bạn đã là thành viên của nhóm "${updated.name}".`
        : `Đã tham gia nhóm "${updated.name}" thành công.`,
      conversation: updated,
    });
  } catch (error) {
    next(error);
  }
};
