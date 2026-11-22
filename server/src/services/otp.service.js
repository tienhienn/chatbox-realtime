import crypto from 'crypto';
import { OtpChallenge } from '../models/OtpChallenge.js';
import { OtpQuotaCounter } from '../models/OtpQuotaCounter.js';
import { getVietnamDayKey } from './callPolicy.service.js';
import { env } from '../config/env.js';

const OTP_TTL_MS = 5 * 60 * 1000; // 5 phút
const OTP_MAX_ATTEMPTS = 5;
const RESEND_COOLDOWN_MS = 60 * 1000; // 60 giây
const EMAIL_HOURLY_LIMIT = 3;
const IP_HOURLY_LIMIT = 5;
const GLOBAL_DAILY_LIMIT = 30;

function getOtpHmacSecret() {
  return (process.env.OTP_HMAC_SECRET || env.JWT_SECRET).trim();
}

export function hashOtpValue(challengeId, otpCode) {
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(`chatweb-otp-v1:${challengeId}:${String(otpCode).trim()}`)
    .digest('hex');
}

export function hashIdentifier(value) {
  return crypto
    .createHmac('sha256', getOtpHmacSecret())
    .update(String(value || '').trim().toLowerCase())
    .digest('hex')
    .slice(0, 32);
}

export function hashResetToken(token) {
  return crypto.createHash('sha256').update(String(token || '')).digest('hex');
}

function getVietnamHourKey(date = new Date()) {
  const vnTime = new Date(date.getTime() + 7 * 60 * 60 * 1000);
  return vnTime.toISOString().slice(0, 13); // YYYY-MM-DDTHH
}

function getDailyStatsKey(dayKey) {
  return `otp:stats:day:${dayKey}`;
}

async function ensureCounterDoc(key, expiresAt) {
  await OtpQuotaCounter.updateOne(
    { key },
    {
      $setOnInsert: {
        key,
        count: 0,
        blockedCount: 0,
        lastSentAt: null,
        expiresAt,
      },
    },
    { upsert: true }
  );
}

async function recordBlockedMetric(dayKey, counterKey = null) {
  const statsKey = getDailyStatsKey(dayKey);
  const statsExpire = new Date(Date.now() + 90 * 24 * 3600 * 1000);
  await OtpQuotaCounter.updateOne(
    { key: statsKey },
    {
      $setOnInsert: { key: statsKey, count: 0, expiresAt: statsExpire },
      $inc: { blockedCount: 1 },
    },
    { upsert: true }
  );
  if (counterKey) {
    await OtpQuotaCounter.updateOne({ key: counterKey }, { $inc: { blockedCount: 1 } });
  }
}

export async function recordSentMetric(dayKey) {
  const statsKey = getDailyStatsKey(dayKey);
  const statsExpire = new Date(Date.now() + 90 * 24 * 3600 * 1000);
  await OtpQuotaCounter.updateOne(
    { key: statsKey },
    {
      $setOnInsert: { key: statsKey, blockedCount: 0, expiresAt: statsExpire },
      $inc: { count: 1 },
      $set: { lastSentAt: new Date() },
    },
    { upsert: true }
  );
}

/**
 * Kiểm tra và giữ chỗ nguyên tử (atomic) toàn bộ hạn mức gửi OTP trong MongoDB:
 * - Cooldown 60s giữa 2 lần gửi cùng email
 * - Tối đa 3 yêu cầu/giờ theo email
 * - Tối đa 5 yêu cầu/giờ theo IP
 * - Tối đa 30 email OTP/ngày toàn hệ thống (theo ngày Asia/Ho_Chi_Minh)
 */
