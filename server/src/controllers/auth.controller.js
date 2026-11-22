import crypto from 'crypto';
import { User } from '../models/User.js';
import { sendTokenCookie, clearTokenCookie } from '../utils/token.js';
import { resolveAutoLockExpiration } from '../services/antiSpam.service.js';
import { verifyGoogleIdToken, GoogleAuthError } from '../services/googleAuth.service.js';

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

    // Tìm kiếm bằng email hoặc username và nạp passwordHash + googleSub
    const user = await User.findOne({
      $or: [{ email: login }, { username: login }],
    }).select('+passwordHash +googleSub');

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

/**
 * Sinh username duy nhất, hợp lệ (chỉ a-z, 0-9, _) từ email/tên Google
 */
async function generateUniqueGoogleUsername(email, name) {
  const emailPrefix = String(email || '').split('@')[0] || '';
  const rawBase = (emailPrefix || name || 'user')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '');

  let base = rawBase.length >= 3 ? rawBase.slice(0, 22) : `cw_${rawBase || 'user'}`;
  if (base.length < 3) base = 'cw_user';

  for (let attempt = 0; attempt < 8; attempt++) {
    const suffix = attempt === 0 ? '' : `_${crypto.randomInt(1000, 9999)}`;
    const candidate = `${base.slice(0, 30 - suffix.length)}${suffix}`;
    // eslint-disable-next-line no-await-in-loop
    const exists = await User.exists({ username: candidate });
    if (!exists) return candidate;
  }

  return `cw_${crypto.randomBytes(5).toString('hex')}`;
}

/**
 * POST /api/auth/google
 * Xác minh Google ID Token và đăng nhập hoặc đăng ký nhanh tài khoản mới.
 * Bảo mật: KHÔNG tự động gộp vào tài khoản password trùng email khi chưa liên kết.
 */
