import React, { useEffect, useState } from 'react';
import { ArrowLeft, Gamepad2, Users, Play, Sparkles } from 'lucide-react';
import { GAME_META } from '../utils/gameMeta';

const ALL_GAMES = [
  'caro',
  'chess',
  'bulls_cows',
  'rps',
  'word_chain',
  'draw_guess',
  'who_is_spy',
  'lucky_wheel',
];

const FILTER_TABS = [
  { id: 'all', label: 'Tất cả (8)' },
  { id: 'duel', label: 'Đối kháng 2 người (4)' },
  { id: 'party', label: 'Chơi Nhóm & Vui vẻ (4)' },
];

/**
 * Hình minh họa vector sắc nét cho từng mini-game giúp người chơi dễ hình dung ngay lập tức.
 */
function GameArtwork({ type }) {
  switch (type) {
    case 'caro':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-caro" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#EEF2FF" />
              <stop offset="100%" stopColor="#C7D2FE" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-caro)" />
          {/* Lưới bàn cờ Caro */}
          <g transform="translate(65, 15)">
            <rect width="110" height="100" rx="10" fill="#FFFBEB" stroke="#A5B4FC" strokeWidth="2" />
            {[22, 44, 66, 88].map((x) => (
              <line key={x} x1={x} y1="0" x2={x} y2="100" stroke="#CBD5E1" strokeWidth="1" />
            ))}
            {[25, 50, 75].map((y) => (
              <line key={y} x1="0" y1={y} x2="110" y2={y} stroke="#CBD5E1" strokeWidth="1" />
            ))}
            {/* Đường gạch thắng chéo */}
            <line x1="11" y1="12" x2="77" y2="87" stroke="#22C55E" strokeWidth="5" strokeLinecap="round" opacity="0.45" />
            {/* Quân X */}
            {[
              [11, 12],
              [33, 37],
              [55, 62],
              [77, 87],
            ].map(([cx, cy], idx) => (
              <g key={idx} stroke="#2563EB" strokeWidth="3" strokeLinecap="round">
                <line x1={cx - 5} y1={cy - 5} x2={cx + 5} y2={cy + 5} />
                <line x1={cx + 5} y1={cy - 5} x2={cx - 5} y2={cy + 5} />
              </g>
            ))}
            {/* Quân O */}
            {[
              [55, 12],
              [77, 37],
              [33, 62],
              [99, 62],
            ].map(([cx, cy], idx) => (
              <circle key={idx} cx={cx} cy={cy} r="6" fill="none" stroke="#F43F5E" strokeWidth="3" />
            ))}
          </g>
        </svg>
      );

    case 'chess':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-chess" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#1E293B" />
              <stop offset="100%" stopColor="#334155" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-chess)" />
          {/* Bàn cờ 4x4 thu nhỏ */}
          <g transform="translate(68, 13)">
            <rect width="104" height="104" rx="10" fill="#F0D9B5" stroke="#94A3B8" strokeWidth="2" />
            {[0, 1, 2, 3].map((r) =>
              [0, 1, 2, 3].map((c) =>
                (r + c) % 2 === 1 ? (
                  <rect
                    key={`${r}-${c}`}
                    x={c * 26}
                    y={r * 26}
                    width="26"
                    height="26"
                    fill="#B58863"
                  />
                ) : null
              )
            )}
            <text x="39" y="45" fontSize="24" textAnchor="middle" fill="#0F172A">♛</text>
            <text x="65" y="71" fontSize="24" textAnchor="middle" fill="#FFFFFF" stroke="#0F172A" strokeWidth="0.7">♔</text>
            <text x="13" y="96" fontSize="20" textAnchor="middle" fill="#FFFFFF" stroke="#0F172A" strokeWidth="0.6">♘</text>
            <text x="91" y="21" fontSize="20" textAnchor="middle" fill="#0F172A">♜</text>
          </g>
        </svg>
      );

    case 'bulls_cows':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-bc" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ECFEFF" />
              <stop offset="100%" stopColor="#A5F3FC" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-bc)" />
          {/* 4 ô số bí mật */}
          {[
            { d: '4', x: 34, bg: '#FFFFFF', txt: '#0E7490' },
            { d: '8', x: 78, bg: '#FFFFFF', txt: '#0E7490' },
            { d: '2', x: 122, bg: '#FFFFFF', txt: '#0E7490' },
            { d: '?', x: 166, bg: '#0891B2', txt: '#FFFFFF' },
          ].map((item, idx) => (
            <g key={idx} transform={`translate(${item.x}, 24)`}>
              <rect width="38" height="48" rx="10" fill={item.bg} stroke="#06B6D4" strokeWidth="2" />
              <text
                x="19"
                y="32"
                fontSize="24"
                fontWeight="800"
                fontFamily="monospace"
                textAnchor="middle"
                fill={item.txt}
              >
                {item.d}
              </text>
            </g>
          ))}
          {/* Huy hiệu Bulls & Cows */}
          <rect x="46" y="86" width="68" height="24" rx="12" fill="#10B981" />
          <text x="80" y="102" fontSize="11" fontWeight="700" textAnchor="middle" fill="#FFFFFF">
            2 Bulls
          </text>
          <rect x="126" y="86" width="68" height="24" rx="12" fill="#F59E0B" />
          <text x="160" y="102" fontSize="11" fontWeight="700" textAnchor="middle" fill="#FFFFFF">
            1 Cow
          </text>
        </svg>
      );

    case 'rps':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-rps" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFF1F2" />
              <stop offset="100%" stopColor="#FECDD3" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-rps)" />
          {[
            { emoji: '✌️', label: 'KÉO', x: 46, color: '#F43F5E' },
            { emoji: '✊', label: 'BÚA', x: 120, color: '#EA580C' },
            { emoji: '🖐️', label: 'BAO', x: 194, color: '#2563EB' },
          ].map((item) => (
            <g key={item.label} transform={`translate(${item.x}, 62)`}>
              <circle cx="0" cy="-4" r="28" fill="#FFFFFF" stroke={item.color} strokeWidth="2.5" />
              <text x="0" y="5" fontSize="26" textAnchor="middle">{item.emoji}</text>
              <text x="0" y="42" fontSize="10" fontWeight="800" textAnchor="middle" fill={item.color}>
                {item.label}
              </text>
            </g>
          ))}
        </svg>
      );

    case 'word_chain':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-word" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#ECFDF5" />
              <stop offset="100%" stopColor="#A7F3D0" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-word)" />
          {/* Thẻ từ 1 */}
          <rect x="20" y="22" width="118" height="36" rx="18" fill="#FFFFFF" stroke="#10B981" strokeWidth="2" />
          <text x="52" y="45" fontSize="14" fontWeight="700" fill="#0F172A" textAnchor="middle">Học</text>
          <rect x="76" y="27" width="54" height="26" rx="13" fill="#10B981" />
          <text x="103" y="45" fontSize="14" fontWeight="800" fill="#FFFFFF" textAnchor="middle">tập</text>
          {/* Mũi tên nối */}
          <path d="M 108 62 C 108 74, 128 74, 128 78" fill="none" stroke="#059669" strokeWidth="2.5" strokeDasharray="4 3" />
          {/* Thẻ từ 2 */}
          <rect x="100" y="74" width="120" height="36" rx="18" fill="#FFFFFF" stroke="#2563EB" strokeWidth="2" />
          <rect x="106" y="79" width="52" height="26" rx="13" fill="#10B981" />
          <text x="132" y="97" fontSize="14" fontWeight="800" fill="#FFFFFF" textAnchor="middle">tập</text>
          <text x="186" y="97" fontSize="14" fontWeight="700" fill="#1D4ED8" textAnchor="middle">thể</text>
        </svg>
      );

    case 'draw_guess':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-draw" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FFFBEB" />
              <stop offset="100%" stopColor="#FDE68A" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-draw)" />
          {/* Khung bảng vẽ */}
          <rect x="34" y="14" width="172" height="88" rx="12" fill="#FFFFFF" stroke="#F59E0B" strokeWidth="2.5" />
          {/* Hình vẽ minh họa ngôi nhà + mặt trời */}
          <circle cx="172" cy="36" r="11" fill="#FBBF24" />
          <path d="M 70 84 L 70 54 L 102 32 L 134 54 L 134 84 Z" fill="none" stroke="#3B82F6" strokeWidth="3.5" strokeLinejoin="round" />
          <rect x="94" y="64" width="16" height="20" rx="2" fill="none" stroke="#EF4444" strokeWidth="2.5" />
          {/* Chấm bảng màu */}
          {['#EF4444', '#F59E0B', '#22C55E', '#3B82F6', '#8B5CF6'].map((c, i) => (
            <circle key={c} cx={72 + i * 24} cy="114" r="6" fill={c} stroke="#FFFFFF" strokeWidth="1.5" />
          ))}
        </svg>
      );

    case 'who_is_spy':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-spy" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#2E1065" />
              <stop offset="100%" stopColor="#5B21B6" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-spy)" />
          {/* 3 bóng người + 1 gián điệp nổi bật */}
          <circle cx="64" cy="48" r="14" fill="#A78BFA" opacity="0.6" />
          <path d="M 42 94 C 42 74, 86 74, 86 94" fill="#A78BFA" opacity="0.6" />
          <circle cx="176" cy="48" r="14" fill="#A78BFA" opacity="0.6" />
          <path d="M 154 94 C 154 74, 198 74, 198 94" fill="#A78BFA" opacity="0.6" />
          {/* Nhân vật Gián điệp ở giữa */}
          <ellipse cx="120" cy="40" rx="26" ry="5" fill="#F43F5E" />
          <path d="M 103 40 L 108 22 L 132 22 L 137 40 Z" fill="#F43F5E" />
          <circle cx="120" cy="54" r="16" fill="#FFFFFF" />
          <text x="120" y="61" fontSize="18" fontWeight="900" textAnchor="middle" fill="#4C1D95">?</text>
          <path d="M 92 106 C 92 80, 148 80, 148 106" fill="#F43F5E" />
        </svg>
      );

    case 'lucky_wheel':
      return (
        <svg viewBox="0 0 240 130" className="w-full h-full" aria-hidden="true">
          <defs>
            <linearGradient id="bg-wheel" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#FDF4FF" />
              <stop offset="100%" stopColor="#F5D0FE" />
            </linearGradient>
          </defs>
          <rect width="240" height="130" fill="url(#bg-wheel)" />
          {/* Vòng quay 6 múi */}
          <g transform="translate(120, 68)">
            <circle r="48" fill="#FFFFFF" stroke="#D946EF" strokeWidth="3" />
            {[
              { a1: 0, a2: 60, c: '#3B82F6' },
              { a1: 60, a2: 120, c: '#EC4899' },
              { a1: 120, a2: 180, c: '#10B981' },
              { a1: 180, a2: 240, c: '#F59E0B' },
              { a1: 240, a2: 300, c: '#8B5CF6' },
              { a1: 300, a2: 360, c: '#EF4444' },
            ].map((s, idx) => {
              const r = 45;
              const rad1 = ((s.a1 - 90) * Math.PI) / 180;
              const rad2 = ((s.a2 - 90) * Math.PI) / 180;
              const x1 = r * Math.cos(rad1);
              const y1 = r * Math.sin(rad1);
              const x2 = r * Math.cos(rad2);
              const y2 = r * Math.sin(rad2);
              return (
                <path
                  key={idx}
                  d={`M 0 0 L ${x1} ${y1} A ${r} ${r} 0 0 1 ${x2} ${y2} Z`}
                  fill={s.c}
                  stroke="#FFFFFF"
                  strokeWidth="1.5"
                />
              );
            })}
            <circle r="10" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="2" />
            <circle r="4" fill="#EC4899" />
          </g>
          {/* Kim chỉ trên đỉnh */}
          <polygon points="120,25 112,11 128,11" fill="#E11D48" />
        </svg>
      );

    default:
      return null;
  }
}