export async function reserveOtpSendQuota({ email, ip }) {
  const now = new Date();
  const dayKey = getVietnamDayKey(now);
  const hourKey = getVietnamHourKey(now);
  const emailHash = hashIdentifier(email);
  const ipHash = hashIdentifier(ip || 'unknown');

  const cooldownKey = `otp:cooldown:email:${emailHash}`;
  const emailHourlyKey = `otp:email:${emailHash}:h:${hourKey}`;
  const ipHourlyKey = `otp:ip:${ipHash}:h:${hourKey}`;
  const globalDailyKey = `otp:global:d:${dayKey}`;

  const hourExpire = new Date(now.getTime() + 2 * 3600 * 1000);
  const dayExpire = new Date(now.getTime() + 48 * 3600 * 1000);

  await Promise.all([
    ensureCounterDoc(cooldownKey, hourExpire),
    ensureCounterDoc(emailHourlyKey, hourExpire),
    ensureCounterDoc(ipHourlyKey, hourExpire),
    ensureCounterDoc(globalDailyKey, dayExpire),
  ]);

  // 1. Cooldown 60 giây cho cùng email
  const cooldownCutoff = new Date(now.getTime() - RESEND_COOLDOWN_MS);
  const cooldownDoc = await OtpQuotaCounter.findOneAndUpdate(
    {
      key: cooldownKey,
      $or: [{ lastSentAt: null }, { lastSentAt: { $lte: cooldownCutoff } }],
    },
    { $set: { lastSentAt: now } },
    { new: true }
  );
  if (!cooldownDoc) {
    await recordBlockedMetric(dayKey, cooldownKey);
    return {
      allowed: false,
      statusCode: 429,
      code: 'OTP_COOLDOWN',
      retryAfterSeconds: 60,
      message: 'Vui lòng chờ ít nhất 60 giây trước khi yêu cầu gửi lại mã OTP.',
    };
  }

  // 2. Giới hạn 5 yêu cầu/giờ theo IP
  const ipDoc = await OtpQuotaCounter.findOneAndUpdate(
    { key: ipHourlyKey, count: { $lt: IP_HOURLY_LIMIT } },
    { $inc: { count: 1 }, $set: { lastSentAt: now } },
    { new: true }
  );
  if (!ipDoc) {
    await recordBlockedMetric(dayKey, ipHourlyKey);
    return {
      allowed: false,
      statusCode: 429,
      code: 'OTP_IP_RATE_LIMIT',
      retryAfterSeconds: 3600,
      message: 'IP của bạn đã gửi quá nhiều yêu cầu OTP. Vui lòng thử lại sau 1 giờ.',
    };
  }

  // 3. Giới hạn 3 yêu cầu/giờ theo email
  const emailDoc = await OtpQuotaCounter.findOneAndUpdate(
    { key: emailHourlyKey, count: { $lt: EMAIL_HOURLY_LIMIT } },
    { $inc: { count: 1 }, $set: { lastSentAt: now } },
    { new: true }
  );
  if (!emailDoc) {
    // Hoàn lại slot IP vì chưa gửi email
    await OtpQuotaCounter.updateOne({ key: ipHourlyKey, count: { $gt: 0 } }, { $inc: { count: -1 } });
    await recordBlockedMetric(dayKey, emailHourlyKey);
    return {
      allowed: false,
      statusCode: 429,
      code: 'OTP_EMAIL_RATE_LIMIT',
      retryAfterSeconds: 3600,
      message: 'Email này đã yêu cầu OTP quá số lần cho phép trong 1 giờ. Vui lòng thử lại sau.',
    };
  }

  // 4. Giới hạn 30 email OTP/ngày toàn hệ thống (bảo vệ quota miễn phí Brevo)
  const dailyLimit = Number(process.env.OTP_GLOBAL_DAILY_LIMIT || GLOBAL_DAILY_LIMIT);
  const globalDoc = await OtpQuotaCounter.findOneAndUpdate(
    { key: globalDailyKey, count: { $lt: dailyLimit } },
    { $inc: { count: 1 }, $set: { lastSentAt: now } },
    { new: true }
  );
  if (!globalDoc) {
    await Promise.all([
      OtpQuotaCounter.updateOne({ key: ipHourlyKey, count: { $gt: 0 } }, { $inc: { count: -1 } }),
      OtpQuotaCounter.updateOne({ key: emailHourlyKey, count: { $gt: 0 } }, { $inc: { count: -1 } }),
      recordBlockedMetric(dayKey, globalDailyKey),
    ]);
    return {
      allowed: false,
      statusCode: 429,
      code: 'OTP_GLOBAL_DAILY_LIMIT',
      retryAfterSeconds: 3600,
      message: 'Hệ thống đã chạm hạn mức gửi OTP trong ngày. Vui lòng thử lại vào ngày mai.',
    };
  }

  return {
    allowed: true,
    dayKey,
    rollback: async () => {
      await Promise.all([
        OtpQuotaCounter.updateOne({ key: globalDailyKey, count: { $gt: 0 } }, { $inc: { count: -1 } }),
        OtpQuotaCounter.updateOne({ key: emailHourlyKey, count: { $gt: 0 } }, { $inc: { count: -1 } }),
        OtpQuotaCounter.updateOne({ key: ipHourlyKey, count: { $gt: 0 } }, { $inc: { count: -1 } }),
        OtpQuotaCounter.updateOne({ key: cooldownKey }, { $set: { lastSentAt: null } }),
      ]);
    },
  };
}

