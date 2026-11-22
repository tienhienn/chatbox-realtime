import React, { useState, useEffect, useRef, useCallback } from 'react';
import Avatar from './Avatar';
import { getWebRTCIceServers } from '../config/env';
import {
  attachMediaStreamToElement,
  detectInAppBrowser,
} from '../utils/webrtcMedia';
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
  ArrowLeftRight,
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
  'top-3 right-3 sm:top-5 sm:right-5',
  'top-3 left-3 sm:top-5 sm:left-5',
  'bottom-4 right-3 sm:bottom-5 sm:right-5',
  'bottom-4 left-3 sm:bottom-5 sm:left-5',
];

/**
 * Giao diện Cuộc gọi Thoại & Video thời gian thực (WebRTC 1-1 Call Overlay)
 * - Giữ cố định 2 phần tử <video> (localVideoRef & remoteVideoRef) trong DOM suốt cuộc gọi
 * - Không bao giờ unmount/remount thẻ <video> hay tráo srcObject khi thu nhỏ, phóng to hoặc hoán đổi lớn/nhỏ
 * - Tương thích iOS Safari, Chrome iOS, Android Chrome và trình duyệt trong ứng dụng (Zalo, Messenger...)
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
  cameraFacingMode = 'user',
}) {
  const [minimized, setMinimized] = useState(false);
  const [isSwapped, setIsSwapped] = useState(false); // false: Remote = Main, Local = PiP | true: Local = Main, Remote = PiP
  const [durationSec, setDurationSec] = useState(0);
  const [pipCornerIndex, setPipCornerIndex] = useState(0);
  const [pipOffset, setPipOffset] = useState({ x: 0, y: 0 });
  const [isDraggingPip, setIsDraggingPip] = useState(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [remoteTrackRevision, setRemoteTrackRevision] = useState(0);

  const dragStartRef = useRef({
    x: 0,
    y: 0,
    origX: 0,
    origY: 0,
    hasMoved: false,
    pointerId: null,
  });
  const localVideoRef = useRef(null);
  const remoteVideoRef = useRef(null);
  const remoteAudioRef = useRef(null);

  const inAppInfo = detectInAppBrowser();

  // Reset bố cục khi bắt đầu cuộc gọi mới
  useEffect(() => {
    if (!callState) {
      setMinimized(false);
      setIsSwapped(false);
      setPipCornerIndex(0);
      setPipOffset({ x: 0, y: 0 });
      setAutoplayBlocked(false);
    }
  }, [callState?.callId]);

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

  // Gắn luồng media của bản thân vào localVideoRef (chỉ gắn localStream, luôn muted)
  const syncLocalVideoPlayback = useCallback(() => {
    if (!localVideoRef.current || !localStream) return;
    attachMediaStreamToElement(localVideoRef.current, localStream, {
      muted: true,
    });
  }, [localStream]);

  useEffect(() => {
    syncLocalVideoPlayback();
  }, [
    syncLocalVideoPlayback,
    callState?.status,
    callState?.isVideoOff,
    callState?.callType,
    minimized,
    isSwapped,
    cameraFacingMode,
  ]);

  // Gắn luồng media của đối phương vào remoteVideoRef và remoteAudioRef (chỉ gắn remoteStream)
  const syncRemoteMediaPlayback = useCallback(() => {
    if (!remoteStream) return;
    if (remoteVideoRef.current) {
      attachMediaStreamToElement(remoteVideoRef.current, remoteStream, {
        muted: true, // Âm thanh đã được phát qua remoteAudioRef độc lập để tránh echo và giúp video autoplay trên iOS Safari
        onAutoplayBlocked: (blocked) => {
          if (!blocked) setAutoplayBlocked(false);
        },
      });
    }
    if (remoteAudioRef.current) {
      attachMediaStreamToElement(remoteAudioRef.current, remoteStream, {
        muted: false,
        onAutoplayBlocked: (blocked) => setAutoplayBlocked(blocked),
      });
    }
  }, [remoteStream]);

  useEffect(() => {
    syncRemoteMediaPlayback();
  }, [
    syncRemoteMediaPlayback,
    remoteTrackRevision,
    callState?.status,
    callState?.remoteVideoOff,
    callState?.callType,
    minimized,
    isSwapped,
  ]);

  // Lắng nghe sự kiện addtrack / unmute / mute trên remoteStream để tự động cập nhật ngay khi frame hình đầu tiên tới
  useEffect(() => {
    if (!remoteStream) return undefined;

    const handleTrackChange = () => {
      setRemoteTrackRevision((prev) => prev + 1);
      syncRemoteMediaPlayback();
    };

    remoteStream.addEventListener?.('addtrack', handleTrackChange);
    remoteStream.addEventListener?.('removetrack', handleTrackChange);

    const videoTracks =
      typeof remoteStream.getVideoTracks === 'function' ? remoteStream.getVideoTracks() : [];
    videoTracks.forEach((track) => {
      track.addEventListener?.('unmute', handleTrackChange);
      track.addEventListener?.('mute', handleTrackChange);
      track.addEventListener?.('ended', handleTrackChange);
    });

    return () => {
      remoteStream.removeEventListener?.('addtrack', handleTrackChange);
      remoteStream.removeEventListener?.('removetrack', handleTrackChange);
      videoTracks.forEach((track) => {
        track.removeEventListener?.('unmute', handleTrackChange);
        track.removeEventListener?.('mute', handleTrackChange);
        track.removeEventListener?.('ended', handleTrackChange);
      });
    };
  }, [remoteStream, syncRemoteMediaPlayback]);

  // Tự động phát lại video/audio khi người dùng mở khóa màn hình điện thoại hoặc quay lại ứng dụng
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const handleVisibilityOrResume = () => {
      if (document.visibilityState === 'visible') {
        syncLocalVideoPlayback();
        syncRemoteMediaPlayback();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityOrResume);
    window.addEventListener('pageshow', handleVisibilityOrResume);
    window.addEventListener('focus', handleVisibilityOrResume);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityOrResume);
      window.removeEventListener('pageshow', handleVisibilityOrResume);
      window.removeEventListener('focus', handleVisibilityOrResume);
    };
  }, [syncLocalVideoPlayback, syncRemoteMediaPlayback]);

  // Mở khóa âm thanh / video thủ công nếu iOS Safari chặn autoplay
  const handleUnlockAutoplay = useCallback(async () => {
    try {
      if (remoteVideoRef.current) {
        await remoteVideoRef.current.play();
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        await remoteAudioRef.current.play();
      }
      if (localVideoRef.current) {
        await localVideoRef.current.play();
      }
      setAutoplayBlocked(false);
    } catch (err) {
      console.warn('[CallOverlay] Manual unlock error:', err);
    }
  }, []);

  const handleToggleSwapLayout = useCallback((e) => {
    if (e) e.stopPropagation();
    setPipOffset({ x: 0, y: 0 });
    setIsSwapped((prev) => !prev);
  }, []);

  // Xử lý chạm để hoán đổi lớn/nhỏ HOẶC kéo thả cửa sổ PiP
  const handlePipPointerDown = (e) => {
    if (e.target.closest('button')) return;
    setIsDraggingPip(true);
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      origX: pipOffset.x,
      origY: pipOffset.y,
      hasMoved: false,
      pointerId: e.pointerId,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePipPointerMove = (e) => {
    if (!isDraggingPip) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    if (Math.hypot(dx, dy) > 6) {
      dragStartRef.current.hasMoved = true;
    }
    if (dragStartRef.current.hasMoved) {
      setPipOffset({
        x: dragStartRef.current.origX + dx,
        y: dragStartRef.current.origY + dy,
      });
    }
  };

  const handlePipPointerUp = (e) => {
    if (!isDraggingPip) return;
    const wasTap = !dragStartRef.current.hasMoved;
    setIsDraggingPip(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    if (wasTap) {
      setPipOffset({ x: 0, y: 0 });
      setIsSwapped((prev) => !prev);
    }
  };

  const handlePipPointerCancel = (e) => {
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
  const effectiveFacingMode = callState?.cameraFacingMode || cameraFacingMode || 'user';
  const shouldMirrorLocalVideo = effectiveFacingMode !== 'environment';

  const maxAllowedSeconds = callState?.maxAllowedSeconds || null;
  const remainingSeconds =
    status === 'connected' && maxAllowedSeconds
      ? Math.max(0, maxAllowedSeconds - durationSec)
      : null;
  const showExpiryWarning = remainingSeconds !== null && remainingSeconds <= 60;

  // Kiểm tra luồng video thực tế của cả 2 bên
  const remoteVideoTracks =
    remoteStream && typeof remoteStream.getVideoTracks === 'function'
      ? remoteStream.getVideoTracks()
      : [];
  const hasRemoteVideoTrack = remoteVideoTracks.some((t) => t.readyState !== 'ended');
  const hasActiveRemoteVideo =
    isVideoCall &&
    (status === 'connected' || status === 'connecting') &&
    hasRemoteVideoTrack &&
    !remoteVideoOff;

  const localVideoTracks =
    localStream && typeof localStream.getVideoTracks === 'function'
      ? localStream.getVideoTracks()
      : [];
  const hasLocalVideoTrack = localVideoTracks.some((t) => t.readyState !== 'ended');
  const hasActiveLocalVideo = isVideoCall && hasLocalVideoTrack && !isVideoOff;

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
  // 1. POPUP CUỘC GỌI ĐẾN (INCOMING CALL RINGING - CHƯA KHỞI TẠO STREAM)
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
  // 2. GIAO DIỆN HỢP NHẤT (FULL OVERLAY & MINIMIZED WIDGET)
  // Giữ nguyên cấu trúc DOM của 2 thẻ <video> để KHÔNG BAO GIỜ bị unmount khi thu nhỏ hoặc hoán đổi
  // -----------------------------------------------------------------
  const remoteIsPip = !minimized && isVideoCall && isSwapped;
  const localIsPip = !minimized && isVideoCall && !isSwapped;

  const pipContainerBaseClass = `absolute ${PIP_CORNERS[pipCornerIndex]} z-30 w-28 sm:w-44 aspect-[3/4] sm:aspect-video rounded-2xl overflow-hidden border-2 border-white/25 bg-slate-950 shadow-2xl transition-shadow select-none ${
    isDraggingPip ? 'cursor-grabbing ring-2 ring-blue-400' : 'cursor-pointer'
  }`;
  const mainContainerBaseClass =
    'absolute inset-0 w-full h-full z-10 flex items-center justify-center overflow-hidden bg-slate-900';

  return (
    <div
      className={
        minimized
          ? 'fixed bottom-5 right-5 z-50 cw-surface border cw-border rounded-2xl p-3 cw-popover-shadow flex items-center gap-3 w-76 sm:w-80 select-none'
          : 'fixed inset-0 h-[100dvh] max-h-[100dvh] overflow-hidden bg-slate-950/95 backdrop-blur-md z-50 flex flex-col justify-between p-3 sm:p-6 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[max(0.75rem,env(safe-area-inset-bottom))] text-white select-none'
      }
      role="dialog"
      aria-modal={!minimized}
      aria-label={isVideoCall ? 'Gọi video' : 'Gọi thoại'}
    >
      {/* Thẻ audio ẩn phát âm thanh đối phương ổn định xuyên suốt cuộc gọi */}
      <audio
        ref={remoteAudioRef}
        autoPlay
        playsInline
        onLoadedMetadata={(e) => {
          e.currentTarget.play().catch(() => {});
        }}
        className="hidden"
      />

      {/* Thanh thông tin phía trên (chỉ hiển thị khi không thu nhỏ) */}
      {!minimized && (
        <div className="flex items-center justify-between gap-2 sm:gap-3 z-20 shrink-0">
          <div className="flex items-center flex-wrap gap-1.5 sm:gap-2.5">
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

          <div className="flex items-center gap-1.5">
            {isVideoCall && (
              <button
                type="button"
                onClick={handleToggleSwapLayout}
                aria-label="Đổi khung hình chính và phụ"
                title="Đổi khung hình chính/phụ"
                className="p-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white transition cursor-pointer"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
            )}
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
        </div>
      )}

      {/* Cảnh báo 60 giây cuối hoặc cảnh báo In-App Browser khi không có camera */}
      {!minimized && showExpiryWarning && (
        <div className="mx-auto mt-1.5 px-4 py-1.5 rounded-xl bg-amber-500/20 border border-amber-400/40 text-amber-100 text-xs font-medium text-center max-w-md shrink-0">
          Cảnh báo: Cuộc gọi sẽ tự động kết thúc sau {remainingSeconds} giây nữa do giới hạn thời lượng.
        </div>
      )}
      {!minimized && isVideoCall && inAppInfo.isInApp && !hasLocalVideoTrack && (
        <div className="mx-auto mt-1.5 px-3.5 py-1.5 rounded-xl bg-blue-500/20 border border-blue-400/40 text-blue-100 text-[11px] font-medium text-center max-w-md shrink-0">
          {inAppInfo.guidanceMessage}
        </div>
      )}

      {/* ================================================================= */}
      {/* KHUNG STAGE MEDIA CỐ ĐỊNH (PERSISTENT MEDIA STAGE)                */}
      {/* Luôn giữ nguyên vị trí trong cây DOM ở cả chế độ Full và Minimized */}
      {/* ================================================================= */}
      <div
        key="persistent-media-stage"
        className={
          minimized
            ? 'w-12 h-12 rounded-xl overflow-hidden bg-slate-900 shrink-0 border cw-border relative flex items-center justify-center'
            : 'flex-1 min-h-0 flex items-center justify-center relative my-2 sm:my-3 overflow-hidden rounded-3xl bg-slate-900 border border-white/10 shadow-2xl'
        }
      >
        {/* Nút giải cứu nếu trình duyệt di động chặn autoplay */}
        {!minimized && autoplayBlocked && (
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

        {/* --------------------------------------------------------------- */}
        {/* A. KHUNG VIDEO CỦA ĐỐI PHƯƠNG (REMOTE STAGE - KEY CỐ ĐỊNH)      */}
        {/* --------------------------------------------------------------- */}
        <div
          key="remote-video-stage"
          onPointerDown={remoteIsPip ? handlePipPointerDown : undefined}
          onPointerMove={remoteIsPip ? handlePipPointerMove : undefined}
          onPointerUp={remoteIsPip ? handlePipPointerUp : undefined}
          onPointerCancel={remoteIsPip ? handlePipPointerCancel : undefined}
          style={
            remoteIsPip
              ? {
                  transform: `translate(${pipOffset.x}px, ${pipOffset.y}px)`,
                  touchAction: 'none',
                }
              : undefined
          }
          className={
            minimized
              ? 'w-full h-full relative flex items-center justify-center overflow-hidden'
              : remoteIsPip
              ? pipContainerBaseClass
              : mainContainerBaseClass
          }
        >
          <video
            ref={remoteVideoRef}
            data-testid="remote-video"
            autoPlay
            playsInline
            webkit-playsinline="true"
            x5-playsinline="true"
            muted
            controls={false}
            disablePictureInPicture
            disableRemotePlayback
            onLoadedMetadata={(e) => {
              e.currentTarget.play().catch(() => {});
            }}
            onLoadedData={(e) => {
              e.currentTarget.play().catch(() => {});
            }}
            className={`w-full h-full ${
              minimized || remoteIsPip ? 'object-cover' : 'object-cover sm:object-contain'
            } transition-opacity duration-200 ${
              hasActiveRemoteVideo
                ? 'opacity-100'
                : 'opacity-0 pointer-events-none absolute'
            }`}
          />

          {/* Hiển thị trong chế độ thu nhỏ khi không có video đối phương */}
          {minimized && !hasActiveRemoteVideo && (
            <Avatar src={peerUser?.avatarUrl} name={peerName} size="md" isOnline />
          )}

          {/* Hiển thị Placeholder khi đối phương ở màn hình chính và chưa có video */}
          {!minimized && !remoteIsPip && !hasActiveRemoteVideo && (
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
                    ) : isVideoCall && !hasRemoteVideoTrack ? (
                      <span className="inline-flex items-center gap-2 text-blue-300">
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Đang tải video của đối phương...</span>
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

          {/* Hiển thị Placeholder khi đối phương đang ở ô PiP nhỏ và tắt camera / đang tải */}
          {!minimized && remoteIsPip && !hasActiveRemoteVideo && (
            <div className="w-full h-full flex flex-col items-center justify-center text-xs text-slate-300 gap-1.5 bg-slate-900 p-2 text-center">
              <Avatar src={peerUser?.avatarUrl} name={peerName} size="sm" />
              <span className="text-[10px] text-slate-400 truncate max-w-full">
                {remoteVideoOff ? 'Tắt cam' : 'Đang tải...'}
              </span>
            </div>
          )}

          {/* Nhãn tên đối phương khi ở màn hình chính */}
          {!minimized && !remoteIsPip && hasActiveRemoteVideo && (
            <div className="absolute bottom-4 left-4 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-slate-950/70 backdrop-blur-md border border-white/10 pointer-events-none">
              <span className="text-xs font-semibold text-white">{peerName}</span>
              {remoteAudioMuted && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium">
                  <MicOff className="w-3.5 h-3.5" />
                  <span>Đã tắt micro</span>
                </span>
              )}
            </div>
          )}

          {/* Thanh điều khiển góc khi đối phương ở ô PiP nhỏ */}
          {!minimized && remoteIsPip && (
            <div className="absolute inset-x-0 bottom-0 p-1.5 bg-gradient-to-t from-black/80 via-black/40 to-transparent flex items-center justify-between pointer-events-none">
              <span className="px-1.5 py-0.5 rounded bg-black/60 text-[10px] font-medium text-white flex items-center gap-1 truncate max-w-[70%]">
                <span className="truncate">{peerName}</span>
                {remoteAudioMuted && <MicOff className="w-2.5 h-2.5 text-amber-400 shrink-0" />}
              </span>
              <button
                type="button"
                onClick={handleCyclePipCorner}
                title="Đổi góc hiển thị"
                aria-label="Đổi góc hiển thị"
                className="p-1 rounded-lg bg-black/60 hover:bg-black/80 text-slate-200 transition pointer-events-auto cursor-pointer"
              >
                <Move className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        {/* --------------------------------------------------------------- */}
        {/* B. KHUNG VIDEO CỦA BẢN THÂN (LOCAL STAGE - KEY CỐ ĐỊNH)         */}
        {/* --------------------------------------------------------------- */}
        <div
          key="local-video-stage"
          onPointerDown={localIsPip ? handlePipPointerDown : undefined}
          onPointerMove={localIsPip ? handlePipPointerMove : undefined}
          onPointerUp={localIsPip ? handlePipPointerUp : undefined}
          onPointerCancel={localIsPip ? handlePipPointerCancel : undefined}
          style={
            localIsPip
              ? {
                  transform: `translate(${pipOffset.x}px, ${pipOffset.y}px)`,
                  touchAction: 'none',
                }
              : undefined
          }
          className={
            minimized || !isVideoCall
              ? 'w-px h-px opacity-0 pointer-events-none absolute overflow-hidden'
              : localIsPip
              ? pipContainerBaseClass
              : mainContainerBaseClass
          }
        >
          <video
            ref={localVideoRef}
            data-testid="local-video"
            autoPlay
            playsInline
            webkit-playsinline="true"
            x5-playsinline="true"
            muted
            controls={false}
            disablePictureInPicture
            disableRemotePlayback
            onLoadedMetadata={(e) => {
              e.currentTarget.play().catch(() => {});
            }}
            onLoadedData={(e) => {
              e.currentTarget.play().catch(() => {});
            }}
            className={`w-full h-full ${
              localIsPip ? 'object-cover' : 'object-cover sm:object-contain'
            } ${shouldMirrorLocalVideo ? '-scale-x-100' : ''} transition-opacity duration-200 ${
              hasActiveLocalVideo
                ? 'opacity-100'
                : 'opacity-0 pointer-events-none absolute'
            }`}
          />

          {/* Fallback khi camera của mình đang tắt (ở PiP hoặc ở màn hình chính) */}
          {!minimized && isVideoCall && !hasActiveLocalVideo && (
            <div className="w-full h-full flex flex-col items-center justify-center text-xs text-slate-400 gap-2 bg-slate-900 p-3 text-center">
              <VideoOff className={localIsPip ? 'w-5 h-5 text-slate-500' : 'w-10 h-10 text-slate-500'} />
              <span className={localIsPip ? 'text-[10px] sm:text-xs' : 'text-sm text-slate-300 font-medium'}>
                Camera của bạn đang tắt
              </span>
            </div>
          )}

          {/* Nhãn "Bạn" khi video của bản thân đang được phóng lớn làm màn hình chính */}
          {!minimized && isVideoCall && !localIsPip && (
            <div className="absolute bottom-4 left-4 z-20 flex items-center gap-2 px-3.5 py-1.5 rounded-2xl bg-slate-950/70 backdrop-blur-md border border-white/10 pointer-events-none">
              <span className="text-xs font-semibold text-white">Bạn (Camera {effectiveFacingMode === 'environment' ? 'sau' : 'trước'})</span>
              {isAudioMuted && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-300 font-medium">
                  <MicOff className="w-3.5 h-3.5" />
                  <span>Đã tắt micro</span>
                </span>
              )}
            </div>
          )}

          {/* Nhãn "Bạn" và nút đổi góc khi video của bản thân đang ở ô PiP */}
          {!minimized && isVideoCall && localIsPip && (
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
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* NỘI DUNG KHI Ở CHẾ ĐỘ THU NHỎ (MINIMIZED INFO & ACTIONS)          */}
      {/* ================================================================= */}
      {minimized ? (
        <>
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
              className="p-2 rounded-xl cw-surface-secondary cw-text-main hover:bg-blue-500/10 transition cursor-pointer"
            >
              <Maximize2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onEndCall}
              aria-label="Kết thúc cuộc gọi"
              title="Kết thúc cuộc gọi"
              className="p-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white transition cursor-pointer"
            >
              <PhoneOff className="w-4 h-4" />
            </button>
          </div>
        </>
      ) : (
        /* Thanh điều khiển cuộc gọi phía dưới (Tương thích iPhone Safe Area) */
        <div className="flex items-center justify-center gap-2.5 sm:gap-4 z-20 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1 shrink-0">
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
      )}
    </div>
  );
}
