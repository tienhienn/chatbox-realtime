import { User } from '../models/User.js';
import { Friendship } from '../models/Friendship.js';
import { FriendRequest } from '../models/FriendRequest.js';
import { isValidObjectId } from '../middleware/validate.js';

/**
 * Kiểm tra trạng thái chặn hai chiều giữa userA và userB
 */
export async function checkBlockBetweenUsers(userIdA, userIdB) {
  if (!userIdA || !userIdB) {
    return { isBlockedByA: false, isBlockedByB: false, isBlocked: false };
  }
  const [userA, userB] = await Promise.all([
    User.findById(userIdA).select('blockedUsers').lean(),
    User.findById(userIdB).select('blockedUsers').lean(),
  ]);

  const idAStr = userIdA.toString();
  const idBStr = userIdB.toString();

  const isBlockedByA = (userA?.blockedUsers || []).some((id) => id.toString() === idBStr);
  const isBlockedByB = (userB?.blockedUsers || []).some((id) => id.toString() === idAStr);

  return {
    isBlockedByA,
    isBlockedByB,
    isBlocked: isBlockedByA || isBlockedByB,
  };
}

export const searchUsers = async (req, res, next) => {
  try {
    const { q } = req.query;
    if (!q || typeof q !== 'string' || q.trim().length === 0) {
      return res.status(200).json({
        success: true,
        users: [],
      });
    }

    const keyword = q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(keyword, 'i');

    // Tìm kiếm theo username, displayName hoặc email, loại trừ chính người dùng hiện tại
    const users = await User.find({
      _id: { $ne: req.user._id },
      $or: [{ username: regex }, { displayName: regex }, { email: regex }],
    })
      .limit(20)
      .select('username displayName avatarUrl bio lastSeen');

    const userIds = users.map((u) => u._id);
    const myId = req.user._id;
    const myIdStr = myId.toString();

    const [friendships, outgoingReqs, incomingReqs, currentUserDoc] = await Promise.all([
      Friendship.find({ users: myId }).lean(),
      FriendRequest.find({ requesterId: myId, recipientId: { $in: userIds }, status: 'pending' }).lean(),
      FriendRequest.find({ requesterId: { $in: userIds }, recipientId: myId, status: 'pending' }).lean(),
      User.findById(myId).select('blockedUsers').lean(),
    ]);

    const friendIdSet = new Set(
      friendships
        .flatMap((f) => (f.users || []).map((id) => id.toString()))
        .filter((id) => id !== myIdStr)
    );
    const outgoingSet = new Set(outgoingReqs.map((r) => r.recipientId.toString()));
    const incomingSet = new Set(incomingReqs.map((r) => r.requesterId.toString()));
    const blockedSet = new Set((currentUserDoc?.blockedUsers || []).map((id) => id.toString()));

    const usersWithStatus = users.map((u) => {
      const uId = u._id.toString();
      let status = 'none';
      if (blockedSet.has(uId)) status = 'blocked';
      else if (friendIdSet.has(uId)) status = 'friends';
      else if (outgoingSet.has(uId)) status = 'outgoing_pending';
      else if (incomingSet.has(uId)) status = 'incoming_pending';

      const uObj = u.toObject ? u.toObject() : { ...u };
      uObj.friendshipStatus = status;
      return uObj;
    });

    res.status(200).json({
      success: true,
      count: usersWithStatus.length,
      users: usersWithStatus,
    });
  } catch (error) {
    next(error);
  }
};

export const getUserById = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({
        success: false,
        message: 'Định dạng User ID không hợp lệ.',
      });
    }

    const user = await User.findById(id).select('username displayName avatarUrl bio lastSeen createdAt');
    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy người dùng.',
      });
    }

    res.status(200).json({
      success: true,
      user,
    });
  } catch (error) {
    next(error);
  }
};

