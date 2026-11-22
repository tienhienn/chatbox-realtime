import { User } from '../models/User.js';
import { UserActivitySession } from '../models/UserActivitySession.js';
import { UserDailyActivity } from '../models/UserDailyActivity.js';
import { getVietnamDayKey } from './callPolicy.service.js';

const MIN_HEARTBEAT_INTERVAL_MS = 15 * 1000; // Chặn heartbeat giả gửi quá dày (< 15s)
const MAX_DELTA_SECONDS = 75; // Giới hạn bước nhảy tối đa cho 1 heartbeat (75s)
const MAX_GAP_FOR_CREDIT_MS = 120 * 1000; // Nếu gián đoạn > 120s (sleep/restart) -> không cộng bù
const SESSION_RESUME_WINDOW_MS = 30 * 60 * 1000; // Reload/chuyển route trong 30 phút không tính lượt truy cập mới

const activityLocks = new Map();

async function withActivityLock(userIdStr, fn) {
  const prev = activityLocks.get(userIdStr) || Promise.resolve();
  let release;
  const next = new Promise((resolve) => {
    release = resolve;
  });
  activityLocks.set(userIdStr, next);
  try {
    await prev;
    return await fn();
  } finally {
    release();
    if (activityLocks.get(userIdStr) === next) {
      activityLocks.delete(userIdStr);
    }
  }
}

/**
 * Ghi nhận hoặc khôi phục một phiên truy cập (Visit Session).
 * Refresh trang hoặc chuyển route trong cùng phiên không làm tăng visitCount.
 */
export async function startOrResumeActivitySession(
  userId,
  sessionKey,
  { isNewLogin = false } = {}
) {
  const userIdStr = String(userId);
  const safeKey = String(sessionKey || '').trim().slice(0, 120);
  if (!safeKey) {
    return { ok: false, reason: 'INVALID_SESSION_KEY' };
  }

  return withActivityLock(userIdStr, async () => {
    const now = new Date();
    const nowMs = now.getTime();
    const todayKey = getVietnamDayKey(now);

    let session = await UserActivitySession.findOne({ userId: userIdStr, sessionKey: safeKey });
    let isNewVisit = false;

    const canResumeSameKey =
      !isNewLogin &&
      session &&
      session.isActiveSession &&
      nowMs - session.lastHeartbeatAt.getTime() <= SESSION_RESUME_WINDOW_MS;

    if (canResumeSameKey) {
      // Khôi phục phiên cũ (refresh trang / chuyển route / bfcache)
      session.lastHeartbeatAt = now;
      await session.save();
    } else {
      // Nếu là đăng nhập mới (isNewLogin) -> luôn tính 1 lượt truy cập mới kể cả < 30 phút.
      // Nếu không phải đăng nhập mới (mở thêm tab) -> kiểm tra xem đã có tab khác đang hoạt động không.
      const hasOtherActiveVisit = isNewLogin
        ? false
        : await UserActivitySession.exists({
            userId: userIdStr,
            sessionKey: { $ne: safeKey },
            isActiveSession: true,
            lastHeartbeatAt: { $gte: new Date(nowMs - SESSION_RESUME_WINDOW_MS) },
          });

      if (session) {
        // Phiên key cũ đã hết hạn trước đó hoặc đăng nhập mới -> mở phiên mới
        session.startedAt = now;
        session.lastHeartbeatAt = now;
        session.lastOnlineTickAt = now;
        session.lastActiveTickAt = null;
        session.endedAt = null;
        session.isActiveSession = true;
        await session.save();
      } else {
        session = await UserActivitySession.create({
          userId: userIdStr,
          sessionKey: safeKey,
          startedAt: now,
          lastHeartbeatAt: now,
          lastOnlineTickAt: now,
          isActiveSession: true,
        });
      }

      if (!hasOtherActiveVisit) {
        isNewVisit = true;
        await UserDailyActivity.findOneAndUpdate(
          { userId: userIdStr, dateKey: todayKey },
          {
            $inc: { visitCount: 1 },
            $set: { lastVisitAt: now },
          },
          { upsert: true, new: true }
        );
      }
    }

    await User.findByIdAndUpdate(userIdStr, { $set: { lastSeen: now } });

    return {
      ok: true,
      isNewVisit,
      sessionId: session._id,
    };
  });
}

/**
 * Xử lý heartbeat định kỳ từ client (tính thời gian hoàn toàn bằng đồng hồ server, chống trùng đa tab)
 */
