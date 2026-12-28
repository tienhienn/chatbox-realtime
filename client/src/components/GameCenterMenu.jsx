import React, { useState } from 'react';
import {
  X,
  Grid3x3,
  Sparkles,
  Brush,
  UserSearch,
  Disc3,
  Hash,
  Swords,
  Crown,
} from 'lucide-react';
import { GAME_META } from '../utils/gameMeta';

const DUEL_GAMES = ['caro', 'chess', 'bulls_cows', 'rps'];
const PARTY_GAMES = ['word_chain', 'draw_guess', 'who_is_spy', 'lucky_wheel'];

function renderMenuIcon(gameType) {
  switch (gameType) {
    case 'caro':
      return <Grid3x3 className="w-4 h-4" />;
    case 'chess':
      return <Crown className="w-4 h-4" />;
    case 'bulls_cows':
      return <Hash className="w-4 h-4" />;
    case 'rps':
      return <Swords className="w-4 h-4" />;
    case 'word_chain':
      return <Sparkles className="w-4 h-4" />;
    case 'draw_guess':
      return <Brush className="w-4 h-4" />;
    case 'who_is_spy':
      return <UserSearch className="w-4 h-4" />;
    case 'lucky_wheel':
      return <Disc3 className="w-4 h-4" />;
    default:
      return <Grid3x3 className="w-4 h-4" />;
  }
}

export default function GameCenterMenu({ onSelectGame, onClose }) {
  const [rpsBestOf, setRpsBestOf] = useState(3);

  const renderTile = (type) => {
    const meta = GAME_META[type];
    const isRps = type === 'rps';

    return (
      <div
        key={type}
        className="rounded-xl border cw-border cw-surface-secondary hover:border-blue-400/60 hover:bg-blue-500/5 transition p-2 flex flex-col justify-between gap-1.5"
      >
        <button
          type="button"
          onClick={() => onSelectGame(type, isRps ? { bestOf: rpsBestOf } : {})}
          className="text-left flex items-start gap-2 w-full cursor-pointer"
        >
          <span
            className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${meta.accentBg}`}
          >
            {renderMenuIcon(type)}
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold cw-text-main leading-tight truncate">
              {meta.shortTitle}
            </p>
            <span className="inline-block mt-0.5 text-[10px] font-semibold cw-text-secondary">
              {meta.playersLabel}
            </span>
          </div>
        </button>

        {isRps && (
          <div className="flex items-center gap-1 pt-0.5">
            {[3, 5].map((bo) => (
              <button
                key={bo}
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  setRpsBestOf(bo);
                }}
                className={`flex-1 py-0.5 rounded-md text-[10px] font-bold border transition cursor-pointer ${
                  rpsBestOf === bo
                    ? 'bg-rose-600 text-white border-rose-600'
                    : 'cw-surface cw-border cw-text-secondary hover:cw-text-main'
                }`}
              >
                Bo{bo}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="absolute bottom-full left-0 mb-2 w-[min(92vw,344px)] rounded-2xl cw-surface border cw-border cw-popover-shadow p-3 z-30 space-y-2.5">
      <div className="flex items-center justify-between border-b cw-border pb-2">
        <div>
          <p className="text-xs font-extrabold cw-text-main">Game Center (8 trò chơi)</p>
          <p className="text-[10px] cw-text-secondary">Chơi trực tiếp ngay trong khung chat</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Đóng menu Game Center"
          className="p-1 rounded-lg cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Nhóm 1: Đối kháng 2 người */}
      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider font-bold cw-text-secondary px-0.5">
          Đối kháng 2 người (1-1 & Nhóm)
        </p>
        <div className="grid grid-cols-2 gap-1.5">{DUEL_GAMES.map(renderTile)}</div>
      </div>

      {/* Nhóm 2: Chơi Nhóm / Vui vẻ */}
      <div className="space-y-1.5">
        <p className="text-[10px] uppercase tracking-wider font-bold cw-text-secondary px-0.5">
          Chơi Nhóm & Vui vẻ
        </p>
        <div className="grid grid-cols-2 gap-1.5">{PARTY_GAMES.map(renderTile)}</div>
      </div>
    </div>
  );
}
