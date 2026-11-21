import { User } from '../models/User.js';
import { CallSession } from '../models/CallSession.js';
import { Message } from '../models/Message.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { UserActivitySession } from '../models/UserActivitySession.js';
import { UserDailyActivity } from '../models/UserDailyActivity.js';
import { isValidObjectId } from '../middleware/validate.js';
import {
  getSystemSettings,
  getVietnamDayKey,
  getUserUsedSecondsToday,
} from '../services/callPolicy.service.js';
import { getCloudflareTurnStatusSummary } from './webrtc.controller.js';
import {
  getOnlineUsersCount,
  isUserOnline,
  terminateCallSessionUnified,
  forceDisconnectUser,
} from '../socket/socketHandler.js';

function getClientIp(req) {
  return (req.ip || req.headers['x-forwarded-for'] || '').toString().slice(0, 100);
}

async function writeAuditLog({ adminId, targetUserId = null, action, before = null, after = null, reason = '', req }) {
  try {
    await AdminAuditLog.create({
      adminId,
      targetUserId,
      action,
      before,
      after,
      reason: String(reason || '').slice(0, 300),
      ipAddress: getClientIp(req),
    });
  } catch (err) {
    console.error('[AdminAuditLog Error]', err?.message);
  }
}

/**
 * GET /api/admin/overview
 */
