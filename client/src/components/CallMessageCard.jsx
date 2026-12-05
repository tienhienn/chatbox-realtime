import React from 'react';
import {
  PhoneCall,
  PhoneMissed,
  PhoneOff,
  PhoneIncoming,
  PhoneOutgoing,
  Video,
  VideoOff,
} from 'lucide-react';
import { formatCallDurationVN, formatTimeVN } from '../utils/formatters';

export default function CallMessageCard({
  message,
  currentUserId,
  onCallAgain,
  isCallActive = false,
  isBlocked = false,
}) {
  const callInfo = message?.callInfo || {};
  const callerIdStr = (
    callInfo.callerId?._id ||
    callInfo.callerId ||
    message?.senderId?._id ||
    message?.senderId ||
    ''
  ).toString();
  const myIdStr = (currentUserId || '').toString();
  const isOutgoing = callerIdStr === myIdStr;

  const isVideoCall = callInfo.callType === 'video';
  const isGroupCall = Boolean(callInfo.isGroupCall || callInfo.callMode === 'group');
  const baseCallTitle = isVideoCall
    ? isGroupCall
      ? 'Cuộc gọi video nhóm'
      : 'Cuộc gọi video'
    : isGroupCall
      ? 'Cuộc gọi thoại nhóm'
      : 'Cuộc gọi thoại';
  const status = callInfo.status || 'completed';
  const duration = callInfo.durationSeconds || 0;

  let title = baseCallTitle;
  let subtitle = '';
  let icon = null;
  // Tone màu icon: dịu mắt cho Light mode và tương phản cao cho Dark mode
  let iconBg =
    'bg-emerald-50 text-emerald-600 border border-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/40';
  let isMissedOrRejected = false;

  switch (status) {
    case 'completed':
      title = baseCallTitle;
      subtitle =
        duration > 0
          ? `Đã kết thúc • ${formatCallDurationVN(duration, true)}`
          : 'Đã kết thúc';
      if (isVideoCall) {
        icon = <Video className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />;
      } else {
        icon = isOutgoing ? (
          <PhoneOutgoing className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        ) : (
          <PhoneIncoming className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
        );
      }
      break;

    case 'missed':
      isMissedOrRejected = true;
      iconBg =
        'bg-rose-50 text-rose-500 border border-rose-100 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/40';
      title = 'Cuộc gọi nhỡ';
      subtitle = isVideoCall ? `${baseCallTitle} • Không trả lời` : 'Không trả lời';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-rose-500 dark:text-rose-400" />
      ) : (
        <PhoneMissed className="w-5 h-5 text-rose-500 dark:text-rose-400" />
      );
      break;

    case 'rejected':
      isMissedOrRejected = true;
      iconBg =
        'bg-rose-50 text-rose-500 border border-rose-100 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/40';
      title = baseCallTitle;
      subtitle = 'Cuộc gọi đã bị từ chối';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-rose-500 dark:text-rose-400" />
      ) : (
        <PhoneOff className="w-5 h-5 text-rose-500 dark:text-rose-400" />
      );
      break;

    case 'cancelled':
      iconBg =
        'bg-slate-50 text-slate-500 border border-slate-200/60 dark:bg-slate-800/60 dark:text-slate-400 dark:border-slate-700/60';
      title = baseCallTitle;
      subtitle = 'Cuộc gọi đã hủy';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-slate-500 dark:text-slate-400" />
      ) : (
        <PhoneOff className="w-5 h-5 text-slate-500 dark:text-slate-400" />
      );
      break;

    case 'failed':
    default:
      isMissedOrRejected = true;
      iconBg =
        'bg-rose-50 text-rose-500 border border-rose-100 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/40';
      title = baseCallTitle;
      subtitle = 'Cuộc gọi không thành công';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-rose-500 dark:text-rose-400" />
      ) : (
        <PhoneOff className="w-5 h-5 text-rose-500 dark:text-rose-400" />
      );
      break;
  }

  const handleCallAgain = (e) => {
    e.stopPropagation();
    if (isCallActive || isBlocked || !onCallAgain) return;
    onCallAgain(isVideoCall ? 'video' : 'voice');
  };

  return (
    <div className="w-full max-w-[310px] sm:max-w-[350px] rounded-2xl p-3.5 bg-white dark:bg-[#111C30] border border-[#DBEAFE] dark:border-[#334155] shadow-[0_2px_8px_-2px_rgba(23,37,84,0.06)] dark:shadow-[0_4px_16px_rgba(0,0,0,0.3)] hover:shadow-[0_4px_16px_-2px_rgba(23,37,84,0.12)] hover:border-blue-200 dark:hover:border-slate-600 transition-all duration-200 select-none">
      <div className="flex items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${iconBg}`}
          >
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <h4
              className={`text-sm font-semibold truncate ${
                isMissedOrRejected
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-[#172554] dark:text-[#F1F5F9]'
              }`}
            >
              {title}
            </h4>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] truncate mt-0.5">
              {subtitle}
            </p>
          </div>
        </div>

        {/* Nút Gọi lại tone xanh dương */}
        {onCallAgain && (
          <button
            type="button"
            onClick={handleCallAgain}
            disabled={isCallActive || isBlocked}
            className={`shrink-0 inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all duration-150 border ${
              isCallActive || isBlocked
                ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-800/60 text-slate-400 dark:text-slate-500 border-slate-200/50 dark:border-slate-700/50'
                : 'bg-blue-50 text-blue-600 border-blue-200/80 hover:bg-blue-100 hover:text-blue-700 hover:border-blue-300 dark:bg-blue-950/50 dark:text-blue-400 dark:border-blue-800/50 dark:hover:bg-blue-900/60 dark:hover:text-blue-300 shadow-2xs active:scale-95'
            }`}
            title={
              isBlocked
                ? 'Không thể gọi do cài đặt chặn'
                : isCallActive
                ? 'Đang có cuộc gọi khác'
                : isVideoCall
                ? isGroupCall
                  ? 'Gọi lại video nhóm'
                  : 'Gọi lại video cho người dùng này'
                : isGroupCall
                ? 'Gọi lại thoại nhóm'
                : 'Gọi lại thoại cho người dùng này'
            }
            aria-label={
              isVideoCall
                ? isGroupCall
                  ? 'Gọi lại video nhóm'
                  : 'Gọi lại video'
                : isGroupCall
                ? 'Gọi lại thoại nhóm'
                : 'Gọi lại thoại'
            }
          >
            {isVideoCall ? (
              <Video className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <PhoneCall className="w-3.5 h-3.5 shrink-0" />
            )}
            <span className="text-[11px] sm:text-xs">Gọi lại</span>
          </button>
        )}
      </div>

      {/* Thời gian cuộc gọi & Chiều cuộc gọi */}
      <div className="mt-2.5 pt-2 border-t border-[#DBEAFE] dark:border-[#334155] flex items-center justify-between text-[11px] text-[#64748B] dark:text-[#94A3B8]">
        <div className="flex items-center gap-1.5">
          <span>{formatTimeVN(message?.createdAt || callInfo?.startedAt)}</span>
          <span>•</span>
          <span>{isOutgoing ? 'Cuộc gọi đi' : 'Cuộc gọi đến'}</span>
        </div>
        {status === 'completed' && duration > 0 && (
          <span className="font-mono text-emerald-600 dark:text-emerald-400 font-semibold">
            {formatCallDurationVN(duration)}
          </span>
        )}
      </div>
    </div>
  );
}
