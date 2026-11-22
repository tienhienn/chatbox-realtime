import crypto from 'crypto';
import { User } from '../models/User.js';
import { sendTokenCookie, clearTokenCookie } from '../utils/token.js';
import { resolveAutoLockExpiration } from '../services/antiSpam.service.js';
import { verifyGoogleIdToken, GoogleAuthError } from '../services/googleAuth.service.js';
import { sendOtpEmailViaBrevo, EmailDeliveryError } from '../services/email.service.js';
import { verifyTurnstileToken, TurnstileError } from '../services/turnstile.service.js';
import {
  reserveOtpSendQuota,
  recordSentMetric,
  createOtpChallenge,
  verifyOtpChallenge,
  consumeVerifiedOtpReset,
} from '../services/otp.service.js';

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

function validateStrongPassword(password) {
  if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
    return 'Mật khẩu mới phải có từ 8 đến 128 ký tự.';
  }
  if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
    return 'Mật khẩu mới phải bao gồm ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số.';
  }
  return null;
}

/**
 * POST /api/auth/change-password
 * Đổi mật khẩu khi đã đăng nhập (cho tài khoản đã có passwordHash).
 * Tăng tokenVersion để vô hiệu hóa các phiên cũ và giữ nguyên liên kết Google.
 */
export const changePassword = async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    if (!user.passwordHash) {
      return res.status(400).json({
        success: false,
        code: 'NO_LOCAL_PASSWORD',
        message:
          'Tài khoản này đăng nhập bằng Google và chưa có mật khẩu ChatWeb. Vui lòng dùng mục "Thiết lập mật khẩu ChatWeb".',
      });
    }

    if (typeof currentPassword !== 'string' || !currentPassword) {
      return res.status(400).json({ success: false, message: 'Vui lòng nhập mật khẩu hiện tại.' });
    }

    const isMatch = await user.comparePassword(currentPassword);
    if (!isMatch) {
      return res.status(401).json({ success: false, message: 'Mật khẩu hiện tại không chính xác.' });
    }

    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: strengthErr });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Mật khẩu mới không được trùng với mật khẩu hiện tại.',
      });
    }

    user.passwordHash = await User.hashPassword(newPassword);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    clearTokenCookie(res);

    res.status(200).json({
      success: true,
      requireRelogin: true,
      message: 'Đổi mật khẩu thành công. Vui lòng đăng nhập lại trên các thiết bị.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/set-password/request-otp
 * Gửi OTP tới email của tài khoản Google-only để xác minh trước khi thiết lập mật khẩu ChatWeb.
 */
export const requestSetPasswordOtp = async (req, res, next) => {
  try {
    const { turnstileToken } = req.body || {};
    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    if (user.passwordHash) {
      return res.status(400).json({
        success: false,
        code: 'PASSWORD_ALREADY_SET',
        message: 'Tài khoản đã có mật khẩu ChatWeb. Vui lòng dùng chức năng Đổi mật khẩu.',
      });
    }

    const customTurnstile = req.app?.get('turnstileVerifier') || null;
    await verifyTurnstileToken(turnstileToken, req.ip, { customVerifier: customTurnstile });

    const quota = await reserveOtpSendQuota({ email: user.email, ip: req.ip });
    if (!quota.allowed) {
      res.set('Retry-After', String(quota.retryAfterSeconds || 60));
      return res.status(quota.statusCode).json({
        success: false,
        code: quota.code,
        retryAfterSeconds: quota.retryAfterSeconds,
        message: quota.message,
      });
    }

    const { challengeId, otpCode } = await createOtpChallenge({
      userId: user._id,
      email: user.email,
      purpose: 'set_password',
    });

    try {
      const customSender = req.app?.get('emailSender') || null;
      await sendOtpEmailViaBrevo(
        {
          toEmail: user.email,
          toName: user.displayName || user.username,
          otpCode,
          purpose: 'set_password',
        },
        { customSender }
      );
      await recordSentMetric(quota.dayKey);
    } catch (mailErr) {
      await quota.rollback();
      throw mailErr;
    }

    res.status(200).json({
      success: true,
      challengeId,
      expiresInSeconds: 300,
      message: 'Mã OTP 6 chữ số đã được gửi tới email Google của bạn.',
    });
  } catch (error) {
    if (error instanceof TurnstileError || error instanceof EmailDeliveryError) {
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
 * POST /api/auth/set-password/confirm
 * Xác minh OTP và thiết lập mật khẩu cục bộ cho tài khoản Google-only (giữ nguyên Google Login).
 */
export const confirmSetPassword = async (req, res, next) => {
  try {
    const { challengeId, otp, newPassword } = req.body || {};
    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    if (user.passwordHash) {
      return res.status(400).json({
        success: false,
        code: 'PASSWORD_ALREADY_SET',
        message: 'Tài khoản đã có mật khẩu ChatWeb.',
      });
    }

    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: strengthErr });
    }

    const verified = await verifyOtpChallenge({
      challengeId,
      otpCode: otp,
      expectedUserId: user._id,
      purpose: 'set_password',
    });
    if (!verified.ok) {
      return res.status(verified.statusCode).json({
        success: false,
        code: verified.code,
        remainingAttempts: verified.remainingAttempts,
        message: verified.message,
      });
    }

    const consumed = await consumeVerifiedOtpReset({
      challengeId,
      resetToken: verified.resetToken,
      purpose: 'set_password',
      expectedUserId: user._id,
    });
    if (!consumed.ok) {
      return res.status(consumed.statusCode).json({
        success: false,
        code: consumed.code,
        message: consumed.message,
      });
    }

    const providers = new Set(Array.isArray(user.authProviders) ? user.authProviders : []);
    providers.add('local');
    if (user.googleSub) providers.add('google');

    user.passwordHash = await User.hashPassword(newPassword);
    user.authProviders = Array.from(providers);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    clearTokenCookie(res);

    res.status(200).json({
      success: true,
      requireRelogin: true,
      message: 'Thiết lập mật khẩu ChatWeb thành công. Bạn có thể đăng nhập bằng mật khẩu hoặc Google.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/forgot-password/request-otp
 * Yêu cầu gửi OTP khôi phục mật khẩu (Turnstile + Atomic Quota + Anti-enumeration).
 */
export const requestForgotPasswordOtp = async (req, res, next) => {
  try {
    const { email, turnstileToken } = req.body || {};
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập địa chỉ email hợp lệ.',
      });
    }

    const customTurnstile = req.app?.get('turnstileVerifier') || null;
    await verifyTurnstileToken(turnstileToken, req.ip, { customVerifier: customTurnstile });

    const quota = await reserveOtpSendQuota({ email: normalizedEmail, ip: req.ip });
    if (!quota.allowed) {
      res.set('Retry-After', String(quota.retryAfterSeconds || 60));
      return res.status(quota.statusCode).json({
        success: false,
        code: quota.code,
        retryAfterSeconds: quota.retryAfterSeconds,
        message: quota.message,
      });
    }

    const user = await User.findOne({ email: normalizedEmail }).select('+passwordHash +googleSub');
    if (user) {
      await resolveAutoLockExpiration(user);
    }

    // Không tiết lộ email có tồn tại hay đang bị khóa (anti-enumeration)
    if (!user || user.accountStatus === 'suspended') {
      // Giả lập độ trễ nhỏ tương đương tạo challenge để giảm timing side-channel
      await new Promise((resolve) => setTimeout(resolve, 60 + crypto.randomInt(0, 40)));
      return res.status(200).json({
        success: true,
        challengeId: crypto.randomBytes(16).toString('hex'),
        expiresInSeconds: 300,
        message:
          'Nếu email tồn tại và đủ điều kiện trên ChatWeb, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn.',
      });
    }

    const { challengeId, otpCode } = await createOtpChallenge({
      userId: user._id,
      email: normalizedEmail,
      purpose: 'password_reset',
    });

    try {
      const customSender = req.app?.get('emailSender') || null;
      await sendOtpEmailViaBrevo(
        {
          toEmail: normalizedEmail,
          toName: user.displayName || user.username,
          otpCode,
          purpose: 'password_reset',
        },
        { customSender }
      );
      await recordSentMetric(quota.dayKey);
    } catch (mailErr) {
      await quota.rollback();
      throw mailErr;
    }

    res.status(200).json({
      success: true,
      challengeId,
      expiresInSeconds: 300,
      isGoogleOnlyAccount: !user.passwordHash && Boolean(user.googleSub),
      message:
        'Nếu email tồn tại và đủ điều kiện trên ChatWeb, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn.',
    });
  } catch (error) {
    if (error instanceof TurnstileError || error instanceof EmailDeliveryError) {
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
 * POST /api/auth/forgot-password/verify-otp
 */
export const verifyForgotPasswordOtp = async (req, res, next) => {
  try {
    const { challengeId, otp } = req.body || {};
    const verified = await verifyOtpChallenge({
      challengeId,
      otpCode: otp,
      purpose: 'password_reset',
    });

    if (!verified.ok) {
      return res.status(verified.statusCode).json({
        success: false,
        code: verified.code,
        remainingAttempts: verified.remainingAttempts,
        message: verified.message,
      });
    }

    res.status(200).json({
      success: true,
      challengeId,
      resetToken: verified.resetToken,
      message: 'Xác minh OTP thành công. Vui lòng đặt mật khẩu mới.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/forgot-password/reset
 * Đặt lại mật khẩu mới bằng challengeId + resetToken dùng một lần.
 */
export const resetForgotPassword = async (req, res, next) => {
  try {
    const { challengeId, resetToken, newPassword } = req.body || {};

    const strengthErr = validateStrongPassword(newPassword);
    if (strengthErr) {
      return res.status(400).json({ success: false, code: 'WEAK_PASSWORD', message: strengthErr });
    }

    const consumed = await consumeVerifiedOtpReset({
      challengeId,
      resetToken,
      purpose: 'password_reset',
    });
    if (!consumed.ok) {
      return res.status(consumed.statusCode).json({
        success: false,
        code: consumed.code,
        message: consumed.message,
      });
    }

    const user = await User.findById(consumed.challenge.userId).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    await resolveAutoLockExpiration(user);
    if (user.accountStatus === 'suspended') {
      return res.status(403).json({
        success: false,
        code: 'ACCOUNT_SUSPENDED',
        message: 'Tài khoản này đang bị khóa bởi quản trị viên.',
      });
    }

    const providers = new Set(Array.isArray(user.authProviders) ? user.authProviders : []);
    providers.add('local');
    if (user.googleSub) providers.add('google');

    user.passwordHash = await User.hashPassword(newPassword);
    user.authProviders = Array.from(providers);
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    // Không tự động đặt user.emailVerified = true cho tài khoản local cũ chưa xác minh
    await user.save();

    clearTokenCookie(res);

    res.status(200).json({
      success: true,
      message: 'Đặt lại mật khẩu thành công. Vui lòng đăng nhập bằng mật khẩu mới.',
    });
  } catch (error) {
    next(error);
  }
};

