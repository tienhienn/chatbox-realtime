import { User } from '../models/User.js';
import { sendTokenCookie, clearTokenCookie } from '../utils/token.js';
import { resolveAutoLockExpiration } from '../services/antiSpam.service.js';

export const register = async (req, res, next) => {
  try {
    const { username, email, password, displayName } = req.body;

    // Kiểm tra trùng username
    const existingUsername = await User.findOne({ username });
    if (existingUsername) {
      return res.status(409).json({
        success: false,
        message: 'Tên đăng nhập đã tồn tại, vui lòng chọn tên khác.',
      });
    }

    // Kiểm tra trùng email
    const existingEmail = await User.findOne({ email });
    if (existingEmail) {
      return res.status(409).json({
        success: false,
        message: 'Email đã được đăng ký, vui lòng sử dụng email khác.',
      });
    }

    // Hash mật khẩu và lưu user vào MongoDB
    const passwordHash = await User.hashPassword(password);
    const user = await User.create({
      username,
      email,
      passwordHash,
      displayName,
    });

    // Phát hành HTTP-only cookie
    const token = sendTokenCookie(res, user);

    res.status(201).json({
      success: true,
      message: 'Đăng ký tài khoản thành công',
      user: user.toJSON(),
      token, // Trả kèm phục vụ integration test / API clients nếu cần
    });
  } catch (error) {
    next(error);
  }
};

export const login = async (req, res, next) => {
  try {
    const { login, password } = req.body;

    // Tìm kiếm bằng email hoặc username và nạp passwordHash
    const user = await User.findOne({
      $or: [{ email: login }, { username: login }],
    }).select('+passwordHash');

    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu không chính xác.',
      });
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản hoặc mật khẩu không chính xác.',
      });
    }

    await resolveAutoLockExpiration(user);

    if (user.accountStatus === 'suspended') {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: user.suspendedReason
          ? `Tài khoản của bạn đã bị khóa: ${user.suspendedReason}`
          : 'Tài khoản của bạn đã bị khóa bởi quản trị viên.',
      });
    }

    // Cập nhật lastSeen
    user.lastSeen = new Date();
    await user.save({ validateBeforeSave: false });

    // Phát hành HTTP-only cookie
    const token = sendTokenCookie(res, user);

    res.status(200).json({
      success: true,
      message: 'Đăng nhập thành công',
      user: user.toJSON(),
      token,
    });
  } catch (error) {
    next(error);
  }
};

export const logout = async (req, res, next) => {
  try {
    clearTokenCookie(res);
    res.status(200).json({
      success: true,
      message: 'Đăng xuất thành công',
    });
  } catch (error) {
    next(error);
  }
};

export const getMe = async (req, res, next) => {
  try {
    res.status(200).json({
      success: true,
      user: req.user.toJSON(),
      token: req.token || null,
    });
  } catch (error) {
    next(error);
  }
};

