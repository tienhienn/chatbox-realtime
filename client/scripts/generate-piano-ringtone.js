/**
 * generate-piano-ringtone.js
 * Tạo đoạn nhạc chuông Piano Acoustic gốc mang phong cách ballad lãng mạn,
 * nhẹ nhàng, ấm áp (không sao chép giai điệu bài hát có bản quyền).
 *
 * Thông số:
 * - Nhịp: 4/4, Tempo: 80 BPM (1 phách = 0.75s, 1 ô nhịp = 3.0s)
 * - Tổng thời lượng: 6 ô nhịp = 18.0 giây (lặp mượt không ngắt quãng)
 * - Giọng: Sol trưởng (G Major) với hòa âm Gmaj7 - Em7 - Cmaj7 - D6 - Bm7 - Em7 - Am7 - D7sus4
 * - Đầu ra: client/src/assets/sounds/incoming-call.mp3 (qua ffmpeg 128kbps)
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const SAMPLE_RATE = 44100;
const DURATION = 18.0; // 6 ô nhịp x 3.0s = 18.0 giây
const TOTAL_SAMPLES = Math.floor(DURATION * SAMPLE_RATE);

const ASSETS_SOUNDS_DIR = path.resolve(__dirname, '../src/assets/sounds');
const TEMP_WAV_PATH = path.join(ASSETS_SOUNDS_DIR, '_temp_incoming_piano.wav');
const OUTPUT_MP3_PATH = path.join(ASSETS_SOUNDS_DIR, 'incoming-call.mp3');

// Bảng chuyển tên nốt nhạc sang tần số (Hz)
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
function noteFreq(noteStr) {
  const match = /^([A-G]#?)(\d)$/.exec(noteStr.trim());
  if (!match) throw new Error(`Invalid note: ${noteStr}`);
  const [, name, octStr] = match;
  const semitone = NOTE_NAMES.indexOf(name);
  const octave = parseInt(octStr, 10);
  const midi = (octave + 1) * 12 + semitone;
  return 440 * Math.pow(2, (midi - 69) / 12);
}

/**
 * Tổng hợp âm thanh một nốt Piano ấm áp (felt piano) có họa âm tự nhiên và độ ngân pedal
 */
function renderPianoNote(samples, startSec, noteStr, durSec, velocity = 0.6) {
  const f0 = noteFreq(noteStr);
  const startIdx = Math.floor(startSec * SAMPLE_RATE);
  // Thời gian ngân thêm khi giữ pedal vang
  const tailSec = Math.min(2.8, durSec + 1.4);
  const length = Math.floor(tailSec * SAMPLE_RATE);

  const isBass = f0 < 260;
  const numHarmonics = isBass ? 7 : f0 < 550 ? 5 : 4;
  const attackSec = 0.008; // Búa đàn nỉ mềm mại (8ms)

  // Độ suy giảm theo cao độ (nốt trầm ngân lâu hơn nốt cao)
  const decayRate = isBass ? 1.35 : f0 < 550 ? 1.85 : 2.35;

  for (let i = 0; i < length; i++) {
    // Wrap vòng tròn để đuôi vang cuối bài nối mượt vào đầu vòng lặp
    const idx = (startIdx + i) % TOTAL_SAMPLES;
    const t = i / SAMPLE_RATE;

    // Envelope 2 pha: Attack mềm + Bloom nhanh + Pedal sustain chậm
    let env;
    if (t < attackSec) {
      env = Math.sin((t / attackSec) * (Math.PI / 2));
    } else {
      const dt = t - attackSec;
      const fastPart = 0.35 * Math.exp(-dt * decayRate * 2.6);
      const slowPart = 0.65 * Math.exp(-dt * decayRate * 0.72);
      env = fastPart + slowPart;
    }

    // Dừng dần nếu vượt quá thời lượng ngân
    if (t > tailSec - 0.15) {
      env *= Math.max(0, (tailSec - t) / 0.15);
    }

    let val = 0;
    for (let h = 1; h <= numHarmonics; h++) {
      // Độ lệch nhẹ họa âm dây đàn piano thật (inharmonicity)
      const stretchedFreq = f0 * h * Math.sqrt(1 + 0.00012 * h * h);
      if (stretchedFreq > 9500) break;

      // Họa âm bậc cao tắt nhanh hơn âm cơ bản (tạo tiếng ấm, không chói)
      const harmonicDecay = Math.exp(-t * (h - 1) * 1.4);
      const harmonicWeight = (1 / Math.pow(h, 1.45)) * harmonicDecay;
      val += harmonicWeight * Math.sin(2 * Math.PI * stretchedFreq * t);
    }

    samples[idx] += val * env * velocity * 0.24;
  }
}

