/**
 * sound-service.test.js
 * Kiểm thử toàn diện hệ thống âm thanh thông báo và nhạc chuông Piano nâng cấp cho ChatWeb:
 * 1. Kiểm tra file nhạc chuông Piano cuộc gọi đến (client/src/assets/sounds/incoming-call.mp3):
 *    - Tồn tại trong assets frontend, định dạng MP3 hợp lệ, dung lượng tối ưu (< 400 KB)
 *    - Thời lượng nằm trong khoảng 15–20 giây
 * 2. Kiểm tra 3 file âm thanh WAV còn lại trong client/public/sounds/
 * 3. Kiểm tra SoundService:
 *    - Bật/Tắt âm thanh tổng thể, Bật/Tắt riêng nhạc chuông, điều chỉnh âm lượng (0–1) và lưu localStorage
 *    - Chống phát chồng lấn / khởi động lại từ đầu khi nhận sự kiện Socket.IO trùng lặp
 *    - Chống phát trùng âm báo tin nhắn mới & không phát khi đang trong cuộc gọi
 *    - Dừng ngay nhạc chuông khi bắt máy, từ chối, kết thúc, timeout hoặc mất kết nối
 *    - Xử lý an toàn khi bị Safari iPhone / Android / Desktop chặn Autoplay
 */

import { describe, it } from 'node:test';
import assert from 'node:assert';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PUBLIC_SOUNDS_DIR = path.resolve(__dirname, '../../client/public/sounds');
const ASSETS_SOUNDS_DIR = path.resolve(__dirname, '../../client/src/assets/sounds');

