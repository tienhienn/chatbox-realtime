/**
 * sound.service.js
 * Quản lý tập trung toàn bộ hệ thống âm thanh thông báo và nhạc chuông cho ChatWeb:
 * 1. Nhạc chuông cuộc gọi đến: Piano lãng mạn 18s (từ assets frontend, lặp mượt)
 * 2. Âm báo gọi đi: Tiếng tút tút định kỳ
 * 3. Âm báo tin nhắn mới: Tiếng ting ngắn, chống phát trùng Socket.IO
 * 4. Âm kết thúc cuộc gọi: Ngắn, nhẹ nhàng
 *
 * Tính năng nâng cao:
 * - Tùy chọn Bật/Tắt âm thanh tổng thể, Bật/Tắt riêng nhạc chuông, và Thanh trượt âm lượng (0–100%)
 * - Lưu tùy chọn người dùng vào localStorage
 * - Chống phát chồng chéo khi nhận sự kiện Socket.IO trùng lặp
 * - Mở khóa Autoplay chuẩn cho Safari iOS, Android Chrome & Desktop; không gây crash nếu bị chặn
 * - Dừng ngay lập tức khi bắt máy, từ chối, hủy, timeout hoặc mất kết nối
 */

import { DEFAULT_RINGTONE_ID, RINGTONE_ID_SET, getRingtoneById } from '../config/ringtones.js';

const STORAGE_KEY_SOUND_ENABLED = 'chatweb_sound_enabled';
const STORAGE_KEY_RINGTONE_ENABLED = 'chatweb_ringtone_enabled';
const STORAGE_KEY_SOUND_VOLUME = 'chatweb_sound_volume';
const STORAGE_KEY_INCOMING_RINGTONE = 'chatweb_incoming_ringtone';

class SoundService {
  constructor() {
    this.soundEnabled = this.loadBooleanPreference(STORAGE_KEY_SOUND_ENABLED, true);
    this.ringtoneEnabled = this.loadBooleanPreference(STORAGE_KEY_RINGTONE_ENABLED, true);
    this.volume = this.loadVolumePreference();
    this.selectedRingtoneId = this.loadRingtonePreference();
    this.audioElements = {};
    this.previewAudio = null;
    this.previewingRingtoneId = null;
    this.audioUnlocked = false;
    this.currentPlayingCategory = 'none'; // 'incoming' | 'outgoing' | 'none'
    this.pendingBlockedCategory = null; // Lưu loại chuông bị autoplay chặn để phát bù khi user chạm màn hình
    this.recentMessageSoundIds = new Set();
    this.listeners = new Set();

    // Khởi tạo các phần tử audio
    this.initAudioElements();

    // Lắng nghe tương tác đầu tiên để mở khóa Autoplay trên iOS / Android
    this.setupAutoplayUnlock();
  }

  loadRingtonePreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_INCOMING_RINGTONE);
      if (saved && RINGTONE_ID_SET.has(saved)) return saved;
      return DEFAULT_RINGTONE_ID;
    } catch (_) {
      return DEFAULT_RINGTONE_ID;
    }
  }

  loadBooleanPreference(key, defaultValue) {
    try {
      const saved = localStorage.getItem(key);
      if (saved === null) return defaultValue;
      return saved === 'true';
    } catch (_) {
      return defaultValue;
    }
  }

  loadVolumePreference() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY_SOUND_VOLUME);
      if (saved === null) return 0.8;
      const parsed = parseFloat(saved);
      if (!Number.isFinite(parsed)) return 0.8;
      return Math.max(0, Math.min(1, parsed));
    } catch (_) {
      return 0.8;
    }
  }

  initAudioElements() {
    if (typeof window === 'undefined' && typeof globalThis.Audio === 'undefined') return;

    try {
      const ringtone = getRingtoneById(this.selectedRingtoneId);
      // 1. Nhạc chuông gọi đến: tải lười (preload='none') theo bài đã chọn
      const incoming = new Audio(ringtone.file);
      incoming.loop = true;
      incoming.preload = 'none';
      incoming.volume = this.volume;

      // 2. Âm báo gọi đi (lặp lại liên tục)
      const outgoing = new Audio('/sounds/outgoing-call.wav');
      outgoing.loop = true;
      outgoing.preload = 'auto';
      outgoing.volume = this.volume;

      // 3. Âm tin nhắn mới (phát 1 lần)
      const message = new Audio('/sounds/new-message.wav');
      message.loop = false;
      message.preload = 'auto';
      message.volume = this.volume;

      // 4. Âm kết thúc cuộc gọi (phát 1 lần)
      const callEnd = new Audio('/sounds/call-end.wav');
      callEnd.loop = false;
      callEnd.preload = 'auto';
      callEnd.volume = this.volume;

      this.audioElements = {
        incoming,
        outgoing,
        message,
        callEnd,
      };
    } catch (err) {
      console.warn('[SoundService] Init audio elements warning:', err);
    }
  }

  /**
   * Mở khóa chính sách Autoplay trên Safari iOS, Android Chrome & Desktop
   */
  setupAutoplayUnlock() {
    if (typeof window === 'undefined') return;

    const unlock = () => {
      if (this.audioUnlocked) return;
      this.audioUnlocked = true;

      // 1. Mở khóa Web AudioContext (giúp Safari iOS cho phép phát audio sau đó)
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === 'suspended') {
            ctx.resume().catch(() => {});
          }
          const buffer = ctx.createBuffer(1, 1, 22050);
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(ctx.destination);
          source.start(0);
          setTimeout(() => {
            try {
              ctx.close();
            } catch (_) {}
          }, 200);
        }
      } catch (_) {}

      // 2. Warm up các HTMLAudioElement ở chế độ muted trong tích tắc
      Object.entries(this.audioElements).forEach(([key, audio]) => {
        if (!audio) return;
        // Không chạm vào audio đang thực sự phát
        if (this.currentPlayingCategory === key && !audio.paused) return;

        try {
          const prevMuted = audio.muted;
          audio.muted = true;
          const p = audio.play();
          if (p !== undefined) {
            p.then(() => {
              // Chỉ pause nếu trong lúc chờ promise chưa có lệnh phát thật sự
              if (this.currentPlayingCategory !== key) {
                audio.pause();
                audio.currentTime = 0;
              }
              audio.muted = prevMuted;
            }).catch(() => {
              audio.muted = prevMuted;
            });
          } else {
            audio.muted = prevMuted;
          }
        } catch (_) {}
      });

      // 3. Nếu cuộc gọi đến đang chờ đổ chuông nhưng trước đó bị Autoplay chặn -> phát ngay
      if (this.pendingBlockedCategory === 'incoming' && this.currentPlayingCategory === 'incoming') {
        this.pendingBlockedCategory = null;
        const incomingAudio = this.audioElements.incoming;
        if (incomingAudio && incomingAudio.paused) {
          incomingAudio.muted = false;
          this.safePlay(incomingAudio, 'incoming');
        }
      }

      window.removeEventListener('pointerdown', unlock, true);
      window.removeEventListener('touchstart', unlock, true);
      window.removeEventListener('keydown', unlock, true);
    };

    window.addEventListener('pointerdown', unlock, { capture: true, once: true });
    window.addEventListener('touchstart', unlock, { capture: true, once: true });
    window.addEventListener('keydown', unlock, { capture: true, once: true });
  }

  /**
   * Đăng ký lắng nghe thay đổi cài đặt âm thanh
   */
  subscribe(callback) {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }

  notifyListeners() {
    const state = {
      soundEnabled: this.soundEnabled,
      ringtoneEnabled: this.ringtoneEnabled,
      volume: this.volume,
      selectedRingtoneId: this.selectedRingtoneId,
      previewingRingtoneId: this.previewingRingtoneId,
      autoplayBlocked: this.pendingBlockedCategory === 'incoming',
    };
    this.listeners.forEach((cb) => {
      try {
        cb(this.soundEnabled, state);
      } catch (_) {}
    });
  }

  getSelectedRingtoneId() {
    return this.selectedRingtoneId;
  }

  setSelectedRingtoneId(ringtoneId) {
    const validId = RINGTONE_ID_SET.has(ringtoneId) ? ringtoneId : DEFAULT_RINGTONE_ID;
    this.selectedRingtoneId = validId;
    try {
      localStorage.setItem(STORAGE_KEY_INCOMING_RINGTONE, validId);
    } catch (_) {}

    const ringtone = getRingtoneById(validId);
    if (this.audioElements.incoming) {
      const wasPlayingIncoming =
        this.currentPlayingCategory === 'incoming' && !this.audioElements.incoming.paused;
      if (!wasPlayingIncoming) {
        this.audioElements.incoming.src = ringtone.file;
      }
    }
    this.notifyListeners();
    return validId;
  }

  syncFromUser(user) {
    const serverRingtoneId = user?.chatSettings?.incomingRingtone;
    if (serverRingtoneId && RINGTONE_ID_SET.has(serverRingtoneId)) {
      if (serverRingtoneId !== this.selectedRingtoneId) {
        this.setSelectedRingtoneId(serverRingtoneId);
      }
    }
  }

  async previewRingtone(ringtoneId, { forceRestart = false } = {}) {
    if (typeof window === 'undefined' && typeof globalThis.Audio === 'undefined') {
      return { ok: false, reason: 'unsupported' };
    }
    const ringtone = getRingtoneById(ringtoneId);
    if (
      !forceRestart &&
      this.previewingRingtoneId === ringtone.id &&
      this.previewAudio &&
      !this.previewAudio.paused
    ) {
      this.stopPreview();
      return { ok: true, stopped: true };
    }

    this.stopPreview();
    this.stopCallRingtones();

    try {
      const audio = new Audio(ringtone.file);
      audio.loop = false;
      audio.volume = this.volume;
      audio.onended = () => {
        if (this.previewAudio === audio) {
          this.previewingRingtoneId = null;
          this.notifyListeners();
        }
      };
      this.previewAudio = audio;
      this.previewingRingtoneId = ringtone.id;
      this.notifyListeners();

      const p = audio.play();
      if (p !== undefined) {
        await p;
      }
      return { ok: true, ringtoneId: ringtone.id };
    } catch (err) {
      this.previewingRingtoneId = null;
      this.notifyListeners();
      return { ok: false, reason: err?.name || 'play_failed' };
    }
  }

  stopPreview() {
    if (this.previewAudio) {
      this.safeStop(this.previewAudio);
      this.previewAudio = null;
    }
    if (this.previewingRingtoneId !== null) {
      this.previewingRingtoneId = null;
      this.notifyListeners();
    }
  }

  isSoundEnabled() {
    return this.soundEnabled;
  }

  setSoundEnabled(enabled) {
    this.soundEnabled = Boolean(enabled);
    try {
      localStorage.setItem(STORAGE_KEY_SOUND_ENABLED, String(this.soundEnabled));
    } catch (_) {}

    if (!this.soundEnabled) {
      this.stopAll();
    }
    this.notifyListeners();
    return this.soundEnabled;
  }

  toggleSound() {
    return this.setSoundEnabled(!this.soundEnabled);
  }

  isRingtoneEnabled() {
    return this.ringtoneEnabled;
  }

  setRingtoneEnabled(enabled) {
    this.ringtoneEnabled = Boolean(enabled);
    try {
      localStorage.setItem(STORAGE_KEY_RINGTONE_ENABLED, String(this.ringtoneEnabled));
    } catch (_) {}

    if (!this.ringtoneEnabled && this.currentPlayingCategory === 'incoming') {
      this.stopCallRingtones();
    }
    this.notifyListeners();
    return this.ringtoneEnabled;
  }

  toggleRingtone() {
    return this.setRingtoneEnabled(!this.ringtoneEnabled);
  }

  getVolume() {
    return this.volume;
  }

  setVolume(vol) {
    const clamped = Math.max(0, Math.min(1, Number(vol) || 0));
    this.volume = clamped;
    try {
      localStorage.setItem(STORAGE_KEY_SOUND_VOLUME, String(clamped));
    } catch (_) {}

    Object.values(this.audioElements).forEach((audio) => {
      if (audio) {
        try {
          audio.volume = clamped;
        } catch (_) {}
      }
    });
    if (this.previewAudio) {
      try {
        this.previewAudio.volume = clamped;
      } catch (_) {}
    }

    this.notifyListeners();
    return this.volume;
  }

  safeStop(audio) {
    if (!audio) return;
    try {
      audio.pause();
      audio.currentTime = 0;
    } catch (_) {}
  }

  safePlay(audio, category = null) {
    if (!audio || !this.soundEnabled) return Promise.resolve(false);
    try {
      audio.volume = this.volume;
      const playPromise = audio.play();
      if (playPromise !== undefined) {
        return playPromise
          .then(() => {
            if (category && this.pendingBlockedCategory === category) {
              this.pendingBlockedCategory = null;
            }
            return true;
          })
          .catch((err) => {
            if (err?.name !== 'AbortError') {
              if (category) {
                this.pendingBlockedCategory = category;
              }
              console.warn('[SoundService] Autoplay prevented by browser:', err?.name);
            }
            return false;
          });
      }
      return Promise.resolve(true);
    } catch (err) {
      console.warn('[SoundService] safePlay error:', err?.name);
      return Promise.resolve(false);
    }
  }

  /**
   * 1. Phát nhạc chuông cuộc gọi đến (Piano lãng mạn, lặp mượt)
   * - Chống phát chồng hoặc giật lại từ đầu khi Socket.IO nhận trùng sự kiện call:incoming
   */
  playIncomingRingtone() {
    if (!this.soundEnabled || !this.ringtoneEnabled) return;

    const audio = this.audioElements.incoming;
    // Nếu đang đổ chuông gọi đến rồi thì không khởi động lại hay phát chồng
    if (this.currentPlayingCategory === 'incoming' && audio && !audio.paused) {
      return;
    }

    this.stopPreview();
    this.safeStop(this.audioElements.outgoing);
    this.safeStop(this.audioElements.callEnd);

    this.currentPlayingCategory = 'incoming';
    if (audio) {
      const ringtone = getRingtoneById(this.selectedRingtoneId);
      if (!audio.src || !audio.src.endsWith(ringtone.file)) {
        audio.src = ringtone.file;
      }
      audio.currentTime = 0;
      this.safePlay(audio, 'incoming');
    }
  }

  /**
   * 2. Phát âm báo gọi đi ("tút... tút..." định kỳ)
   */
  playOutgoingRingback() {
    if (!this.soundEnabled) return;

    const audio = this.audioElements.outgoing;
    if (this.currentPlayingCategory === 'outgoing' && audio && !audio.paused) {
      return;
    }

    this.safeStop(this.audioElements.incoming);
    this.safeStop(this.audioElements.callEnd);

    this.currentPlayingCategory = 'outgoing';
    if (audio) {
      audio.currentTime = 0;
      this.safePlay(audio, 'outgoing');
    }
  }

  /**
   * 3. Phát âm báo tin nhắn mới ("ting" ngắn)
   */
  playMessageNotification(messageId = null) {
    if (!this.soundEnabled) return;

    if (this.currentPlayingCategory === 'incoming' || this.currentPlayingCategory === 'outgoing') {
      return;
    }

    if (messageId) {
      const idStr = String(messageId).trim();
      if (this.recentMessageSoundIds.has(idStr)) {
        return;
      }
      this.recentMessageSoundIds.add(idStr);
      const timer = setTimeout(() => {
        this.recentMessageSoundIds.delete(idStr);
      }, 15000);
      if (typeof timer.unref === 'function') {
        timer.unref();
      }
    }

    const audio = this.audioElements.message;
    if (audio) {
      this.safeStop(audio);
      this.safePlay(audio);
    }
  }

  /**
   * 4. Phát âm kết thúc cuộc gọi
   */
  playCallEnd() {
    this.stopCallRingtones();

    if (!this.soundEnabled) return;
    const audio = this.audioElements.callEnd;
    if (audio) {
      this.safeStop(audio);
      this.safePlay(audio);
    }
  }

  /**
   * Dừng toàn bộ nhạc chuông gọi đến và gọi đi ngay lập tức
   */
  stopCallRingtones() {
    this.currentPlayingCategory = 'none';
    this.pendingBlockedCategory = null;
    this.stopPreview();
    this.safeStop(this.audioElements.incoming);
    this.safeStop(this.audioElements.outgoing);
    this.notifyListeners();
  }

  /**
   * Dừng toàn bộ âm thanh
   */
  stopAll() {
    this.currentPlayingCategory = 'none';
    this.pendingBlockedCategory = null;
    this.stopPreview();
    Object.values(this.audioElements).forEach((audio) => {
      this.safeStop(audio);
    });
    this.notifyListeners();
  }
}

export const soundService = new SoundService();
export default soundService;
