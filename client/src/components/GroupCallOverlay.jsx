import React, { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  RotateCcw,
  Users,
  User,
  Loader2,
  Volume2,
} from 'lucide-react';

function formatCallDuration(seconds = 0) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Component phát âm thanh độc lập cho từng remote peer trong cuộc gọi nhóm.
 * Tách khỏi thẻ <video> để đảm bảo iOS Safari & mobile luôn phát tiếng kể cả khi gọi thoại hoặc tắt camera.
 */
function RemoteAudioPlayer({ stream, unlockSignal, onAutoplayBlocked }) {
  const audioRef = useRef(null);

  useEffect(() => {
    const el = audioRef.current;
    if (!el || !stream) return;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    el.muted = false;
    const p = el.play();
    if (p !== undefined) {
      p.then(() => {
        onAutoplayBlocked?.(false);
      }).catch((err) => {
        if (err?.name !== 'AbortError') {
          onAutoplayBlocked?.(true);
        }
      });
    }
  }, [stream, unlockSignal, onAutoplayBlocked]);

  return <audio ref={audioRef} autoPlay playsInline className="sr-only" />;
}

/**
 * Component VideoTrackView chuyên biệt chống đứng hình (freeze) trên iOS Safari & Android Chrome:
 * - Luôn đặt autoPlay, playsInline, muted={true} (âm thanh remote phát qua RemoteAudioPlayer)
 * - Gọi play() ngay khi gắn srcObject, khi loadedmetadata/canplay, và khi video track unmute/addtrack
 */
function VideoTrackView({ stream, isMirrored }) {
  const videoRef = useRef(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !stream) return undefined;

    // Bắt buộc đặt đủ thuộc tính inline cho iOS Safari & WKWebView (Zalo/Messenger In-App Browser)
    // để không tự bật trình phát toàn màn hình và không hiện thanh điều khiển native bị lật ngược
    el.setAttribute('playsinline', 'true');
    el.setAttribute('webkit-playsinline', 'true');
    el.setAttribute('x5-playsinline', 'true');
    el.muted = true;
    el.controls = false;
    el.disablePictureInPicture = true;

    const tryPlay = () => {
      const node = videoRef.current;
      if (!node) return;
      node.muted = true;
      node.controls = false;
      const p = node.play();
      if (p !== undefined) {
        p.catch(() => {});
      }
    };

    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }
    tryPlay();

    const handlePauseOrExitFullscreen = () => {
      const hasLiveTrack = stream
        .getVideoTracks?.()
        .some((t) => t.readyState !== 'ended' && t.enabled);
      if (hasLiveTrack && document.visibilityState === 'visible') {
        tryPlay();
      }
    };

    el.addEventListener('loadedmetadata', tryPlay);
    el.addEventListener('canplay', tryPlay);
    el.addEventListener('pause', handlePauseOrExitFullscreen);
    el.addEventListener('webkitendfullscreen', handlePauseOrExitFullscreen);

    const handleAddTrack = () => {
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        tryPlay();
      }
    };
    if (typeof stream.addEventListener === 'function') {
      stream.addEventListener('addtrack', handleAddTrack);
    }

    const videoTracks = stream.getVideoTracks?.() || [];
    videoTracks.forEach((track) => {
      if (typeof track.addEventListener === 'function') {
        track.addEventListener('unmute', tryPlay);
      }
    });

    return () => {
      el.removeEventListener('loadedmetadata', tryPlay);
      el.removeEventListener('canplay', tryPlay);
      el.removeEventListener('pause', handlePauseOrExitFullscreen);
      el.removeEventListener('webkitendfullscreen', handlePauseOrExitFullscreen);
      if (typeof stream.removeEventListener === 'function') {
        stream.removeEventListener('addtrack', handleAddTrack);
      }
      videoTracks.forEach((track) => {
        if (typeof track.removeEventListener === 'function') {
          track.removeEventListener('unmute', tryPlay);
        }
      });
    };
  }, [stream]);

  return (
    <video
      ref={videoRef}
      autoPlay
      playsInline
      muted
      controls={false}
      disablePictureInPicture
      controlsList="nodownload nofullscreen noremoteplayback"
      className={`w-full h-full object-cover pointer-events-none select-none ${
        isMirrored ? '-scale-x-100' : ''
      }`}
    />
  );
}

/**
 * Thẻ thành viên trong cuộc gọi nhóm (chuẩn bố cục Messenger/Zalo trên nền đen):
 * - Ánh xạ chính xác 1-1 theo userId
 * - Nhận diện người đang nói bằng Web Audio API (AnalyserNode) mà không remount <video>
 */
