import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, Loader2, AlertTriangle, RotateCcw } from 'lucide-react';
import {
  getCachedSecureMedia,
  getSecureMedia,
  invalidateSecureMedia,
} from '../services/mediaService';

// Đảm bảo chỉ có 1 tin nhắn thoại được phát tại một thời điểm trên toàn ứng dụng
let activeVoiceStopper = null;

export function stopAllVoiceMessages() {
  if (typeof activeVoiceStopper === 'function') {
    try {
      activeVoiceStopper();
    } catch {
      // ignore
    }
    activeVoiceStopper = null;
  }
}

function formatAudioTime(seconds = 0) {
  const safe = Number.isFinite(seconds) && seconds > 0 ? Math.floor(seconds) : 0;
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const DEFAULT_WAVEFORM = [
  24, 42, 65, 38, 78, 54, 90, 48, 62, 84, 36, 70, 52, 88, 44, 68, 76, 40, 58, 82, 46, 60, 34, 50,
];

const PLAYBACK_RATES = [1, 1.5, 2];

export default function SecureAudioPlayer({
  att,
  isMine = false,
  currentUserId,
}) {
  const initialCache = att?.url ? getCachedSecureMedia(att.url, currentUserId) : null;
  const [mediaUrl, setMediaUrl] = useState(initialCache?.url || '');
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(
    typeof att?.durationSeconds === 'number' && att.durationSeconds > 0 ? att.durationSeconds : 0
  );
  const [rateIndex, setRateIndex] = useState(0);

  const audioRef = useRef(null);
  const retryRef = useRef(0);
  const mountedRef = useRef(true);

  const bars =
    Array.isArray(att?.waveform) && att.waveform.length >= 8 ? att.waveform : DEFAULT_WAVEFORM;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
    };
  }, []);

  useEffect(() => {
    const cached = att?.url ? getCachedSecureMedia(att.url, currentUserId) : null;
    if (cached?.url) {
      setMediaUrl(cached.url);
    }
  }, [att?.url, currentUserId]);

  const stopSelf = () => {
    const el = audioRef.current;
    if (el && !el.paused) {
      el.pause();
    }
    if (mountedRef.current) {
      setIsPlaying(false);
    }
  };

  const resolveAndPlay = async (bypassCache = false) => {
    if (!att?.url) {
      setFailed(true);
      return;
    }

    stopAllVoiceMessages();
    setFailed(false);

    let urlToUse = bypassCache ? '' : mediaUrl;
    if (!urlToUse) {
      setLoading(true);
      const data = await getSecureMedia(att.url, currentUserId, { bypassCache });
      if (!mountedRef.current) return;
      setLoading(false);
      if (!data?.url) {
        setFailed(true);
        return;
      }
      urlToUse = data.url;
      setMediaUrl(urlToUse);
    }

    const el = audioRef.current;
    if (!el) return;

    if (el.src !== urlToUse) {
      el.src = urlToUse;
      el.load();
    }
    el.playbackRate = PLAYBACK_RATES[rateIndex];

    try {
      activeVoiceStopper = stopSelf;
      await el.play();
      if (mountedRef.current) {
        setIsPlaying(true);
      }
    } catch {
      if (retryRef.current < 1 && !bypassCache) {
        retryRef.current += 1;
        invalidateSecureMedia(att.url);
        setMediaUrl('');
        await resolveAndPlay(true);
      } else if (mountedRef.current) {
        setIsPlaying(false);
        setFailed(true);
      }
    }
  };

  const handleTogglePlay = (e) => {
    e.stopPropagation();
    if (loading) return;
    const el = audioRef.current;
    if (isPlaying && el) {
      el.pause();
      setIsPlaying(false);
      if (activeVoiceStopper === stopSelf) activeVoiceStopper = null;
      return;
    }
    resolveAndPlay(false);
  };

  const handleSeek = (e) => {
    e.stopPropagation();
    const el = audioRef.current;
    const total = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    if (!el || !total) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * total;
    setCurrentTime(el.currentTime);
  };

  const handleCycleRate = (e) => {
    e.stopPropagation();
    const nextIdx = (rateIndex + 1) % PLAYBACK_RATES.length;
    setRateIndex(nextIdx);
    if (audioRef.current) {
      audioRef.current.playbackRate = PLAYBACK_RATES[nextIdx];
    }
  };

  const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;

  return (
    <div
      className="flex items-center gap-2.5 min-w-[210px] sm:min-w-[245px] max-w-[300px] py-0.5 select-none"
      onClick={(e) => e.stopPropagation()}
    >
      <audio
        ref={audioRef}
        preload="none"
        playsInline
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => {
          setCurrentTime(e.currentTarget.currentTime || 0);
        }}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
          if (activeVoiceStopper === stopSelf) activeVoiceStopper = null;
        }}
        onPause={() => {
          setIsPlaying(false);
        }}
      />

      {/* Nút Play / Pause */}
      <button
        type="button"
        onClick={handleTogglePlay}
        aria-label={isPlaying ? 'Tạm dừng tin nhắn thoại' : 'Phát tin nhắn thoại'}
        className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition cursor-pointer ${
          isMine
            ? 'bg-white/20 hover:bg-white/30 text-white'
            : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
        }`}
      >
        {loading ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : failed ? (
          <RotateCcw className="w-4 h-4" />
        ) : isPlaying ? (
          <Pause className="w-4 h-4 fill-current" />
        ) : (
          <Play className="w-4 h-4 fill-current ml-0.5" />
        )}
      </button>

      {/* Sóng âm có thể bấm tua + thời lượng */}
      <div className="flex-1 min-w-0 flex flex-col gap-1">
        {failed ? (
          <div className="flex items-center gap-1 text-[11px] opacity-90">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Không phát được, chạm để thử lại</span>
          </div>
        ) : (
          <div
            role="slider"
            tabIndex={0}
            aria-label="Tiến trình tin nhắn thoại"
            aria-valuemin={0}
            aria-valuemax={Math.round(duration)}
            aria-valuenow={Math.round(currentTime)}
            onClick={handleSeek}
            className="h-7 flex items-center gap-[2.5px] cursor-pointer"
          >
            {bars.map((amp, i) => {
              const barRatio = (i + 1) / bars.length;
              const isFilled = barRatio <= progress;
              const heightPct = Math.max(18, Math.min(100, amp));
              return (
                <span
                  key={i}
                  style={{ height: `${heightPct}%` }}
                  className={`flex-1 rounded-full transition-colors ${
                    isMine
                      ? isFilled
                        ? 'bg-white'
                        : 'bg-white/40'
                      : isFilled
                        ? 'bg-blue-600 dark:bg-blue-400'
                        : 'bg-slate-400/45 dark:bg-slate-500/50'
                  }`}
                />
              );
            })}
          </div>
        )}

        <div className="flex items-center justify-between text-[10px] font-mono opacity-85">
          <span>
            {isPlaying || currentTime > 0
              ? `${formatAudioTime(currentTime)} / ${formatAudioTime(duration)}`
              : formatAudioTime(duration)}
          </span>
          <button
            type="button"
            onClick={handleCycleRate}
            title="Đổi tốc độ phát"
            className={`px-1.5 py-0.5 rounded-md text-[10px] font-semibold transition cursor-pointer ${
              isMine
                ? 'bg-white/20 hover:bg-white/30 text-white'
                : 'bg-black/10 hover:bg-black/15 dark:bg-white/10 dark:hover:bg-white/20'
            }`}
          >
            {PLAYBACK_RATES[rateIndex]}x
          </button>
        </div>
      </div>
    </div>
  );
}