/**
 * Thêm hiệu ứng phòng vang ấm (Warm Room Reverb) có tính vòng lặp khép kín
 */
function applyCircularReverb(drySamples) {
  const wet = new Float32Array(TOTAL_SAMPLES);
  const taps = [
    { delayMs: 29, gain: 0.22 },
    { delayMs: 47, gain: 0.18 },
    { delayMs: 73, gain: 0.14 },
    { delayMs: 113, gain: 0.10 },
    { delayMs: 167, gain: 0.07 },
  ];

  // Low-pass filter đơn giản trên tín hiệu vang để không bị chói
  for (const tap of taps) {
    const delaySamples = Math.floor((tap.delayMs / 1000) * SAMPLE_RATE);
    let lp = 0;
    for (let i = 0; i < TOTAL_SAMPLES; i++) {
      const srcIdx = (i - delaySamples + TOTAL_SAMPLES) % TOTAL_SAMPLES;
      lp = lp * 0.65 + drySamples[srcIdx] * 0.35;
      wet[i] += lp * tap.gain;
    }
  }

  const out = new Float32Array(TOTAL_SAMPLES);
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    out[i] = drySamples[i] * 0.85 + wet[i] * 0.45;
  }
  return out;
}

/**
 * Tạo buffer chuẩn RIFF WAVE 16-bit PCM Mono
 */
function createWavBuffer(samples) {
  const numChannels = 1;
  const bytesPerSample = 2;
  const subChunk2Size = samples.length * numChannels * bytesPerSample;
  const chunkSize = 36 + subChunk2Size;
  const buffer = Buffer.alloc(44 + subChunk2Size);

  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(chunkSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * numChannels * bytesPerSample, 28);
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(subChunk2Size, 40);

  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const val = s < 0 ? s * 0x8000 : s * 0x7FFF;
    buffer.writeInt16LE(Math.floor(val), 44 + i * 2);
  }
  return buffer;
}