export default function GameCenterMenu({
  conversationName = '',
  onSelectGame,
  onClose,
}) {
  const [activeFilter, setActiveFilter] = useState('all');
  const [rpsBestOf, setRpsBestOf] = useState(3);

  // Cho phép bấm phím ESC để quay lại khung chat nhanh
  useEffect(() => {
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const filteredGames = ALL_GAMES.filter((type) => {
    if (activeFilter === 'all') return true;
    return GAME_META[type].category === activeFilter;
  });

  return (
    <div
      className="fixed inset-0 z-[60] bg-[#F4F7FC] dark:bg-[#0B1221] flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Trang Game Center ChatWeb"
    >
      {/* Header trang Game Center */}
      <header className="cw-surface border-b cw-border px-4 sm:px-6 py-3.5 flex items-center justify-between gap-3 shrink-0 shadow-xs">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl cw-surface-secondary border cw-border hover:bg-blue-500/10 cw-text-main text-xs sm:text-sm font-semibold transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại chat</span>
          </button>

          <div className="min-w-0">
            <h2 className="text-base sm:text-lg font-extrabold cw-text-main flex items-center gap-2 truncate">
              <Gamepad2 className="w-5 h-5 text-blue-600 dark:text-blue-400 shrink-0" />
              <span>Game Center</span>
            </h2>
            <p className="text-xs cw-text-secondary truncate">
              {conversationName
                ? `Chọn trò chơi để mời ngay trong "${conversationName}"`
                : 'Chọn trò chơi để chơi cùng bạn bè ngay trong cuộc trò chuyện'}
            </p>
          </div>
        </div>

        <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs font-bold shrink-0">
          <Sparkles className="w-3.5 h-3.5" />
          8 Mini-Games
        </span>
      </header>

      {/* Thanh lọc danh mục */}
      <div className="cw-surface border-b cw-border px-4 sm:px-6 py-2.5 flex items-center gap-2 overflow-x-auto no-scrollbar shrink-0">
        {FILTER_TABS.map((tab) => {
          const active = activeFilter === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveFilter(tab.id)}
              className={`px-3.5 py-1.5 rounded-full text-xs font-bold border transition shrink-0 cursor-pointer ${
                active
                  ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                  : 'cw-surface-secondary cw-border cw-text-secondary hover:cw-text-main'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Nội dung lưới thẻ Game có hình minh họa */}
      <main className="flex-1 overflow-y-auto p-4 sm:p-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <div className="max-w-5xl mx-auto grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {filteredGames.map((type) => {
            const meta = GAME_META[type];
            const isRps = type === 'rps';

            return (
              <div
                key={type}
                className="group cw-surface border cw-border rounded-2xl overflow-hidden shadow-xs hover:shadow-md hover:border-blue-400/70 transition flex flex-col"
              >
                {/* Khung hình minh họa */}
                <button
                  type="button"
                  onClick={() => onSelectGame(type, isRps ? { bestOf: rpsBestOf } : {})}
                  className="relative aspect-[24/13] w-full overflow-hidden block cursor-pointer"
                >
                  <GameArtwork type={type} />
                  <span className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-900/75 text-white text-[10px] font-bold backdrop-blur-xs">
                    <Users className="w-3 h-3" />
                    {meta.playersLabel}
                  </span>
                </button>

                {/* Thông tin & nút Chơi ngay */}
                <div className="p-3.5 flex flex-col flex-1 justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-extrabold cw-text-main group-hover:text-blue-600 dark:group-hover:text-blue-400 transition">
                      {meta.title}
                    </h3>
                    <p className="text-xs cw-text-secondary mt-1 line-clamp-2">
                      {meta.description}
                    </p>
                  </div>

                  <div className="space-y-2">
                    {isRps && (
                      <div className="flex items-center gap-1.5">
                        {[3, 5].map((bo) => (
                          <button
                            key={bo}
                            type="button"
                            onClick={() => setRpsBestOf(bo)}
                            className={`flex-1 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                              rpsBestOf === bo
                                ? 'bg-rose-600 text-white border-rose-600'
                                : 'cw-surface-secondary cw-border cw-text-secondary hover:cw-text-main'
                            }`}
                          >
                            Thắng {bo === 3 ? '2/3 (Bo3)' : '3/5 (Bo5)'}
                          </button>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => onSelectGame(type, isRps ? { bestOf: rpsBestOf } : {})}
                      className="w-full py-2 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shadow-xs transition cursor-pointer"
                    >
                      <Play className="w-3.5 h-3.5 fill-current" />
                      <span>Chơi ngay</span>
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </main>
    </div>
  );
}
