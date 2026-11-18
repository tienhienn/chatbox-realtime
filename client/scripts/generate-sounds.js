/**
 * generate-sounds.js
 * Script tự động tổng hợp 4 file âm thanh chuẩn WAV 16-bit PCM (44.1kHz):
 * 1. incoming-call.wav: Nhạc chuông cuộc gọi đến nhẹ nhàng, vui tươi (marimba / chime melody).
 * 2. outgoing-call.wav: Âm báo gọi đi định kỳ ("tút... tút...").
 * 3. new-message.wav: Tiếng "ting" tin nhắn mới ngắn, trong trẻo.
 * 4. call-end.wav: Âm kết thúc cuộc gọi nhẹ nhàng, êm ái.
 *
 * 100% tự tạo bằng thuật toán tổng hợp âm thanh (sinusoidal + harmonics synthesis),
 * không vi phạm bản quyền hay sử dụng file âm thanh từ bên ngoài.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const OUTPUT_DIR = path.resolve(__dirname, '../public/sounds');

const SAMPLE_RATE = 44100;

/**
 * Tạo buffer chuẩn RIFF WAVE 16-bit PCM Mono
 */
function createWavBuffer(samples) {
  const numChannels = 1;
  const bytesPerSample = 2; // 16-bit
  const subChunk2Size = samples.length * numChannels * bytesPerSample;
  const chunkSize = 36 + subChunk2Size;
  const buffer = Buffer.alloc(44 + subChunk2Size);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(chunkSize, 4);
  buffer.write('WAVE', 8);

  // "fmt " subchunk
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // Subchunk1Size (16 for PCM)
  buffer.writeUInt16LE(1, 20);  // AudioFormat (1 = PCM)
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(SAMPLE_RATE, 24);
  buffer.writeUInt32LE(SAMPLE_RATE * numChannels * bytesPerSample, 28); // ByteRate
  buffer.writeUInt16LE(numChannels * bytesPerSample, 32); // BlockAlign
  buffer.writeUInt16LE(16, 34); // BitsPerSample

  // "data" subchunk
  buffer.write('data', 36);
  buffer.writeUInt32LE(subChunk2Size, 40);

  // Write PCM samples (-32768 to 32767)
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    const val = s < 0 ? s * 0x8000 : s * 0x7FFF;
    buffer.writeInt16LE(Math.floor(val), 44 + i * 2);
  }

  return buffer;
}

/**
 * 1. Nhạc chuông gọi đến (incoming-call.wav)
 * Giai điệu marimba/chuông vui tươi, nhẹ nhàng trong 3.2 giây (lặp lại hoàn hảo).
 * Hợp âm Pentatonic: C5, E5, G5, A5, C6, B5, G5, C6
 */
function generateIncomingRingtone() {
  const duration = 3.2; // Giây
  const totalSamples = Math.floor(duration * SAMPLE_RATE);
  const samples = new Float32Array(totalSamples);

  const notes = [
    { time: 0.00, freq: 523.25, dur: 0.35, gain: 0.45 }, // C5
    { time: 0.20, freq: 659.25, dur: 0.35, gain: 0.50 }, // E5
    { time: 0.40, freq: 783.99, dur: 0.38, gain: 0.55 }, // G5
    { time: 0.65, freq: 1046.50, dur: 0.55, gain: 0.60 }, // C6
    { time: 1.05, freq: 987.77, dur: 0.35, gain: 0.50 }, // B5
    { time: 1.25, freq: 880.00, dur: 0.35, gain: 0.50 }, // A5
    { time: 1.45, freq: 783.99, dur: 0.45, gain: 0.52 }, // G5
    { time: 1.80, freq: 1046.50, dur: 0.85, gain: 0.58 }, // C6 ngân dài
  ];

  notes.forEach((note) => {
    const startIdx = Math.floor(note.time * SAMPLE_RATE);
    const length = Math.floor(note.dur * SAMPLE_RATE);
    for (let i = 0; i < length; i++) {
      const idx = startIdx + i;
      if (idx >= totalSamples) break;
      const t = i / SAMPLE_RATE;

      // Envelope ADSR tự nhiên (Attack 6ms, Decay theo hàm mũ)
      const attackTime = 0.006;
      let env = 1.0;
      if (t < attackTime) {
        env = t / attackTime;
      } else {
        env = Math.exp(-4.2 * (t - attackTime));
      }

      // Sóng sin cơ bản + họa âm ấm (2nd, 3rd harmonics)
      const f = note.freq;
      const s1 = Math.sin(2 * Math.PI * f * t);
      const s2 = 0.28 * Math.sin(2 * Math.PI * f * 2 * t);
      const s3 = 0.12 * Math.sin(2 * Math.PI * f * 3 * t);
      const sampleVal = (s1 + s2 + s3) * env * note.gain;

      samples[idx] += sampleVal;
    }
  });

  // Soft limiting để âm lượng không bao giờ bị méo
  for (let i = 0; i < totalSamples; i++) {
    samples[i] = Math.tanh(samples[i] * 0.95) * 0.75;
  }

  return createWavBuffer(samples);
}

/**
 * 2. Âm báo gọi đi (outgoing-call.wav)
 * Tiếng tút tút định kỳ: 1.2s phát âm, 2.3s ngắt (tổng vòng lặp 3.5s).
 * Tần số kép 425Hz + 450Hz chuẩn viễn thông, fade in/out êm tai.
 */
