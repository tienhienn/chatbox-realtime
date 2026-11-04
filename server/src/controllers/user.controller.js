import { User } from '../models/User.js';
import { isValidObjectId } from '../middleware/validate.js';

export const searchUsers = async (req, res, next) => {
  try {
    const { q } = req.query;
    if (!q || typeof q !== 'string' || q.trim().length === 0) {
      return res.status(200).json({
        success: true,
        users: [],
      });
    }

    const keyword = q.trim();
    const regex = new RegExp(keyword, 'i');

    // Tìm kiếm theo username, displayName hoặc email, loại trừ chính người dùng hiện tại
    const users = await User.find({
      _id: { $ne: req.user._id },
      $or: [{ username: regex }, { displayName: regex }, { email: regex }],
    })
      .limit(20)
      .select('username displayName avatarUrl bio lastSeen');

    res.status(200).json({
      success: true,
      count: users.length,
      users,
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
