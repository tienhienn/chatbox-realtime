/**
 * Từ điển Nối Từ Tiếng Việt (2 tiếng) sử dụng dữ liệu chuẩn @vntk/dictionary (~49.500 từ ghép 2 tiếng).
 * - Tra cứu O(1) qua Set trên RAM (~5MB, rất nhẹ cho Render Free).
 * - Chỉ chấp nhận từ thực sự có trong từ điển tiếng Việt.
 * - Hỗ trợ chuẩn hóa dấu thanh kiểu cũ/mới (hòa/hoà, thủy/thuỷ, quý/quí...) để người chơi không bị từ chối oan.
 */
import vntkDict from '@vntk/dictionary';

export const VIETNAMESE_STARTER_WORDS = [
  'Học tập',
  'Sinh viên',
  'Công nghệ',
  'Thành công',
  'Bình yên',
  'Yêu thương',
  'Hạnh phúc',
  'Mùa xuân',
  'Sông núi',
  'Trường học',
  'Cuộc sống',
  'Bạn bè',
  'Gia đình',
  'Thể thao',
  'Âm nhạc',
  'Ánh sáng',
  'Ước mơ',
  'Khám phá',
  'Tương lai',
  'Bầu trời',
  'Cà phê',
  'Điện thoại',
  'Máy tính',
  'Lập trình',
  'Nghệ thuật',
  'Tập thể',
  'Thế giới',
  'Kiến thức',
  'Sức khỏe',
  'Niềm vui',
  'Kỷ niệm',
  'Mặt trời',
  'Biển cả',
  'Quê hương',
  'Đất nước',
  'Hoa hồng',
  'Cây xanh',
  'Mưa rào',
  'Gió mát',
  'Đêm khuya',
  'Sáng sớm',
  'Bánh mì',
  'Hài hước',
  'Thông minh',
  'Chăm chỉ',
  'Kiên trì',
  'Sáng tạo',
  'Đoàn kết',
  'Trung thực',
  'Tự tin',
  'Lạc quan',
  'Cố gắng',
  'Phát triển',
  'Trải nghiệm',
  'Hội nghị',
];

const SYLLABLE_LETTERS_REGEX = /^[\p{L}]{1,10}$/u;

// Quy đổi dấu thanh kiểu cũ <-> kiểu mới cho các vần phổ biến (oà/òa, uý/úy, uỷ/ủy...)
const OLD_TO_NEW_TONE_MAP = [
  ['oà', 'òa'],
  ['oá', 'óa'],
  ['oả', 'ỏa'],
  ['oã', 'õa'],
  ['oạ', 'ọa'],
  ['oè', 'òe'],
  ['oé', 'óe'],
  ['oẻ', 'ỏe'],
  ['oẽ', 'õe'],
  ['oẹ', 'ọe'],
  ['uỳ', 'ùy'],
  ['uý', 'úy'],
  ['uỷ', 'ủy'],
  ['uỹ', 'ũy'],
  ['uỵ', 'ụy'],
];

export function normalizeVietnamesePhrase(raw = '') {
  if (typeof raw !== 'string') return '';
  let text = raw
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

  for (const [oldForm, newForm] of OLD_TO_NEW_TONE_MAP) {
    if (text.includes(oldForm)) {
      text = text.replaceAll(oldForm, newForm);
    }
  }
  return text;
}

export function splitSyllables(phrase = '') {
  const norm = normalizeVietnamesePhrase(phrase);
  if (!norm) return [];
  return norm.split(' ');
}

// Xây dựng bộ từ điển 2 tiếng tiếng Việt chuẩn (O(1) lookup) và chỉ mục theo tiếng đầu
const TWO_SYLLABLE_DICT = new Set();
const WORDS_BY_FIRST_SYLLABLE = new Map();

function addWordToDict(rawWord) {
  const norm = normalizeVietnamesePhrase(rawWord);
  const parts = norm.split(' ');
  if (parts.length !== 2) return;
  if (!SYLLABLE_LETTERS_REGEX.test(parts[0]) || !SYLLABLE_LETTERS_REGEX.test(parts[1])) return;
  if (!TWO_SYLLABLE_DICT.has(norm)) {
    TWO_SYLLABLE_DICT.add(norm);
    const first = parts[0];
    if (!WORDS_BY_FIRST_SYLLABLE.has(first)) {
      WORDS_BY_FIRST_SYLLABLE.set(first, []);
    }
    WORDS_BY_FIRST_SYLLABLE.get(first).push(norm);
  }
}

