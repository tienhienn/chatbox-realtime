import React, { useEffect, useRef, useState } from 'react';
import { Trash2, Square, Play, Pause, Send, Loader2, Mic } from 'lucide-react';
import { stopAllVoiceMessages } from './SecureAudioPlayer';

const MAX_RECORD_SECONDS = 120; // Tối đa 2 phút mỗi tin nhắn thoại

function formatMMSS(seconds = 0) {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function pickSupportedAudioMimeType() {
  if (typeof MediaRecorder === 'undefined' || typeof MediaRecorder.isTypeSupported !== 'function') {
    return '';
  }
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
    'audio/ogg',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

function extensionForMime(mime = '') {
  const base = mime.split(';')[0].trim().toLowerCase();
  if (base === 'audio/mp4' || base === 'audio/x-m4a') return 'm4a';
  if (base === 'audio/ogg') return 'ogg';
  if (base === 'audio/wav') return 'wav';
  return 'webm';
}

export default function VoiceRecorderBar({ onCancel, onSendVoice, disabled = false }) {
  const [phase, setPhase] = useState('starting'); // 'starting' | 'recording' | 'preview' | 'sending'
  const [elapsedSec, setElapsedSec] = useState(0);
  const [liveBars, setLiveBars] = useState(() => Array(24).fill(18));
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const streamRef = useRef(null);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);
  const startedAtRef = useRef(0);
  const timerRef = useRef(null);
  const audioCtxRef = useRef(null);
  const meterIntervalRef = useRef(null);
  const collectedSamplesRef = useRef([]);
  const recordedBlobRef = useRef(null);
  const recordedMimeRef = useRef('audio/webm');
  const previewUrlRef = useRef('');
  const previewAudioRef = useRef(null);
  const sendOnStopRef = useRef(false);
  const finalDurationRef = useRef(0);

  const cleanupMediaResources = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (meterIntervalRef.current) {
      clearInterval(meterIntervalRef.current);
      meterIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  const buildCompactWaveform = () => {
    const raw = collectedSamplesRef.current;
    const targetCount = 24;
    if (!raw || raw.length === 0) {
      return Array(targetCount).fill(35);
    }
    const result = [];
    for (let i = 0; i < targetCount; i += 1) {
      const idx = Math.min(raw.length - 1, Math.floor((i / targetCount) * raw.length));
      result.push(Math.max(15, Math.min(100, Math.round(raw[idx]))));
    }
    return result;
  };

  const dispatchVoicePayload = async (blob, mime, durationSec) => {
    if (!blob || blob.size === 0) {
      setErrorMsg('Bản ghi âm trống, vui lòng thử lại.');
      setPhase('preview');
      return;
    }
    setPhase('sending');
    const cleanMime = (mime || blob.type || 'audio/webm').split(';')[0].trim() || 'audio/webm';
    const ext = extensionForMime(cleanMime);
    const file = new File([blob], `voice_${Date.now()}.${ext}`, {
      type: cleanMime,
      lastModified: Date.now(),
    });
    const waveform = buildCompactWaveform();
    const ok = await onSendVoice?.({
      file,
      durationSeconds: Math.max(1, Math.round(durationSec || 1)),
      waveform,
    });
    if (ok === false) {
      setPhase('preview');
    }
  };

  useEffect(() => {
    let cancelled = false;
    stopAllVoiceMessages();

    const startRecording = async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        setErrorMsg('Trình duyệt của bạn không hỗ trợ ghi âm.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true,
          },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const chosenMime = pickSupportedAudioMimeType();
        const recorder = chosenMime
          ? new MediaRecorder(stream, { mimeType: chosenMime })
          : new MediaRecorder(stream);

        recordedMimeRef.current = recorder.mimeType || chosenMime || 'audio/webm';
        recorderRef.current = recorder;
        chunksRef.current = [];
        collectedSamplesRef.current = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) {
            chunksRef.current.push(e.data);
          }
        };

        recorder.onstop = () => {
          cleanupMediaResources();
          const mime = recordedMimeRef.current || 'audio/webm';
          const blob = new Blob(chunksRef.current, { type: mime });
          recordedBlobRef.current = blob;
          const dur =
            finalDurationRef.current ||
            Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
          finalDurationRef.current = dur;

          if (previewUrlRef.current) {
            URL.revokeObjectURL(previewUrlRef.current);
          }
          previewUrlRef.current = URL.createObjectURL(blob);

          if (sendOnStopRef.current) {
            sendOnStopRef.current = false;
            dispatchVoicePayload(blob, mime, dur);
          } else if (!cancelled) {
            setPhase('preview');
          }
        };

        // Đo sóng âm realtime bằng Web Audio API
        try {
          const AudioCtx = window.AudioContext || window.webkitAudioContext;
          if (AudioCtx) {
            const ctx = new AudioCtx();
            const source = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 128;
            source.connect(analyser);
            audioCtxRef.current = ctx;
            const data = new Uint8Array(analyser.frequencyBinCount);

            meterIntervalRef.current = setInterval(() => {
              analyser.getByteFrequencyData(data);
              let sum = 0;
              for (let i = 0; i < data.length; i += 1) sum += data[i];
              const avg = sum / data.length;
              const normalized = Math.max(14, Math.min(100, Math.round((avg / 95) * 100)));
              collectedSamplesRef.current.push(normalized);
              setLiveBars((prev) => [...prev.slice(1), normalized]);
            }, 120);
          }
        } catch {
          // Không cản trở ghi âm nếu AudioContext không khả dụng
        }

        startedAtRef.current = Date.now();
        recorder.start(250);
        setPhase('recording');

        timerRef.current = setInterval(() => {
          const sec = Math.floor((Date.now() - startedAtRef.current) / 1000);
          setElapsedSec(sec);
          if (sec >= MAX_RECORD_SECONDS) {
            finalDurationRef.current = MAX_RECORD_SECONDS;
            if (recorderRef.current && recorderRef.current.state === 'recording') {
              recorderRef.current.stop();
            }
          }
        }, 250);
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(
            err?.name === 'NotAllowedError'
              ? 'Bạn đã từ chối quyền Micro. Hãy cấp quyền Micro cho trình duyệt để ghi âm.'
              : 'Không thể truy cập Micro trên thiết bị này.'
          );
        }
      }
    };

    startRecording();

    return () => {
      cancelled = true;
      if (recorderRef.current && recorderRef.current.state === 'recording') {
        try {
          recorderRef.current.onstop = null;
          recorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupMediaResources();
      if (previewAudioRef.current) {
        previewAudioRef.current.pause();
      }
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
        previewUrlRef.current = '';
      }
    };
  }, []);

  const handleStopToPreview = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      finalDurationRef.current = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      recorderRef.current.stop();
    }
  };

  const handleCancelClick = () => {
    if (recorderRef.current && recorderRef.current.state === 'recording') {
      recorderRef.current.onstop = null;
      try {
        recorderRef.current.stop();
      } catch {
        // ignore
      }
    }
    cleanupMediaResources();
    onCancel?.();
  };

  const handleSendClick = () => {
    if (disabled || phase === 'sending') return;
    if (previewAudioRef.current) {
      previewAudioRef.current.pause();
      setPreviewPlaying(false);
    }
    if (phase === 'recording' && recorderRef.current && recorderRef.current.state === 'recording') {
      finalDurationRef.current = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
      sendOnStopRef.current = true;
      recorderRef.current.stop();
      return;
    }
    if (phase === 'preview' && recordedBlobRef.current) {
      dispatchVoicePayload(
        recordedBlobRef.current,
        recordedMimeRef.current,
        finalDurationRef.current || elapsedSec || 1
      );
    }
  };

  const handleTogglePreviewPlay = () => {
    const el = previewAudioRef.current;
    if (!el || !previewUrlRef.current) return;
    if (previewPlaying) {
      el.pause();
      setPreviewPlaying(false);
      return;
    }
    if (el.src !== previewUrlRef.current) {
      el.src = previewUrlRef.current;
    }
    el.play()
      .then(() => setPreviewPlaying(true))
      .catch(() => setPreviewPlaying(false));
  };

  if (errorMsg) {
    return (
      <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-400">
        <span className="truncate">{errorMsg}</span>
        <button
          type="button"
          onClick={handleCancelClick}
          className="px-2.5 py-1 rounded-lg bg-rose-500 text-white font-semibold shrink-0 cursor-pointer"
        >
          Đóng
        </button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 px-2.5 py-2 rounded-2xl cw-surface border border-blue-500/30 shadow-xs">
      <audio
        ref={previewAudioRef}
        playsInline
        onEnded={() => setPreviewPlaying(false)}
        onPause={() => setPreviewPlaying(false)}
      />

      {/* Nút Hủy bản ghi */}
      <button
        type="button"
        onClick={handleCancelClick}
        disabled={phase === 'sending'}
        title="Hủy ghi âm"
        aria-label="Hủy ghi âm"
        className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10 transition shrink-0 disabled:opacity-40 cursor-pointer"
      >
        <Trash2 className="w-4 h-4" />
      </button>

      {/* Khu vực trạng thái ghi âm / nghe thử */}
      <div className="flex-1 min-w-0 flex items-center gap-2.5">
        {phase === 'recording' || phase === 'starting' ? (
          <>
            <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-rose-500 shrink-0">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-500 animate-pulse" />
              <span className="font-mono">{formatMMSS(elapsedSec)}</span>
            </span>
            <div className="flex-1 h-7 flex items-center gap-[2px] overflow-hidden">
              {liveBars.map((amp, i) => (
                <span
                  key={i}
                  style={{ height: `${amp}%` }}
                  className="flex-1 rounded-full bg-blue-500/80 dark:bg-blue-400/80 transition-all duration-100"
                />
              ))}
            </div>
            <button
              type="button"
              onClick={handleStopToPreview}
              title="Dừng để nghe thử"
              aria-label="Dừng ghi âm để nghe thử"
              className="p-1.5 rounded-lg bg-neutral-200 dark:bg-slate-700 hover:bg-neutral-300 dark:hover:bg-slate-600 cw-text-main transition shrink-0 cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              onClick={handleTogglePreviewPlay}
              disabled={phase === 'sending'}
              aria-label={previewPlaying ? 'Tạm dừng nghe thử' : 'Nghe thử bản ghi'}
              className="w-8 h-8 rounded-full bg-blue-600 hover:bg-blue-700 text-white flex items-center justify-center shrink-0 transition cursor-pointer disabled:opacity-50"
            >
              {previewPlaying ? (
                <Pause className="w-3.5 h-3.5 fill-current" />
              ) : (
                <Play className="w-3.5 h-3.5 fill-current ml-0.5" />
              )}
            </button>
            <div className="min-w-0 flex-1 flex items-center gap-2">
              <Mic className="w-3.5 h-3.5 text-blue-500 shrink-0" />
              <span className="text-xs font-medium cw-text-main truncate">
                {phase === 'sending' ? 'Đang gửi tin nhắn thoại...' : 'Sẵn sàng gửi bản ghi'}
              </span>
              <span className="text-xs font-mono cw-text-secondary shrink-0">
                {formatMMSS(finalDurationRef.current || elapsedSec)}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Nút Gửi tin nhắn thoại */}
      <button
        type="button"
        onClick={handleSendClick}
        disabled={disabled || phase === 'starting' || phase === 'sending'}
        title="Gửi tin nhắn thoại"
        aria-label="Gửi tin nhắn thoại"
        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition shadow-xs shrink-0 disabled:opacity-50 cursor-pointer"
      >
        {phase === 'sending' ? (
          <Loader2 className="w-4 h-4 animate-spin" />
        ) : (
          <Send className="w-4 h-4" />
        )}
        <span className="hidden sm:inline">Gửi</span>
      </button>
    </div>
  );
}
