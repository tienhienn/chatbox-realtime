/**
 * Bộ từ khởi đầu và trình kiểm tra hợp lệ cho trò chơi Nối Từ Tiếng Việt (2 tiếng).
 * Thiết kế gọn nhẹ, không phụ thuộc thư viện nặng để tối ưu RAM trên Render Free.
 */

export const VIETNAMESE_STARTER_WORDS = [
  'Học tập',
  'Sinh viên',
  'Đà Nẵng',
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
  'Việt Nam',
  'Tương lai',
  'Bầu trời',
  'Cà phê',
  'Trà sữa',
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
  'Phở bò',
  'Cơm tấm',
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

const VIETNAMESE_VOWEL_REGEX =
  /[aàáảãạăằắẳẵặâầấẩẫậeèéẻẽẹêềếểễệiìíỉĩịoòóỏõọôồốổỗộơờớởỡợuùúủũụưừứửữựyỳýỷỹỵ]/i;

const SYLLABLE_LETTERS_REGEX = /^[\p{L}]{1,10}$/u;

export function normalizeVietnamesePhrase(raw = '') {
  if (typeof raw !== 'string') return '';
  return raw
    .normalize('NFC')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

export function splitSyllables(phrase = '') {
  const norm = normalizeVietnamesePhrase(phrase);
  if (!norm) return [];
  return norm.split(' ');
}

export function getRandomStarterWord() {
  const idx = Math.floor(Math.random() * VIETNAMESE_STARTER_WORDS.length);
  return VIETNAMESE_STARTER_WORDS[idx];
}

/**
 * Kiểm tra từ nối có hợp lệ không:
 * - Gồm đúng 2 tiếng tiếng Việt (chỉ chứa chữ cái, mỗi tiếng có nguyên âm hợp lệ)
 * - Tiếng đầu trùng khớp tiếng cuối của từ trước (không phân biệt hoa/thường)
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
      return { valid: false, reason: 'Từ nối chỉ được chứa chữ cái tiếng Việt, không chứa số hoặc ký tự đặc biệt.' };
    }
    if (!VIETNAMESE_VOWEL_REGEX.test(syl)) {
      return { valid: false, reason: `"${syl}" không phải là tiếng tiếng Việt hợp lệ.` };
    }
    if (/^(.)\1{2,}$/u.test(syl)) {
      return { valid: false, reason: `"${syl}" không phải là tiếng tiếng Việt hợp lệ.` };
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
