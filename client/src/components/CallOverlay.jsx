import React, { useState, useEffect, useRef, useCallback } from 'react';
import Avatar from './Avatar';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  Minimize2,
  Maximize2,
  Volume2,
} from 'lucide-react';

function formatCallDuration(seconds = 0) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Xây dựng cấu hình STUN/TURN cho RTCPeerConnection.
 * Mặc định sử dụng máy chủ STUN công cộng cho môi trường phát triển.
 * Trong môi trường Production xuyên NAT/Firewall phức tạp, có thể cấu hình thêm TURN qua biến môi trường VITE_TURN_URL.
 */
export function getWebRTCIceServers() {
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  const turnUrl = import.meta.env.VITE_TURN_URL;
  const turnUsername = import.meta.env.VITE_TURN_USERNAME;
  const turnCredential = import.meta.env.VITE_TURN_CREDENTIAL;

  if (turnUrl) {
    iceServers.push({
      urls: turnUrl,
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    });
  }

  return iceServers;
}

/**
 * Giao diện Cuộc gọi Thoại & Video thời gian thực (WebRTC 1-1 Call Overlay)
 */
export default function CallOverlay({
  callState,
  onAcceptCall,
  onRejectCall,
  onEndCall,
  onToggleAudio,
  onToggleVideo,
  localStream,
  remoteStream,
}) {
  const [minimized, setMinimized] = useState(false);
  const [durationSec, setDurationSec] = useState(0);

  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  // Đồng hồ đếm thời gian khi cuộc gọi đã kết nối
  useEffect(() => {
    if (callState?.status !== 'connected') {
      setDurationSec(0);
      return;
    }

    const startTime = callState.connectedAt || Date.now();
    const timer = setInterval(() => {
      setDurationSec(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    }, 1000);

    return () => clearInterval(timer);
  }, [callState?.status, callState?.connectedAt]);

  // Gắn luồng media (MediaStream) vào thẻ video / audio
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      localVideoRef.current.srcObject = localStream;
    }
  }, [localStream, callState?.status, minimized, callState?.isVideoOff]);

  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      remoteVideoRef.current.srcObject = remoteStream;
    }
    if (remoteAudioRef.current && remoteStream) {
      remoteAudioRef.current.srcObject = remoteStream;
      remoteAudioRef.current.play().catch((playErr) => {
        console.warn('[CallOverlay] Remote audio autoplay deferred/blocked:', playErr?.message);
      });
    }
  }, [remoteStream, callState?.status, minimized]);

  if (!callState) return null;

  const {
    direction, // 'incoming' | 'outgoing'
    status, // 'ringing' | 'connecting' | 'connected'
    callType, // 'voice' | 'video'
    peerUser,
    isAudioMuted,
    isVideoOff,
    remoteAudioMuted,
    remoteVideoOff,
  } = callState;

  const isVideoCall = callType === 'video';
  const peerName = peerUser?.displayName || peerUser?.username || 'Người dùng';

  // -----------------------------------------------------------------
  // 1. POPUP CUỘC GỌI ĐẾN (INCOMING CALL RINGING)
  // -----------------------------------------------------------------
  if (direction === 'incoming' && status === 'ringing') {
    return (
      <div
        className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm z-50 flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-label="Cuộc gọi đến"
      >
        <div className="cw-surface border cw-border rounded-3xl w-full max-w-sm p-6 cw-popover-shadow text-center space-y-5">
          <div className="relative mx-auto w-fit">
            <span className="absolute -inset-2 rounded-full bg-blue-500/20 animate-ping" />
            <Avatar src={peerUser?.avatarUrl} name={peerName} size="xl" />
          </div>

          <div className="space-y-1">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold cw-soft-blue cw-text-primary">
              {isVideoCall ? (
                <>
                  <Video className="w-3.5 h-3.5" />
                  <span>Cuộc gọi video đến</span>
                </>
              ) : (
                <>
                  <Phone className="w-3.5 h-3.5" />
                  <span>Cuộc gọi thoại đến</span>
                </>
              )}
            </span>
            <h3 className="text-lg font-bold cw-text-main pt-1">{peerName}</h3>
            <p className="text-xs cw-text-secondary">
              {isVideoCall
                ? 'Đang mời bạn tham gia cuộc gọi video...'
                : 'Đang gọi thoại cho bạn...'}
            </p>
          </div>

          <div className="flex items-center justify-center gap-4 pt-2">
            <button
              type="button"
              onClick={onRejectCall}
              className="flex-1 py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-lg shadow-rose-600/25 transition"
            >
              <PhoneOff className="w-4 h-4" />
              <span>Từ chối</span>
            </button>

            <button
              type="button"
              onClick={onAcceptCall}
              className="flex-1 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 transition"
            >
              {isVideoCall ? (
                <Video className="w-4 h-4" />
              ) : (
                <Phone className="w-4 h-4" />
              )}
              <span>Chấp nhận</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // -----------------------------------------------------------------
  // 2. CHẾ ĐỘ THU NHỎ (MINIMIZED FLOATING CALL WIDGET)
  // -----------------------------------------------------------------
  if (minimized) {
    return (
      <div className="fixed bottom-5 right-5 z-50 cw-surface border cw-border rounded-2xl p-3 cw-popover-shadow flex items-center gap-3 w-72">
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
        <Avatar src={peerUser?.avatarUrl} name={peerName} size="md" isOnline />
        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold cw-text-main truncate">{peerName}</p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
            {status === 'connected'
              ? formatCallDuration(durationSec)
              : status === 'connecting'
              ? 'Đang kết nối...'
              : 'Đang đổ chuông...'}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setMinimized(false)}
            aria-label="Phóng to cửa sổ cuộc gọi"
            title="Mở rộng"
            className="p-2 rounded-xl cw-surface-secondary cw-text-main hover:bg-blue-500/10 transition"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onEndCall}
            aria-label="Kết thúc cuộc gọi"
            title="Kết thúc cuộc gọi"
            className="p-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white transition"
          >
            <PhoneOff className="w-4 h-4" />
          </button>
        </div>
      </div>
    );
  }

  // -----------------------------------------------------------------
  // 3. MÀN HÌNH CUỘC GỌI CHÍNH (FULL OVERLAY CHO VOICE & VIDEO)
  // -----------------------------------------------------------------
  return (
    <div
      className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-50 flex flex-col justify-between p-4 sm:p-6 text-white"
      role="dialog"
      aria-modal="true"
      aria-label={isVideoCall ? 'Cuộc gọi video' : 'Cuộc gọi thoại'}
    >
      {/* Thẻ audio ẩn đảm bảo âm thanh luôn phát kể cả khi gọi thoại */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Thanh thông tin phía trên */}
      <div className="flex items-center justify-between gap-4 z-20">
        <div className="flex items-center gap-3">
          <span className="px-3 py-1 rounded-full bg-white/10 text-xs font-semibold flex items-center gap-1.5">
            {isVideoCall ? (
              <>
                <Video className="w-3.5 h-3.5 text-blue-400" />
                <span>Gọi video</span>
              </>
            ) : (
              <>
                <Volume2 className="w-3.5 h-3.5 text-blue-400" />
                <span>Gọi thoại</span>
              </>
            )}
          </span>
          <span className="text-xs text-slate-300 font-medium">
            {status === 'connected'
              ? formatCallDuration(durationSec)
              : status === 'connecting'
              ? 'Đang kết nối...'
              : 'Đang gọi...'}
          </span>
        </div>

        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Thu nhỏ cửa sổ cuộc gọi"
          title="Thu nhỏ"
          className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
        >
          <Minimize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Khu vực hiển thị chính (Video stream hoặc Avatar thoại) */}
      <div className="flex-1 flex items-center justify-center relative my-4 overflow-hidden rounded-3xl bg-slate-900/80 border border-white/10">
        {isVideoCall && status === 'connected' && remoteStream && !remoteVideoOff ? (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            className="w-full h-full object-contain"
          />
        ) : (
          <div className="flex flex-col items-center justify-center text-center p-6 space-y-4">
            <div className="relative">
              {status !== 'connected' && (
                <span className="absolute -inset-3 rounded-full bg-blue-500/20 animate-ping" />
              )}
              <Avatar src={peerUser?.avatarUrl} name={peerName} size="2xl" />
            </div>
            <div className="space-y-1">
              <h3 className="text-xl font-bold text-white">{peerName}</h3>
              <p className="text-sm text-slate-300">
                {status === 'connected'
                  ? remoteVideoOff && isVideoCall
                    ? 'Đối phương đang tắt camera'
                    : `Đang trò chuyện • ${formatCallDuration(durationSec)}`
                  : status === 'connecting'
                  ? 'Đang thiết lập kết nối âm thanh/hình ảnh...'
                  : 'Đang đổ chuông...'}
              </p>
              {remoteAudioMuted && status === 'connected' && (
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs bg-amber-500/20 text-amber-300 mt-2">
                  <MicOff className="w-3 h-3" />
                  <span>Đối phương đang tắt micro</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Khung hình video của bản thân (Picture-in-Picture) */}
        {isVideoCall && localStream && (
          <div className="absolute bottom-4 right-4 w-36 sm:w-48 aspect-video rounded-2xl overflow-hidden border-2 border-white/20 bg-slate-950 shadow-xl">
            {!isVideoOff ? (
              <video
                ref={localVideoRef}
                autoPlay
                playsInline
                muted
                className="w-full h-full object-cover mirror"
              />
            ) : (
              <div className="w-full h-full flex flex-col items-center justify-center text-xs text-slate-400 gap-1">
                <VideoOff className="w-5 h-5" />
                <span>Đã tắt camera</span>
              </div>
            )}
            <span className="absolute bottom-1.5 left-2 px-2 py-0.5 rounded bg-black/60 text-[10px] font-medium">
              Bạn
            </span>
          </div>
        )}
      </div>

      {/* Thanh điều khiển cuộc gọi phía dưới */}
      <div className="flex items-center justify-center gap-4 z-20 pb-2">
        <button
          type="button"
          onClick={onToggleAudio}
          aria-label={isAudioMuted ? 'Bật micro' : 'Tắt micro'}
          title={isAudioMuted ? 'Bật micro' : 'Tắt micro'}
          className={`p-4 rounded-2xl font-medium text-xs flex flex-col items-center gap-1 transition ${
            isAudioMuted
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'bg-white/10 hover:bg-white/20 text-white'
          }`}
        >
          {isAudioMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          <span className="text-[11px]">{isAudioMuted ? 'Bật micro' : 'Tắt micro'}</span>
        </button>

        {isVideoCall && (
          <button
            type="button"
            onClick={onToggleVideo}
            aria-label={isVideoOff ? 'Bật camera' : 'Tắt camera'}
            title={isVideoOff ? 'Bật camera' : 'Tắt camera'}
            className={`p-4 rounded-2xl font-medium text-xs flex flex-col items-center gap-1 transition ${
              isVideoOff
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'bg-white/10 hover:bg-white/20 text-white'
            }`}
          >
            {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
            <span className="text-[11px]">{isVideoOff ? 'Bật camera' : 'Tắt camera'}</span>
          </button>
        )}

        <button
          type="button"
          onClick={onEndCall}
          aria-label="Kết thúc cuộc gọi"
          title="Kết thúc cuộc gọi"
          className="px-6 py-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex flex-col items-center gap-1 shadow-lg shadow-rose-600/30 transition"
        >
          <PhoneOff className="w-5 h-5" />
          <span className="text-[11px]">Kết thúc cuộc gọi</span>
        </button>
      </div>
    </div>
  );
}