/**
 * Tạo thử thách OTP 6 chữ số mới (chỉ lưu HMAC, vô hiệu hóa các challenge cũ chưa dùng của user+purpose)
 */
export async function createOtpChallenge({ userId, email, purpose }) {
  const challengeId = crypto.randomBytes(16).toString('hex');
  const otpCode = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  const otpHmac = hashOtpValue(challengeId, otpCode);
  const expiresAt = new Date(Date.now() + OTP_TTL_MS);

  // Vô hiệu hóa các challenge chưa tiêu thụ trước đó cho cùng user & mục đích
  await OtpChallenge.updateMany(
    { userId, purpose, consumedAt: null },
    { $set: { consumedAt: new Date() } }
  );

  await OtpChallenge.create({
    challengeId,
    userId,
    email: String(email).trim().toLowerCase(),
    purpose,
    otpHmac,
    attempts: 0,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAt,
  });

  return { challengeId, otpCode, expiresAt };
}

/**
 * Xác minh mã OTP 6 chữ số (tối đa 5 lần sai, hết hạn sau 5 phút, cấp resetToken 1 lần)
 */
export async function verifyOtpChallenge({ challengeId, otpCode, expectedUserId = null, purpose = null }) {
  const safeId = String(challengeId || '').trim();
  const safeOtp = String(otpCode || '').trim();

  if (!safeId || !/^\d{6}$/.test(safeOtp)) {
    return { ok: false, statusCode: 400, code: 'OTP_INVALID_FORMAT', message: 'Mã OTP phải gồm đúng 6 chữ số.' };
  }

  const now = new Date();
  const challenge = await OtpChallenge.findOne({ challengeId: safeId });
  if (!challenge) {
    return { ok: false, statusCode: 400, code: 'OTP_NOT_FOUND', message: 'Phiên xác minh OTP không hợp lệ hoặc đã hết hạn.' };
  }

  if (expectedUserId && String(challenge.userId) !== String(expectedUserId)) {
    return { ok: false, statusCode: 403, code: 'OTP_USER_MISMATCH', message: 'Phiên xác minh OTP không thuộc về tài khoản này.' };
  }

  if (purpose && challenge.purpose !== purpose) {
    return { ok: false, statusCode: 400, code: 'OTP_PURPOSE_MISMATCH', message: 'Mục đích xác minh OTP không hợp lệ.' };
  }

  if (challenge.consumedAt) {
    return { ok: false, statusCode: 400, code: 'OTP_ALREADY_USED', message: 'Mã OTP này đã được sử dụng. Vui lòng yêu cầu mã mới.' };
  }

  if (challenge.expiresAt <= now) {
    return { ok: false, statusCode: 400, code: 'OTP_EXPIRED', message: 'Mã OTP đã hết hạn (quá 5 phút). Vui lòng yêu cầu mã mới.' };
  }

  if (challenge.attempts >= challenge.maxAttempts) {
    return {
      ok: false,
      statusCode: 429,
      code: 'OTP_MAX_ATTEMPTS',
      message: 'Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu gửi lại mã mới.',
    };
  }

  const expectedHmac = hashOtpValue(challenge.challengeId, safeOtp);
  const a = Buffer.from(expectedHmac, 'hex');
  const b = Buffer.from(challenge.otpHmac, 'hex');
  const isMatch = a.length === b.length && crypto.timingSafeEqual(a, b);

  if (!isMatch) {
    const updated = await OtpChallenge.findOneAndUpdate(
      { challengeId: safeId, consumedAt: null, attempts: { $lt: challenge.maxAttempts } },
      { $inc: { attempts: 1 } },
      { new: true }
    );
    const remaining = Math.max(0, (updated?.maxAttempts || 5) - (updated?.attempts || 5));
    return {
      ok: false,
      statusCode: remaining === 0 ? 429 : 400,
      code: remaining === 0 ? 'OTP_MAX_ATTEMPTS' : 'OTP_INCORRECT',
      remainingAttempts: remaining,
      message:
        remaining === 0
          ? 'Bạn đã nhập sai OTP quá 5 lần. Vui lòng yêu cầu mã mới.'
          : `Mã OTP không chính xác. Bạn còn ${remaining} lần thử.`,
    };
  }

  // Đúng OTP -> cấp resetToken một lần gắn chặt với challengeId
  const resetToken = crypto.randomBytes(24).toString('hex');
  const resetTokenHash = hashResetToken(resetToken);

  const locked = await OtpChallenge.findOneAndUpdate(
    {
      challengeId: safeId,
      consumedAt: null,
      expiresAt: { $gt: now },
      attempts: { $lt: challenge.maxAttempts },
    },
    {
      $set: {
        verifiedAt: now,
        resetTokenHash,
      },
    },
    { new: true }
  );

  if (!locked) {
    return { ok: false, statusCode: 400, code: 'OTP_ALREADY_USED', message: 'Mã OTP không còn khả dụng.' };
  }

  return {
    ok: true,
    challenge: locked,
    resetToken,
  };
}

