import { verifyToken, clearTokenCookie } from '../utils/token.js';
import { User } from '../models/User.js';
import { resolveAutoLockExpiration } from '../services/antiSpam.service.js';

export const protect = async (req, res, next) => {
  try {
    let token = req.cookies?.token;

    // Hỗ trợ cả Authorization Bearer header (phục vụ test API / Postman)
    if (!token && req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Bạn chưa đăng nhập hoặc phiên làm việc đã hết hạn. Vui lòng đăng nhập.',
      });
    }

    let decoded;
    try {
      decoded = verifyToken(token);
    } catch (err) {
      return res.status(401).json({
        success: false,
        message: 'Mã xác thực không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.',
      });
    }

    const user = await User.findById(decoded.id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(401).json({
        success: false,
        message: 'Tài khoản liên kết với token này không còn tồn tại.',
      });
    }

    // Kiểm tra tokenVersion để vô hiệu hóa ngay mọi phiên cũ khi admin khóa tài khoản
    const currentVersion = user.tokenVersion || 0;
    const tokenVersion = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
    if (tokenVersion !== currentVersion) {
      clearTokenCookie(res);
      return res.status(401).json({
        success: false,
        code: 'TOKEN_REVOKED',
        message: 'Phiên đăng nhập đã bị vô hiệu hóa. Vui lòng đăng nhập lại.',
      });
    }

    // Tự động mở khóa nếu hết hạn tạm khóa tự động (không chạm khóa thủ công)
    await resolveAutoLockExpiration(user);

    // Chặn tài khoản đang bị khóa (suspended)
    if (user.accountStatus === 'suspended') {
      clearTokenCookie(res);
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: user.suspendedReason
          ? `Tài khoản của bạn đã bị khóa: ${user.suspendedReason}`
          : 'Tài khoản của bạn đã bị khóa bởi quản trị viên.',
      });
    }

    // Gắn user và token đã xác thực vào request object
    req.user = user;
    req.token = token;
    next();
  } catch (error) {
    next(error);
  }
};

/**
 * Middleware phân quyền RBAC: chỉ cho phép tài khoản có role === 'admin'
 */
export const requireAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'admin') {
    return res.status(403).json({
      success: false,
      code: 'FORBIDDEN_ADMIN',
      message: 'Bạn không có quyền truy cập chức năng quản trị.',
    });
  }
  next();
};
