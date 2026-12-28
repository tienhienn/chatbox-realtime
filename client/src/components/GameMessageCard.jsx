import React from 'react';
import {
  Gamepad2,
  Grid3x3,
  Sparkles,
  Trophy,
  Users,
  Play,
  Eye,
  RotateCw,
  Brush,
  UserSearch,
  Disc3,
  Hash,
  Swords,
  Crown,
} from 'lucide-react';
import { formatTimeVN } from '../utils/formatters';
import { getGameMeta } from '../utils/gameMeta';

function renderGameIcon(gameType, className = 'w-5 h-5') {
  switch (gameType) {
    case 'caro':
      return <Grid3x3 className={className} />;
    case 'word_chain':
      return <Sparkles className={className} />;
    case 'draw_guess':
      return <Brush className={className} />;
    case 'who_is_spy':
      return <UserSearch className={className} />;
    case 'lucky_wheel':
      return <Disc3 className={className} />;
    case 'bulls_cows':
      return <Hash className={className} />;
    case 'rps':
      return <Swords className={className} />;
    case 'chess':
      return <Crown className={className} />;
    default:
      return <Gamepad2 className={className} />;
  }
}

export default function GameMessageCard({
  message,
  liveGame = null,
  currentUserId,
  onJoinOrOpen,
  onPlayAgain,
}) {
  const dbInfo = message?.gameInfo || {};
  const gameId = liveGame?.gameId || dbInfo.gameId || '';
  const gameType = liveGame?.gameType || dbInfo.gameType || 'caro';
  const status = liveGame?.status || dbInfo.status || 'finished';
  const hostName =
    liveGame?.hostName || dbInfo.hostName || message?.senderId?.displayName || 'Thành viên';
  const players = liveGame?.players || dbInfo.players || [];
  const winnerName = liveGame?.winnerName || dbInfo.winnerName || '';
  const isDraw = Boolean(liveGame?.isDraw ?? dbInfo.isDraw);
  const endReason = liveGame?.endReason || dbInfo.endReason || '';
  const summaryText = liveGame?.summaryText || dbInfo.summaryText || '';
  const movesCount = liveGame?.movesCount ?? dbInfo.movesCount ?? 0;
  const wordsCount = liveGame?.wordHistory?.length ?? dbInfo.wordsCount ?? 0;
  const maxPlayers = liveGame?.maxPlayers || (['word_chain'].includes(gameType) ? 6 : ['draw_guess', 'who_is_spy'].includes(gameType) ? 8 : 2);

  const myId = currentUserId ? String(currentUserId) : '';
  const isAlreadyPlayer = players.some((p) => String(p.userId?._id || p.userId) === myId);
  const meta = getGameMeta(gameType);

  let subtitle = '';
  let badgeClass =
    'bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-950/50 dark:text-blue-300 dark:border-blue-800/50';
  let badgeText = 'Đang chờ';

  if (status === 'waiting') {
    subtitle = `${hostName} đang mời chơi (${players.length}/${maxPlayers} người)`;
    badgeText = 'Đang chờ';
    badgeClass =
      'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800/50';
  } else if (status === 'playing') {
    if (gameType === 'caro' || gameType === 'chess') {
      subtitle = `${players.length} người đang đấu • ${movesCount} nước đi`;
    } else if (gameType === 'word_chain') {
      subtitle = `${players.length} người đang chơi • ${wordsCount} từ đã nối`;
    } else if (gameType === 'lucky_wheel') {
      subtitle = `${hostName} đang mở Vòng Quay Chia Kèo`;
    } else {
      subtitle = `${players.length} người đang chơi trực tiếp`;
    }
    badgeText = 'Đang diễn ra';
    badgeClass =
      'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800/50';
  } else if (status === 'cancelled') {
    subtitle = endReason || 'Phòng chờ đã bị hủy';
    badgeText = 'Đã hủy';
    badgeClass =
      'bg-slate-100 text-slate-600 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  } else {
    badgeText = 'Đã kết thúc';
    badgeClass =
      'bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800/50';
    if (summaryText) {
      subtitle = summaryText;
    } else if (isDraw) {
      subtitle = `Hòa nhau • ${movesCount} nước đi`;
    } else if (winnerName) {
      subtitle = `🏆 ${winnerName} đã thắng`;
    } else {
      subtitle = endReason || 'Ván đấu đã kết thúc';
    }
  }

  return (
    <div className="w-full max-w-[310px] sm:max-w-[350px] rounded-2xl p-3.5 bg-white dark:bg-[#111C30] border border-[#DBEAFE] dark:border-[#334155] shadow-[0_2px_8px_-2px_rgba(23,37,84,0.06)] dark:shadow-[0_4px_16px_rgba(0,0,0,0.3)] select-none">
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <div
            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 border ${meta.cardIconBg}`}
          >
            {renderGameIcon(gameType)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <h4 className="text-sm font-bold text-[#172554] dark:text-[#F1F5F9] truncate">
                {meta.title}
              </h4>
            </div>
            <p className="text-xs text-[#64748B] dark:text-[#94A3B8] mt-0.5 line-clamp-2">
              {subtitle}
            </p>
          </div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border shrink-0 ${badgeClass}`}
        >
          {badgeText}
        </span>
      </div>

      {/* Thanh hành động */}
      <div className="mt-3 pt-2.5 border-t border-[#DBEAFE] dark:border-[#334155] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] text-[#64748B] dark:text-[#94A3B8] min-w-0">
          <Gamepad2 className="w-3.5 h-3.5 shrink-0" />
          <span>{formatTimeVN(message?.createdAt || dbInfo.startedAt)}</span>
          {players.length > 0 && (
            <>
              <span>•</span>
              <span className="inline-flex items-center gap-0.5">
                <Users className="w-3 h-3" />
                {players.length}
              </span>
            </>
          )}
        </div>

        {status === 'waiting' && (
          <button
            type="button"
            onClick={() => onJoinOrOpen?.(gameId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer shrink-0"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{isAlreadyPlayer ? 'Vào bàn' : 'Tham gia chơi'}</span>
          </button>
        )}

        {status === 'playing' && (
          <button
            type="button"
            onClick={() => onJoinOrOpen?.(gameId)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition cursor-pointer shrink-0"
          >
            {isAlreadyPlayer || gameType === 'lucky_wheel' ? (
              <>
                <Play className="w-3.5 h-3.5 fill-current" />
                <span>{gameType === 'lucky_wheel' ? 'Mở vòng quay' : 'Tiếp tục chơi'}</span>
              </>
            ) : (
              <>
                <Eye className="w-3.5 h-3.5" />
                <span>Vào xem</span>
              </>
            )}
          </button>
        )}

        {(status === 'finished' || status === 'cancelled') && (
          <button
            type="button"
            onClick={() => onPlayAgain?.(gameType)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-blue-50 text-blue-600 border border-blue-200 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-400 dark:border-blue-800/50 dark:hover:bg-blue-900/60 text-xs font-semibold transition cursor-pointer shrink-0"
          >
            {winnerName ? <Trophy className="w-3.5 h-3.5" /> : <RotateCw className="w-3.5 h-3.5" />}
            <span>Chơi lại</span>
          </button>
        )}
      </div>
    </div>
  );
}
