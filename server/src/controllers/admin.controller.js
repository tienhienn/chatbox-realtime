import { User } from '../models/User.js';
import { CallSession } from '../models/CallSession.js';
import { AdminAuditLog } from '../models/AdminAuditLog.js';
import { isValidObjectId } from '../middleware/validate.js';
import {
  getSystemSettings,
  getVietnamDayKey,
  getUserUsedSecondsToday,
} from '../services/callPolicy.service.js';
import { getCloudflareTurnStatusSummary } from './webrtc.controller.js';
import {
  getOnlineUsersCount,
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
          'username email displayName avatarUrl role accountStatus suspendedReason suspendedAt callPermission voiceCallEnabled videoCallEnabled maxCallMinutes dailyCallMinutes dailyCallUsage lastSeen createdAt'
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
      targetUser.tokenVersion = (targetUser.tokenVersion || 0) + 1; // Vô hiệu hóa ngay JWT cũ
    } else {
      targetUser.suspendedReason = '';
      targetUser.suspendedAt = null;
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
 */
export const listAuditLogs = async (req, res, next) => {
  try {
    const page = Math.max(1, parseInt(req.query.page, 10) || 1);
    const limit = Math.min(50, Math.max(1, parseInt(req.query.limit, 10) || 20));

    const [total, logs] = await Promise.all([
      AdminAuditLog.countDocuments({}),
      AdminAuditLog.find({})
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