const ParticipantTile = React.memo(function ParticipantTile({
  participant,
  stream,
  isLocal,
  isVideoCall,
  cameraFacingMode,
  connectionState,
  extraClass = '',
}) {
  const [isSpeaking, setIsSpeaking] = useState(false);

  const hasLiveVideoTrack = Boolean(
    stream?.getVideoTracks?.().some((t) => t.readyState !== 'ended' && t.enabled)
  );
  const showVideo = isVideoCall && !participant.isVideoOff && hasLiveVideoTrack;

  // Phát hiện người đang nói qua Web Audio API (dọn AudioContext sạch sẽ)
  useEffect(() => {
    if (!stream || participant.isMuted) {
      setIsSpeaking(false);
      return undefined;
    }
    const audioTracks = stream.getAudioTracks?.() || [];
    if (audioTracks.length === 0) return undefined;

    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return undefined;

    let ctx;
    let intervalId;
    try {
      ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const data = new Uint8Array(analyser.frequencyBinCount);

      intervalId = setInterval(() => {
        analyser.getByteFrequencyData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) sum += data[i];
        const avg = sum / data.length;
        setIsSpeaking(avg > 22);
      }, 160);
    } catch {
      setIsSpeaking(false);
    }

    return () => {
      if (intervalId) clearInterval(intervalId);
      if (ctx) {
        ctx.close().catch(() => {});
      }
      setIsSpeaking(false);
    };
  }, [stream, participant.isMuted]);

  const isConnecting =
    !isLocal && connectionState && connectionState !== 'connected' && connectionState !== 'completed';
  const cameraOffLabel = isLocal
    ? 'Camera đang tắt'
    : `Camera của ${participant.displayName} đang tắt`;

  return (
    <div
      className={`relative w-full h-full min-h-0 min-w-0 rounded-2xl overflow-hidden bg-[#262626] border-2 flex items-center justify-center transition-colors ${
        isSpeaking ? 'border-emerald-400 shadow-lg shadow-emerald-500/20' : 'border-neutral-800'
      } ${extraClass}`}
    >
      {showVideo ? (
        <div className="absolute inset-0 w-full h-full pointer-events-none">
          <VideoTrackView
            stream={stream}
            isMirrored={isLocal && cameraFacingMode === 'user'}
          />
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center">
          <div className={`rounded-full p-0.5 transition ${isSpeaking ? 'ring-4 ring-emerald-400/60' : ''}`}>
            {participant.avatarUrl ? (
              <Avatar src={participant.avatarUrl} name={participant.displayName} size="xl" />
            ) : (
              <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-neutral-700 text-neutral-300 flex items-center justify-center">
                <User className="w-8 h-8 sm:w-10 sm:h-10" />
              </div>
            )}
          </div>
          <p className="text-xs sm:text-sm font-medium text-white/90 text-center max-w-[90%] leading-snug">
            {isVideoCall ? cameraOffLabel : participant.displayName}
          </p>
        </div>
      )}

      {/* Nhãn tên & trạng thái mic ở góc dưới */}
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-1.5 pointer-events-none">
        <span className="px-2 py-0.5 rounded-lg bg-black/60 backdrop-blur-xs text-white text-[11px] sm:text-xs font-medium truncate max-w-[75%]">
          {isLocal ? 'Bạn' : participant.displayName}
        </span>

        <div className="flex items-center gap-1 shrink-0">
          {isConnecting && (
            <span className="px-1.5 py-0.5 rounded-lg bg-amber-500/90 text-black text-[10px] font-semibold inline-flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              <span className="hidden sm:inline">Đang kết nối</span>
            </span>
          )}
          {participant.isMuted && (
            <span className="p-1.5 rounded-lg bg-rose-600/90 text-white" title="Đang tắt micro">
              <MicOff className="w-3 h-3" />
            </span>
          )}
        </div>
      </div>
    </div>
  );
});

