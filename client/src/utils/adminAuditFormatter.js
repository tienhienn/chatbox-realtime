/**
 * Ánh xạ Audit Log kỹ thuật sang tiếng Việt dễ hiểu cho Admin Dashboard
 * và định dạng thời lượng/ngày giờ theo múi giờ Asia/Ho_Chi_Minh.
 */

export function formatDateTimeVN(dateInput) {
  if (!dateInput) return '—';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatReadableDurationVN(totalSeconds = 0) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  if (sec === 0) return '0 giây';
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const remaining = sec % 60;

  if (hours > 0) {
    return minutes > 0 ? `${hours} giờ ${minutes} phút` : `${hours} giờ`;
  }
  if (minutes > 0) {
    return remaining > 0 && minutes < 5 ? `${minutes} phút ${remaining} giây` : `${minutes} phút`;
  }
  return `${remaining} giây`;
}

const MESSAGING_PERM_LABELS = {
  normal: 'Nhắn tin bình thường',
  trusted_tester: 'Được phép nhắn tin liên tục',
  restricted: 'Bị hạn chế nhắn tin',
};

const CALL_PERM_LABELS = {
  blocked: 'Cấm gọi hoàn toàn',
  limited: 'Giới hạn thời lượng',
  allowed: 'Cho phép gọi',
};

function formatExpiryDuration(beforeDate, afterDate) {
  if (!afterDate) return 'Không thời hạn';
  const target = new Date(afterDate);
  if (Number.isNaN(target.getTime())) return 'Không xác định';
  const diffHours = Math.round((target.getTime() - Date.now()) / 3600000);
  if (diffHours > 0 && diffHours <= 24 * 30) {
    return `Đến ${formatDateTimeVN(target)} (~${diffHours} giờ)`;
  }
  return `Đến ${formatDateTimeVN(target)}`;
}

export const AUDIT_ACTION_OPTIONS = [
  { value: '', label: 'Tất cả hành động' },
  { value: 'USER_SUSPEND', label: 'Khóa tài khoản' },
  { value: 'USER_UNSUSPEND', label: 'Mở khóa tài khoản' },
  { value: 'USER_CALL_POLICY_UPDATE', label: 'Thay đổi quyền/hạn mức gọi' },
  { value: 'USER_MESSAGING_PERMISSION_UPDATE', label: 'Thay đổi quyền nhắn tin' },
  { value: 'USER_SPAM_RESET', label: 'Đặt lại vi phạm spam' },
  { value: 'CALL_FORCE_END', label: 'Kết thúc cuộc gọi' },
  { value: 'SYSTEM_SETTINGS_UPDATE', label: 'Cập nhật hệ thống gọi/TURN' },
  { value: 'SYSTEM_SPAM_SETTINGS_UPDATE', label: 'Cập nhật ngưỡng chống spam' },
  { value: 'ADMIN_BOOTSTRAP_PROMOTE', label: 'Cấp quyền quản trị viên' },
];