export async function processActivityHeartbeat({
  userId,
  sessionKey,
  isVisible = false,
  hasRecentInteraction = false,
}) {
  const userIdStr = String(userId);
  const safeKey = String(sessionKey || '').trim().slice(0, 120);
  if (!safeKey) {
    return { ok: false, reason: 'INVALID_SESSION_KEY' };
  }

  return withActivityLock(userIdStr, async () => {
    const now = new Date();
    const nowMs = now.getTime();
    const todayKey = getVietnamDayKey(now);

    let session = await UserActivitySession.findOne({ userId: userIdStr, sessionKey: safeKey });
    if (!session || !session.isActiveSession) {
      // Nếu chưa có session (ví dụ mở tab mới hoặc vừa hết hạn) -> khởi tạo an toàn
      await startOrResumeActivitySessionInternal(userIdStr, safeKey, now, todayKey);
      return {
        ok: true,
        creditedOnlineSeconds: 0,
        creditedActiveSeconds: 0,
        throttled: false,
      };
    }

    // Chống spam heartbeat giả (< 15 giây)
    const sinceLastHeartbeatMs = nowMs - session.lastHeartbeatAt.getTime();
    if (sinceLastHeartbeatMs < MIN_HEARTBEAT_INTERVAL_MS) {
      return {
        ok: true,
        creditedOnlineSeconds: 0,
        creditedActiveSeconds: 0,
        throttled: true,
      };
    }

    let daily = await UserDailyActivity.findOne({ userId: userIdStr, dateKey: todayKey });
    if (!daily) {
      daily = await UserDailyActivity.create({
        userId: userIdStr,
        dateKey: todayKey,
        visitCount: 0,
        onlineSeconds: 0,
        activeSeconds: 0,
      });
    }

    // 1. Tính Online Seconds (chống cộng trùng giữa nhiều tab qua daily.lastOnlineCreditAt)
    const lastOnlineAnchorMs = Math.max(
      session.lastOnlineTickAt ? session.lastOnlineTickAt.getTime() : session.startedAt.getTime(),
      daily.lastOnlineCreditAt ? daily.lastOnlineCreditAt.getTime() : 0
    );
    const onlineGapMs = nowMs - lastOnlineAnchorMs;
    let creditedOnlineSeconds = 0;
    if (onlineGapMs >= MIN_HEARTBEAT_INTERVAL_MS && onlineGapMs <= MAX_GAP_FOR_CREDIT_MS) {
      creditedOnlineSeconds = Math.min(MAX_DELTA_SECONDS, Math.floor(onlineGapMs / 1000));
    }

    // 2. Tính Active Seconds (CHỈ tính khi tab đang hiển thị VÀ có tương tác gần đây)
    let creditedActiveSeconds = 0;
    const isActuallyActive = Boolean(isVisible) && Boolean(hasRecentInteraction);
    if (isActuallyActive) {
      const lastActiveAnchorMs = Math.max(
        session.lastActiveTickAt
          ? session.lastActiveTickAt.getTime()
          : session.lastHeartbeatAt.getTime(),
        daily.lastActiveCreditAt ? daily.lastActiveCreditAt.getTime() : 0
      );
      const activeGapMs = nowMs - lastActiveAnchorMs;
      if (activeGapMs >= MIN_HEARTBEAT_INTERVAL_MS && activeGapMs <= MAX_GAP_FOR_CREDIT_MS) {
        creditedActiveSeconds = Math.min(MAX_DELTA_SECONDS, Math.floor(activeGapMs / 1000));
      }
    }

    // Cập nhật session
    session.lastHeartbeatAt = now;
    session.lastOnlineTickAt = now;
    if (isActuallyActive) {
      session.lastActiveTickAt = now;
    }
    session.onlineSeconds += creditedOnlineSeconds;
    session.activeSeconds += creditedActiveSeconds;
    await session.save();

    // Cập nhật daily tổng hợp nguyên tử
    const dailyInc = {};
    const dailySet = { lastOnlineCreditAt: now };
    if (creditedOnlineSeconds > 0) dailyInc.onlineSeconds = creditedOnlineSeconds;
    if (creditedActiveSeconds > 0) {
      dailyInc.activeSeconds = creditedActiveSeconds;
      dailySet.lastActiveCreditAt = now;
    } else if (isActuallyActive) {
      dailySet.lastActiveCreditAt = now;
    }

    await UserDailyActivity.findOneAndUpdate(
      { _id: daily._id },
      {
        ...(Object.keys(dailyInc).length > 0 ? { $inc: dailyInc } : {}),
        $set: dailySet,
      }
    );

    await User.findByIdAndUpdate(userIdStr, { $set: { lastSeen: now } });

    return {
      ok: true,
      creditedOnlineSeconds,
      creditedActiveSeconds,
      throttled: false,
    };
  });
}

async function startOrResumeActivitySessionInternal(userIdStr, safeKey, now, todayKey) {
  const hasOtherActiveVisit = await UserActivitySession.exists({
    userId: userIdStr,
    sessionKey: { $ne: safeKey },
    isActiveSession: true,
    lastHeartbeatAt: { $gte: new Date(now.getTime() - SESSION_RESUME_WINDOW_MS) },
  });

  let session = await UserActivitySession.findOne({ userId: userIdStr, sessionKey: safeKey });
  if (session) {
    session.startedAt = now;
    session.lastHeartbeatAt = now;
    session.lastOnlineTickAt = now;
    session.lastActiveTickAt = null;
    session.endedAt = null;
    session.isActiveSession = true;
    await session.save();
  } else {
    session = await UserActivitySession.create({
      userId: userIdStr,
      sessionKey: safeKey,
      startedAt: now,
      lastHeartbeatAt: now,
      lastOnlineTickAt: now,
      isActiveSession: true,
    });
  }
  if (!hasOtherActiveVisit) {
    await UserDailyActivity.findOneAndUpdate(
      { userId: userIdStr, dateKey: todayKey },
      {
        $inc: { visitCount: 1 },
        $set: { lastVisitAt: now },
      },
      { upsert: true }
    );
  }
  return session;
}

/**
 * Đóng phiên hoạt động khi người dùng đăng xuất hoặc đóng tab
 */
export async function endActivitySession(userId, sessionKey) {
  const userIdStr = String(userId);
  const safeKey = String(sessionKey || '').trim().slice(0, 120);
  if (!safeKey) return;

  await UserActivitySession.findOneAndUpdate(
    { userId: userIdStr, sessionKey: safeKey, isActiveSession: true },
    {
      $set: {
        isActiveSession: false,
        endedAt: new Date(),
      },
    }
  );
}