// Nạp toàn bộ từ điển từ @vntk/dictionary (~49.500 từ 2 tiếng chuẩn)
const rawEntries = Array.isArray(vntkDict?.lower_words) ? vntkDict.lower_words : [];
for (const entry of rawEntries) {
  addWordToDict(entry);
}
// Bổ sung các từ khởi đầu phổ thông (đảm bảo 100% từ khởi đầu có trong Set)
for (const starter of VIETNAMESE_STARTER_WORDS) {
  addWordToDict(starter);
}

export function getDictionarySize() {
  return TWO_SYLLABLE_DICT.size;
}

export function isValidVietnameseWord(phrase = '') {
  const norm = normalizeVietnamesePhrase(phrase);
  return TWO_SYLLABLE_DICT.has(norm);
}

/**
 * Tìm một từ 2 tiếng hợp lệ trong từ điển bắt đầu bằng `startSyllable` và chưa có trong `usedWordsSet`
 */
export function findValidNextWord(startSyllable, usedWordsSet = null) {
  const key = normalizeVietnamesePhrase(startSyllable);
  const candidates = WORDS_BY_FIRST_SYLLABLE.get(key);
  if (!candidates || candidates.length === 0) return null;
  for (const w of candidates) {
    if (!usedWordsSet || !usedWordsSet.has(w)) {
      return w;
    }
  }
  return null;
}

export function getRandomStarterWord() {
  // Ưu tiên chọn từ khởi đầu có nhiều từ nối tiếp được trong từ điển
  const goodStarters = VIETNAMESE_STARTER_WORDS.filter((w) => {
    const parts = splitSyllables(w);
    const nextList = WORDS_BY_FIRST_SYLLABLE.get(parts[1]);
    return nextList && nextList.length >= 3;
  });
  const pool = goodStarters.length > 0 ? goodStarters : VIETNAMESE_STARTER_WORDS;
  const idx = Math.floor(Math.random() * pool.length);
  return pool[idx];
}

/**
 * Kiểm tra từ nối có hợp lệ không:
 * - Gồm đúng 2 tiếng tiếng Việt (chỉ chứa chữ cái)
 * - Tiếng đầu trùng khớp tiếng cuối của từ trước (không phân biệt hoa/thường)
 * - Phải có trong từ điển tiếng Việt chuẩn (@vntk/dictionary)
 * - Không trùng với từ đã dùng trong ván
 */
export function validateWordChainMove(rawInput, previousWord, usedWordsSet) {
  const normalized = normalizeVietnamesePhrase(rawInput);
  if (!normalized) {
    return { valid: false, reason: 'Vui lòng nhập một từ gồm 2 tiếng.' };
  }

  const syllables = splitSyllables(normalized);
  if (syllables.length !== 2) {
    return { valid: false, reason: 'Từ nối phải gồm đúng 2 tiếng (ví dụ: "tập trung").' };
  }

  for (const syl of syllables) {
    if (!SYLLABLE_LETTERS_REGEX.test(syl)) {
      return {
        valid: false,
        reason: 'Từ nối chỉ được chứa chữ cái tiếng Việt, không chứa số hoặc ký tự đặc biệt.',
      };
    }
  }

  const prevSyllables = splitSyllables(previousWord);
  const requiredStart = prevSyllables[prevSyllables.length - 1] || '';
  if (requiredStart && syllables[0] !== requiredStart) {
    return {
      valid: false,
      reason: `Từ mới phải bắt đầu bằng tiếng "${requiredStart}".`,
    };
  }

  if (!TWO_SYLLABLE_DICT.has(normalized)) {
    return {
      valid: false,
      reason: `Từ "${normalized}" không có trong từ điển tiếng Việt.`,
    };
  }

  if (usedWordsSet && usedWordsSet.has(normalized)) {
    return {
      valid: false,
      reason: `Từ "${normalized}" đã được sử dụng trong ván này rồi.`,
    };
  }

  const displayWord = syllables
    .map((s, i) => (i === 0 ? s.charAt(0).toUpperCase() + s.slice(1) : s))
    .join(' ');

  return {
    valid: true,
    normalized,
    displayWord,
    syllables,
  };
}
