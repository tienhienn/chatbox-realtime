import React, { useEffect, useRef, useState } from 'react';
import Avatar from './Avatar';
import { attachMediaStreamToElement } from '../utils/webrtcMedia';
import {
  Phone,
  PhoneOff,
  Video,
  VideoOff,
  Mic,
  MicOff,
  RotateCcw,
  Users,
  Loader2,
  Volume2,
} from 'lucide-react';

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

function formatCallDuration(seconds = 0) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Thẻ thành viên trong cuộc gọi nhóm:
 * - Hiển thị Video hoặc Avatar + tên hiển thị
 * - Nhận diện người đang nói bằng Web Audio API (AnalyserNode) và dọn dẹp AudioContext khi unmount
 */
function ParticipantTile({
  participant,
  stream,
  isLocal,
  isVideoCall,
  connectionState,
}) {
  const videoRef = useRef(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  const showVideo =
    isVideoCall && !participant.isVideoOff && Boolean(stream?.getVideoTracks?.().some((t) => t.enabled));

  useEffect(() => {
    if (videoRef.current && stream && showVideo) {
      attachMediaStreamToElement(videoRef.current, stream, { muted: true });
    }
  }, [stream, showVideo]);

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

  return (
    <div
      className={`relative rounded-2xl overflow-hidden bg-slate-900 border-2 flex items-center justify-center min-h-[160px] sm:min-h-[200px] transition-colors ${
        isSpeaking ? 'border-emerald-400 shadow-lg shadow-emerald-500/20' : 'border-slate-700/80'
      }`}
    >
      {showVideo ? (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          muted
          className={`w-full h-full object-cover ${isLocal ? '-scale-x-100' : ''}`}
        />
      ) : (
        <div className="flex flex-col items-center justify-center gap-2.5 p-4 text-center">
          <div className={`rounded-full p-1 transition ${isSpeaking ? 'ring-4 ring-emerald-400/60' : ''}`}>
            <Avatar src={participant.avatarUrl} name={participant.displayName} size="xl" />
          </div>
          <p className="text-sm font-semibold text-white truncate max-w-[180px]">
            {participant.displayName} {isLocal ? '(Bạn)' : ''}
          </p>
        </div>
      )}

      {/* Nhãn tên & trạng thái mic ở góc dưới */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-2 pointer-events-none">
        <span className="px-2.5 py-1 rounded-lg bg-slate-950/70 backdrop-blur-xs text-white text-xs font-medium truncate max-w-[75%]">
          {participant.displayName} {isLocal ? '(Bạn)' : ''}
        </span>

        <div className="flex items-center gap-1.5 shrink-0">
          {isConnecting && (
            <span className="px-2 py-1 rounded-lg bg-amber-500/85 text-white text-[10px] font-semibold inline-flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" />
              Đang kết nối
            </span>
          )}
          {participant.isMuted && (
            <span className="p-1.5 rounded-lg bg-rose-600/90 text-white" title="Đang tắt micro">
              <MicOff className="w-3.5 h-3.5" />
            </span>
          )}
        </div>
      </div>
    </div>
  );
}

export default function GroupCallOverlay({
  groupCallState,
  currentUser,
  localStream,
  remoteStreams,
  peerStatuses,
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
      <div className="fixed inset-0 z-50 bg-slate-950/85 backdrop-blur-md flex items-center justify-center p-4">
        <div className="w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-700/80 p-6 text-center space-y-6 shadow-2xl">
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              <Avatar
                src={groupCallState.conversationAvatar}
                name={groupCallState.conversationName}
                size="xl"
              />
              <span className="absolute -bottom-1 -right-1 w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center border-2 border-slate-900">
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
              <p className="text-xs text-slate-300">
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
              <span className="text-xs font-medium text-slate-300">Từ chối</span>
            </button>

            <button
              type="button"
              onClick={onAccept}
              className="flex flex-col items-center gap-1.5 group cursor-pointer"
            >
              <span className="w-14 h-14 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white flex items-center justify-center shadow-lg transition">
                {isVideoCall ? <Video className="w-6 h-6" /> : <Phone className="w-6 h-6" />}
              </span>
              <span className="text-xs font-medium text-slate-300">Tham gia</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const allParticipants = groupCallState.participants || [];
  const joinedParticipants = allParticipants.filter((p) => p.status === 'joined');
  const ringingParticipants = allParticipants.filter((p) => p.status === 'ringing');

  // Đảm bảo bản thân luôn xuất hiện trong lưới
  const tiles = joinedParticipants.some((p) => p.userId === myId)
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

  const tileCount = tiles.length;
  const gridClass =
    tileCount <= 2
      ? 'grid-cols-1 sm:grid-cols-2'
      : tileCount <= 4
        ? 'grid-cols-2'
        : 'grid-cols-2 md:grid-cols-3';

  return (
    <div className="fixed inset-0 z-50 bg-slate-950 text-white flex flex-col h-screen h-[100dvh]">
      {/* Vùng phát âm thanh độc lập cho từng peer (tránh mất tiếng trên iOS Safari khi gọi thoại/tắt cam) */}
      <div className="sr-only" aria-hidden="true">
        {Object.entries(remoteStreams || {}).map(([peerId, stream]) =>
          peerId !== myId && stream ? (
            <RemoteAudioPlayer
              key={peerId}
              stream={stream}
              unlockSignal={audioUnlockTick}
              onAutoplayBlocked={setAudioAutoplayBlocked}
            />
          ) : null
        )}
      </div>

      {/* Header cuộc gọi nhóm */}
      <header className="shrink-0 px-4 py-3 sm:px-6 border-b border-slate-800 flex items-center justify-between gap-3 bg-slate-900/80 backdrop-blur-md">
        <div className="flex items-center gap-3 min-w-0">
          <Avatar
            src={groupCallState.conversationAvatar}
            name={groupCallState.conversationName}
            size="sm"
          />
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-bold truncate">
              {groupCallState.conversationName}
            </h2>
            <p className="text-xs text-slate-400 flex items-center gap-2">
              <span className="inline-flex items-center gap-1">
                <Users className="w-3.5 h-3.5" />
                {tileCount}/{groupCallState.maxParticipants}
              </span>
              <span>•</span>
              <span>
                {groupCallState.status === 'connected'
                  ? formatCallDuration(durationSec)
                  : 'Đang chờ thành viên bắt máy...'}
              </span>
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
            className="px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>Chạm để bật tiếng</span>
          </button>
        )}
      </header>

      {/* Lưới động (Dynamic Grid) các thành viên */}
      <div className="flex-1 min-h-0 overflow-y-auto p-3 sm:p-5 flex flex-col gap-3">
        <div className={`grid ${gridClass} gap-3 flex-1 auto-rows-fr`}>
          {tiles.map((p) => {
            const isLocal = p.userId === myId;
            const effectiveParticipant = isLocal
              ? { ...p, isMuted: groupCallState.isMuted, isVideoOff: groupCallState.isVideoOff }
              : p;
            return (
              <ParticipantTile
                key={p.userId}
                participant={effectiveParticipant}
                stream={isLocal ? localStream : remoteStreams[p.userId]}
                isLocal={isLocal}
                isVideoCall={isVideoCall}
                connectionState={peerStatuses[p.userId]}
              />
            );
          })}
        </div>

        {/* Thành viên đang đổ chuông */}
        {ringingParticipants.length > 0 && (
          <div className="shrink-0 flex flex-wrap items-center gap-2 px-2 py-1.5">
            <span className="text-[11px] text-slate-400 font-medium">Đang gọi:</span>
            {ringingParticipants.map((rp) => (
              <span
                key={rp.userId}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-slate-800/80 border border-slate-700 text-xs text-slate-300 opacity-80"
              >
                <Avatar src={rp.avatarUrl} name={rp.displayName} size="xs" />
                <span className="truncate max-w-[120px]">{rp.displayName}</span>
                <span className="text-[10px] text-amber-400">Đang đổ chuông...</span>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Thanh điều khiển phía dưới (hỗ trợ safe-area mobile) */}
      <footer className="shrink-0 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] border-t border-slate-800 bg-slate-900/90 backdrop-blur-md flex items-center justify-center gap-3 sm:gap-5">
        <button
          type="button"
          onClick={onToggleAudio}
          aria-label={groupCallState.isMuted ? 'Bật micro' : 'Tắt micro'}
          className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition cursor-pointer ${
            groupCallState.isMuted
              ? 'bg-rose-600/20 text-rose-400 border border-rose-500/40'
              : 'bg-slate-800 hover:bg-slate-700 text-white'
          }`}
        >
          {groupCallState.isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </button>

        {isVideoCall && (
          <>
            <button
              type="button"
              onClick={onToggleVideo}
              aria-label={groupCallState.isVideoOff ? 'Bật camera' : 'Tắt camera'}
              className={`w-12 h-12 sm:w-13 sm:h-13 rounded-full flex items-center justify-center transition cursor-pointer ${
                groupCallState.isVideoOff
                  ? 'bg-rose-600/20 text-rose-400 border border-rose-500/40'
                  : 'bg-slate-800 hover:bg-slate-700 text-white'
              }`}
            >
              {groupCallState.isVideoOff ? (
                <VideoOff className="w-5 h-5" />
              ) : (
                <Video className="w-5 h-5" />
              )}
            </button>

            <button
              type="button"
              onClick={onSwitchCamera}
              aria-label="Chuyển camera trước/sau"
              title="Đổi camera"
              className="w-12 h-12 sm:w-13 sm:h-13 rounded-full bg-slate-800 hover:bg-slate-700 text-white flex items-center justify-center transition cursor-pointer"
            >
              <RotateCcw className="w-5 h-5" />
            </button>
          </>
        )}

        <button
          type="button"
          onClick={onLeave}
          aria-label="Rời cuộc gọi nhóm"
          className="px-5 h-12 sm:h-13 rounded-full bg-rose-600 hover:bg-rose-700 text-white font-semibold text-sm inline-flex items-center gap-2 shadow-lg shadow-rose-600/30 transition cursor-pointer"
        >
          <PhoneOff className="w-5 h-5" />
          <span>Rời cuộc gọi</span>
        </button>
      </footer>
    </div>
  );
}