function generateOutgoingRingback() {
  const duration = 3.5; // Giây
  const toneDuration = 1.2; // Thời lượng tiếng tút
  const totalSamples = Math.floor(duration * SAMPLE_RATE);
  const toneSamples = Math.floor(toneDuration * SAMPLE_RATE);
  const samples = new Float32Array(totalSamples);

  const f1 = 425.0;
  const f2 = 450.0;
  const fadeLength = Math.floor(0.04 * SAMPLE_RATE); // Fade 40ms

  for (let i = 0; i < toneSamples; i++) {
    const t = i / SAMPLE_RATE;
    let env = 1.0;
    if (i < fadeLength) {
      env = i / fadeLength;
    } else if (i > toneSamples - fadeLength) {
      env = (toneSamples - i) / fadeLength;
    }

    const s = (Math.sin(2 * Math.PI * f1 * t) * 0.5 + Math.sin(2 * Math.PI * f2 * t) * 0.5) * env;
    samples[i] = s * 0.45; // Âm lượng dịu nhẹ
  }

  return createWavBuffer(samples);
}

/**
 * 3. Âm báo tin nhắn mới (new-message.wav)
 * Tiếng "ting" giọt nước/chuông thủy tinh ngắn (0.35s).
 * Giai điệu 2 nốt nhanh: G5 -> C6 lấp lánh với decay mượt.
 */
function generateNewMessageSound() {
  const duration = 0.38; // Giây
  const totalSamples = Math.floor(duration * SAMPLE_RATE);
  const samples = new Float32Array(totalSamples);

  const notes = [
    { time: 0.00, freq: 880.00, dur: 0.12, gain: 0.35 },  // A5
    { time: 0.06, freq: 1318.51, dur: 0.32, gain: 0.60 }, // E6 ting cao
  ];

  notes.forEach((note) => {
    const startIdx = Math.floor(note.time * SAMPLE_RATE);
    const length = Math.floor(note.dur * SAMPLE_RATE);
    for (let i = 0; i < length; i++) {
      const idx = startIdx + i;
      if (idx >= totalSamples) break;
      const t = i / SAMPLE_RATE;

      const attackTime = 0.004;
      let env = 1.0;
      if (t < attackTime) {
        env = t / attackTime;
      } else {
        env = Math.exp(-12.0 * (t - attackTime));
      }

      const f = note.freq;
      const s = Math.sin(2 * Math.PI * f * t) + 0.25 * Math.sin(2 * Math.PI * f * 2 * t);
      samples[idx] += s * env * note.gain;
    }
  });

  for (let i = 0; i < totalSamples; i++) {
    samples[i] = Math.tanh(samples[i] * 0.9) * 0.7;
  }

  return createWavBuffer(samples);
}

/**
 * 4. Âm kết thúc cuộc gọi (call-end.wav)
 * Âm 2 nốt trầm dần nhẹ nhàng, thông báo ngắt kết nối không gây ức chế (0.4s).
 */
function generateCallEndSound() {
  const duration = 0.42; // Giây
  const totalSamples = Math.floor(duration * SAMPLE_RATE);
  const samples = new Float32Array(totalSamples);

  const notes = [
    { time: 0.00, freq: 493.88, dur: 0.18, gain: 0.45 }, // B4
    { time: 0.15, freq: 369.99, dur: 0.25, gain: 0.45 }, // F#4 trầm xuống
  ];

  notes.forEach((note) => {
    const startIdx = Math.floor(note.time * SAMPLE_RATE);
    const length = Math.floor(note.dur * SAMPLE_RATE);
    for (let i = 0; i < length; i++) {
      const idx = startIdx + i;
      if (idx >= totalSamples) break;
      const t = i / SAMPLE_RATE;

      const attackTime = 0.008;
      let env = 1.0;
      if (t < attackTime) {
        env = t / attackTime;
      } else {
        env = Math.exp(-8.5 * (t - attackTime));
      }

      const f = note.freq;
      const s = Math.sin(2 * Math.PI * f * t) + 0.15 * Math.sin(2 * Math.PI * f * 2 * t);
      samples[idx] += s * env * note.gain;
    }
  });

  for (let i = 0; i < totalSamples; i++) {
    samples[i] = Math.tanh(samples[i] * 0.9) * 0.65;
  }

  return createWavBuffer(samples);
}

// Thực thi và ghi các file âm thanh vào public/sounds
if (!fs.existsSync(OUTPUT_DIR)) {
  fs.mkdirSync(OUTPUT_DIR, { recursive: true });
}

fs.writeFileSync(path.join(OUTPUT_DIR, 'incoming-call.wav'), generateIncomingRingtone());
fs.writeFileSync(path.join(OUTPUT_DIR, 'outgoing-call.wav'), generateOutgoingRingback());
fs.writeFileSync(path.join(OUTPUT_DIR, 'new-message.wav'), generateNewMessageSound());
fs.writeFileSync(path.join(OUTPUT_DIR, 'call-end.wav'), generateCallEndSound());

console.log('✅ Đã tạo thành công 4 file âm thanh chuẩn WAV trong client/public/sounds/:');
console.log('  1. incoming-call.wav');
console.log('  2. outgoing-call.wav');
console.log('  3. new-message.wav');
console.log('  4. call-end.wav');