export const updateMe = async (req, res, next) => {
  try {
    if (req.body && ('email' in req.body || 'emailVerified' in req.body)) {
      return res.status(400).json({
        success: false,
        code: 'EMAIL_UPDATE_FORBIDDEN_HERE',
        message:
          'Không thể thay đổi email trực tiếp tại đây. Vui lòng sử dụng mục Email khôi phục trong Bảo mật tài khoản.',
      });
    }

    const { displayName, bio, avatarUrl } = req.body;
    const updates = {};

    if (displayName !== undefined) {
      if (typeof displayName !== 'string' || displayName.trim().length === 0) {
        return res.status(400).json({
          success: false,
          message: 'Tên hiển thị không được để trống.',
        });
      }
      updates.displayName = displayName.trim().slice(0, 50);
    }

    if (bio !== undefined) {
      if (typeof bio !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'Tiểu sử phải là chuỗi ký tự.',
        });
      }
      updates.bio = bio.trim().slice(0, 200);
    }

    if (avatarUrl !== undefined) {
      if (typeof avatarUrl !== 'string') {
        return res.status(400).json({
          success: false,
          message: 'avatarUrl phải là một đường dẫn hợp lệ.',
        });
      }
      updates.avatarUrl = avatarUrl.trim();
    }

    const updatedUser = await User.findByIdAndUpdate(req.user._id, { $set: updates }, { new: true });

    // Phát sự kiện real-time cập nhật thông tin cá nhân tới các thành viên đang kết nối
    const io = req.app.get('io');
    if (io) {
      io.emit('user:profile-updated', {
        userId: updatedUser._id,
        displayName: updatedUser.displayName,
        avatarUrl: updatedUser.avatarUrl,
        bio: updatedUser.bio,
      });
    }

    res.status(200).json({
      success: true,
      message: 'Cập nhật thông tin thành công',
      user: updatedUser.toJSON(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Lấy danh sách người dùng đã bị chặn bởi người dùng hiện tại
 */
export const getBlockedUsers = async (req, res, next) => {
  try {
    const me = await User.findById(req.user._id).populate(
      'blockedUsers',
      'username displayName avatarUrl bio lastSeen'
    );

    res.status(200).json({
      success: true,
      blockedUsers: me?.blockedUsers || [],
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Chặn một người dùng (Block user)
 */
export const blockUser = async (req, res, next) => {
  try {
    const { id: targetUserId } = req.params;

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({
        success: false,
        message: 'ID người dùng không hợp lệ.',
      });
    }

    if (targetUserId.toString() === req.user._id.toString()) {
      return res.status(400).json({
        success: false,
        message: 'Không thể tự chặn chính mình.',
      });
    }

    const targetUser = await User.findById(targetUserId);
    if (!targetUser) {
      return res.status(404).json({
        success: false,
        message: 'Người dùng không tồn tại.',
      });
    }

    await User.findByIdAndUpdate(req.user._id, {
      $addToSet: { blockedUsers: targetUser._id },
    });

    const io = req.app?.get('io');
    if (io) {
      io.to(`user:${req.user._id}`).emit('user:block-updated', {
        blockerId: req.user._id.toString(),
        targetUserId: targetUser._id.toString(),
        action: 'block',
      });
      io.to(`user:${targetUser._id}`).emit('user:block-updated', {
        blockerId: req.user._id.toString(),
        targetUserId: targetUser._id.toString(),
        action: 'block',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã chặn người dùng thành công.',
      isBlocked: true,
      isBlockedByMe: true,
      data: {
        targetUserId: targetUser._id,
        isBlockedByMe: true,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * Bỏ chặn một người dùng (Unblock user)
 */
export const unblockUser = async (req, res, next) => {
  try {
    const { id: targetUserId } = req.params;

    if (!isValidObjectId(targetUserId)) {
      return res.status(400).json({
        success: false,
        message: 'ID người dùng không hợp lệ.',
      });
    }

    await User.findByIdAndUpdate(req.user._id, {
      $pull: { blockedUsers: targetUserId },
    });

    const io = req.app?.get('io');
    if (io) {
      io.to(`user:${req.user._id}`).emit('user:block-updated', {
        blockerId: req.user._id.toString(),
        targetUserId: targetUserId.toString(),
        action: 'unblock',
      });
      io.to(`user:${targetUserId}`).emit('user:block-updated', {
        blockerId: req.user._id.toString(),
        targetUserId: targetUserId.toString(),
        action: 'unblock',
      });
    }

    res.status(200).json({
      success: true,
      message: 'Đã bỏ chặn người dùng.',
      isBlocked: false,
      isBlockedByMe: false,
      data: {
        targetUserId,
        isBlockedByMe: false,
      },
    });
  } catch (error) {
    next(error);
  }
};