export const getAdminOverview = async (req, res, next) => {
  try {
    const todayKey = getVietnamDayKey();
    const sevenDaysAgo = new Date(Date.now() - 6 * 24 * 60 * 60 * 1000);

    const [
      totalUsers,
      activeUsers,
      suspendedUsers,
      activeCallsCount,
      durationAgg,
      dailyAgg,
      systemSettings,
      turnStatus,
    ] = await Promise.all([
      User.countDocuments({}),
      User.countDocuments({ accountStatus: { $ne: 'suspended' } }),
      User.countDocuments({ accountStatus: 'suspended' }),
      CallSession.countDocuments({ status: { $in: ['ringing', 'connected'] } }),
      CallSession.aggregate([
        {
          $group: {
            _id: null,
            totalCalls: { $sum: 1 },
            totalDurationSeconds: { $sum: '$durationSeconds' },
          },
        },
      ]),
      CallSession.aggregate([
        { $match: { startedAt: { $gte: sevenDaysAgo } } },
        {
          $group: {
            _id: {
              $dateToString: {
                format: '%Y-%m-%d',
                date: '$startedAt',
                timezone: '+07:00',
              },
            },
            calls: { $sum: 1 },
            durationSeconds: { $sum: '$durationSeconds' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
      getSystemSettings(),
      getCloudflareTurnStatusSummary(),
    ]);

    const todayRow = dailyAgg.find((d) => d._id === todayKey) || { calls: 0, durationSeconds: 0 };
    const totals = durationAgg[0] || { totalCalls: 0, totalDurationSeconds: 0 };

    res.status(200).json({
      success: true,
      overview: {
        users: {
          total: totalUsers,
          active: activeUsers,
          suspended: suspendedUsers,
          online: getOnlineUsersCount(),
        },
        calls: {
          activeCount: activeCallsCount,
          todayCount: todayRow.calls,
          todayDurationSeconds: todayRow.durationSeconds,
          totalCount: totals.totalCalls,
          totalDurationSeconds: totals.totalDurationSeconds,
          dailyStats: dailyAgg.map((d) => ({
            date: d._id,
            calls: d.calls,
            durationSeconds: d.durationSeconds,
          })),
        },
        systemSettings: {
          callsEnabled: systemSettings.callsEnabled,
          turnEnabled: systemSettings.turnEnabled,
          systemMaxCallMinutes: systemSettings.systemMaxCallMinutes,
          callInitRateLimitCount: systemSettings.callInitRateLimitCount,
          callInitRateLimitWindowMinutes: systemSettings.callInitRateLimitWindowMinutes,
        },
        turnStatus,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/users
 */
export const listUsers = async (req, res, next) => {
  try {
    const search = (req.query.search || '').toString().trim();
    const statusFilter = (req.query.status || '').toString().trim();
    const callPermFilter = (req.query.callPermission || '').toString().trim();
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));

    const filter = {};
    if (search) {
      const escaped = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = [{ username: regex }, { email: regex }, { displayName: regex }];
    }
    if (statusFilter === 'active') {
      filter.accountStatus = { $ne: 'suspended' };
    } else if (statusFilter === 'suspended') {
      filter.accountStatus = 'suspended';
    }
    if (['blocked', 'limited', 'allowed'].includes(callPermFilter)) {
      filter.callPermission = callPermFilter;
    }

    const [total, users] = await Promise.all([
      User.countDocuments(filter),
      User.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select(
          'username email displayName avatarUrl role accountStatus suspendedReason suspendedAt callPermission voiceCallEnabled videoCallEnabled maxCallMinutes dailyCallMinutes dailyCallUsage messagingPermission trustedTesterExpiresAt messageRestrictedUntil spamViolationCount lastSeen createdAt'
        )
        .lean(),
    ]);

    const todayKey = getVietnamDayKey();
    const formattedUsers = users.map((u) => ({
      ...u,
      accountStatus: u.accountStatus || 'active',
      role: u.role || 'user',
      callPermission: u.callPermission || 'limited',
      voiceCallEnabled: u.voiceCallEnabled !== false,
      videoCallEnabled: u.videoCallEnabled !== false,
      maxCallMinutes: typeof u.maxCallMinutes === 'number' ? u.maxCallMinutes : 5,
      dailyCallMinutes: typeof u.dailyCallMinutes === 'number' ? u.dailyCallMinutes : 15,
      usedTodaySeconds: getUserUsedSecondsToday(u, todayKey),
    }));

    res.status(200).json({
      success: true,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      users: formattedUsers,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/users/:id/status
 * Khóa / mở khóa tài khoản (chống tự khóa admin cuối cùng)
 */
export const updateUserStatus = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { accountStatus, reason = '' } = req.body || {};

    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
    }
    if (!['active', 'suspended'].includes(accountStatus)) {
      return res.status(400).json({ success: false, message: 'Trạng thái tài khoản không hợp lệ.' });
    }

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }

    if (accountStatus === 'suspended') {
      if (targetUser._id.toString() === req.user._id.toString()) {
        return res.status(400).json({
          success: false,
          message: 'Quản trị viên không thể tự khóa tài khoản của chính mình.',
        });
      }
      if (targetUser.role === 'admin') {
        const activeAdminsCount = await User.countDocuments({
          role: 'admin',
          accountStatus: { $ne: 'suspended' },
        });
        if (activeAdminsCount <= 1) {
          return res.status(400).json({
            success: false,
            message: 'Không thể khóa tài khoản quản trị viên hoạt động cuối cùng của hệ thống.',
          });
        }
      }
    }

    const before = {
      accountStatus: targetUser.accountStatus || 'active',
      suspendedReason: targetUser.suspendedReason || '',
    };

    targetUser.accountStatus = accountStatus;
    if (accountStatus === 'suspended') {
      targetUser.suspendedReason = String(reason || 'Vi phạm quy định sử dụng hệ thống').slice(0, 300);
      targetUser.suspendedAt = new Date();
      targetUser.autoSuspendedUntil = null; // Khóa thủ công bởi admin không tự mở khóa
      targetUser.tokenVersion = (targetUser.tokenVersion || 0) + 1; // Vô hiệu hóa ngay JWT cũ
    } else {
      targetUser.suspendedReason = '';
      targetUser.suspendedAt = null;
      targetUser.autoSuspendedUntil = null;
    }

    await targetUser.save();

    if (accountStatus === 'suspended') {
      const io = req.app.get('io');
      await forceDisconnectUser(io, targetUser._id, targetUser.suspendedReason);
    }

    await writeAuditLog({
      adminId: req.user._id,
      targetUserId: targetUser._id,
      action: accountStatus === 'suspended' ? 'USER_SUSPEND' : 'USER_UNSUSPEND',
      before,
      after: {
        accountStatus: targetUser.accountStatus,
        suspendedReason: targetUser.suspendedReason,
      },
      reason,
      req,
    });

    res.status(200).json({
      success: true,
      message:
        accountStatus === 'suspended'
          ? `Đã khóa tài khoản ${targetUser.username} và ngắt kết nối.`
          : `Đã mở khóa tài khoản ${targetUser.username}.`,
      user: targetUser.toJSON(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/users/:id/call-policy
 */
export const updateUserCallPolicy = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
    }

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }

    const {
      callPermission,
      maxCallMinutes,
      dailyCallMinutes,
      voiceCallEnabled,
      videoCallEnabled,
      reason = '',
    } = req.body || {};

    const before = {
      callPermission: targetUser.callPermission,
      maxCallMinutes: targetUser.maxCallMinutes,
      dailyCallMinutes: targetUser.dailyCallMinutes,
      voiceCallEnabled: targetUser.voiceCallEnabled,
      videoCallEnabled: targetUser.videoCallEnabled,
    };

    if (callPermission !== undefined) {
      if (!['blocked', 'limited', 'allowed'].includes(callPermission)) {
        return res.status(400).json({ success: false, message: 'Giá trị callPermission không hợp lệ.' });
      }
      targetUser.callPermission = callPermission;
    }

    if (maxCallMinutes !== undefined) {
      const val = Number(maxCallMinutes);
      if (!Number.isFinite(val) || val < 0 || val > 1440) {
        return res.status(400).json({ success: false, message: 'maxCallMinutes phải từ 0 đến 1440.' });
      }
      targetUser.maxCallMinutes = Math.floor(val);
    }

    if (dailyCallMinutes !== undefined) {
      const val = Number(dailyCallMinutes);
      if (!Number.isFinite(val) || val < 0 || val > 1440) {
        return res.status(400).json({ success: false, message: 'dailyCallMinutes phải từ 0 đến 1440.' });
      }
      targetUser.dailyCallMinutes = Math.floor(val);
    }

    if (typeof voiceCallEnabled === 'boolean') {
      targetUser.voiceCallEnabled = voiceCallEnabled;
    }
    if (typeof videoCallEnabled === 'boolean') {
      targetUser.videoCallEnabled = videoCallEnabled;
    }

    await targetUser.save();

    // Nếu user vừa bị cấm gọi mà đang có cuộc gọi -> ngắt ngay
    if (targetUser.callPermission === 'blocked') {
      const io = req.app.get('io');
      const activeCalls = await CallSession.find({
        status: { $in: ['ringing', 'connected'] },
        $or: [{ callerId: targetUser._id }, { calleeId: targetUser._id }],
      }).select('callId');
      for (const c of activeCalls) {
        await terminateCallSessionUnified({
          io,
          callId: c.callId,
          dbStatus: 'terminated_by_admin',
          reason: 'Quyền gọi điện của tài khoản đã bị thu hồi bởi quản trị viên.',
          code: 'CALL_PERMISSION_BLOCKED',
          terminatedBy: req.user._id,
        });
      }
    }

    await writeAuditLog({
      adminId: req.user._id,
      targetUserId: targetUser._id,
      action: 'USER_CALL_POLICY_UPDATE',
      before,
      after: {
        callPermission: targetUser.callPermission,
        maxCallMinutes: targetUser.maxCallMinutes,
        dailyCallMinutes: targetUser.dailyCallMinutes,
        voiceCallEnabled: targetUser.voiceCallEnabled,
        videoCallEnabled: targetUser.videoCallEnabled,
      },
      reason,
      req,
    });

    res.status(200).json({
      success: true,
      message: `Đã cập nhật chính sách cuộc gọi cho ${targetUser.username}.`,
      user: targetUser.toJSON(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/calls/active
 */
export const listActiveCalls = async (req, res, next) => {
  try {
    const activeCalls = await CallSession.find({
      status: { $in: ['ringing', 'connected'] },
    })
      .sort({ startedAt: -1 })
      .populate('callerId', 'username displayName avatarUrl')
      .populate('calleeId', 'username displayName avatarUrl')
      .lean();

    res.status(200).json({
      success: true,
      calls: activeCalls,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/calls/:callId/terminate
 */
export const forceTerminateCall = async (req, res, next) => {
  try {
    const { callId } = req.params;
    const { reason = 'Cuộc gọi đã bị quản trị viên kết thúc.' } = req.body || {};

    const sessionDoc = await CallSession.findOne({ callId });
    if (!sessionDoc || !['ringing', 'connected'].includes(sessionDoc.status)) {
      return res.status(404).json({
        success: false,
        message: 'Không tìm thấy cuộc gọi đang diễn ra.',
      });
    }

    const io = req.app.get('io');
    await terminateCallSessionUnified({
      io,
      callId,
      dbStatus: 'terminated_by_admin',
      reason,
      code: 'CALL_TERMINATED_BY_ADMIN',
      terminatedBy: req.user._id,
    });

    await writeAuditLog({
      adminId: req.user._id,
      targetUserId: sessionDoc.callerId,
      action: 'CALL_FORCE_END',
      before: { callId, status: sessionDoc.status },
      after: { callId, status: 'terminated_by_admin' },
      reason,
      req,
    });

    res.status(200).json({
      success: true,
      message: 'Đã kết thúc cuộc gọi và thu hồi TURN credentials liên quan.',
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/system/settings
 */
export const updateSystemSettings = async (req, res, next) => {
  try {
    const settings = await getSystemSettings();
    const {
      callsEnabled,
      turnEnabled,
      systemMaxCallMinutes,
      callInitRateLimitCount,
      callInitRateLimitWindowMinutes,
      reason = '',
    } = req.body || {};

    const before = {
      callsEnabled: settings.callsEnabled,
      turnEnabled: settings.turnEnabled,
      systemMaxCallMinutes: settings.systemMaxCallMinutes,
      callInitRateLimitCount: settings.callInitRateLimitCount,
      callInitRateLimitWindowMinutes: settings.callInitRateLimitWindowMinutes,
    };

    if (typeof callsEnabled === 'boolean') settings.callsEnabled = callsEnabled;
    if (typeof turnEnabled === 'boolean') settings.turnEnabled = turnEnabled;
    if (systemMaxCallMinutes !== undefined) {
      const val = Number(systemMaxCallMinutes);
      if (Number.isFinite(val) && val >= 1 && val <= 1440) {
        settings.systemMaxCallMinutes = Math.floor(val);
      }
    }
    if (callInitRateLimitCount !== undefined) {
      const val = Number(callInitRateLimitCount);
      if (Number.isFinite(val) && val >= 1 && val <= 100) {
        settings.callInitRateLimitCount = Math.floor(val);
      }
    }
    if (callInitRateLimitWindowMinutes !== undefined) {
      const val = Number(callInitRateLimitWindowMinutes);
      if (Number.isFinite(val) && val >= 1 && val <= 60) {
        settings.callInitRateLimitWindowMinutes = Math.floor(val);
      }
    }

    settings.updatedBy = req.user._id;
    await settings.save();

    // Nếu vừa tắt gọi toàn hệ thống -> kết thúc các cuộc gọi đang chạy
    if (before.callsEnabled && !settings.callsEnabled) {
      const io = req.app.get('io');
      const ongoingCalls = await CallSession.find({
        status: { $in: ['ringing', 'connected'] },
      }).select('callId');
      for (const c of ongoingCalls) {
        await terminateCallSessionUnified({
          io,
          callId: c.callId,
          dbStatus: 'terminated_by_admin',
          reason: 'Hệ thống vừa tạm dừng chức năng gọi điện.',
          code: 'SYSTEM_CALLS_DISABLED',
          terminatedBy: req.user._id,
        });
      }
    }

    await writeAuditLog({
      adminId: req.user._id,
      action: 'SYSTEM_SETTINGS_UPDATE',
      before,
      after: {
        callsEnabled: settings.callsEnabled,
        turnEnabled: settings.turnEnabled,
        systemMaxCallMinutes: settings.systemMaxCallMinutes,
        callInitRateLimitCount: settings.callInitRateLimitCount,
        callInitRateLimitWindowMinutes: settings.callInitRateLimitWindowMinutes,
      },
      reason,
      req,
    });

    res.status(200).json({
      success: true,
      message: 'Đã cập nhật cấu hình hệ thống cuộc gọi.',
      systemSettings: settings,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/audit-logs
 * Hỗ trợ lọc theo action, adminUsername, targetUsername, from, to
 */
export const listAuditLogs = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));
    const action = (req.query.action || '').toString().trim();
    const adminSearch = (req.query.admin || '').toString().trim();
    const targetSearch = (req.query.target || '').toString().trim();
    const from = (req.query.from || '').toString().trim();
    const to = (req.query.to || '').toString().trim();

    const filter = {};
    if (action) filter.action = action;

    if (adminSearch) {
      const escaped = adminSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matchedAdmins = await User.find({
        $or: [{ username: new RegExp(escaped, 'i') }, { displayName: new RegExp(escaped, 'i') }],
      })
        .select('_id')
        .lean();
      filter.adminId = { $in: matchedAdmins.map((u) => u._id) };
    }

    if (targetSearch) {
      const escaped = targetSearch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const matchedTargets = await User.find({
        $or: [{ username: new RegExp(escaped, 'i') }, { displayName: new RegExp(escaped, 'i') }],
      })
        .select('_id')
        .lean();
      filter.targetUserId = { $in: matchedTargets.map((u) => u._id) };
    }

    if (from || to) {
      filter.createdAt = {};
      if (from) {
        const d = new Date(`${from}T00:00:00+07:00`);
        if (!Number.isNaN(d.getTime())) filter.createdAt.$gte = d;
      }
      if (to) {
        const d = new Date(`${to}T23:59:59.999+07:00`);
        if (!Number.isNaN(d.getTime())) filter.createdAt.$lte = d;
      }
      if (Object.keys(filter.createdAt).length === 0) delete filter.createdAt;
    }

    const [total, logs] = await Promise.all([
      AdminAuditLog.countDocuments(filter),
      AdminAuditLog.find(filter)
        .sort({ createdAt: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .populate('adminId', 'username displayName')
        .populate('targetUserId', 'username displayName')
        .lean(),
    ]);

    res.status(200).json({
      success: true,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      logs,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/spam/overview
 */
export const getSpamOverview = async (req, res, next) => {
  try {
    const now = new Date();
    const [flaggedUsers, trustedTesters, settings] = await Promise.all([
      User.find({
        $or: [
          { spamViolationCount: { $gt: 0 } },
          { messagingPermission: 'restricted' },
          { accountStatus: 'suspended' },
          { spamCooldownUntil: { $gt: now } },
        ],
      })
        .sort({ lastSpamViolationAt: -1, updatedAt: -1 })
        .limit(100)
        .select(
          'username email displayName avatarUrl accountStatus suspendedReason autoSuspendedUntil messagingPermission messageRestrictedUntil spamCooldownUntil spamViolationCount lastSpamViolationAt spamWarningReason spamViolationHistory'
        )
        .lean(),
      User.find({ messagingPermission: 'trusted_tester' })
        .sort({ updatedAt: -1 })
        .select('username email displayName avatarUrl accountStatus messagingPermission trustedTesterExpiresAt')
        .lean(),
      getSystemSettings(),
    ]);

    res.status(200).json({
      success: true,
      flaggedUsers,
      trustedTesters,
      spamSettings: {
        spamMaxMessages: settings.spamMaxMessages,
        spamWindowSeconds: settings.spamWindowSeconds,
        spamCooldownSeconds: settings.spamCooldownSeconds,
        spamTempRestrictMinutes: settings.spamTempRestrictMinutes,
        spamTempSuspendMinutes: settings.spamTempSuspendMinutes,
        spamPermanentLockThreshold: settings.spamPermanentLockThreshold,
        spamViolationDecayHours: settings.spamViolationDecayHours,
        spamRepeatContentThreshold: settings.spamRepeatContentThreshold,
        spamBroadcastTargetsThreshold: settings.spamBroadcastTargetsThreshold,
        trustedTesterMaxBurstPer10s: settings.trustedTesterMaxBurstPer10s,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/users/:id/messaging-permission
 */
export const updateUserMessagingPermission = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
    }

    const { messagingPermission, durationHours = null, resetViolations = false, reason = '' } = req.body || {};
    if (!['normal', 'trusted_tester', 'restricted'].includes(messagingPermission)) {
      return res.status(400).json({ success: false, message: 'Giá trị messagingPermission không hợp lệ.' });
    }

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }

    const before = {
      messagingPermission: targetUser.messagingPermission || 'normal',
      trustedTesterExpiresAt: targetUser.trustedTesterExpiresAt || null,
      messageRestrictedUntil: targetUser.messageRestrictedUntil || null,
      spamViolationCount: targetUser.spamViolationCount || 0,
    };

    targetUser.messagingPermission = messagingPermission;

    if (messagingPermission === 'trusted_tester') {
      const hoursNum = Number(durationHours);
      targetUser.trustedTesterExpiresAt =
        Number.isFinite(hoursNum) && hoursNum > 0
          ? new Date(Date.now() + hoursNum * 3600 * 1000)
          : null;
      targetUser.messageRestrictedUntil = null;
      targetUser.spamCooldownUntil = null;
    } else if (messagingPermission === 'restricted') {
      const hoursNum = Number(durationHours);
      const mins = Number.isFinite(hoursNum) && hoursNum > 0 ? hoursNum * 60 : 60;
      targetUser.messageRestrictedUntil = new Date(Date.now() + mins * 60 * 1000);
      targetUser.trustedTesterExpiresAt = null;
    } else {
      targetUser.trustedTesterExpiresAt = null;
      targetUser.messageRestrictedUntil = null;
      targetUser.spamCooldownUntil = null;
    }

    if (resetViolations) {
      targetUser.spamViolationCount = 0;
      targetUser.spamWarningReason = '';
    }

    await targetUser.save();

    await writeAuditLog({
      adminId: req.user._id,
      targetUserId: targetUser._id,
      action: 'USER_MESSAGING_PERMISSION_UPDATE',
      before,
      after: {
        messagingPermission: targetUser.messagingPermission,
        trustedTesterExpiresAt: targetUser.trustedTesterExpiresAt,
        messageRestrictedUntil: targetUser.messageRestrictedUntil,
        spamViolationCount: targetUser.spamViolationCount,
      },
      reason,
      req,
    });

    res.status(200).json({
      success: true,
      message: `Đã cập nhật quyền nhắn tin (${messagingPermission}) cho ${targetUser.username}.`,
      user: targetUser.toJSON(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * POST /api/admin/users/:id/spam-reset
 */
export const resetUserSpamViolations = async (req, res, next) => {
  try {
    const { id } = req.params;
    const { reason = 'Admin đặt lại trạng thái vi phạm spam' } = req.body || {};
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
    }

    const targetUser = await User.findById(id);
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }

    const before = {
      accountStatus: targetUser.accountStatus,
      messagingPermission: targetUser.messagingPermission,
      spamViolationCount: targetUser.spamViolationCount,
    };

    if (targetUser.accountStatus === 'suspended') {
      targetUser.accountStatus = 'active';
      targetUser.suspendedReason = '';
      targetUser.suspendedAt = null;
      targetUser.autoSuspendedUntil = null;
    }
    if (targetUser.messagingPermission === 'restricted') {
      targetUser.messagingPermission = 'normal';
    }
    targetUser.messageRestrictedUntil = null;
    targetUser.spamCooldownUntil = null;
    targetUser.spamViolationCount = 0;
    targetUser.spamWarningReason = '';

    await targetUser.save();

    await writeAuditLog({
      adminId: req.user._id,
      targetUserId: targetUser._id,
      action: 'USER_SPAM_RESET',
      before,
      after: {
        accountStatus: targetUser.accountStatus,
        messagingPermission: targetUser.messagingPermission,
        spamViolationCount: 0,
      },
      reason,
      req,
    });

    res.status(200).json({
      success: true,
      message: `Đã mở khóa và đặt lại vi phạm spam cho ${targetUser.username}.`,
      user: targetUser.toJSON(),
    });
  } catch (error) {
    next(error);
  }
};

/**
 * PATCH /api/admin/system/spam-settings
 */
export const updateSpamSettings = async (req, res, next) => {
  try {
    const settings = await getSystemSettings();
    const numericFields = [
      ['spamMaxMessages', 3, 200],
      ['spamWindowSeconds', 3, 120],
      ['spamCooldownSeconds', 5, 300],
      ['spamTempRestrictMinutes', 1, 120],
      ['spamTempSuspendMinutes', 5, 1440],
      ['spamPermanentLockThreshold', 2, 20],
      ['spamViolationDecayHours', 1, 168],
      ['spamRepeatContentThreshold', 2, 20],
      ['spamBroadcastTargetsThreshold', 2, 20],
      ['trustedTesterMaxBurstPer10s', 20, 1000],
    ];

    const before = {};
    const after = {};
    for (const [field, min, max] of numericFields) {
      before[field] = settings[field];
      if (req.body?.[field] !== undefined) {
        const val = Number(req.body[field]);
        if (Number.isFinite(val) && val >= min && val <= max) {
          settings[field] = Math.floor(val);
        }
      }
      after[field] = settings[field];
    }

    settings.updatedBy = req.user._id;
    await settings.save();

    await writeAuditLog({
      adminId: req.user._id,
      action: 'SYSTEM_SPAM_SETTINGS_UPDATE',
      before,
      after,
      reason: req.body?.reason || 'Cập nhật ngưỡng chống spam toàn hệ thống',
      req,
    });

    res.status(200).json({
      success: true,
      message: 'Đã cập nhật cấu hình chống spam tin nhắn.',
      spamSettings: after,
    });
  } catch (error) {
    next(error);
  }
};

function resolveDateKeyRange(range = '7d', from = '', to = '') {
  const todayKey = getVietnamDayKey();
  if (range === 'today') {
    return { startKey: todayKey, endKey: todayKey };
  }
  if (range === 'custom' && from && to) {
    return { startKey: from, endKey: to };
  }
  const days = range === '30d' ? 29 : 6;
  const startDate = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  return { startKey: getVietnamDayKey(startDate), endKey: todayKey };
}

/**
 * GET /api/admin/activity/overview
 */
export const getActivityOverview = async (req, res, next) => {
  try {
    const { range = '7d', from = '', to = '' } = req.query;
    const todayKey = getVietnamDayKey();
    const { startKey, endKey } = resolveDateKeyRange(range, from, to);
    const sevenDaysStartKey = getVietnamDayKey(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));

    const [totalActivityDocs, todayAgg, rangeAgg, active7dUsers, dailyChart] = await Promise.all([
      UserDailyActivity.countDocuments({}),
      UserDailyActivity.aggregate([
        { $match: { dateKey: todayKey } },
        {
          $group: {
            _id: null,
            visits: { $sum: '$visitCount' },
            onlineSeconds: { $sum: '$onlineSeconds' },
            activeSeconds: { $sum: '$activeSeconds' },
          },
        },
      ]),
      UserDailyActivity.aggregate([
        { $match: { dateKey: { $gte: startKey, $lte: endKey } } },
        {
          $group: {
            _id: null,
            visits: { $sum: '$visitCount' },
            onlineSeconds: { $sum: '$onlineSeconds' },
            activeSeconds: { $sum: '$activeSeconds' },
          },
        },
      ]),
      UserDailyActivity.distinct('userId', {
        dateKey: { $gte: sevenDaysStartKey, $lte: todayKey },
        visitCount: { $gt: 0 },
      }),
      UserDailyActivity.aggregate([
        { $match: { dateKey: { $gte: startKey, $lte: endKey } } },
        {
          $group: {
            _id: '$dateKey',
            visits: { $sum: '$visitCount' },
            onlineSeconds: { $sum: '$onlineSeconds' },
            activeSeconds: { $sum: '$activeSeconds' },
          },
        },
        { $sort: { _id: 1 } },
      ]),
    ]);

    const todayStats = todayAgg[0] || { visits: 0, onlineSeconds: 0, activeSeconds: 0 };
    const rangeStats = rangeAgg[0] || { visits: 0, onlineSeconds: 0, activeSeconds: 0 };

    res.status(200).json({
      success: true,
      hasData: totalActivityDocs > 0,
      overview: {
        todayVisits: todayStats.visits,
        onlineUsersCount: getOnlineUsersCount(),
        totalOnlineSeconds: rangeStats.onlineSeconds,
        totalActiveSeconds: rangeStats.activeSeconds,
        totalVisitsInRange: rangeStats.visits,
        activeUsers7d: active7dUsers.length,
        dailyChart: dailyChart.map((d) => ({
          date: d._id,
          visits: d.visits,
          onlineSeconds: d.onlineSeconds,
          activeSeconds: d.activeSeconds,
        })),
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/activity/users
 */
export const listActivityUsers = async (req, res, next) => {
  try {
    const { range = '7d', from = '', to = '', search = '' } = req.query;
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 15));
    const { startKey, endKey } = resolveDateKeyRange(range, from, to);

    const userFilter = {};
    if (search && String(search).trim()) {
      const escaped = String(search).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      userFilter.$or = [{ username: regex }, { displayName: regex }, { email: regex }];
    }

    const [total, users] = await Promise.all([
      User.countDocuments(userFilter),
      User.find(userFilter)
        .sort({ lastSeen: -1 })
        .skip((page - 1) * limit)
        .limit(limit)
        .select('username email displayName avatarUrl accountStatus lastSeen')
        .lean(),
    ]);

    const userIds = users.map((u) => u._id);
    const activityAgg = await UserDailyActivity.aggregate([
      {
        $match: {
          userId: { $in: userIds },
          dateKey: { $gte: startKey, $lte: endKey },
        },
      },
      {
        $group: {
          _id: '$userId',
          visitCount: { $sum: '$visitCount' },
          onlineSeconds: { $sum: '$onlineSeconds' },
          activeSeconds: { $sum: '$activeSeconds' },
          lastVisitAt: { $max: '$lastVisitAt' },
        },
      },
    ]);

    const activityMap = new Map(activityAgg.map((a) => [String(a._id), a]));

    const rows = users.map((u) => {
      const act = activityMap.get(String(u._id));
      return {
        _id: u._id,
        username: u.username,
        displayName: u.displayName,
        email: u.email,
        avatarUrl: u.avatarUrl,
        accountStatus: u.accountStatus || 'active',
        isOnline: isUserOnline(u._id),
        lastSeen: u.lastSeen,
        visitCount: act?.visitCount || 0,
        onlineSeconds: act?.onlineSeconds || 0,
        activeSeconds: act?.activeSeconds || 0,
        lastVisitAt: act?.lastVisitAt || null,
      };
    });

    res.status(200).json({
      success: true,
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
      users: rows,
    });
  } catch (error) {
    next(error);
  }
};

/**
 * GET /api/admin/activity/users/:id
 */
export const getUserActivityDetail = async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(400).json({ success: false, message: 'ID người dùng không hợp lệ.' });
    }

    const targetUser = await User.findById(id)
      .select('username email displayName avatarUrl accountStatus lastSeen createdAt')
      .lean();
    if (!targetUser) {
      return res.status(404).json({ success: false, message: 'Không tìm thấy người dùng.' });
    }

    const todayKey = getVietnamDayKey();
    const key7d = getVietnamDayKey(new Date(Date.now() - 6 * 24 * 60 * 60 * 1000));
    const key30d = getVietnamDayKey(new Date(Date.now() - 29 * 24 * 60 * 60 * 1000));

    const [dailyDocs, totalSessions, lastSession, messageCount, callAgg] = await Promise.all([
      UserDailyActivity.find({ userId: id, dateKey: { $gte: key30d } })
        .sort({ dateKey: 1 })
        .lean(),
      UserActivitySession.countDocuments({ userId: id }),
      UserActivitySession.findOne({ userId: id }).sort({ startedAt: -1 }).lean(),
      Message.countDocuments({ senderId: id, type: { $ne: 'call' }, deletedForEveryoneAt: null }),
      CallSession.aggregate([
        { $match: { $or: [{ callerId: targetUser._id }, { calleeId: targetUser._id }] } },
        {
          $group: {
            _id: null,
            callCount: { $sum: 1 },
            callDurationSeconds: { $sum: '$durationSeconds' },
          },
        },
      ]),
    ]);

    const sumRange = (minKey) =>
      dailyDocs
        .filter((d) => d.dateKey >= minKey)
        .reduce(
          (acc, d) => ({
            visitCount: acc.visitCount + (d.visitCount || 0),
            onlineSeconds: acc.onlineSeconds + (d.onlineSeconds || 0),
            activeSeconds: acc.activeSeconds + (d.activeSeconds || 0),
          }),
          { visitCount: 0, onlineSeconds: 0, activeSeconds: 0 }
        );

    const callStats = callAgg[0] || { callCount: 0, callDurationSeconds: 0 };

    res.status(200).json({
      success: true,
      hasData: dailyDocs.length > 0 || totalSessions > 0,
      user: {
        ...targetUser,
        isOnline: isUserOnline(targetUser._id),
      },
      summary: {
        today: sumRange(todayKey),
        last7d: sumRange(key7d),
        last30d: sumRange(key30d),
        totalSessions,
        lastVisitAt: lastSession?.startedAt || null,
        messageCount,
        callCount: callStats.callCount,
        callDurationSeconds: callStats.callDurationSeconds,
      },
      dailyChart: dailyDocs.map((d) => ({
        date: d.dateKey,
        visits: d.visitCount || 0,
        onlineSeconds: d.onlineSeconds || 0,
        activeSeconds: d.activeSeconds || 0,
      })),
    });
  } catch (error) {
    next(error);
  }
};
