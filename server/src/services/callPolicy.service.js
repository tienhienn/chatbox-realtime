import { SystemSetting } from '../models/SystemSetting.js';
import { User } from '../models/User.js';

const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;

/**
 * Lấy chuỗi ngày YYYY-MM-DD theo múi giờ Việt Nam (UTC+7)
 */
export function getVietnamDayKey(date = new Date()) {
  const vnTime = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  return vnTime.toISOString().slice(0, 10);
}

/**
 * Lấy mốc thời gian 00:00:00 ngày hôm sau (UTC+7) dạng ISO string
 */
export function getNextMidnightResetIso(date = new Date()) {
  const vnTime = new Date(date.getTime() + VIETNAM_OFFSET_MS);
  const nextMidnightVn = Date.UTC(
    vnTime.getUTCFullYear(),
    vnTime.getUTCMonth(),
    vnTime.getUTCDate() + 1,
    0,
    0,
    0
  );
  return new Date(nextMidnightVn - VIETNAM_OFFSET_MS).toISOString();
}

/**
 * Lấy hoặc khởi tạo bản ghi SystemSetting toàn cục
 */
export async function getSystemSettings() {
  let settings = await SystemSetting.findOne({ key: 'global' });
  if (!settings) {
    settings = await SystemSetting.create({
      key: 'global',
      callsEnabled: true,
      turnEnabled: true,
      systemMaxCallMinutes: 60,
      callInitRateLimitCount: 5,
      callInitRateLimitWindowMinutes: 10,
    });
  }
  return settings;
}

/**
 * Tính số giây đã gọi trong ngày hôm nay của user
 */
export function getUserUsedSecondsToday(user, todayKey = getVietnamDayKey()) {
  if (!user?.dailyCallUsage) return 0;
  if (user.dailyCallUsage.dateKey !== todayKey) return 0;
  return Math.max(0, Number(user.dailyCallUsage.usedSeconds) || 0);
}

/**
 * Đánh giá quyền gọi và hạn mức còn lại của 1 tài khoản
 */
export function evaluateUserCallEligibility(user, callType = 'voice', systemSettings = null) {
  const callsEnabled = systemSettings?.callsEnabled !== false;
  const systemMaxMinutes = Math.max(1, Number(systemSettings?.systemMaxCallMinutes) || 60);
  const systemMaxSeconds = systemMaxMinutes * 60;

  if (!callsEnabled) {
    return {
      allowed: false,
      code: 'SYSTEM_CALLS_DISABLED',
      reason: 'Hệ thống đang tạm dừng tính năng gọi điện để bảo trì. Vui lòng thử lại sau.',
      maxPerCallSeconds: 0,
      remainingDailySeconds: 0,
      resetAt: null,
    };
  }

  if (!user || user.accountStatus === 'suspended') {
    return {
      allowed: false,
      code: 'ACCOUNT_SUSPENDED',
      reason: 'Tài khoản đã bị khóa bởi quản trị viên.',
      maxPerCallSeconds: 0,
      remainingDailySeconds: 0,
      resetAt: null,
    };
  }

  const permission = user.callPermission || 'limited';
  if (permission === 'blocked') {
    return {
      allowed: false,
      code: 'CALL_PERMISSION_BLOCKED',
      reason: 'Bạn chưa được cấp quyền gọi. Vui lòng liên hệ quản trị viên.',
      maxPerCallSeconds: 0,
      remainingDailySeconds: 0,
      resetAt: null,
    };
  }

  if (callType === 'voice' && user.voiceCallEnabled === false) {
    return {
      allowed: false,
      code: 'VOICE_CALL_DISABLED',
      reason: 'Tài khoản của bạn không được phép gọi thoại.',
      maxPerCallSeconds: 0,
      remainingDailySeconds: 0,
      resetAt: null,
    };
  }

  if (callType === 'video' && user.videoCallEnabled === false) {
    return {
      allowed: false,
      code: 'VIDEO_CALL_DISABLED',
      reason: 'Tài khoản của bạn không được phép gọi video.',
      maxPerCallSeconds: 0,
      remainingDailySeconds: 0,
      resetAt: null,
    };
  }

  const todayKey = getVietnamDayKey();
  const resetAt = getNextMidnightResetIso();
  const usedTodaySeconds = getUserUsedSecondsToday(user, todayKey);

  // Hạn mức mỗi cuộc
  const rawMaxCallMin =
    typeof user.maxCallMinutes === 'number' ? user.maxCallMinutes : 5;
  let maxPerCallSeconds;
  if (permission === 'allowed' && rawMaxCallMin === 0) {
    maxPerCallSeconds = systemMaxSeconds;
  } else {
    const effectiveMaxMin = Math.max(1, rawMaxCallMin || 5);
    maxPerCallSeconds = Math.min(effectiveMaxMin * 60, systemMaxSeconds);
  }

  // Hạn mức theo ngày
  const rawDailyMin =
    typeof user.dailyCallMinutes === 'number' ? user.dailyCallMinutes : 15;
  let remainingDailySeconds;
  if (permission === 'allowed' && rawDailyMin === 0) {
    remainingDailySeconds = systemMaxSeconds;
  } else {
    const effectiveDailyMin = Math.max(1, rawDailyMin || 15);
    remainingDailySeconds = Math.max(0, effectiveDailyMin * 60 - usedTodaySeconds);
  }

  if (remainingDailySeconds <= 0) {
    return {
      allowed: false,
      code: 'DAILY_QUOTA_EXCEEDED',
      reason: 'Bạn đã sử dụng hết hạn mức thời gian gọi trong ngày.',
      maxPerCallSeconds,
      remainingDailySeconds: 0,
      usedTodaySeconds,
      resetAt,
    };
  }

  return {
    allowed: true,
    code: 'OK',
    reason: '',
    maxPerCallSeconds,
    remainingDailySeconds,
    usedTodaySeconds,
    resetAt,
  };
}