export default function GroupCallOverlay({
  groupCallState,
  currentUser,
  localStream,
  remoteStreams,
  peerStatuses,
  cameraFacingMode = 'user',
  onAccept,
  onDecline,
  onLeave,
  onToggleAudio,
  onToggleVideo,
  onSwitchCamera,
}) {
  const [durationSec, setDurationSec] = useState(0);
  const [audioAutoplayBlocked, setAudioAutoplayBlocked] = useState(false);
  const [audioUnlockTick, setAudioUnlockTick] = useState(0);

  useEffect(() => {
    if (!groupCallState || groupCallState.status !== 'connected') {
      setDurationSec(0);
      return undefined;
    }
    const startMs = groupCallState.connectedAt || Date.now();
    setDurationSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    const t = setInterval(() => {
      setDurationSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    }, 1000);
    return () => clearInterval(t);
  }, [groupCallState?.status, groupCallState?.connectedAt]);

  if (!groupCallState) return null;

  const isVideoCall = groupCallState.callType === 'video';
  const myId = currentUser?._id ? String(currentUser._id) : '';

  // Giao diện cuộc gọi nhóm đến (Incoming Ring)
  if (groupCallState.status === 'incoming') {
    const callerName =
      groupCallState.caller?.displayName || groupCallState.caller?.username || 'Thành viên';
    return (
      <div className="fixed inset-0 z-50 bg-black/90 backdrop-blur-md flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-3xl bg-neutral-900 border border-neutral-800 p-6 text-center space-y-6 shadow-2xl">
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              <Avatar
                src={groupCallState.conversationAvatar}
                name={groupCallState.conversationName}
                size="xl"
              />
              <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center border-2 border-neutral-900">
                {isVideoCall ? <Video className="w-3.5 h-3.5" /> : <Phone className="w-3.5 h-3.5" />}
              </span>
            </div>
            <div className="space-y-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-400">
                {isVideoCall ? 'Cuộc gọi video nhóm đến' : 'Cuộc gọi thoại nhóm đến'}
              </p>
              <h2 className="text-xl font-bold text-white truncate max-w-[260px]">
                {groupCallState.conversationName}
              </h2>
              <p className="text-xs text-neutral-300">
                {callerName} đang mời bạn tham gia cuộc gọi...
              </p>
            </div>
          </div>

          <div className="flex items-center justify-center gap-6 pt-2">
            <button
              type="button"
              onClick={onDecline}
              className="flex flex-col items-center gap-1.5 group cursor-pointer"
            >
              <span className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg transition">
                <PhoneOff className="w-6 h-6" />
              </span>
              <span className="text-xs font-medium text-neutral-300">Từ chối</span>
            </button>

            <button
              type="button"
              onClick={onAccept}
              className="flex flex-col items-center gap-1.5 group cursor-pointer"
            >
              <span className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-lg transition">
                {isVideoCall ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
              </span>
              <span className="text-xs font-medium text-neutral-300">Tham gia</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allParticipants = (groupCallState.participants || []).map((p) => ({
    ...p,
    userId: String(p.userId),
  }));
  const joinedParticipants = allParticipants.filter((p) => p.status === 'joined');
  const ringingParticipants = allParticipants.filter((p) => p.status === 'ringing');

  // Đảm bảo bản thân luôn xuất hiện đúng 1 lần trong lưới với userId chuẩn hóa
  const rawTiles = joinedParticipants.some((p) => p.userId === myId)
    ? joinedParticipants
    : [
        {
          userId: myId,
          displayName: currentUser?.displayName || currentUser?.username || 'Bạn',
          avatarUrl: currentUser?.avatarUrl || '',
          isMuted: groupCallState.isMuted,
          isVideoOff: groupCallState.isVideoOff,
        },
        ...joinedParticipants,
      ];

  // Khi có đúng 2 người: đặt đối phương ở ô trên (mobile) / ô trái (desktop), chính mình ("Bạn") ở ô dưới / ô phải
  const tiles =
    rawTiles.length === 2
      ? [
          ...rawTiles.filter((p) => p.userId !== myId),
          ...rawTiles.filter((p) => p.userId === myId),
        ]
      : rawTiles;

  const tileCount = tiles.length;

  // Quy tắc chia lưới chuẩn Messenger/Zalo trên điện thoại (<768px) và cân đối trên Desktop (>=768px)
  const gridClass =
    tileCount <= 1
      ? 'grid-cols-1 grid-rows-1'
      : tileCount === 2
        ? 'grid-cols-1 grid-rows-2 md:grid-cols-2 md:grid-rows-1'
        : tileCount === 3
          ? 'grid-cols-2 grid-rows-2 md:grid-cols-3 md:grid-rows-1'
          : tileCount === 4
            ? 'grid-cols-2 grid-rows-2'
            : tileCount === 5
              ? 'grid-cols-2 grid-rows-3 md:grid-cols-3 md:grid-rows-2'
              : 'grid-cols-2 grid-rows-3 md:grid-cols-3 md:grid-rows-2';

  return (
    <div className="fixed inset-0 z-50 h-[100dvh] max-h-[100dvh] flex flex-col overflow-hidden bg-black text-white">
      {/* Vùng phát âm thanh độc lập cho từng peer (tránh mất tiếng trên iOS Safari khi gọi thoại/tắt cam) */}
      <div className="sr-only" aria-hidden="true">
        {Object.entries(remoteStreams || {}).map(([peerId, stream]) =>
          String(peerId) !== myId && stream ? (
            <RemoteAudioPlayer
              key={String(peerId)}
              stream={stream}
              unlockSignal={audioUnlockTick}
              onAutoplayBlocked={setAudioAutoplayBlocked}
            />
          ) : null
        )}
      </div>

      {/* Header cuộc gọi nhóm gọn trên nền đen */}
      <header className="shrink-0 px-3.5 py-2.5 sm:px-5 border-b border-neutral-900 flex items-center justify-between gap-3 bg-black/90">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar
            src={groupCallState.conversationAvatar}
            name={groupCallState.conversationName}
            size="sm"
          />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold truncate">
              {groupCallState.conversationName}
            </h2>
            <p className="text-[11px] sm:text-xs text-neutral-400 flex items-center gap-1.5 min-w-0 truncate">
              <span className="inline-flex items-center gap-1 shrink-0">
                <Users className="w-3.5 h-3.5" />
                {tileCount}/{groupCallState.maxParticipants}
              </span>
              <span className="shrink-0">•</span>
              <span className="shrink-0">
                {groupCallState.status === 'connected'
                  ? formatCallDuration(durationSec)
                  : 'Đang đổ chuông...'}
              </span>
              {ringingParticipants.length > 0 && (
                <>
                  <span className="shrink-0">•</span>
                  <span className="text-amber-400/90 truncate">
                    Đang gọi thêm {ringingParticipants.length} người...
                  </span>
                </>
              )}
            </p>
          </div>
        </div>

        {audioAutoplayBlocked && (
          <button
            type="button"
            onClick={() => {
              setAudioAutoplayBlocked(false);
              setAudioUnlockTick((t) => t + 1);
            }}
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-black text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Chạm để bật tiếng</span>
          </button>
        )}
      </header>

      {/* Lưới động chuẩn Messenger/Zalo trên nền đen, khóa chặt trong không gian còn lại giữa Header và Footer */}
      <div className="flex-1 min-h-0 w-full p-2 overflow-hidden">
        <div className={`grid ${gridClass} gap-2 w-full h-full min-h-0`}>
          {tiles.map((p, idx) => {
            const uid = String(p.userId);
            const isLocal = uid === myId;
            const effectiveParticipant = isLocal
              ? { ...p, isMuted: groupCallState.isMuted, isVideoOff: groupCallState.isVideoOff }
              : p;

            // Với 3 hoặc 5 người trên mobile (<768px): ô cuối cùng ở hàng dưới có cùng chiều rộng 1 ô (w-1/2) và căn giữa
            const isOddLastMobile =
              (tileCount === 3 || tileCount === 5) && idx === tileCount - 1;
            const tileWrapperClass = isOddLastMobile
              ? 'col-span-2 w-1/2 mx-auto md:col-span-1 md:w-full'
              : 'w-full';

            return (
              <div key={uid} className={`h-full min-h-0 min-w-0 ${tileWrapperClass}`}>
                <ParticipantTile
                  participant={effectiveParticipant}
                  stream={isLocal ? localStream : remoteStreams?.[uid] || null}
                  isLocal={isLocal}
                  isVideoCall={isVideoCall}
                  cameraFacingMode={cameraFacingMode}
                  connectionState={peerStatuses?.[uid]}
                />
              </div>
            );
          })}
        </div>
      </div>

      {/* Thanh điều khiển phía dưới gọn, hỗ trợ safe-area điện thoại */}
      <footer className="shrink-0 px-4 pt-2.5 pb-[max(1rem,env(safe-area-inset-bottom))] bg-black/95 border-t border-neutral-900 flex items-center justify-center gap-4 sm:gap-5">
        {isVideoCall && (
          <>
            <button
              type="button"
              onClick={onSwitchCamera}
              aria-label="Chuyển camera trước/sau"
              title="Đổi camera"
              className="w-12 h-12 rounded-full bg-neutral-800 hover:bg-neutral-700 text-white flex items-center justify-center transition cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
            </button>

            <button
              type="button"
              onClick={onToggleVideo}
              aria-label={groupCallState.isVideoOff ? 'Bật camera' : 'Tắt camera'}
              className={`w-12 h-12 rounded-full flex items-center justify-center transition cursor-pointer ${
                groupCallState.isVideoOff
                  ? 'bg-white text-black'
                  : 'bg-neutral-800 hover:bg-neutral-700 text-white'
              }`}
            >
              {groupCallState.isVideoOff ? (
                <VideoOff className="w-5 h-5" />
              ) : (
                <Video className="w-5 h-5" />
              )}
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onToggleAudio}
          aria-label={groupCallState.isMuted ? 'Bật micro' : 'Tắt micro'}
          className={`w-12 h-12 rounded-full flex items-center justify-center transition cursor-pointer ${
            groupCallState.isMuted
              ? 'bg-white text-black'
              : 'bg-neutral-800 hover:bg-neutral-700 text-white'
          }`}
        >
          {groupCallState.isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        <button
          type="button"
          onClick={onLeave}
          aria-label="Rời cuộc gọi nhóm"
          title="Rời cuộc gọi"
          className="w-14 h-12 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg shadow-rose-600/30 transition cursor-pointer"
        >
          <PhoneOff className="w-5 h-5" />
        </button>
      </footer>
    </div>
  );
}
