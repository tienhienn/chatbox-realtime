import crypto from 'crypto';
import { User } from '../models/User.js';
import { sendTokenCookie, clearTokenCookie } from '../utils/token.js';
import { resolveAutoLockExpiration } from '../services/antiSpam.service.js';
import { verifyGoogleIdToken, GoogleAuthError } from '../services/googleAuth.service.js';
import {
  sendOtpEmailViaBrevo,
  sendSecurityNotificationEmailViaBrevo,
  EmailDeliveryError,
} from '../services/email.service.js';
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

    // Chỉ kiểm tra trùng email khi người dùng có cung cấp email
    if (email) {
      const existingEmail = await User.findOne({ email });
      if (existingEmail) {
        return res.status(409).json({
          success: false,
          message: 'Email đã được đăng ký, vui lòng sử dụng email khác.',
        });
      }
    }

    // Hash mật khẩu và lưu user vào MongoDB (không tự gán email giả nếu không có email)
    const passwordHash = await User.hashPassword(password);
    const userPayload = {
      username,
      passwordHash,
      displayName: displayName || username,
      authProviders: ['local'],
      emailVerified: false,
    };
    if (email) {
      userPayload.email = email;
    }

    let user;
    try {
      user = await User.create(userPayload);
    } catch (createErr) {
      if (createErr?.code === 11000) {
        const dupField = Object.keys(createErr.keyPattern || createErr.keyValue || {})[0];
        return res.status(409).json({
          success: false,
          message:
            dupField === 'email'
              ? 'Email đã được đăng ký, vui lòng sử dụng email khác.'
              : 'Tên đăng nhập đã tồn tại, vui lòng chọn tên khác.',
        });
      }
      throw createErr;
    }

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

    if (!user.email || !user.emailVerified) {
      return res.status(400).json({
        success: false,
        code: 'EMAIL_NOT_VERIFIED_FOR_PASSWORD',
        message: 'Vui lòng liên kết và xác minh email trước khi thiết lập mật khẩu.',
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

    // Chỉ gửi OTP reset password đến email đã được liên kết và xác minh từ trước (anti-enumeration)
    if (!user || user.accountStatus === 'suspended' || !user.emailVerified) {
      // Giả lập độ trễ nhỏ tương đương tạo challenge để giảm timing side-channel
      await new Promise((resolve) => setTimeout(resolve, 60 + crypto.randomInt(0, 40)));
      return res.status(200).json({
        success: true,
        challengeId: crypto.randomBytes(16).toString('hex'),
        expiresInSeconds: 300,
        message:
          'Nếu email đã được liên kết và xác minh trên ChatWeb, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn. Nếu tài khoản chưa có email xác minh, bạn có thể đăng nhập bằng Google (nếu đã liên kết).',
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

/**
 * Xác thực lại danh tính trước khi thay đổi/liên kết/hủy liên kết email khôi phục.
 * Hỗ trợ mật khẩu hiện tại (nếu có passwordHash) hoặc Google re-auth (nếu có googleSub).
 */
async function verifyReauthForEmailAction(user, { currentPassword, googleIdToken }, req) {
  if (user.passwordHash) {
    if (typeof currentPassword === 'string' && currentPassword) {
      const ok = await user.comparePassword(currentPassword);
      if (!ok) {
        return { ok: false, statusCode: 401, message: 'Mật khẩu hiện tại không chính xác.' };
      }
      return { ok: true };
    }
    if (user.googleSub && typeof googleIdToken === 'string' && googleIdToken) {
      const customVerifier = req.app?.get('googleTokenVerifier') || null;
      const payload = await verifyGoogleIdToken(googleIdToken, { customVerifier });
      if (payload.sub !== user.googleSub) {
        return {
          ok: false,
          statusCode: 403,
          message: 'Tài khoản Google xác thực không khớp với tài khoản đã liên kết.',
        };
      }
      return { ok: true };
    }
    return {
      ok: false,
      statusCode: 400,
      message: 'Vui lòng nhập mật khẩu hiện tại để xác thực danh tính.',
    };
  }

  if (user.googleSub) {
    if (typeof googleIdToken !== 'string' || !googleIdToken) {
      return {
        ok: false,
        statusCode: 400,
        message: 'Vui lòng xác thực lại bằng tài khoản Google đã liên kết.',
      };
    }
    const customVerifier = req.app?.get('googleTokenVerifier') || null;
    const payload = await verifyGoogleIdToken(googleIdToken, { customVerifier });
    if (payload.sub !== user.googleSub) {
      return {
        ok: false,
        statusCode: 403,
        message: 'Tài khoản Google xác thực không khớp với tài khoản đã liên kết.',
      };
    }
    return { ok: true };
  }

  return {
    ok: false,
    statusCode: 400,
    message: 'Không tìm thấy phương thức xác thực lại hợp lệ cho tài khoản này.',
  };
}

/**
 * POST /api/auth/email/request-otp
 * Gửi mã OTP 6 chữ số tới email mới để liên kết hoặc đổi email khôi phục.
 */
export const requestEmailLinkOtp = async (req, res, next) => {
  try {
    const { email, currentPassword, googleIdToken, turnstileToken } = req.body || {};
    const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng nhập địa chỉ email hợp lệ.',
      });
    }

    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    if (user.email === normalizedEmail && user.emailVerified) {
      return res.status(400).json({
        success: false,
        code: 'EMAIL_ALREADY_VERIFIED',
        message: 'Email này đã được liên kết và xác minh trên tài khoản của bạn.',
      });
    }

    const reauth = await verifyReauthForEmailAction(
      user,
      { currentPassword, googleIdToken },
      req
    );
    if (!reauth.ok) {
      return res.status(reauth.statusCode).json({
        success: false,
        message: reauth.message,
      });
    }

    const otherOwner = await User.findOne({
      email: normalizedEmail,
      _id: { $ne: user._id },
    });
    if (otherOwner) {
      return res.status(409).json({
        success: false,
        code: 'EMAIL_IN_USE',
        message: 'Email này đã được sử dụng bởi một tài khoản ChatWeb khác.',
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

    const purpose = user.email && user.emailVerified ? 'change_email' : 'link_email';
    const { challengeId, otpCode } = await createOtpChallenge({
      userId: user._id,
      email: normalizedEmail,
      purpose,
    });

    try {
      const customSender = req.app?.get('emailSender') || null;
      await sendOtpEmailViaBrevo(
        {
          toEmail: normalizedEmail,
          toName: user.displayName || user.username,
          otpCode,
          purpose,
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
      purpose,
      expiresInSeconds: 300,
      message: 'Mã OTP 6 chữ số đã được gửi tới email bạn muốn liên kết.',
    });
  } catch (error) {
    if (
      error instanceof GoogleAuthError ||
      error instanceof TurnstileError ||
      error instanceof EmailDeliveryError
    ) {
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
 * POST /api/auth/email/confirm
 * Xác minh OTP và gắn email mới vào tài khoản (emailVerified = true).
 * Vô hiệu hóa token cũ (tăng tokenVersion) khi thay đổi từ email đã xác minh trước đó.
 */
export const confirmEmailLinkOtp = async (req, res, next) => {
  try {
    const { challengeId, otp } = req.body || {};
    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    let verified = await verifyOtpChallenge({
      challengeId,
      otpCode: otp,
      expectedUserId: user._id,
      purpose: 'link_email',
    });
    let matchedPurpose = 'link_email';
    if (!verified.ok && verified.code === 'OTP_INVALID_OR_EXPIRED') {
      const retryChange = await verifyOtpChallenge({
        challengeId,
        otpCode: otp,
        expectedUserId: user._id,
        purpose: 'change_email',
      });
      if (retryChange.ok || retryChange.code !== 'OTP_INVALID_OR_EXPIRED') {
        verified = retryChange;
        matchedPurpose = 'change_email';
      }
    }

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
      purpose: matchedPurpose,
      expectedUserId: user._id,
    });
    if (!consumed.ok) {
      return res.status(consumed.statusCode).json({
        success: false,
        code: consumed.code,
        message: consumed.message,
      });
    }

    const targetEmail = consumed.challenge.email;
    const otherOwner = await User.findOne({
      email: targetEmail,
      _id: { $ne: user._id },
    });
    if (otherOwner) {
      return res.status(409).json({
        success: false,
        code: 'EMAIL_IN_USE',
        message: 'Email này đã được sử dụng bởi một tài khoản ChatWeb khác.',
      });
    }

    const oldVerifiedEmail = user.email && user.emailVerified ? user.email : null;
    const isChangingEmail = Boolean(oldVerifiedEmail && oldVerifiedEmail !== targetEmail);

    user.email = targetEmail;
    user.emailVerified = true;
    user.emailLinkedAt = new Date();
    if (isChangingEmail) {
      user.tokenVersion = (user.tokenVersion || 0) + 1;
    }

    try {
      await user.save();
    } catch (saveErr) {
      if (saveErr?.code === 11000) {
        return res.status(409).json({
          success: false,
          code: 'EMAIL_IN_USE',
          message: 'Email này đã được sử dụng bởi một tài khoản ChatWeb khác.',
        });
      }
      throw saveErr;
    }

    // Cấp lại token mới cho phiên hiện tại (các phiên cũ ở thiết bị khác bị vô hiệu hóa nếu đổi email)
    const freshToken = isChangingEmail ? sendTokenCookie(res, user) : null;

    if (isChangingEmail) {
      const customSender = req.app?.get('emailSender') || null;
      sendSecurityNotificationEmailViaBrevo(
        {
          toEmail: oldVerifiedEmail,
          toName: user.displayName || user.username,
          subject: '[ChatWeb] Email khôi phục tài khoản vừa được thay đổi',
          title: 'Email khôi phục của bạn đã được thay đổi',
          message: `Tài khoản @${user.username} vừa thay đổi email khôi phục sang ${targetEmail}. Các phiên đăng nhập cũ đã được đăng xuất để bảo vệ tài khoản.`,
        },
        { customSender }
      ).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: isChangingEmail
        ? 'Đã thay đổi và xác minh email khôi phục mới thành công.'
        : 'Đã liên kết và xác minh email khôi phục thành công.',
      user: user.toJSON(),
      ...(freshToken ? { token: freshToken } : {}),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/auth/email/unlink
 * Hủy liên kết email khôi phục an toàn (cấm hủy nếu đây là phương án khôi phục/đăng nhập duy nhất).
 */
export const unlinkEmailAccount = async (req, res, next) => {
  try {
    const { currentPassword, googleIdToken } = req.body || {};
    const user = await User.findById(req.user._id).select('+passwordHash +googleSub');
    if (!user) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy tài khoản.' });
    }

    if (!user.email) {
      return res.status(400).json({
        success: false,
        message: 'Tài khoản hiện chưa liên kết email nào.',
      });
    }

    if (!user.googleSub) {
      return res.status(400).json({
        success: false,
        code: 'CANNOT_UNLINK_LAST_RECOVERY_METHOD',
        message:
          'Không thể hủy liên kết email vì đây là phương án khôi phục duy nhất khi tài khoản chưa liên kết Google.',
      });
    }

    if (!user.passwordHash) {
      return res.status(400).json({
        success: false,
        code: 'CANNOT_UNLINK_GOOGLE_PRIMARY_EMAIL',
        message:
          'Tài khoản chỉ dùng Google Login cần thiết lập mật khẩu ChatWeb trước khi hủy liên kết email.',
      });
    }

    const reauth = await verifyReauthForEmailAction(
      user,
      { currentPassword, googleIdToken },
      req
    );
    if (!reauth.ok) {
      return res.status(reauth.statusCode).json({
        success: false,
        message: reauth.message,
      });
    }

    const oldEmail = user.emailVerified ? user.email : null;
    user.email = undefined;
    user.emailVerified = false;
    user.emailLinkedAt = null;
    user.tokenVersion = (user.tokenVersion || 0) + 1;
    await user.save();

    const freshToken = sendTokenCookie(res, user);

    if (oldEmail) {
      const customSender = req.app?.get('emailSender') || null;
      sendSecurityNotificationEmailViaBrevo(
        {
          toEmail: oldEmail,
          toName: user.displayName || user.username,
          subject: '[ChatWeb] Email khôi phục đã được hủy liên kết',
          title: 'Email khôi phục đã bị gỡ khỏi tài khoản',
          message: `Email này vừa được hủy liên kết khỏi tài khoản @${user.username}. Bạn vẫn có thể đăng nhập bằng Google hoặc mật khẩu ChatWeb.`,
        },
        { customSender }
      ).catch(() => {});
    }

    res.status(200).json({
      success: true,
      message: 'Đã hủy liên kết email khôi phục.',
      user: user.toJSON(),
      token: freshToken,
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

