import mongoose from 'mongoose';
import { User } from '../models/User.js';
import { FriendRequest } from '../models/FriendRequest.js';
import { Friendship, areFriends } from '../models/Friendship.js';
import { Conversation } from '../models/Conversation.js';

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

/**
 * Kiểm tra trạng thái chặn 2 chiều giữa 2 người dùng
 */
async function checkBlockBetween(userIdA, userIdB) {
  const [userA, userB] = await Promise.all([
    User.findById(userIdA).select('blockedUsers').lean(),
    User.findById(userIdB).select('blockedUsers').lean(),
  ]);

  const isBlockedByA = (userA?.blockedUsers || []).some(
    (id) => id.toString() === userIdB.toString()
  );
  const isBlockedByB = (userB?.blockedUsers || []).some(
    (id) => id.toString() === userIdA.toString()
  );

  return {
    isBlockedByA,
    isBlockedByOther: isBlockedByB,
    isBlocked: isBlockedByA || isBlockedByB,
  };
}

/**
 * GET /api/friends/status/:targetUserId
 * Lấy trạng thái quan hệ bạn bè giữa người dùng hiện tại và mục tiêu
 * Trả về: 'none' | 'outgoing_pending' | 'incoming_pending' | 'friends' | 'blocked' | 'self'
 */