function generateRomanticPianoRingtone() {
  const dry = new Float32Array(TOTAL_SAMPLES);
  const beat = 0.75; // 80 BPM -> 1 phách = 0.75s, 1 móc đơn = 0.375s
  const eighth = beat / 2;

  // =========================================================================
  // HÒA ÂM TAY TRÁI (Arpeggio Ballad nhẹ nhàng, sâu lắng qua 6 ô nhịp = 18s)
  // =========================================================================
  const leftHand = [
    // Bar 1 (0.0s - 3.0s): Gmaj7
    { t: 0.0 * beat, n: 'G2', d: 3.0, v: 0.48 },
    { t: 0.5 * beat, n: 'D3', d: 2.2, v: 0.38 },
    { t: 1.0 * beat, n: 'F#3', d: 1.8, v: 0.36 },
    { t: 1.5 * beat, n: 'B3', d: 1.5, v: 0.40 },
    { t: 2.0 * beat, n: 'D4', d: 1.2, v: 0.38 },
    { t: 3.0 * beat, n: 'B3', d: 0.9, v: 0.34 },

    // Bar 2 (3.0s - 6.0s): Em7
    { t: 4.0 * beat, n: 'E2', d: 3.0, v: 0.48 },
    { t: 4.5 * beat, n: 'B2', d: 2.2, v: 0.38 },
    { t: 5.0 * beat, n: 'E3', d: 1.8, v: 0.36 },
    { t: 5.5 * beat, n: 'G3', d: 1.5, v: 0.40 },
    { t: 6.0 * beat, n: 'D4', d: 1.2, v: 0.38 },
    { t: 7.0 * beat, n: 'B3', d: 0.9, v: 0.34 },

    // Bar 3 (6.0s - 9.0s): Cmaj7
    { t: 8.0 * beat, n: 'C3', d: 3.0, v: 0.48 },
    { t: 8.5 * beat, n: 'G3', d: 2.2, v: 0.38 },
    { t: 9.0 * beat, n: 'B3', d: 1.8, v: 0.36 },
    { t: 9.5 * beat, n: 'E4', d: 1.5, v: 0.40 },
    { t: 10.0 * beat, n: 'G4', d: 1.2, v: 0.35 },
    { t: 11.0 * beat, n: 'E4', d: 0.9, v: 0.34 },

    // Bar 4 (9.0s - 12.0s): D6 -> D
    { t: 12.0 * beat, n: 'D3', d: 3.0, v: 0.48 },
    { t: 12.5 * beat, n: 'A3', d: 2.2, v: 0.38 },
    { t: 13.0 * beat, n: 'D4', d: 1.8, v: 0.38 },
    { t: 13.5 * beat, n: 'F#4', d: 1.5, v: 0.40 },
    { t: 14.5 * beat, n: 'A3', d: 1.0, v: 0.35 },

    // Bar 5 (12.0s - 15.0s): Bm7 -> Em7
    { t: 16.0 * beat, n: 'B2', d: 1.6, v: 0.46 },
    { t: 16.5 * beat, n: 'F#3', d: 1.4, v: 0.36 },
    { t: 17.0 * beat, n: 'A3', d: 1.2, v: 0.38 },
    { t: 18.0 * beat, n: 'E2', d: 1.6, v: 0.46 },
    { t: 18.5 * beat, n: 'B2', d: 1.4, v: 0.36 },
    { t: 19.0 * beat, n: 'G3', d: 1.2, v: 0.38 },

    // Bar 6 (15.0s - 18.0s): Am7 -> D7sus4 (kết mở êm ái về lại Gmaj7)
    { t: 20.0 * beat, n: 'A2', d: 1.6, v: 0.46 },
    { t: 20.5 * beat, n: 'E3', d: 1.4, v: 0.36 },
    { t: 21.0 * beat, n: 'G3', d: 1.2, v: 0.38 },
    { t: 22.0 * beat, n: 'D3', d: 1.8, v: 0.46 },
    { t: 22.5 * beat, n: 'A3', d: 1.5, v: 0.38 },
    { t: 23.0 * beat, n: 'C4', d: 1.2, v: 0.38 },
  ];

  // =========================================================================
  // GIAI ĐIỆU TAY PHẢI (Giai điệu gốc mang âm hưởng ballad ngọt ngào, lãng mạn)
  // =========================================================================
  const rightHand = [
    // Bar 1: Gmaj7
    { t: 0.5 * beat, n: 'B4', d: 0.7, v: 0.58 },
    { t: 1.0 * beat, n: 'D5', d: 0.7, v: 0.62 },
    { t: 1.5 * beat, n: 'F#5', d: 1.1, v: 0.68 },
    { t: 2.5 * beat, n: 'G5', d: 0.8, v: 0.64 },
    { t: 3.5 * beat, n: 'F#5', d: 0.6, v: 0.58 },

    // Bar 2: Em7
    { t: 4.0 * beat, n: 'E5', d: 1.2, v: 0.66 },
    { t: 5.5 * beat, n: 'D5', d: 0.7, v: 0.60 },
    { t: 6.0 * beat, n: 'B4', d: 1.0, v: 0.62 },
    { t: 7.0 * beat, n: 'A4', d: 0.6, v: 0.54 },
    { t: 7.5 * beat, n: 'B4', d: 0.6, v: 0.58 },

    // Bar 3: Cmaj7
    { t: 8.0 * beat, n: 'G4', d: 0.7, v: 0.58 },
    { t: 8.5 * beat, n: 'A4', d: 0.7, v: 0.60 },
    { t: 9.0 * beat, n: 'B4', d: 0.8, v: 0.62 },
    { t: 10.0 * beat, n: 'E5', d: 1.1, v: 0.70 },
    { t: 11.0 * beat, n: 'D5', d: 0.9, v: 0.62 },

    // Bar 4: D6 -> D
    { t: 12.0 * beat, n: 'A4', d: 1.0, v: 0.60 },
    { t: 13.0 * beat, n: 'B4', d: 0.7, v: 0.62 },
    { t: 13.5 * beat, n: 'A4', d: 0.7, v: 0.58 },
    { t: 14.0 * beat, n: 'F#4', d: 1.4, v: 0.56 },
    { t: 15.5 * beat, n: 'A4', d: 0.5, v: 0.54 },

    // Bar 5: Bm7 -> Em7 (cao trào nhẹ ấm áp)
    { t: 16.0 * beat, n: 'D5', d: 0.8, v: 0.64 },
    { t: 16.5 * beat, n: 'E5', d: 0.7, v: 0.66 },
    { t: 17.0 * beat, n: 'F#5', d: 1.0, v: 0.70 },
    { t: 18.0 * beat, n: 'G5', d: 1.1, v: 0.72 },
    { t: 19.0 * beat, n: 'E5', d: 0.8, v: 0.64 },
    { t: 19.5 * beat, n: 'D5', d: 0.6, v: 0.58 },

    // Bar 6: Am7 -> D7sus4 (lắng đọng dịu dàng để lặp lại mượt)
    { t: 20.0 * beat, n: 'C5', d: 0.9, v: 0.62 },
    { t: 21.0 * beat, n: 'B4', d: 0.7, v: 0.58 },
    { t: 21.5 * beat, n: 'A4', d: 0.7, v: 0.56 },
    { t: 22.0 * beat, n: 'G4', d: 1.1, v: 0.58 },
    { t: 23.0 * beat, n: 'F#4', d: 1.1, v: 0.54 },
  ];

  // Render tất cả các nốt
  leftHand.forEach((item) => renderPianoNote(dry, item.t, item.n, item.d, item.v));
  rightHand.forEach((item) => renderPianoNote(dry, item.t, item.n, item.d, item.v));

  // Áp dụng vang phòng ấm và chuẩn hóa biên độ nhẹ nhàng (soft limiting)
  const mixed = applyCircularReverb(dry);
  let maxAbs = 0;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    const abs = Math.abs(mixed[i]);
    if (abs > maxAbs) maxAbs = abs;
  }

  const targetPeak = 0.82;
  const normGain = maxAbs > 0 ? Math.min(1.6, targetPeak / maxAbs) : 1.0;
  for (let i = 0; i < TOTAL_SAMPLES; i++) {
    mixed[i] = Math.tanh(mixed[i] * normGain);
  }

  // Micro fade-in 12ms ở đầu để đảm bảo điểm nối 0.0s tuyệt đối êm
  const fadeSamples = Math.floor(0.012 * SAMPLE_RATE);
  for (let i = 0; i < fadeSamples; i++) {
    mixed[i] *= i / fadeSamples;
  }

  return createWavBuffer(mixed);
}

