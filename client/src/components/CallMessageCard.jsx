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
  const status = callInfo.status || 'completed';
  const duration = callInfo.durationSeconds || 0;

  let title = isVideoCall ? 'Cuộc gọi video' : 'Cuộc gọi thoại';
  let subtitle = '';
  let icon = null;
  let iconBg = 'bg-emerald-500/10 text-emerald-600 dark:bg-emerald-500/20 dark:text-emerald-400';
  let isMissedOrRejected = false;

  switch (status) {
    case 'completed':
      title = isVideoCall ? 'Cuộc gọi video' : 'Cuộc gọi thoại';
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
      iconBg = 'bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400';
      title = 'Cuộc gọi nhỡ';
      subtitle = isVideoCall ? 'Cuộc gọi video • Không trả lời' : 'Không trả lời';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-rose-600 dark:text-rose-400" />
      ) : (
        <PhoneMissed className="w-5 h-5 text-rose-600 dark:text-rose-400" />
      );
      break;

    case 'rejected':
      isMissedOrRejected = true;
      iconBg = 'bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400';
      title = isVideoCall ? 'Cuộc gọi video' : 'Cuộc gọi thoại';
      subtitle = 'Cuộc gọi đã bị từ chối';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-rose-600 dark:text-rose-400" />
      ) : (
        <PhoneOff className="w-5 h-5 text-rose-600 dark:text-rose-400" />
      );
      break;

    case 'cancelled':
      iconBg = 'bg-slate-500/10 text-slate-600 dark:bg-slate-500/20 dark:text-slate-400';
      title = isVideoCall ? 'Cuộc gọi video' : 'Cuộc gọi thoại';
      subtitle = 'Cuộc gọi đã hủy';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-slate-600 dark:text-slate-400" />
      ) : (
        <PhoneOff className="w-5 h-5 text-slate-600 dark:text-slate-400" />
      );
      break;

    case 'failed':
    default:
      isMissedOrRejected = true;
      iconBg = 'bg-rose-500/10 text-rose-600 dark:bg-rose-500/20 dark:text-rose-400';
      title = isVideoCall ? 'Cuộc gọi video' : 'Cuộc gọi thoại';
      subtitle = 'Cuộc gọi không thành công';
      icon = isVideoCall ? (
        <VideoOff className="w-5 h-5 text-rose-600 dark:text-rose-400" />
      ) : (
        <PhoneOff className="w-5 h-5 text-rose-600 dark:text-rose-400" />
      );
      break;
  }

  const handleCallAgain = (e) => {
    e.stopPropagation();
    if (isCallActive || isBlocked || !onCallAgain) return;
    onCallAgain(isVideoCall ? 'video' : 'voice');
  };

  return (
    <div className="w-full max-w-sm rounded-2xl p-3.5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm transition-all hover:shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 ${iconBg}`}
          >
            {icon}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span
                className={`text-sm font-semibold truncate ${
                  isMissedOrRejected
                    ? 'text-rose-600 dark:text-rose-400'
                    : 'text-slate-900 dark:text-white'
                }`}
              >
                {title}
              </span>
              <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500 shrink-0">
                • {isOutgoing ? 'Cuộc gọi đi' : 'Cuộc gọi đến'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
              {subtitle}
            </p>
          </div>
        </div>

        {/* Nút Gọi lại */}
        {onCallAgain && (
          <button
            type="button"
            onClick={handleCallAgain}
            disabled={isCallActive || isBlocked}
            className={`shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition ${
              isCallActive || isBlocked
                ? 'opacity-40 cursor-not-allowed bg-slate-100 dark:bg-slate-800 text-slate-400'
                : 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-300 dark:hover:bg-emerald-900/50 shadow-2xs active:scale-95'
            }`}
            title={
              isBlocked
                ? 'Không thể gọi do cài đặt chặn'
                : isCallActive
                ? 'Đang có cuộc gọi khác'
                : isVideoCall
                ? 'Gọi lại video cho người dùng này'
                : 'Gọi lại thoại cho người dùng này'
            }
          >
            {isVideoCall ? (
              <Video className="w-3.5 h-3.5" />
            ) : (
              <PhoneCall className="w-3.5 h-3.5" />
            )}
            <span>Gọi lại</span>
          </button>
        )}
      </div>

      {/* Thời gian cuộc gọi */}
      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800/60 flex items-center justify-between text-[11px] text-slate-400 dark:text-slate-500">
        <span>{formatTimeVN(message?.createdAt || callInfo?.startedAt)}</span>
        {status === 'completed' && duration > 0 && (
          <span className="font-mono text-emerald-600 dark:text-emerald-400 font-medium">
            {formatCallDurationVN(duration)}
          </span>
        )}
      </div>
    </div>
  );
}