/**
 * Đánh giá quyền và tính thời lượng tối đa cho cặp Caller - Callee
 */
export function evaluatePairCallEligibility(caller, callee, callType = 'voice', systemSettings = null) {
  const callerEval = evaluateUserCallEligibility(caller, callType, systemSettings);
  if (!callerEval.allowed) {
    return {
      allowed: false,
      side: 'caller',
      code: callerEval.code,
      reason: callerEval.reason,
      resetAt: callerEval.resetAt,
      maxAllowedSeconds: 0,
    };
  }

  const calleeEval = evaluateUserCallEligibility(callee, callType, systemSettings);
  if (!calleeEval.allowed) {
    const reason =
      calleeEval.code === 'DAILY_QUOTA_EXCEEDED'
        ? 'Người nhận đã hết hạn mức thời gian gọi trong ngày.'
        : calleeEval.code === 'CALL_PERMISSION_BLOCKED' ||
            calleeEval.code === 'VOICE_CALL_DISABLED' ||
            calleeEval.code === 'VIDEO_CALL_DISABLED'
          ? 'Người nhận hiện không được phép nhận loại cuộc gọi này.'
          : calleeEval.reason;

    return {
      allowed: false,
      side: 'callee',
      code: calleeEval.code,
      reason,
      resetAt: calleeEval.resetAt,
      maxAllowedSeconds: 0,
    };
  }

  const maxAllowedSeconds = Math.max(
    1,
    Math.min(
      callerEval.maxPerCallSeconds,
      callerEval.remainingDailySeconds,
      calleeEval.maxPerCallSeconds,
      calleeEval.remainingDailySeconds
    )
  );

  return {
    allowed: true,
    code: 'OK',
    reason: '',
    maxAllowedSeconds,
    callerEval,
    calleeEval,
  };
}

/**
 * Cộng dồn thời lượng đã gọi vào dailyCallUsage của user (đảm bảo reset đúng ngày)
 */
export async function recordCallUsageSeconds(userId, durationSeconds) {
  const sec = Math.max(0, Math.floor(Number(durationSeconds) || 0));
  if (!userId || sec <= 0) return;

  const todayKey = getVietnamDayKey();
  const user = await User.findById(userId).select('dailyCallUsage');
  if (!user) return;

  if (!user.dailyCallUsage || user.dailyCallUsage.dateKey !== todayKey) {
    await User.findByIdAndUpdate(userId, {
      $set: {
        'dailyCallUsage.dateKey': todayKey,
        'dailyCallUsage.usedSeconds': sec,
      },
    });
  } else {
    await User.findByIdAndUpdate(userId, {
      $inc: {
        'dailyCallUsage.usedSeconds': sec,
      },
    });
  }
}

/**
 * Thu hồi đúng 1 TURN credential (username) qua API chính thức của Cloudflare Realtime TURN.
 * Chỉ thu hồi đúng username được chỉ định, không ảnh hưởng tới các phiên gọi hợp lệ khác.
 */
export async function revokeCloudflareTurnCredential(username) {
  const keyId = (process.env.CLOUDFLARE_TURN_KEY_ID || '').trim();
  const apiToken = (process.env.CLOUDFLARE_TURN_API_TOKEN || '').trim();
  if (!keyId || !apiToken || !username) {
    return false;
  }

  try {
    const url = `https://rtc.live.cloudflare.com/v1/turn/keys/${encodeURIComponent(
      keyId
    )}/credentials/username/${encodeURIComponent(username)}/revoke`;

    const res = await fetch(url, {
      method: 'DELETE',
      headers: {
        Authorization: `Bearer ${apiToken}`,
      },
      signal: AbortSignal.timeout(4000),
    });

    if (res.status === 204 || res.ok) {
      return true;
    }
    return false;
  } catch (err) {
    console.warn('[WebRTC TURN] Không thể thu hồi credential:', err?.message);
    return false;
  }
}

/**
 * Thu hồi toàn bộ TURN credentials gắn với một CallSession cụ thể
 */
export async function revokeSessionTurnCredentials(callSession) {
  const list = callSession?.issuedTurnUsernames;
  if (!Array.isArray(list) || list.length === 0) return;

  const uniqueUsernames = [...new Set(list.map((item) => item?.username).filter(Boolean))];
  await Promise.allSettled(
    uniqueUsernames.map((username) => revokeCloudflareTurnCredential(username))
  );
}
