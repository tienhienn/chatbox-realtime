/**
 * Metadata hiển thị tập trung cho toàn bộ 8 mini-game trong Game Center của ChatWeb.
 */
export const GAME_META = {
  caro: {
    type: 'caro',
    title: 'Cờ Caro 15×15',
    shortTitle: 'Cờ Caro',
    category: 'duel',
    playersLabel: '2 người',
    description: 'Xếp đủ 5 quân liên tiếp để thắng',
    accentBg: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400',
    cardIconBg:
      'bg-indigo-50 text-indigo-600 border-indigo-100 dark:bg-indigo-950/40 dark:text-indigo-400 dark:border-indigo-800/40',
  },
  chess: {
    type: 'chess',
    title: 'Cờ Vua',
    shortTitle: 'Cờ Vua',
    category: 'duel',
    playersLabel: '2 người',
    description: 'Đấu trí 8×8 chuẩn luật quốc tế',
    accentBg: 'bg-slate-600/15 text-slate-700 dark:text-slate-200',
    cardIconBg:
      'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/60 dark:text-slate-200 dark:border-slate-700',
  },
  bulls_cows: {
    type: 'bulls_cows',
    title: 'Đoán Số Bí Mật',
    shortTitle: 'Đoán Số',
    category: 'duel',
    playersLabel: '2 người',
    description: 'Suy luận 4 chữ số (Bulls & Cows)',
    accentBg: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400',
    cardIconBg:
      'bg-cyan-50 text-cyan-600 border-cyan-100 dark:bg-cyan-950/40 dark:text-cyan-400 dark:border-cyan-800/40',
  },
  rps: {
    type: 'rps',
    title: 'Oẳn Tù Tì',
    shortTitle: 'Oẳn Tù Tì',
    category: 'duel',
    playersLabel: '2 người',
    description: 'Kéo - Búa - Bao (Bo3 / Bo5)',
    accentBg: 'bg-rose-500/15 text-rose-600 dark:text-rose-400',
    cardIconBg:
      'bg-rose-50 text-rose-600 border-rose-100 dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/40',
  },
  word_chain: {
    type: 'word_chain',
    title: 'Nối Từ Tiếng Việt',
    shortTitle: 'Nối Từ',
    category: 'party',
    playersLabel: '2–6 người',
    description: 'Nối từ 2 tiếng chuẩn từ điển Việt',
    accentBg: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400',
    cardIconBg:
      'bg-emerald-50 text-emerald-600 border-emerald-100 dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/40',
  },
  draw_guess: {
    type: 'draw_guess',
    title: 'Vẽ Hình Đoán Chữ',
    shortTitle: 'Vẽ Đoán Chữ',
    category: 'party',
    playersLabel: '3–8 người',
    description: 'Họa sĩ trổ tài, cả nhóm đoán nhanh',
    accentBg: 'bg-amber-500/15 text-amber-600 dark:text-amber-400',
    cardIconBg:
      'bg-amber-50 text-amber-600 border-amber-100 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-800/40',
  },
  who_is_spy: {
    type: 'who_is_spy',
    title: 'Ai Là Gián Điệp',
    shortTitle: 'Gián Điệp',
    category: 'party',
    playersLabel: '4–8 người',
    description: 'Mô tả từ khóa & bỏ phiếu tìm gián điệp',
    accentBg: 'bg-violet-500/15 text-violet-600 dark:text-violet-400',
    cardIconBg:
      'bg-violet-50 text-violet-600 border-violet-100 dark:bg-violet-950/40 dark:text-violet-400 dark:border-violet-800/40',
  },
  lucky_wheel: {
    type: 'lucky_wheel',
    title: 'Vòng Quay Chia Kèo',
    shortTitle: 'Vòng Quay',
    category: 'party',
    playersLabel: '1–12 mục',
    description: 'Quay ngẫu nhiên chọn món, chia kèo',
    accentBg: 'bg-fuchsia-500/15 text-fuchsia-600 dark:text-fuchsia-400',
    cardIconBg:
      'bg-fuchsia-50 text-fuchsia-600 border-fuchsia-100 dark:bg-fuchsia-950/40 dark:text-fuchsia-400 dark:border-fuchsia-800/40',
  },
};

export function getGameMeta(gameType) {
  return GAME_META[gameType] || GAME_META.caro;
}
