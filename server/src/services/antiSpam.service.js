import crypto from 'crypto';
import { User } from '../models/User.js';
import { Message } from '../models/Message.js';
import { SpamRateWindow } from '../models/SpamRateWindow.js';
import { getSystemSettings } from './callPolicy.service.js';
import { forceDisconnectUser } from '../socket/socketHandler.js';

// Per-user async mutex để tuần tự hóa kiểm tra đồng thời từ nhiều tab/request trên cùng instance
const userLocks = new Map();

async function withUserLock(userIdStr, fn) {
  const prev = userLocks.get(userIdStr) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  userLocks.set(userIdStr, next);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (userLocks.get(userIdStr) === next) {
      userLocks.delete(userIdStr);
    }
  }
}

/**
 * Chuẩn hóa nội dung tin nhắn để phát hiện gửi trùng lặp hoặc gần giống liên tục
 */
function buildContentFingerprint(content = '', type = 'text', attachments = []) {
  const trimmed = String(content || '').trim();
  if (trimmed.length >= 2) {
    const normalized = trimmed
      .toLowerCase()
      .replace(/\s+/g, ' ')
      .replace(/[!?.~,;:'"()\[\]{}]+$/g, '');
    return crypto.createHash('sha1').update(`${type}:${normalized}`).digest('hex').slice(0, 16);
  }
  if (Array.isArray(attachments) && attachments.length > 0) {
    const attSig = attachments.map((a) => `${a.filename || ''}:${a.size || 0}`).join('|');
    return crypto.createHash('sha1').update(`att:${attSig}`).digest('hex').slice(0, 16);
  }
  return '';
}

/**
 * Tự động mở khóa nếu tài khoản đang bị tạm khóa tự động và đã hết hạn.
 * Tuyệt đối KHÔNG mở khóa tài khoản bị admin khóa thủ công (autoSuspendedUntil === null).
 */
export async function resolveAutoLockExpiration(user) {
  if (!user) return user;
  const now = new Date();
  let changed = false;

  if (
    user.accountStatus === 'suspended' &&
    user.autoSuspendedUntil &&
    user.autoSuspendedUntil <= now
  ) {
    user.accountStatus = 'active';
    user.autoSuspendedUntil = null;
    user.suspendedAt = null;
    user.suspendedReason = '';
    changed = true;
  }

  if (
    user.messagingPermission === 'restricted' &&
    user.messageRestrictedUntil &&
    user.messageRestrictedUntil <= now
  ) {
    user.messagingPermission = 'normal';
    user.messageRestrictedUntil = null;
    changed = true;
  }

  if (
    user.messagingPermission === 'trusted_tester' &&
    user.trustedTesterExpiresAt &&
    user.trustedTesterExpiresAt <= now
  ) {
    user.messagingPermission = 'normal';
    user.trustedTesterExpiresAt = null;
    changed = true;
  }

  if (changed) {
    await user.save({ validateBeforeSave: false });
  }
  return user;
}

/**
 * Kiểm tra & ghi nhận tốc độ gửi tin nhắn theo userId (áp dụng cho cả REST và Socket.IO)
 */
export async function checkAndRecordMessageSend({
  userId,
  conversationId,
  content = '',
  type = 'text',
  attachments = [],
  clientTempId = null,
  io = null,
}) {
  const userIdStr = String(userId);
  const convIdStr = String(conversationId);

  // 1. Nếu là retry cùng clientTempId đã lưu trong DB -> không tính là spam
  if (typeof clientTempId === 'string' && clientTempId.trim().length > 0) {
    const existing = await Message.exists({
      conversationId: convIdStr,
      senderId: userIdStr,
      clientTempId: clientTempId.trim(),
    });
    if (existing) {
      return { allowed: true, isIdempotentRetry: true };
    }
  }

  return withUserLock(userIdStr, async () => {
    const [freshUser, settings] = await Promise.all([
      User.findById(userIdStr),
      getSystemSettings(),
    ]);

    if (!freshUser) {
      return {
        allowed: false,
        code: 'UNAUTHORIZED',
        statusCode: 401,
        message: 'Tài khoản không tồn tại.',
      };
    }

    await resolveAutoLockExpiration(freshUser);
    const nowMs = Date.now();
    const nowDate = new Date(nowMs);

    // 2. Tài khoản đang bị khóa toàn bộ
    if (freshUser.accountStatus === 'suspended') {
      const retryAfterSeconds = freshUser.autoSuspendedUntil
        ? Math.max(1, Math.ceil((freshUser.autoSuspendedUntil.getTime() - nowMs) / 1000))
        : null;
      return {
        allowed: false,
        code: 'ACCOUNT_SUSPENDED',
        statusCode: 403,
        retryAfterSeconds,
        message: freshUser.suspendedReason || 'Tài khoản của bạn đã bị khóa.',
      };
    }

    // 3. Tài khoản đang bị hạn chế quyền nhắn tin (restricted)
    if (freshUser.messagingPermission === 'restricted') {
      const untilMs = freshUser.messageRestrictedUntil?.getTime() || null;
      const retryAfterSeconds = untilMs ? Math.max(1, Math.ceil((untilMs - nowMs) / 1000)) : null;
      return {
        allowed: false,
        code: 'MESSAGE_RESTRICTED',
        statusCode: 429,
        retryAfterSeconds,
        restrictedUntil: freshUser.messageRestrictedUntil || null,
        message: retryAfterSeconds
          ? `Tài khoản của bạn tạm thời bị hạn chế do gửi quá nhiều tin nhắn. Vui lòng thử lại sau ${Math.ceil(
              retryAfterSeconds / 60
            )} phút.`
          : 'Tài khoản của bạn đang bị hạn chế quyền nhắn tin.',
      };
    }

    // 4. Tài khoản đang trong thời gian cooldown 30 giây
    if (freshUser.spamCooldownUntil && freshUser.spamCooldownUntil.getTime() > nowMs) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((freshUser.spamCooldownUntil.getTime() - nowMs) / 1000)
      );
      return {
        allowed: false,
        code: 'SPAM_COOLDOWN',
        statusCode: 429,
        retryAfterSeconds,
        message: `Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau ${retryAfterSeconds} giây.`,
      };
    }

    // 5. Reset spamViolationCount nếu đã qua thời gian decay (mặc định 24h không tái phạm)
    const decayMs = (Number(settings.spamViolationDecayHours) || 24) * 3600 * 1000;
    if (
      freshUser.spamViolationCount > 0 &&
      freshUser.lastSpamViolationAt &&
      nowMs - freshUser.lastSpamViolationAt.getTime() >= decayMs
    ) {
      freshUser.spamViolationCount = 0;
      freshUser.spamWarningReason = '';
      await freshUser.save({ validateBeforeSave: false });
    }

    // 6. Nạp hoặc tạo SpamRateWindow trong MongoDB
    const windowMs = (Number(settings.spamWindowSeconds) || 10) * 1000;
    const maxWindowToKeepMs = Math.max(windowMs, 60000); // Giữ tối đa 60s cho phát hiện broadcast
    let rateDoc = await SpamRateWindow.findOne({ userId: userIdStr });
    if (!rateDoc) {
      rateDoc = new SpamRateWindow({ userId: userIdStr, timestamps: [], recentFingerprints: [] });
    }

    const recentTimestamps = (rateDoc.timestamps || []).filter((t) => nowMs - t <= windowMs);
    const recentFingerprints = (rateDoc.recentFingerprints || []).filter(
      (f) => nowMs - f.at <= maxWindowToKeepMs
    );

    const isTrustedTester =
      freshUser.messagingPermission === 'trusted_tester' &&
      (!freshUser.trustedTesterExpiresAt || freshUser.trustedTesterExpiresAt.getTime() > nowMs);

    // 7. Nếu là trusted_tester -> miễn phạt spam thông thường, chỉ giữ giới hạn kỹ thuật DoS
    if (isTrustedTester) {
      const dosLimit = Number(settings.trustedTesterMaxBurstPer10s) || 120;
      if (recentTimestamps.length >= dosLimit) {
        return {
          allowed: false,
          code: 'RATE_LIMIT_DOS',
          statusCode: 429,
          retryAfterSeconds: 2,
          message: 'Đã chạm giới hạn kỹ thuật bảo vệ hệ thống. Vui lòng chậm lại giây lát.',
        };
      }
      recentTimestamps.push(nowMs);
      rateDoc.timestamps = recentTimestamps;
      rateDoc.updatedAt = nowDate;
      await rateDoc.save();
      return { allowed: true, isTrustedTester: true };
    }

    // 8. Kiểm tra vi phạm cho user thông thường (normal)
    const maxMsgs = Number(settings.spamMaxMessages) || 10;
    const repeatThreshold = Number(settings.spamRepeatContentThreshold) || 4;
    const broadcastThreshold = Number(settings.spamBroadcastTargetsThreshold) || 4;

    const fingerprint = buildContentFingerprint(content, type, attachments);
    let violationReason = '';
    let violationDetails = '';

    if (recentTimestamps.length >= maxMsgs) {
      violationReason = 'Gửi tin nhắn vượt ngưỡng tốc độ cho phép';
      violationDetails = `${recentTimestamps.length + 1} tin/${Math.round(windowMs / 1000)}s (ngưỡng ${maxMsgs})`;
    } else if (fingerprint) {
      const sameContentRecent30s = recentFingerprints.filter(
        (f) => f.hash === fingerprint && nowMs - f.at <= 30000
      );
      if (sameContentRecent30s.length + 1 >= repeatThreshold) {
        violationReason = 'Gửi nội dung giống hệt hoặc gần giống liên tục';
        violationDetails = `${sameContentRecent30s.length + 1} lần trong 30s`;
      } else {
        const distinctTargets = new Set(
          recentFingerprints
            .filter((f) => f.hash === fingerprint && nowMs - f.at <= 60000)
            .map((f) => f.convId)
        );
        distinctTargets.add(convIdStr);
        if (distinctTargets.size >= broadcastThreshold) {
          violationReason = 'Phát tán cùng một nội dung tới quá nhiều cuộc trò chuyện';
          violationDetails = `${distinctTargets.size} hội thoại trong 60s`;
        }
      }
    }

    // Nếu hợp lệ -> lưu timestamp & fingerprint và cho phép gửi
    if (!violationReason) {
      recentTimestamps.push(nowMs);
      if (fingerprint) {
        recentFingerprints.push({ hash: fingerprint, convId: convIdStr, at: nowMs });
      }
      rateDoc.timestamps = recentTimestamps;
      rateDoc.recentFingerprints = recentFingerprints.slice(-25);
      rateDoc.updatedAt = nowDate;
      await rateDoc.save();
      return { allowed: true };
    }

    // 9. Xử lý leo thang hình phạt khi phát hiện spam
    const nextLevel = (freshUser.spamViolationCount || 0) + 1;
    freshUser.spamViolationCount = nextLevel;
    freshUser.lastSpamViolationAt = nowDate;
    freshUser.spamWarningReason = violationReason;

    const permLockThreshold = Number(settings.spamPermanentLockThreshold) || 4;
    const cooldownSec = Number(settings.spamCooldownSeconds) || 30;
    const restrictMin = Number(settings.spamTempRestrictMinutes) || 5;
    const suspendMin = Number(settings.spamTempSuspendMinutes) || 60;

    let actionCode = 'SPAM_COOLDOWN';
    let retryAfterSeconds = cooldownSec;
    let userMessage = `Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau ${cooldownSec} giây.`;
    let historyAction = 'COOLDOWN_30S';

    if (nextLevel === 1) {
      freshUser.spamCooldownUntil = new Date(nowMs + cooldownSec * 1000);
      actionCode = 'SPAM_COOLDOWN';
      retryAfterSeconds = cooldownSec;
      historyAction = `COOLDOWN_${cooldownSec}S`;
      userMessage = `Bạn gửi tin nhắn quá nhanh. Vui lòng thử lại sau ${cooldownSec} giây.`;
    } else if (nextLevel === 2) {
      freshUser.messagingPermission = 'restricted';
      freshUser.messageRestrictedUntil = new Date(nowMs + restrictMin * 60 * 1000);
      freshUser.spamCooldownUntil = null;
      actionCode = 'MESSAGE_RESTRICTED';
      retryAfterSeconds = restrictMin * 60;
      historyAction = `RESTRICT_MESSAGING_${restrictMin}M`;
      userMessage = `Tài khoản của bạn tạm thời bị hạn chế nhắn tin trong ${restrictMin} phút do tái phạm spam.`;
    } else if (nextLevel < permLockThreshold) {
      // Lần 3: Tạm khóa toàn bộ tài khoản 1 giờ
      freshUser.accountStatus = 'suspended';
      freshUser.autoSuspendedUntil = new Date(nowMs + suspendMin * 60 * 1000);
      freshUser.suspendedAt = nowDate;
      freshUser.suspendedReason = `Tạm khóa ${suspendMin} phút do tái phạm spam tin nhắn (${violationReason}).`;
      freshUser.tokenVersion = (freshUser.tokenVersion || 0) + 1;
      actionCode = 'ACCOUNT_SUSPENDED';
      retryAfterSeconds = suspendMin * 60;
      historyAction = `AUTO_SUSPEND_${suspendMin}M`;
      userMessage = freshUser.suspendedReason;
    } else {
      // Lần 4+: Khóa tài khoản chờ Admin mở
      freshUser.accountStatus = 'suspended';
      freshUser.autoSuspendedUntil = null; // null = cần Admin mở thủ công
      freshUser.suspendedAt = nowDate;
      freshUser.suspendedReason = `Khóa tài khoản do vi phạm spam nghiêm trọng nhiều lần (${violationReason}). Vui lòng liên hệ quản trị viên.`;
      freshUser.tokenVersion = (freshUser.tokenVersion || 0) + 1;
      actionCode = 'ACCOUNT_SUSPENDED';
      retryAfterSeconds = null;
      historyAction = 'AUTO_LOCK_PERMANENT';
      userMessage = freshUser.suspendedReason;
    }

    const history = Array.isArray(freshUser.spamViolationHistory)
      ? freshUser.spamViolationHistory
      : [];
    history.push({
      level: nextLevel,
      action: historyAction,
      reason: violationReason,
      details: violationDetails,
      createdAt: nowDate,
    });
    freshUser.spamViolationHistory = history.slice(-20);

    await freshUser.save({ validateBeforeSave: false });

    // Nếu bị khóa toàn bộ tài khoản -> ngắt kết nối Socket.IO & kết thúc cuộc gọi đang chạy
    if (freshUser.accountStatus === 'suspended' && io) {
      await forceDisconnectUser(io, userIdStr, freshUser.suspendedReason);
    }

    return {
      allowed: false,
      code: actionCode,
      statusCode: actionCode === 'ACCOUNT_SUSPENDED' ? 403 : 429,
      retryAfterSeconds,
      violationCount: nextLevel,
      message: userMessage,
    };
  });
}