export const getFriendshipStatus = async (req, res, next) => {
  try {
    const { targetUserId } = req.params;
    const currentUserId = req.user._id.toString();

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
    }

    if (currentUserId === targetUserId.toString()) {
      return res.status(200).json({ success: true, status: 'self' });
    }

    // 1. Kiểm tra chặn
    const blockInfo = await checkBlockBetween(currentUserId, targetUserId);
    if (blockInfo.isBlocked) {
      return res.status(200).json({
        success: true,
        status: 'blocked',
        isBlockedByMe: blockInfo.isBlockedByA,
        isBlockedByOther: blockInfo.isBlockedByOther,
      });
    }

    // 2. Kiểm tra đã là bạn bè chưa
    const isFriend = await areFriends(currentUserId, targetUserId);
    if (isFriend) {
      return res.status(200).json({ success: true, status: 'friends' });
    }

    // 3. Kiểm tra lời mời gửi đi đang chờ duyệt
    const outgoing = await FriendRequest.findOne({
      requesterId: currentUserId,
      recipientId: targetUserId,
      status: 'pending',
    }).lean();
    if (outgoing) {
      return res.status(200).json({
        success: true,
        status: 'outgoing_pending',
        requestId: outgoing._id,
      });
    }

    // 4. Kiểm tra lời mời gửi đến đang chờ duyệt
    const incoming = await FriendRequest.findOne({
      requesterId: targetUserId,
      recipientId: currentUserId,
      status: 'pending',
    }).lean();
    if (incoming) {
      return res.status(200).json({
        success: true,
        status: 'incoming_pending',
        requestId: incoming._id,
      });
    }

    // 5. Chưa có mối quan hệ nào
    return res.status(200).json({ success: true, status: 'none' });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/friends
 * Danh sách bạn bè chính thức của người dùng hiện tại
 */
export const getFriends = async (req, res, next) => {
  try {
    const currentUserId = req.user._id;

    const friendships = await Friendship.find({ users: currentUserId })
      .sort({ establishedAt: -1 })
      .lean();

    const otherUserIds = friendships.map((f) => {
      const otherId = f.users.find((id) => id.toString() !== currentUserId.toString());
      return otherId;
    });

    const friends = await User.find({ _id: { $in: otherUserIds } })
      .select('username displayName avatarUrl bio lastSeen')
      .lean();

    // Map lại thời gian kết bạn establishedAt
    const friendMap = new Map();
    friends.forEach((u) => friendMap.set(u._id.toString(), u));

    const result = friendships
      .map((f) => {
        const otherId = f.users.find((id) => id.toString() !== currentUserId.toString())?.toString();
        const userObj = friendMap.get(otherId);
        if (!userObj) return null;
        return {
          ...userObj,
          friendshipId: f._id,
          establishedAt: f.establishedAt,
        };
      })
      .filter(Boolean);

    res.status(200).json({
      success: true,
      count: result.length,
      friends: result,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/friends/requests/incoming
 * Danh sách lời mời kết bạn nhận được đang chờ duyệt
 */
export const getIncomingRequests = async (req, res, next) => {
  try {
    const requests = await FriendRequest.find({
      recipientId: req.user._id,
      status: 'pending',
    })
      .sort({ createdAt: -1 })
      .populate('requesterId', 'username displayName avatarUrl bio lastSeen')
      .lean();

    res.status(200).json({
      success: true,
      count: requests.length,
      requests,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/friends/requests/outgoing
 * Danh sách lời mời kết bạn đã gửi đang chờ đối phương duyệt
 */
export const getOutgoingRequests = async (req, res, next) => {
  try {
    const requests = await FriendRequest.find({
      requesterId: req.user._id,
      status: 'pending',
    })
      .sort({ createdAt: -1 })
      .populate('recipientId', 'username displayName avatarUrl bio lastSeen')
      .lean();

    res.status(200).json({
      success: true,
      count: requests.length,
      requests,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/friends/request/:targetUserId
 * Gửi lời mời kết bạn tới người dùng khác
 */
export const sendFriendRequest = async (req, res, next) => {
  try {
    const { targetUserId } = req.params;
    const currentUserId = req.user._id.toString();

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
    }

    if (currentUserId === targetUserId.toString()) {
      return res.status(400).json({ success: false, message: 'Không thể tự kết bạn với chính mình.' });
    }

    const targetUser = await User.findById(targetUserId).select('username displayName avatarUrl');
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Người dùng không tồn tại.' });
    }

    // 1. Kiểm tra chặn
    const blockInfo = await checkBlockBetween(currentUserId, targetUserId);
    if (blockInfo.isBlocked) {
      return res.status(403).json({
        success: false,
        code: 'BLOCKED',
        message: blockInfo.isBlockedByA
          ? 'Bạn đã chặn người dùng này. Hãy bỏ chặn để gửi lời mời kết bạn.'
          : 'Không thể gửi lời mời kết bạn do cài đặt chặn người dùng.',
      });
    }

    // 2. Kiểm tra đã là bạn bè chưa
    const isFriend = await areFriends(currentUserId, targetUserId);
    if (isFriend) {
      return res.status(400).json({
        success: false,
        code: 'ALREADY_FRIENDS',
        message: 'Hai người đã là bạn bè từ trước.',
      });
    }

    // 3. Xử lý kịch bản gửi chéo đồng thời (Crossed Simultaneous Request):
    // Nếu targetUserId đã gửi lời mời cho currentUserId trước đó và đang pending
    // -> Tự động xác nhận thành bạn bè luôn!
    const incomingPending = await FriendRequest.findOne({
      requesterId: targetUserId,
      recipientId: currentUserId,
      status: 'pending',
    });

    if (incomingPending) {
      incomingPending.status = 'accepted';
      await incomingPending.save();

      // Tạo Friendship bằng canonical key
      const sorted = [currentUserId, targetUserId.toString()].sort();
      const pairKey = `${sorted[0]}:${sorted[1]}`;
      const friendship = await Friendship.findOneAndUpdate(
        { pairKey },
        {
          $setOnInsert: {
            userA: new mongoose.Types.ObjectId(sorted[0]),
            userB: new mongoose.Types.ObjectId(sorted[1]),
            users: [new mongoose.Types.ObjectId(sorted[0]), new mongoose.Types.ObjectId(sorted[1])],
            pairKey,
            establishedAt: new Date(),
          },
        },
        { upsert: true, new: true }
      );

      // Cập nhật cuộc trò chuyện 1-1 nếu có sang trạng thái accepted
      await Conversation.updateOne(
        { type: 'private', privateKey: pairKey },
        {
          $set: {
            'messageRequest.status': 'accepted',
            'messageRequest.acceptedAt': new Date(),
          },
        }
      );

      const io = req.app.get('io');
      if (io) {
        io.to(`user:${targetUserId}`).emit('friend:request-accepted', {
          friendshipId: friendship._id,
          friend: {
            _id: req.user._id,
            username: req.user.username,
            displayName: req.user.displayName,
            avatarUrl: req.user.avatarUrl,
          },
        });
        io.to(`user:${currentUserId}`).emit('friend:request-accepted', {
          friendshipId: friendship._id,
          friend: targetUser,
        });
      }

      return res.status(200).json({
        success: true,
        autoAccepted: true,
        status: 'friends',
        message: 'Cả hai bên đều đã gửi lời mời. Hai bạn đã trở thành bạn bè!',
        friendship,
      });
    }

    // 4. Kiểm tra lời mời gửi đi đã tồn tại và đang pending
    const existingOutgoing = await FriendRequest.findOne({
      requesterId: currentUserId,
      recipientId: targetUserId,
      status: 'pending',
    });
    if (existingOutgoing) {
      return res.status(400).json({
        success: false,
        code: 'REQUEST_EXISTS',
        message: 'Bạn đã gửi lời mời kết bạn trước đó, vui lòng đợi phản hồi.',
      });
    }

    // 5. Tạo mới hoặc cập nhật lại lời mời đã từng bị hủy/từ chối
    const request = await FriendRequest.findOneAndUpdate(
      { requesterId: currentUserId, recipientId: targetUserId },
      { $set: { status: 'pending' } },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );

    const populatedRequest = await FriendRequest.findById(request._id)
      .populate('requesterId', 'username displayName avatarUrl bio lastSeen')
      .populate('recipientId', 'username displayName avatarUrl bio lastSeen');

    // Bắn sự kiện Socket.IO thời gian thực cho người nhận và người gửi
    const io = req.app.get('io');
    if (io) {
      io.to(`user:${targetUserId}`).emit('friend:request-received', populatedRequest);
      io.to(`user:${currentUserId}`).emit('friend:request-sent', populatedRequest);
    }

    res.status(201).json({
      success: true,
      status: 'outgoing_pending',
      message: 'Đã gửi lời mời kết bạn thành công.',
      request: populatedRequest,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/friends/request/:targetUserId/accept
 * Chấp nhận lời mời kết bạn từ targetUserId (hoặc qua requestId)
 */
export const acceptFriendRequest = async (req, res, next) => {
  try {
    const { targetUserId } = req.params;
    const currentUserId = req.user._id.toString();

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'ID không hợp lệ.' });
    }

    // Tìm lời mời: targetUserId có thể là requestId hoặc userId của requester
    const request = await FriendRequest.findOne({
      $or: [
        { _id: targetUserId, recipientId: currentUserId, status: 'pending' },
        { requesterId: targetUserId, recipientId: currentUserId, status: 'pending' },
      ],
    }).populate('requesterId', 'username displayName avatarUrl bio lastSeen');

    if (!request) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy lời mời kết bạn đang chờ duyệt.',
      });
    }

    const requesterIdStr = request.requesterId._id.toString();

    // Kiểm tra chặn
    const blockInfo = await checkBlockBetween(currentUserId, requesterIdStr);
    if (blockInfo.isBlocked) {
      return res.status(403).json({
        success: false,
        message: 'Không thể chấp nhận lời mời do cài đặt chặn người dùng.',
      });
    }

    // Đánh dấu lời mời là đã chấp nhận
    request.status = 'accepted';
    await request.save();

    // Tạo Friendship với canonical key
    const sorted = [currentUserId, requesterIdStr].sort();
    const pairKey = `${sorted[0]}:${sorted[1]}`;
    const friendship = await Friendship.findOneAndUpdate(
      { pairKey },
      {
        $setOnInsert: {
          userA: new mongoose.Types.ObjectId(sorted[0]),
          userB: new mongoose.Types.ObjectId(sorted[1]),
          users: [new mongoose.Types.ObjectId(sorted[0]), new mongoose.Types.ObjectId(sorted[1])],
          pairKey,
          establishedAt: new Date(),
        },
      },
      { upsert: true, new: true }
    );

    // Tự động mở quyền hội thoại riêng tư nếu có (khớp privateKey hoặc 2 thành viên)
    const acceptedAt = new Date();
    const updatedConv = await Conversation.findOneAndUpdate(
      {
        type: 'private',
        $or: [
          { privateKey: pairKey },
          {
            members: {
              $all: [
                new mongoose.Types.ObjectId(currentUserId),
                new mongoose.Types.ObjectId(requesterIdStr),
              ],
              $size: 2,
            },
          },
        ],
      },
      {
        $set: {
          'messageRequest.status': 'accepted',
          'messageRequest.acceptedAt': acceptedAt,
        },
      },
      { new: true }
    ).lean();

    const io = req.app.get('io');
    if (io) {
      const convPayload = updatedConv
        ? {
            conversationId: updatedConv._id.toString(),
            messageRequest: updatedConv.messageRequest,
          }
        : {};
      io.to(`user:${requesterIdStr}`).emit('friend:request-accepted', {
        friendshipId: friendship._id,
        ...convPayload,
        friend: {
          _id: req.user._id,
          username: req.user.username,
          displayName: req.user.displayName,
          avatarUrl: req.user.avatarUrl,
        },
      });
      io.to(`user:${currentUserId}`).emit('friend:request-accepted', {
        friendshipId: friendship._id,
        ...convPayload,
        friend: request.requesterId,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã chấp nhận lời mời kết bạn.',
      friendship,
      friend: request.requesterId,
      ...(updatedConv
        ? {
            conversationId: updatedConv._id.toString(),
            messageRequest: updatedConv.messageRequest,
          }
        : {}),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/friends/request/:targetUserId/reject
 * Từ chối lời mời kết bạn
 */
export const rejectFriendRequest = async (req, res, next) => {
  try {
    const { targetUserId } = req.params;
    const currentUserId = req.user._id.toString();

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'ID không hợp lệ.' });
    }

    const request = await FriendRequest.findOne({
      $or: [
        { _id: targetUserId, recipientId: currentUserId, status: 'pending' },
        { requesterId: targetUserId, recipientId: currentUserId, status: 'pending' },
      ],
    });

    if (!request) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy lời mời kết bạn đang chờ duyệt.',
      });
    }

    request.status = 'rejected';
    await request.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${request.requesterId}`).emit('friend:request-rejected', {
        requestId: request._id,
        rejectedBy: currentUserId,
      });
      io.to(`user:${currentUserId}`).emit('friend:request-rejected', {
        requestId: request._id,
        requesterId: request.requesterId,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã từ chối lời mời kết bạn.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/friends/request/:targetUserId/cancel
 * Hủy lời mời kết bạn đã gửi đi
 */
export const cancelFriendRequest = async (req, res, next) => {
  try {
    const { targetUserId } = req.params;
    const currentUserId = req.user._id.toString();

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'ID không hợp lệ.' });
    }

    const request = await FriendRequest.findOne({
      $or: [
        { _id: targetUserId, requesterId: currentUserId, status: 'pending' },
        { recipientId: targetUserId, requesterId: currentUserId, status: 'pending' },
      ],
    });

    if (!request) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy lời mời kết bạn đã gửi.',
      });
    }

    request.status = 'cancelled';
    await request.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${request.recipientId}`).emit('friend:request-cancelled', {
        requestId: request._id,
        cancelledBy: currentUserId,
      });
      io.to(`user:${currentUserId}`).emit('friend:request-cancelled', {
        requestId: request._id,
        recipientId: request.recipientId,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã hủy lời mời kết bạn thành công.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * DELETE /api/friends/:targetUserId
 * Hủy kết bạn (Remove Friend)
 */
export const removeFriend = async (req, res, next) => {
  try {
    const { targetUserId } = req.params;
    const currentUserId = req.user._id.toString();

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({ success: false, message: 'ID không hợp lệ.' });
    }

    const sorted = [currentUserId, targetUserId.toString()].sort();
    const pairKey = `${sorted[0]}:${sorted[1]}`;

    const deleted = await Friendship.findOneAndDelete({ pairKey });
    if (!deleted) {
      return res.status(404).json({
        success: false,
        message: 'Hai người hiện không phải là bạn bè.',
      });
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`user:${targetUserId}`).emit('friend:removed', {
        removedUserId: currentUserId,
      });
      io.to(`user:${currentUserId}`).emit('friend:removed', {
        removedUserId: targetUserId,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã hủy kết bạn thành công.',
    });
  } catch (error) {
    next(error);
  }
};