export function formatAuditLogVN(log) {
  const adminName = log?.adminId?.username || log?.adminId?.displayName || 'hệ thống';
  const targetName = log?.targetUserId?.username || log?.targetUserId?.displayName || '';
  const before = log?.before || {};
  const after = log?.after || {};
  const action = log?.action || '';

  let title = 'Thao tác quản trị hệ thống';
  let sentence = `Quản trị viên ${adminName} đã thực hiện một thay đổi cấu hình.`;
  let tone = 'blue'; // 'blue' | 'emerald' | 'rose' | 'amber' | 'purple'
  const details = [
    { label: 'Người thực hiện', value: adminName },
  ];
  if (targetName) {
    details.push({ label: 'Tài khoản được thay đổi', value: targetName });
  }

  switch (action) {
    case 'USER_SUSPEND': {
      title = 'Đã khóa tài khoản';
      sentence = `Quản trị viên ${adminName} đã khóa tài khoản ${targetName || 'người dùng'}.`;
      tone = 'rose';
      details.push({ label: 'Trạng thái trước đó', value: 'Đang hoạt động' });
      details.push({ label: 'Trạng thái mới', value: 'Đã bị khóa' });
      break;
    }
    case 'USER_UNSUSPEND': {
      title = 'Đã mở khóa tài khoản';
      sentence = `Quản trị viên ${adminName} đã mở khóa tài khoản ${targetName || 'người dùng'}.`;
      tone = 'emerald';
      details.push({ label: 'Trạng thái trước đó', value: 'Đã bị khóa' });
      details.push({ label: 'Trạng thái mới', value: 'Đang hoạt động' });
      break;
    }
    case 'USER_MESSAGING_PERMISSION_UPDATE': {
      const prevPerm = MESSAGING_PERM_LABELS[before.messagingPermission] || 'Nhắn tin bình thường';
      const nextPerm = MESSAGING_PERM_LABELS[after.messagingPermission] || 'Nhắn tin bình thường';
      if (after.messagingPermission === 'trusted_tester') {
        title = 'Đã cấp quyền nhắn tin liên tục';
        sentence = `Quản trị viên ${adminName} đã cấp quyền kiểm thử nhắn tin cho tài khoản ${targetName}.`;
        tone = 'purple';
        details.push({ label: 'Quyền trước đó', value: prevPerm });
        details.push({ label: 'Quyền mới', value: nextPerm });
        details.push({
          label: 'Thời hạn',
          value: formatExpiryDuration(null, after.trustedTesterExpiresAt),
        });
      } else if (after.messagingPermission === 'restricted') {
        title = 'Đã hạn chế quyền nhắn tin';
        sentence = `Quản trị viên ${adminName} đã hạn chế quyền nhắn tin của tài khoản ${targetName}.`;
        tone = 'amber';
        details.push({ label: 'Quyền trước đó', value: prevPerm });
        details.push({ label: 'Quyền mới', value: nextPerm });
        details.push({
          label: 'Thời hạn',
          value: formatExpiryDuration(null, after.messageRestrictedUntil),
        });
      } else {
        title = 'Đã thu hồi quyền nhắn tin liên tục';
        sentence = `Quản trị viên ${adminName} đã thu hồi quyền nhắn tin đặc biệt của tài khoản ${targetName}.`;
        tone = 'blue';
        details.push({ label: 'Quyền trước đó', value: prevPerm });
        details.push({ label: 'Quyền mới', value: nextPerm });
      }
      break;
    }
    case 'USER_SPAM_RESET': {
      title = 'Đã đặt lại vi phạm spam';
      sentence = `Quản trị viên ${adminName} đã mở khóa và đặt lại số lần vi phạm cho tài khoản ${targetName}.`;
      tone = 'emerald';
      details.push({
        label: 'Vi phạm trước đó',
        value: `${before.spamViolationCount ?? 0} lần`,
      });
      details.push({ label: 'Vi phạm hiện tại', value: '0 lần (Bình thường)' });
      break;
    }
    case 'USER_CALL_POLICY_UPDATE': {
      title = 'Cập nhật quyền và hạn mức gọi';
      sentence = `Quản trị viên ${adminName} đã thay đổi chính sách gọi điện cho tài khoản ${targetName}.`;
      tone = 'blue';
      if (before.callPermission !== after.callPermission) {
        details.push({
          label: 'Quyền gọi',
          value: `${CALL_PERM_LABELS[before.callPermission] || before.callPermission} → ${
            CALL_PERM_LABELS[after.callPermission] || after.callPermission
          }`,
        });
      }
      if (before.maxCallMinutes !== after.maxCallMinutes) {
        details.push({
          label: 'Giới hạn mỗi cuộc',
          value: `${before.maxCallMinutes ?? 5} phút → ${
            after.maxCallMinutes === 0 ? 'Không giới hạn cá nhân' : `${after.maxCallMinutes} phút`
          }`,
        });
      }
      if (before.dailyCallMinutes !== after.dailyCallMinutes) {
        details.push({
          label: 'Hạn mức mỗi ngày',
          value: `${before.dailyCallMinutes ?? 15} phút → ${
            after.dailyCallMinutes === 0
              ? 'Không giới hạn cá nhân'
              : `${after.dailyCallMinutes} phút`
          }`,
        });
      }
      if (before.voiceCallEnabled !== after.voiceCallEnabled) {
        details.push({
          label: 'Gọi thoại',
          value: after.voiceCallEnabled ? 'Đã bật' : 'Đã tắt',
        });
      }
      if (before.videoCallEnabled !== after.videoCallEnabled) {
        details.push({
          label: 'Gọi video',
          value: after.videoCallEnabled ? 'Đã bật' : 'Đã tắt',
        });
      }
      break;
    }
    case 'CALL_FORCE_END': {
      title = 'Đã kết thúc cuộc gọi';
      sentence = `Quản trị viên ${adminName} đã kết thúc một cuộc gọi đang diễn ra.`;
      tone = 'rose';
      if (after.callId) details.push({ label: 'Mã phiên gọi', value: after.callId });
      break;
    }
    case 'SYSTEM_SETTINGS_UPDATE': {
      if (before.callsEnabled !== after.callsEnabled) {
        title = after.callsEnabled ? 'Đã bật lại gọi toàn hệ thống' : 'Đã tạm dừng gọi toàn hệ thống';
        sentence = `Quản trị viên ${adminName} đã ${
          after.callsEnabled ? 'bật lại' : 'tạm dừng'
        } tính năng gọi điện toàn hệ thống.`;
        tone = after.callsEnabled ? 'emerald' : 'rose';
      } else if (before.turnEnabled !== after.turnEnabled) {
        title = after.turnEnabled ? 'Đã bật cấp Cloudflare TURN' : 'Đã tắt cấp Cloudflare TURN';
        sentence = `Quản trị viên ${adminName} đã ${
          after.turnEnabled ? 'bật' : 'tắt'
        } cấp máy chủ chuyển tiếp TURN mới.`;
        tone = after.turnEnabled ? 'emerald' : 'amber';
      } else {
        title = 'Thay đổi cấu hình hệ thống gọi';
        sentence = `Quản trị viên ${adminName} đã cập nhật thông số giới hạn hệ thống gọi.`;
        tone = 'blue';
      }
      break;
    }
    case 'SYSTEM_SPAM_SETTINGS_UPDATE': {
      title = 'Cập nhật ngưỡng chống spam';
      sentence = `Quản trị viên ${adminName} đã điều chỉnh cấu hình ngưỡng chống spam tin nhắn.`;
      tone = 'amber';
      if (after.spamMaxMessages) {
        details.push({
          label: 'Ngưỡng tốc độ',
          value: `${after.spamMaxMessages} tin / ${after.spamWindowSeconds || 10} giây`,
        });
      }
      break;
    }
    case 'ADMIN_BOOTSTRAP_PROMOTE': {
      title = 'Cấp quyền quản trị viên';
      sentence = `Tài khoản ${targetName || adminName} đã được nâng quyền quản trị viên hệ thống.`;
      tone = 'purple';
      break;
    }
    default: {
      title = 'Cập nhật quản trị';
      sentence = `Quản trị viên ${adminName} đã thực hiện thao tác quản trị hệ thống.`;
      tone = 'blue';
      break;
    }
  }

  details.push({ label: 'Thời gian', value: formatDateTimeVN(log?.createdAt) });
  if (log?.reason) {
    details.push({ label: 'Lý do', value: log.reason });
  }

  return { title, sentence, tone, details };
}