if (!fs.existsSync(ASSETS_SOUNDS_DIR)) {
  fs.mkdirSync(ASSETS_SOUNDS_DIR, { recursive: true });
}

console.log('🎹 Đang tổng hợp nhạc chuông Piano lãng mạn (18.0 giây)...');
const wavBuffer = generateRomanticPianoRingtone();
fs.writeFileSync(TEMP_WAV_PATH, wavBuffer);

console.log('🔊 Đang nén tối ưu sang định dạng MP3 128kbps bằng ffmpeg...');
try {
  execSync(
    `ffmpeg -y -i "${TEMP_WAV_PATH}" -codec:a libmp3lame -b:a 128k -ac 1 -ar 44100 "${OUTPUT_MP3_PATH}"`,
    { stdio: 'pipe' }
  );
  fs.unlinkSync(TEMP_WAV_PATH);
  const stats = fs.statSync(OUTPUT_MP3_PATH);
  console.log(`✅ Đã tạo thành công: ${OUTPUT_MP3_PATH}`);
  console.log(`📦 Dung lượng tối ưu: ${(stats.size / 1024).toFixed(1)} KB (${DURATION}s)`);
} catch (err) {
  console.error('❌ Lỗi khi chuyển đổi sang MP3:', err.message);
  process.exit(1);
}