/**
 * Tiêu thụ challenge một lần duy nhất (chống race condition khi nhiều request đặt lại mật khẩu đồng thời)
 */
export async function consumeVerifiedOtpReset({ challengeId, resetToken, purpose = 'password_reset', expectedUserId = null }) {
  const safeId = String(challengeId || '').trim();
  const safeToken = String(resetToken || '').trim();
  if (!safeId || !safeToken) {
    return { ok: false, statusCode: 400, message: 'Thiếu thông tin xác minh đặt lại mật khẩu.' };
  }

  const now = new Date();
  const tokenHash = hashResetToken(safeToken);
  const query = {
    challengeId: safeId,
    purpose,
    resetTokenHash: tokenHash,
    consumedAt: null,
    expiresAt: { $gt: now },
  };
  if (expectedUserId) {
    query.userId = expectedUserId;
  }

  const consumed = await OtpChallenge.findOneAndUpdate(
    query,
    { $set: { consumedAt: now } },
    { new: true }
  );

  if (!consumed) {
    return {
      ok: false,
      statusCode: 400,
      code: 'OTP_RESET_INVALID_OR_USED',
      message: 'Phiên đặt lại mật khẩu không hợp lệ, đã hết hạn hoặc đã được sử dụng.',
    };
  }

  return { ok: true, challenge: consumed };
}

/**
 * Thống kê tổng hợp email OTP cho Admin Dashboard (tuyệt đối không lộ OTP, email hoặc secret)
 */
export async function getOtpStatsSummary() {
  const dayKey = getVietnamDayKey();
  const todayStatsKey = getDailyStatsKey(dayKey);
  const dailyLimit = Number(process.env.OTP_GLOBAL_DAILY_LIMIT || GLOBAL_DAILY_LIMIT);

  const [todayDoc, agg] = await Promise.all([
    OtpQuotaCounter.findOne({ key: todayStatsKey }).lean(),
    OtpQuotaCounter.aggregate([
      { $match: { key: { $regex: /^otp:stats:day:/ } } },
      {
        $group: {
          _id: null,
          totalSent: { $sum: '$count' },
          totalBlocked: { $sum: '$blockedCount' },
        },
      },
    ]),
  ]);

  const totals = agg[0] || { totalSent: 0, totalBlocked: 0 };

  return {
    todaySent: todayDoc?.count || 0,
    todayBlocked: todayDoc?.blockedCount || 0,
    totalSent: totals.totalSent || 0,
    totalBlocked: totals.totalBlocked || 0,
    dailyLimit,
  };
}