export const googleAuth = async (req, res, next) => {
  try {
    const { idToken } = req.body || {};
    const customVerifier = req.app?.get('googleTokenVerifier') || null;
    const payload = await verifyGoogleIdToken(idToken, { customVerifier });

    // 1. Tìm tài khoản đã liên kết với Google sub này
    let user = await User.findOne({ googleSub: payload.sub }).select('+passwordHash +googleSub');
    let isNewUser = false;

    if (!user) {
      // 2. Kiểm tra xem email này đã có tài khoản ChatWeb truyền thống chưa
      const existingByEmail = await User.findOne({ email: payload.email }).select(
        '+passwordHash +googleSub'
      );
      if (existingByEmail) {
        // Trường hợp race condition khi 2 request đồng thời tạo cùng 1 Google user:
        // nếu tài khoản vừa được tạo đã gắn đúng googleSub này thì cho đăng nhập luôn
        if (existingByEmail.googleSub === payload.sub) {
          user = existingByEmail;
        } else {
          return res.status(409).json({
            success: false,
            code: 'EMAIL_EXISTS_UNLINKED',
            message:
              'Email này đã được đăng ký bằng mật khẩu trên ChatWeb. Vui lòng đăng nhập bằng mật khẩu và vào Hồ sơ cá nhân để liên kết tài khoản Google.',
          });
        }
      }
    }

    if (!user) {
      // 3. Đăng ký nhanh tài khoản Google mới (role mặc định 'user', không cấp đặc quyền)
      const username = await generateUniqueGoogleUsername(payload.email, payload.name);
      const displayName = payload.name || username;

      try {
        user = await User.create({
          username,
          email: payload.email,
          displayName,
          ...(payload.picture ? { avatarUrl: payload.picture } : {}),
          googleSub: payload.sub,
          authProviders: ['google'],
          emailVerified: true,
          googleLinkedAt: new Date(),
          role: 'user',
          accountStatus: 'active',
        });
        isNewUser = true;
      } catch (createErr) {
        // Xử lý race condition nếu 2 request Google Login đồng thời cho cùng 1 user
        if (createErr?.code === 11000) {
          const racedGoogleUser = await User.findOne({ googleSub: payload.sub }).select(
            '+passwordHash +googleSub'
          );
          if (racedGoogleUser) {
            user = racedGoogleUser;
            isNewUser = false;
          } else {
            return res.status(409).json({
              success: false,
              code: 'EMAIL_EXISTS_UNLINKED',
              message:
                'Email này đã được đăng ký trên ChatWeb. Vui lòng đăng nhập bằng mật khẩu và liên kết Google trong Hồ sơ.',
            });
          }
        } else {
          throw createErr;
        }
      }
    }

    // 4. Kiểm tra tự động mở khóa (nếu hết hạn tạm khóa) và chặn tài khoản bị khóa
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

    user.lastSeen = new Date();
    if (!user.emailVerified) {
      user.emailVerified = true;
    }
    await user.save({ validateBeforeSave: false });

    const token = sendTokenCookie(res, user);

    res.status(isNewUser ? 201 : 200).json({
      success: true,
      message: isNewUser ? 'Đăng ký bằng Google thành công' : 'Đăng nhập bằng Google thành công',
      isNewUser,
      user: user.toJSON(),
      token,
    });
  } catch (error) {
    if (error instanceof GoogleAuthError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    next(error);
  }
};

/**
 * POST /api/auth/google/link
 * Liên kết tài khoản Google vào tài khoản ChatWeb hiện tại (bắt buộc xác thực lại bằng mật khẩu).
 */
export const linkGoogleAccount = async (req, res, next) => {
  try {
    const { idToken, currentPassword } = req.body || {};
    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập mật khẩu hiện tại để xác thực trước khi liên kết Google.',
      });
    }

    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user || !user.passwordHash) {
      return res.status(400).json({
        success: false,
        message: 'Tài khoản chưa có mật khẩu cục bộ để xác thực liên kết.',
      });
    }

    const isPasswordValid = await user.comparePassword(currentPassword);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Mật khẩu hiện tại không chính xác.',
      });
    }

    const customVerifier = req.app?.get('googleTokenVerifier') || null;
    const payload = await verifyGoogleIdToken(idToken, { customVerifier });

    // Không cho phép 1 Google sub liên kết với nhiều tài khoản ChatWeb
    const otherOwner = await User.findOne({
      googleSub: payload.sub,
      _id: { $ne: user._id },
    });
    if (otherOwner) {
      return res.status(409).json({
        success: false,
        code: 'GOOGLE_ALREADY_LINKED',
        message: 'Tài khoản Google này đã được liên kết với một tài khoản ChatWeb khác.',
      });
    }

    if (user.googleSub && user.googleSub !== payload.sub) {
      return res.status(409).json({
        success: false,
        code: 'USER_ALREADY_LINKED_DIFFERENT_GOOGLE',
        message: 'Tài khoản của bạn đã liên kết với một tài khoản Google khác. Vui lòng hủy liên kết cũ trước.',
      });
    }

    const providers = new Set(Array.isArray(user.authProviders) ? user.authProviders : ['local']);
    providers.add('local');
    providers.add('google');

    user.googleSub = payload.sub;
    user.authProviders = Array.from(providers);
    user.googleLinkedAt = user.googleLinkedAt || new Date();
    if (user.email === payload.email) {
      user.emailVerified = true;
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: 'Đã liên kết tài khoản Google thành công.',
      user: user.toJSON(),
    });
  } catch (error) {
    if (error instanceof GoogleAuthError) {
      return res.status(error.statusCode).json({
        success: false,
        code: error.code,
        message: error.message,
      });
    }
    next(error);
  }
};

/**
 * POST /api/auth/google/unlink
 * Hủy liên kết tài khoản Google an toàn (bắt buộc còn mật khẩu cục bộ và xác thực lại).
 */
export const unlinkGoogleAccount = async (req, res, next) => {
  try {
    const { currentPassword } = req.body || {};
    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    if (!user.passwordHash) {
      return res.status(400).json({
        success: false,
        code: 'CANNOT_UNLINK_LAST_AUTH_METHOD',
        message:
          'Không thể hủy liên kết Google vì đây là phương thức đăng nhập duy nhất của tài khoản.',
      });
    }

    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập mật khẩu hiện tại để xác nhận hủy liên kết Google.',
      });
    }

    const isPasswordValid = await user.comparePassword(currentPassword);
    if (!isPasswordValid) {
      return res.status(401).json({
        success: false,
        message: 'Mật khẩu hiện tại không chính xác.',
      });
    }

    user.googleSub = undefined;
    user.googleLinkedAt = null;
    user.authProviders = (Array.isArray(user.authProviders) ? user.authProviders : ['local']).filter(
      (p) => p !== 'google'
    );
    if (!user.authProviders.includes('local')) {
      user.authProviders.push('local');
    }

    await user.save();

    res.status(200).json({
      success: true,
      message: 'Đã hủy liên kết tài khoản Google.',
      user: user.toJSON(),
    });
  } catch (error) {
    next(error);
  }
};

