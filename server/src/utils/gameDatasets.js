/**
 * Bộ dữ liệu từ khóa tiếng Việt cho Vẽ Hình Đoán Chữ & Ai Là Gián Điệp.
 * Gọn nhẹ trên RAM (~5KB), không ghi vào MongoDB.
 */
import crypto from 'node:crypto';

export const DRAW_GUESS_WORDS = [
  'Con mèo',
  'Con chó',
  'Ngôi nhà',
  'Mặt trời',
  'Mặt trăng',
  'Xe đạp',
  'Ô tô',
  'Máy bay',
  'Cây dừa',
  'Hoa hướng dương',
  'Trà sữa',
  'Bánh mì',
  'Cà phê',
  'Cầu vồng',
  'Bóng đá',
  'Con cá',
  'Con bướm',
  'Nón lá',
  'Đàn guitar',
  'Điện thoại',
  'Máy tính',
  'Đồng hồ',
  'Cái ô',
  'Kính mắt',
  'Quyển sách',
  'Cây bút',
  'Ngọn núi',
  'Con thuyền',
  'Đám mây',
  'Ngôi sao',
  'Trái tim',
  'Quả táo',
  'Quả chuối',
  'Quả dưa hấu',
  'Que kem',
  'Bánh sinh nhật',
  'Con gà',
  'Con vịt',
  'Con voi',
  'Con rùa',
  'Cây thông',
  'Người tuyết',
  'Đèn lồng',
  'Cái kéo',
  'Chìa khóa',
  'Bàn chải',
  'Cái cốc',
  'Cái mũ',
  'Đôi giày',
  'Cái ghế',
];

export const SPY_WORD_PAIRS = [
  ['Trà sữa', 'Trà chanh'],
  ['Phở bò', 'Bún bò'],
  ['Bánh mì', 'Bánh bao'],
  ['Con mèo', 'Con chó'],
  ['Xe máy', 'Xe đạp'],
  ['Cà phê', 'Ca cao'],
  ['Laptop', 'Máy tính bảng'],
  ['Facebook', 'Zalo'],
  ['Mùa hè', 'Mùa thu'],
  ['Bóng đá', 'Bóng chuyền'],
  ['Kem', 'Sữa chua'],
  ['Kính cận', 'Kính râm'],
  ['Đồng hồ', 'Vòng tay'],
  ['Áo mưa', 'Cái ô'],
  ['Biển', 'Hồ'],
  ['Mặt trời', 'Mặt trăng'],
  ['Bún đậu', 'Bún chả'],
  ['Cơm tấm', 'Cơm rang'],
  ['Đàn guitar', 'Đàn piano'],
  ['Rạp phim', 'Quán karaoke'],
  ['Giày thể thao', 'Dép lê'],
  ['Bút bi', 'Bút chì'],
  ['Bác sĩ', 'Y tá'],
  ['Giáo viên', 'Gia sư'],
  ['Hải Phòng', 'Đà Nẵng'],
  ['Quả cam', 'Quả quýt'],
  ['Quả xoài', 'Quả đào'],
  ['Bánh chưng', 'Bánh tét'],
  ['Tai nghe', 'Loa Bluetooth'],
  ['Chăn', 'Gối'],
];

export const DEFAULT_WHEEL_OPTIONS = [
  'Bún đậu mắm tôm',
  'Trà sữa full topping',
  'Phở bò tái nạm',
  'Cơm tấm sườn bì',
  'Lẩu thái chua cay',
  'Bánh mì thập cẩm',
];

export function pickRandomDrawWord(usedSet = null) {
  const pool = usedSet
    ? DRAW_GUESS_WORDS.filter((w) => !usedSet.has(w.toLowerCase()))
    : DRAW_GUESS_WORDS;
  const source = pool.length > 0 ? pool : DRAW_GUESS_WORDS;
  return source[crypto.randomInt(0, source.length)];
}

export function pickRandomSpyPair() {
  const pair = SPY_WORD_PAIRS[crypto.randomInt(0, SPY_WORD_PAIRS.length)];
  // Đảo ngẫu nhiên vị trí để không đoán được từ nào luôn là dân thường
  return crypto.randomInt(0, 2) === 0 ? [pair[0], pair[1]] : [pair[1], pair[0]];
}

export function maskDrawWordHint(word = '') {
  return word
    .split('')
    .map((ch) => (ch === ' ' ? '   ' : '_'))
    .join(' ');
}

export function normalizeGuessText(raw = '') {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function generateRandom4DigitSecret() {
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  for (let i = digits.length - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(0, i + 1);
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  return digits.slice(0, 4).join('');
}

export function validate4DigitCode(raw = '') {
  const str = String(raw || '').trim();
  if (!/^\d{4}$/.test(str)) {
    return { valid: false, reason: 'Vui lòng nhập đúng 4 chữ số (0–9).' };
  }
  const unique = new Set(str.split(''));
  if (unique.size !== 4) {
    return { valid: false, reason: '4 chữ số phải hoàn toàn khác nhau.' };
  }
  return { valid: true, code: str };
}

export function evaluateBullsAndCows(secret, guess) {
  let bulls = 0;
  let cows = 0;
  for (let i = 0; i < 4; i += 1) {
    if (guess[i] === secret[i]) {
      bulls += 1;
    } else if (secret.includes(guess[i])) {
      cows += 1;
    }
  }
  return { bulls, cows };
}