describe('ChatWeb Upgraded Piano Ringtone & Sound System Test Suite', () => {
  it('1. Kiểm tra file nhạc chuông Piano (incoming-call.mp3) trong assets frontend (15-20s, kích thước tối ưu)', () => {
    const mp3Path = path.join(ASSETS_SOUNDS_DIR, 'incoming-call.mp3');
    assert(fs.existsSync(mp3Path), 'File incoming-call.mp3 phải tồn tại trong client/src/assets/sounds/');

    const stats = fs.statSync(mp3Path);
    assert(stats.size > 50 * 1024 && stats.size < 400 * 1024, `Dung lượng MP3 phải tối ưu (${(stats.size / 1024).toFixed(1)} KB)`);

    // Kiểm tra header MP3 hoặc ID3
    const header = fs.readFileSync(mp3Path, { length: 4 });
    const isID3 = header.toString('ascii', 0, 3) === 'ID3';
    const isSyncWord = header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
    assert(isID3 || isSyncWord, 'File incoming-call.mp3 phải có header MP3/ID3 hợp lệ');

    // Kiểm tra thời lượng thực tế bằng ffmpeg -i (15 - 20 giây)
    let ffmpegOutput = '';
    try {
      execSync(`ffmpeg -i "${mp3Path}"`, { encoding: 'utf8', stdio: 'pipe' });
    } catch (e) {
      ffmpegOutput = (e.stderr || '') + (e.stdout || '');
    }
    const durMatch = /Duration:\s*(\d+):(\d+):([\d.]+)/.exec(ffmpegOutput);
    assert(durMatch, 'Đọc được thông số Duration của file MP3');
    const durationSec =
      parseInt(durMatch[1], 10) * 3600 +
      parseInt(durMatch[2], 10) * 60 +
      parseFloat(durMatch[3]);
    assert(
      durationSec >= 15.0 && durationSec <= 20.5,
      `Thời lượng nhạc chuông Piano phải trong khoảng 15-20s (thực tế: ${durationSec.toFixed(2)}s)`
    );
  });

  it('2. Kiểm tra các file âm thanh WAV (outgoing-call, new-message, call-end) đúng chuẩn RIFF WAVE 16-bit PCM', () => {
    const requiredSounds = [
      { name: 'outgoing-call.wav', minDurationSec: 2.0 },
      { name: 'new-message.wav', minDurationSec: 0.1 },
      { name: 'call-end.wav', minDurationSec: 0.2 },
    ];

    for (const item of requiredSounds) {
      const filePath = path.join(PUBLIC_SOUNDS_DIR, item.name);
      assert(fs.existsSync(filePath), `File âm thanh không tồn tại: ${item.name}`);

      const buffer = fs.readFileSync(filePath);
      assert(buffer.length > 44, `File ${item.name} quá nhỏ so với header WAV chuẩn`);

      assert.strictEqual(buffer.toString('ascii', 0, 4), 'RIFF');
      assert.strictEqual(buffer.toString('ascii', 8, 12), 'WAVE');
      assert.strictEqual(buffer.readUInt16LE(20), 1);
      assert.strictEqual(buffer.readUInt32LE(24), 44100);
      assert.strictEqual(buffer.readUInt16LE(34), 16);

      const dataIdx = buffer.indexOf('data');
      const dataSize = buffer.readUInt32LE(dataIdx + 4);
      const duration = dataSize / (44100 * 2);
      assert(duration >= item.minDurationSec);
    }
  });

  it('3. Kiểm tra SoundService: Bật/Tắt âm thanh, Bật/Tắt riêng nhạc chuông, điều chỉnh âm lượng & localStorage', async () => {
    const storage = new Map();
    global.localStorage = {
      getItem: (k) => storage.get(k) ?? null,
      setItem: (k, v) => storage.set(k, String(v)),
    };

    class MockAudio {
      constructor(src) {
        this.src = src;
        this.loop = false;
        this.currentTime = 0;
        this.volume = 1;
        this.muted = false;
        this.paused = true;
        this.playCalls = 0;
      }
      play() {
        this.paused = false;
        this.playCalls++;
        return Promise.resolve();
      }
      pause() {
        this.paused = true;
      }
      load() {}
    }

    global.Audio = MockAudio;

    const { soundService } = await import('../../client/src/services/sound.service.js');
    soundService.initAudioElements();

    // Kiểm tra đường dẫn nhạc chuông gọi đến trỏ tới incoming-call.mp3
    assert(
      soundService.audioElements.incoming.src.includes('incoming-call.mp3'),
      'Audio incoming phải trỏ đến file incoming-call.mp3'
    );
    assert.strictEqual(soundService.audioElements.incoming.loop, true, 'Nhạc chuông gọi đến phải bật loop');

    // Mặc định ban đầu
    assert.strictEqual(soundService.isSoundEnabled(), true);
    assert.strictEqual(soundService.isRingtoneEnabled(), true);
    assert.strictEqual(soundService.getVolume(), 0.8);

    // Điều chỉnh âm lượng
    soundService.setVolume(0.45);
    assert.strictEqual(soundService.getVolume(), 0.45);
    assert.strictEqual(soundService.audioElements.incoming.volume, 0.45);
    assert.strictEqual(storage.get('chatweb_sound_volume'), '0.45');

    // Tắt riêng nhạc chuông
    soundService.setRingtoneEnabled(false);
    assert.strictEqual(soundService.isRingtoneEnabled(), false);
    assert.strictEqual(storage.get('chatweb_ringtone_enabled'), 'false');

    soundService.playIncomingRingtone();
    assert.strictEqual(soundService.audioElements.incoming.paused, true, 'Không phát chuông khi đã tắt nhạc chuông');

    // Bật lại nhạc chuông
    soundService.setRingtoneEnabled(true);
    assert.strictEqual(soundService.isRingtoneEnabled(), true);

    // Tắt âm thanh tổng thể
    soundService.setSoundEnabled(false);
    assert.strictEqual(soundService.isSoundEnabled(), false);
    assert.strictEqual(storage.get('chatweb_sound_enabled'), 'false');

    soundService.toggleSound();
    assert.strictEqual(soundService.isSoundEnabled(), true);
  });

  it('4. Kiểm tra chống phát chồng / giật lại nhạc chuông khi nhận sự kiện Socket.IO trùng', async () => {
    const { soundService } = await import('../../client/src/services/sound.service.js');
    soundService.setSoundEnabled(true);
    soundService.setRingtoneEnabled(true);
    soundService.stopAll();

    const incomingAudio = soundService.audioElements.incoming;
    incomingAudio.playCalls = 0;

    // Lần 1: Nhận call:incoming
    soundService.playIncomingRingtone();
    assert.strictEqual(soundService.currentPlayingCategory, 'incoming');
    assert.strictEqual(incomingAudio.paused, false);
    assert.strictEqual(incomingAudio.playCalls, 1);

    // Lần 2: Nhận trùng sự kiện call:incoming -> KHÔNG được gọi play() lại hay reset nhạc
    soundService.playIncomingRingtone();
    assert.strictEqual(incomingAudio.playCalls, 1, 'Không phát chồng hoặc khởi động lại khi đang đổ chuông');

    // Khi bắt máy hoặc từ chối -> Dừng ngay lập tức
    soundService.stopCallRingtones();
    assert.strictEqual(soundService.currentPlayingCategory, 'none');
    assert.strictEqual(incomingAudio.paused, true);
    assert.strictEqual(incomingAudio.currentTime, 0);
  });

  it('5. Kiểm tra chống phát trùng tin nhắn mới & xử lý Autoplay bị chặn trên Safari/Android', async () => {
    const { soundService } = await import('../../client/src/services/sound.service.js');
    soundService.setSoundEnabled(true);
    soundService.stopAll();

    const msgAudio = soundService.audioElements.message;
    msgAudio.playCalls = 0;

    soundService.playMessageNotification('msg-101');
    soundService.playMessageNotification('msg-101'); // Trùng ID
    assert.strictEqual(msgAudio.playCalls, 1, 'Chỉ phát 1 lần cho cùng messageId');

    // Đang đổ chuông gọi đến -> không phát âm tin nhắn
    soundService.playIncomingRingtone();
    soundService.playMessageNotification('msg-102');
    assert.strictEqual(msgAudio.playCalls, 1, 'Không phát âm tin nhắn chen vào nhạc chuông cuộc gọi');
    soundService.stopAll();

    // Autoplay bị chặn bởi Safari iOS
    const blockedAudio = {
      play: () => Promise.reject(Object.assign(new Error('NotAllowedError'), { name: 'NotAllowedError' })),
      pause: () => {},
      currentTime: 0,
      volume: 1,
    };
    const res = await soundService.safePlay(blockedAudio, 'incoming');
    assert.strictEqual(res, false);
    assert.strictEqual(soundService.pendingBlockedCategory, 'incoming', 'Ghi nhận pending để phát bù khi user chạm');
  });
});
