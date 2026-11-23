import express from 'express';
import rateLimit from 'express-rate-limit';
import {
  register,
  login,
  logout,
  getMe,
  googleAuth,
  linkGoogleAccount,
  unlinkGoogleAccount,
  changePassword,
  requestSetPasswordOtp,
  confirmSetPassword,
  requestForgotPasswordOtp,
  verifyForgotPasswordOtp,
  resetForgotPassword,
  requestEmailLinkOtp,
  confirmEmailLinkOtp,
  unlinkEmailAccount,
} from '../controllers/auth.controller.js';
import { protect } from '../middleware/auth.js';
import { validateRegister, validateLogin } from '../middleware/validate.js';
import { env } from '../config/env.js';

const router = express.Router();

function formatRateLimitMessage(retryAfterSeconds) {
  if (retryAfterSeconds >= 60) {
    const mins = Math.ceil(retryAfterSeconds / 60);
    return `Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ${mins} phút.`;
  }
  return `Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ${retryAfterSeconds} giây.`;
}

function buildRateLimitHandler(customMessageFn) {
  return (req, res, next, options) => {
    const resetTimeMs = req.rateLimit?.resetTime
      ? new Date(req.rateLimit.resetTime).getTime()
      : Date.now() + options.windowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((resetTimeMs - Date.now()) / 1000));
    res.set('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      success: false,
      code: 'RATE_LIMITED',
      retryAfterSeconds,
      message: customMessageFn(retryAfterSeconds),
    });
  };
}

const shouldSkipRateLimit = () => env.isTest && process.env.TEST_RATE_LIMIT !== 'true';

// 1. Limiter IP rộng cho đăng nhập: chỉ đếm các lần thất bại để tránh khóa nhầm khi dùng chung Wi-Fi
const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => Number(process.env.LOGIN_IP_MAX_FAILURES || 100),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip,
  skip: shouldSkipRateLimit,
  handler: buildRateLimitHandler(formatRateLimitMessage),
});

// 2. Limiter chặt theo (IP + định danh đăng nhập): chống brute-force từng tài khoản (kể cả Admin, không miễn trừ)
const loginAccountIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => Number(process.env.LOGIN_ACCOUNT_MAX_FAILURES || 10),
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => {
    const identifier = String(req.body?.login || '').trim().toLowerCase().slice(0, 100);
    return `${req.ip}:${identifier || 'anonymous'}`;
  },
  skip: shouldSkipRateLimit,
  handler: buildRateLimitHandler(formatRateLimitMessage),
});

// 3. Limiter riêng cho đăng ký tài khoản
const registerLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => Number(process.env.REGISTER_IP_MAX || 20),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip,
  skip: shouldSkipRateLimit,
  handler: buildRateLimitHandler(
    (sec) =>
      `Bạn đã gửi quá nhiều yêu cầu đăng ký. Vui lòng thử lại sau ${Math.max(
        1,
        Math.ceil(sec / 60)
      )} phút.`
  ),
});

// 4. Limiter riêng cho Google Authentication (tách khỏi bộ đếm mật khẩu)
const googleAuthLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => Number(process.env.GOOGLE_AUTH_IP_MAX || 40),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip,
  skip: shouldSkipRateLimit,
  handler: buildRateLimitHandler(
    (sec) =>
      `Bạn đã thử xác thực Google quá nhiều lần. Vui lòng thử lại sau ${Math.max(
        1,
        Math.ceil(sec / 60)
      )} phút.`
  ),
});

// 5. Limiter riêng cho OTP & Đổi/Khôi phục mật khẩu (tách khỏi login & TURN)
const otpActionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: () => Number(process.env.OTP_ACTION_IP_MAX || 30),
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.ip,
  skip: shouldSkipRateLimit,
  handler: buildRateLimitHandler(
    (sec) =>
      `Bạn đã gửi quá nhiều yêu cầu xác minh mật khẩu. Vui lòng thử lại sau ${Math.max(
        1,
        Math.ceil(sec / 60)
      )} phút.`
  ),
});

router.post('/register', registerLimiter, validateRegister, register);
router.post('/login', loginIpLimiter, loginAccountIpLimiter, validateLogin, login);
router.post('/google', googleAuthLimiter, googleAuth);
router.post('/google/link', protect, googleAuthLimiter, linkGoogleAccount);
router.post('/google/unlink', protect, googleAuthLimiter, unlinkGoogleAccount);
router.post('/change-password', protect, otpActionLimiter, changePassword);
router.post('/set-password/request-otp', protect, otpActionLimiter, requestSetPasswordOtp);
router.post('/set-password/confirm', protect, otpActionLimiter, confirmSetPassword);
router.post('/forgot-password/request-otp', otpActionLimiter, requestForgotPasswordOtp);
router.post('/forgot-password/verify-otp', otpActionLimiter, verifyForgotPasswordOtp);
router.post('/forgot-password/reset', otpActionLimiter, resetForgotPassword);
router.post('/email/request-otp', protect, otpActionLimiter, requestEmailLinkOtp);
router.post('/email/confirm', protect, otpActionLimiter, confirmEmailLinkOtp);
router.post('/email/unlink', protect, otpActionLimiter, unlinkEmailAccount);
router.post('/logout', logout);
router.get('/me', protect, getMe);

export default router;
