import React, { useState, useEffect, useRef, useCallback } from 'react';
import Avatar from './Avatar';
import { getWebRTCIceServers } from '../config/env';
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
  Move,
  Wifi,
  Loader2,
  RotateCcw,
} from 'lucide-react';

export { getWebRTCIceServers };

function formatCallDuration(seconds = 0) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const PIP_CORNERS = [
  'top-4 right-4 sm:top-6 sm:right-6',
  'top-4 left-4 sm:top-6 sm:left-6',
  'bottom-28 right-4 sm:bottom-32 sm:right-6',
  'bottom-28 left-4 sm:bottom-32 sm:left-6',
];

/**
 * Giao diện Cuộc gọi Thoại & Video thời gian thực (WebRTC 1-1 Call Overlay)
 * Hỗ trợ tối ưu iOS Safari, Mobile In-app Browser, Picture-in-Picture đồng thời 2 luồng
 */
export default function CallOverlay({
  callState,
  onAcceptCall,
  onRejectCall,
  onEndCall,
  onToggleAudio,
  onToggleVideo,
  onSwitchCamera,
  localStream,
  remoteStream,
}) {
  const [minimized, setMinimized] = useState(false);
  const [durationSec, setDurationSec] = useState(0);
  const [pipCornerIndex, setPipCornerIndex] = useState(0);
  const [pipOffset, setPipOffset] = useState({ x: 0, y: 0 });
  const [isDraggingPip, setIsDraggingPip] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);

  const dragStartRef = useRef({ x: 0, y: 0, origX: 0, origY: 0 });
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const miniRemoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  // Đồng hồ đếm thời gian khi cuộc gọi đã kết nối
  useEffect(() => {
    if (callState?.status !== 'connected') {
      setDurationSec(0);
      return;
    }

    const startTime = callState.connectedAt || Date.now();
    setDurationSec(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    const timer = setInterval(() => {
      setDurationSec(Math.max(0, Math.floor((Date.now() - startTime) / 1000)));
    }, 1000);

    return () => clearInterval(timer);
  }, [callState?.status, callState?.connectedAt]);

  // Gắn luồng media của bản thân vào thẻ video preview (luôn giữ video mounted)
  useEffect(() => {
    if (localVideoRef.current && localStream) {
      if (localVideoRef.current.srcObject !== localStream) {
        localVideoRef.current.srcObject = localStream;
      }
      localVideoRef.current.play().catch((err) => {
        console.warn('[CallOverlay] Local video play error:', err?.message);
      });
    }
  }, [localStream, callState?.status, minimized, callState?.isVideoOff, callState?.callType]);

  // Gắn luồng media của đối phương vào thẻ video và audio
  useEffect(() => {
    if (remoteVideoRef.current && remoteStream) {
      if (remoteVideoRef.current.srcObject !== remoteStream) {
        remoteVideoRef.current.srcObject = remoteStream;
      }
      const playPromise = remoteVideoRef.current.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => setAutoplayBlocked(false))
          .catch((playErr) => {
            console.warn('[CallOverlay] Remote video play was deferred/blocked by browser:', playErr?.name);
            if (playErr?.name === 'NotAllowedError') {
              setAutoplayBlocked(true);
            }
          });
      }
    }
    if (miniRemoteVideoRef.current && remoteStream) {
      if (miniRemoteVideoRef.current.srcObject !== remoteStream) {
        miniRemoteVideoRef.current.srcObject = remoteStream;
      }
      miniRemoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStream) {
      if (remoteAudioRef.current.srcObject !== remoteStream) {
        remoteAudioRef.current.srcObject = remoteStream;
      }
      const audioPromise = remoteAudioRef.current.play();
      if (audioPromise !== undefined) {
        audioPromise
          .then(() => setAutoplayBlocked(false))
          .catch((playErr) => {
            console.warn('[CallOverlay] Remote audio autoplay deferred/blocked:', playErr?.name);
            if (playErr?.name === 'NotAllowedError') {
              setAutoplayBlocked(true);
            }
          });
      }
    }
  }, [
    remoteStream,
    callState?.status,
    minimized,
    callState?.remoteVideoOff,
    callState?.callType,
  ]);

  // Mở khóa âm thanh / video thủ công nếu iOS Safari chặn autoplay
  const handleUnlockAutoplay = useCallback(async () => {
    try {
      if (remoteVideoRef.current) {
        await remoteVideoRef.current.play();
      }
      if (remoteAudioRef.current) {
        await remoteAudioRef.current.play();
      }
      setAutoplayBlocked(false);
    } catch (err) {
      console.warn('[CallOverlay] Manual unlock error:', err);
    }
  }, []);

  // Xử lý kéo thả cửa sổ Picture-in-Picture (PiP)
  const handlePipPointerDown = (e) => {
    if (e.target.closest('button')) return;
    setIsDraggingPip(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origX: pipOffset.x,
      origY: pipOffset.y,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePipPointerMove = (e) => {
    if (!isDraggingPip) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPipOffset({
      x: dragStartRef.current.origX + dx,
      y: dragStartRef.current.origY + dy,
    });
  };

  const handlePipPointerUp = (e) => {
    if (!isDraggingPip) return;
    setIsDraggingPip(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const handleCyclePipCorner = (e) => {
    e.stopPropagation();
    setPipOffset({ x: 0, y: 0 });
    setPipCornerIndex((prev) => (prev + 1) % PIP_CORNERS.length);
  };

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
    iceConnectionState,
  } = callState;

  const isVideoCall = callType === 'video';
  const peerName = peerUser?.displayName || peerUser?.username || 'Người dùng';
  const maxAllowedSeconds = callState?.maxAllowedSeconds || null;
  const remainingSeconds =
    status === 'connected' && maxAllowedSeconds
      ? Math.max(0, maxAllowedSeconds - durationSec)
      : null;
  const showExpiryWarning = remainingSeconds !== null && remainingSeconds <= 60;

  // Đánh giá trạng thái chất lượng kết nối thực tế
  const isReconnecting =
    iceConnectionState === 'disconnected' || iceConnectionState === 'checking';
  const connectionStatusLabel =
    status === 'connected'
      ? isReconnecting
        ? 'Đang khôi phục kết nối...'
        : 'Kết nối ổn định'
      : status === 'connecting'
      ? 'Đang kết nối...'
      : 'Đang đổ chuông...';

  // -----------------------------------------------------------------
  // 1. POPUP CUỘC GỌI ĐẾN (INCOMING CALL RINGING)
  // -----------------------------------------------------------------
  if (direction === 'incoming' && status === 'ringing') {
    return (
      <div
        className="fixed inset-0 bg-slate-950/75 backdrop-blur-md z-50 flex items-center justify-center p-4"
        role="dialog"
        aria-modal="true"
        aria-label={isVideoCall ? 'Cuộc gọi video đến' : 'Cuộc gọi thoại đến'}
      >
        <div className="cw-surface border cw-border rounded-3xl w-full max-w-sm p-6 cw-popover-shadow text-center space-y-5 animate-in fade-in zoom-in-95 duration-200">
          <div className="relative mx-auto w-fit">
            <span className="absolute -inset-2.5 rounded-full bg-blue-500/20 animate-ping" />
            <Avatar src={peerUser?.avatarUrl} name={peerName} size="xl" />
          </div>

          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full text-xs font-semibold cw-soft-blue cw-text-primary">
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

          <div className="flex items-center justify-center gap-3.5 pt-2">
            <button
              type="button"
              onClick={onRejectCall}
              className="flex-1 py-3 px-4 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-lg shadow-rose-600/25 transition active:scale-95"
            >
              <PhoneOff className="w-4 h-4" />
              <span>Từ chối</span>
            </button>

            <button
              type="button"
              onClick={onAcceptCall}
              className="flex-1 py-3 px-4 rounded-2xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-600/25 transition active:scale-95"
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
      <div className="fixed bottom-5 right-5 z-50 cw-surface border cw-border rounded-2xl p-3 cw-popover-shadow flex items-center gap-3 w-76 sm:w-80">
        <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />
        {isVideoCall && status === 'connected' && remoteStream && !remoteVideoOff ? (
          <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-900 shrink-0 border cw-border">
            <video
              ref={miniRemoteVideoRef}
              autoPlay
              playsInline
              webkit-playsinline="true"
              x5-playsinline="true"
              muted
              className="w-full h-full object-cover"
            />
          </div>
        ) : (
          <Avatar src={peerUser?.avatarUrl} name={peerName} size="md" isOnline />
        )}

        <div className="flex-1 min-w-0">
          <p className="text-xs font-bold cw-text-main truncate">{peerName}</p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium flex items-center gap-1">
            <span>{isVideoCall ? 'Gọi video' : 'Gọi thoại'}</span>
            <span>•</span>
            <span>
              {status === 'connected'
                ? formatCallDuration(durationSec)
                : status === 'connecting'
                ? 'Đang kết nối...'
                : 'Đang đổ chuông...'}
            </span>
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
  const hasActiveRemoteVideo =
    isVideoCall && status === 'connected' && Boolean(remoteStream) && !remoteVideoOff;

  return (
    <div
      className="fixed inset-0 bg-slate-950/95 backdrop-blur-md z-50 flex flex-col justify-between p-3 sm:p-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white select-none"
      role="dialog"
      aria-modal="true"
      aria-label={isVideoCall ? 'Gọi video' : 'Gọi thoại'}
    >
      {/* Thẻ audio ẩn đảm bảo âm thanh luôn phát ổn định kể cả khi video bị tắt */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="hidden" />

      {/* Thanh thông tin phía trên */}
      <div className="flex items-center justify-between gap-3 z-20">
        <div className="flex items-center flex-wrap gap-2 sm:gap-3">
          <span className="px-3 py-1.5 rounded-full bg-white/10 text-xs font-semibold flex items-center gap-1.5 border border-white/10">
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

          {status === 'connected' && (
            <span className="px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-xs font-mono font-semibold">
              {formatCallDuration(durationSec)}
            </span>
          )}

          {/* Chỉ báo chất lượng / trạng thái kết nối thực tế */}
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium ${
              status === 'connected' && !isReconnecting
                ? 'bg-white/5 text-slate-300'
                : 'bg-amber-500/15 text-amber-300'
            }`}
          >
            {status === 'connecting' || isReconnecting ? (
              <Loader2 className="w-3 h-3 animate-spin text-amber-400" />
            ) : (
              <Wifi className="w-3 h-3 text-emerald-400" />
            )}
            <span>{connectionStatusLabel}</span>
          </span>
          {remainingSeconds !== null && (
            <span
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold backdrop-blur-md border ${
                showExpiryWarning
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/40 animate-pulse'
                  : 'bg-white/10 text-white/90 border-white/15'
              }`}
            >
              <span>Còn {formatCallDuration(remainingSeconds)}</span>
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setMinimized(true)}
          aria-label="Thu nhỏ cửa sổ cuộc gọi"
          title="Thu nhỏ"
          className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
        >
          <Minimize2 className="w-4 h-4" />
        </button>
      </div>

      {/* Cảnh báo 60 giây cuối trước khi hết thời lượng cuộc gọi */}
      {showExpiryWarning && (
        <div className="mx-auto mb-2 px-4 py-2 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-100 text-xs font-medium text-center max-w-md">
          Cảnh báo: Cuộc gọi sẽ tự động kết thúc sau {remainingSeconds} giây nữa do giới hạn thời lượng.
        </div>
      )}

      {/* Khu vực hiển thị chính (Remote Video Stream hoặc Avatar/Fallback) */}
      <div className="flex-1 flex items-center justify-center relative my-2 sm:my-4 overflow-hidden rounded-3xl bg-slate-900 border border-white/10 shadow-2xl">
        {/* Nút bấm giải cứu nếu iOS Safari chặn autoplay */}
        {autoplayBlocked && (
          <div className="absolute inset-0 z-40 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
            <button
              type="button"
              onClick={handleUnlockAutoplay}
              className="px-5 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-xs sm:text-sm flex items-center gap-2.5 shadow-2xl animate-pulse cursor-pointer border border-white/20 active:scale-95 transition"
            >
              <Volume2 className="w-5 h-5" />
              <span>Chạm để bật Video & Âm thanh</span>
            </button>
          </div>
        )}

        {/* Thẻ remote video luôn được mount sẵn trong DOM để iOS Safari không bị mất pipeline */}
        {isVideoCall && (
          <video
            ref={remoteVideoRef}
            autoPlay
            playsInline
            webkit-playsinline="true"
            x5-playsinline="true"
            controls={false}
            disablePictureInPicture
            disableRemotePlayback
            className={`w-full h-full object-cover sm:object-contain transition-opacity duration-300 ${
              hasActiveRemoteVideo ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none absolute'
            }`}
          />
        )}

        {/* Nhãn tên đối phương và trạng thái micro đè lên video */}
        {hasActiveRemoteVideo && (
          <div className="absolute bottom-4 left-4 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-slate-950/70 backdrop-blur-md border border-white/10">
            <span className="text-xs font-semibold text-white">{peerName}</span>
            {remoteAudioMuted && (
              <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium">
                <MicOff className="w-3.5 h-3.5" />
                <span>Đã tắt micro</span>
              </span>
            )}
          </div>
        )}

        {/* Giao diện Placeholder khi video chưa sẵn sàng hoặc đã tắt camera */}
        {!hasActiveRemoteVideo && (
          <div className="flex flex-col items-center justify-center text-center p-6 space-y-4 z-10">
            <div className="relative">
              {status !== 'connected' && (
                <span className="absolute -inset-3 rounded-full bg-blue-500/20 animate-ping" />
              )}
              <Avatar src={peerUser?.avatarUrl} name={peerName} size="2xl" />
            </div>

            <div className="space-y-1.5">
              <h3 className="text-xl font-bold text-white">{peerName}</h3>
              <p className="text-sm text-slate-300 flex items-center justify-center gap-2">
                {status === 'connected' ? (
                  remoteVideoOff && isVideoCall ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-white/10 text-xs text-slate-200">
                      <VideoOff className="w-3.5 h-3.5 text-slate-400" />
                      <span>Đối phương đã tắt camera</span>
                    </span>
                  ) : !remoteStream ? (
                    <span className="inline-flex items-center gap-2 text-blue-300">
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Đang kết nối hình ảnh...</span>
                    </span>
                  ) : (
                    `Đang trò chuyện • ${formatCallDuration(durationSec)}`
                  )
                ) : status === 'connecting' ? (
                  <span className="inline-flex items-center gap-2 text-blue-300">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang kết nối cuộc gọi...</span>
                  </span>
                ) : (
                  'Đang đổ chuông...'
                )}
              </p>

              {remoteAudioMuted && status === 'connected' && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs bg-amber-500/20 text-amber-300 mt-2">
                  <MicOff className="w-3.5 h-3.5" />
                  <span>Đối phương đang tắt micro</span>
                </span>
              )}
            </div>
          </div>
        )}

        {/* Khung hình camera của bản thân (PiP - luôn hiển thị đồng thời khi gọi video) */}
        {isVideoCall && (
          <div
            onPointerDown={handlePipPointerDown}
            onPointerMove={handlePipPointerMove}
            onPointerUp={handlePipPointerUp}
            style={{
              transform: `translate(${pipOffset.x}px, ${pipOffset.y}px)`,
              touchAction: 'none',
            }}
            className={`absolute ${PIP_CORNERS[pipCornerIndex]} z-30 w-28 sm:w-44 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border-2 border-white/25 bg-slate-950 shadow-2xl transition-shadow select-none ${
              isDraggingPip ? 'cursor-grabbing ring-2 ring-blue-400' : 'cursor-grab'
            }`}
          >
            {/* Local video luôn được mount trong DOM */}
            <video
              ref={localVideoRef}
              autoPlay
              playsInline
              webkit-playsinline="true"
              x5-playsinline="true"
              muted
              controls={false}
              disablePictureInPicture
              disableRemotePlayback
              className={`w-full h-full object-cover transition-opacity duration-300 ${
                localStream && !isVideoOff ? 'opacity-100' : 'opacity-0 pointer-events-none absolute'
              }`}
            />

            {(!localStream || isVideoOff) && (
              <div className="w-full h-full flex flex-col items-center justify-center text-xs text-slate-400 gap-1.5 bg-slate-900 p-2 text-center">
                <VideoOff className="w-5 h-5 text-slate-500" />
                <span className="text-[10px] sm:text-xs">Đã tắt camera</span>
              </div>
            )}

            <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between pointer-events-none">
              <span className="px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-medium text-white flex items-center gap-1">
                <span>Bạn</span>
                {isAudioMuted && <MicOff className="w-2.5 h-2.5 text-amber-400" />}
              </span>

              <button
                type="button"
                onClick={handleCyclePipCorner}
                title="Đổi góc hiển thị camera"
                aria-label="Đổi góc hiển thị camera"
                className="p-1 rounded-lg bg-black/60 hover:bg-black/80 text-slate-200 transition pointer-events-auto cursor-pointer"
              >
                <Move className="w-3 h-3" />
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Thanh điều khiển cuộc gọi phía dưới (Tương thích iPhone Safe Area) */}
      <div className="flex items-center justify-center gap-2.5 sm:gap-4 z-20 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1">
        <button
          type="button"
          onClick={onToggleAudio}
          aria-label={isAudioMuted ? 'Bật micro' : 'Tắt micro'}
          title={isAudioMuted ? 'Bật micro' : 'Tắt micro'}
          className={`px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-2xl font-medium text-xs flex flex-col items-center gap-1.5 transition active:scale-95 cursor-pointer ${
            isAudioMuted
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
          }`}
        >
          {isAudioMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
          <span className="text-[10px] sm:text-[11px]">{isAudioMuted ? 'Bật mic' : 'Tắt mic'}</span>
        </button>

        {isVideoCall && (
          <>
            <button
              type="button"
              onClick={onToggleVideo}
              aria-label={isVideoOff ? 'Bật camera' : 'Tắt camera'}
              title={isVideoOff ? 'Bật camera' : 'Tắt camera'}
              className={`px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-2xl font-medium text-xs flex flex-col items-center gap-1.5 transition active:scale-95 cursor-pointer ${
                isVideoOff
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-white/10 hover:bg-white/20 text-white border border-white/10'
              }`}
            >
              {isVideoOff ? <VideoOff className="w-5 h-5" /> : <Video className="w-5 h-5" />}
              <span className="text-[10px] sm:text-[11px]">{isVideoOff ? 'Bật cam' : 'Tắt cam'}</span>
            </button>

            {onSwitchCamera && (
              <button
                type="button"
                onClick={onSwitchCamera}
                aria-label="Đổi camera trước/sau"
                title="Đổi camera trước/sau"
                className="px-3.5 py-3 sm:px-4 sm:py-3.5 rounded-2xl font-medium text-xs flex flex-col items-center gap-1.5 bg-white/10 hover:bg-white/20 text-white border border-white/10 transition active:scale-95 cursor-pointer"
              >
                <RotateCcw className="w-5 h-5" />
                <span className="text-[10px] sm:text-[11px]">Đổi cam</span>
              </button>
            )}
          </>
        )}

        <button
          type="button"
          onClick={onEndCall}
          aria-label="Kết thúc cuộc gọi"
          title="Kết thúc cuộc gọi"
          className="px-5 py-3 sm:px-6 sm:py-3.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-semibold text-xs flex flex-col items-center gap-1.5 shadow-lg shadow-rose-600/30 transition active:scale-95 cursor-pointer"
        >
          <PhoneOff className="w-5 h-5" />
          <span className="text-[10px] sm:text-[11px]">Kết thúc</span>
        </button>
      </div>
    </div>
  );
}
