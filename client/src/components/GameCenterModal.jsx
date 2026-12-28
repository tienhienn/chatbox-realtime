import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Minimize2,
  Flag,
  Trophy,
  Clock,
  Users,
  Grid3x3,
  Sparkles,
  Send,
  Play,
  RotateCw,
  AlertCircle,
  Brush,
  UserSearch,
  Disc3,
  Hash,
  Swords,
  Crown,
} from 'lucide-react';
import Avatar from './Avatar';
import { getGameMeta } from '../utils/gameMeta';
import DrawGuessView from './games/DrawGuessView';
import WhoIsSpyView from './games/WhoIsSpyView';
import LuckyWheelView from './games/LuckyWheelView';
import BullsCowsView from './games/BullsCowsView';
import RpsView from './games/RpsView';
import ChessView from './games/ChessView';

const BOARD_SIZE = 15;

function renderHeaderIcon(gameType) {
  switch (gameType) {
    case 'caro':
      return <Grid3x3 className="w-5 h-5" />;
    case 'word_chain':
      return <Sparkles className="w-5 h-5" />;
    case 'draw_guess':
      return <Brush className="w-5 h-5" />;
    case 'who_is_spy':
      return <UserSearch className="w-5 h-5" />;
    case 'lucky_wheel':
      return <Disc3 className="w-5 h-5" />;
    case 'bulls_cows':
      return <Hash className="w-5 h-5" />;
    case 'rps':
      return <Swords className="w-5 h-5" />;
    case 'chess':
      return <Crown className="w-5 h-5" />;
    default:
      return <Grid3x3 className="w-5 h-5" />;
  }
}

export default function GameCenterModal({
  game,
  isMinimized,
  currentUserId,
  actionError,
  onClearError,
  onMinimize,
  onClose,
  onForceDismiss,
  onStartGame,
  onCaroMove,
  onWordMove,
  onDrawGuess,
  onBullsGuess,
  onChessMove,
  onGameAction,
  onDrawStroke,
  onClearCanvas,
  onSurrender,
  onPlayAgain,
}) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [wordInput, setWordInput] = useState('');
  const [submittingWord, setSubmittingWord] = useState(false);
  const wordInputRef = useRef(null);
  const historyEndRef = useRef(null);

  const myId = currentUserId ? String(currentUserId) : '';
  const isPlaying = game?.status === 'playing';
  const isWaiting = game?.status === 'waiting';
  const isFinished = game?.status === 'finished' || game?.status === 'cancelled';

  const players = game?.players || [];
  const mePlayer = players.find((p) => String(p.userId) === myId);
  const isMyTurn = isPlaying && game?.currentTurnUserId === myId && !mePlayer?.eliminated;
  const isHost = game?.hostId === myId;
  const currentTurnPlayer = players.find((p) => String(p.userId) === game?.currentTurnUserId);

  // Đồng hồ đếm ngược mượt mỗi 250ms
  useEffect(() => {
    if (!game || isMinimized || isFinished) return undefined;
    const t = setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(t);
  }, [game, isMinimized, isFinished]);

  // Tự động focus ô nhập từ khi tới lượt mình ở Nối Từ
  useEffect(() => {
    if (game?.gameType === 'word_chain' && isMyTurn && !isMinimized) {
      wordInputRef.current?.focus();
    }
  }, [game?.gameType, isMyTurn, isMinimized, game?.currentWord]);

  // Cuộn lịch sử từ nối xuống cuối
  useEffect(() => {
    if (game?.gameType === 'word_chain' && !isMinimized) {
      historyEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [game?.gameType, game?.wordHistory?.length, isMinimized]);

  const winningSet = useMemo(() => {
    const set = new Set();
    if (Array.isArray(game?.winningCells)) {
      game.winningCells.forEach(([r, c]) => set.add(`${r}-${c}`));
    }
    return set;
  }, [game?.winningCells]);

  if (!game || isMinimized) return null;

  const meta = getGameMeta(game.gameType);
  const minPlayers = game.minPlayers || 2;
  const isMultiLobby = ['word_chain', 'draw_guess', 'who_is_spy'].includes(game.gameType);

  const turnRemainingSec = game.turnDeadlineAt
    ? Math.max(0, Math.ceil((game.turnDeadlineAt - nowMs) / 1000))
    : 0;
  const turnTotalSec = Math.max(1, Math.round((game.turnDurationMs || 30_000) / 1000));
  const turnPct = Math.max(0, Math.min(100, (turnRemainingSec / turnTotalSec) * 100));

  const lobbyRemainingSec = game.lobbyDeadlineAt
    ? Math.max(0, Math.ceil((game.lobbyDeadlineAt - nowMs) / 1000))
    : 0;

  const currentWordParts = (game.currentWord || '').trim().split(/\s+/).filter(Boolean);
  const firstSyllable = currentWordParts[0] || '';
  const lastSyllable = currentWordParts[currentWordParts.length - 1] || '';

  const handleSubmitWord = async (e) => {
    e.preventDefault();
    if (!wordInput.trim() || !isMyTurn || submittingWord) return;
    setSubmittingWord(true);
    const ok = await onWordMove?.(game.gameId, wordInput.trim());
    setSubmittingWord(false);
    if (ok) {
      setWordInput('');
    }
  };

  const showTimerBar = isPlaying && Boolean(game.turnDeadlineAt) && game.gameType !== 'lucky_wheel';

  let headerSubtitle = 'Ván đấu đã kết thúc';
  if (isWaiting) {
    headerSubtitle = `Phòng chờ (${players.length}/${game.maxPlayers} người)`;
  } else if (isPlaying) {
    if (game.gameType === 'lucky_wheel') {
      headerSubtitle = game.wheelSpinning ? 'Vòng quay đang quay...' : 'Sẵn sàng quay chia kèo';
    } else if (game.gameType === 'rps') {
      headerSubtitle = `Hiệp ${game.rpsRound || 1} • Bo${game.bestOf || 3}`;
    } else if (game.gameType === 'bulls_cows' && game.bcPhase === 'setup') {
      headerSubtitle = 'Giai đoạn đặt 4 chữ số bí mật';
    } else if (game.gameType === 'who_is_spy' && game.spyPhase === 'vote') {
      headerSubtitle = 'Vòng bỏ phiếu tìm Gián điệp';
    } else if (game.gameType === 'draw_guess') {
      headerSubtitle =
        game.drawerId === myId
          ? 'Bạn đang làm Họa sĩ!'
          : `Đang đoán hình vẽ của ${
              players.find((p) => p.userId === game.drawerId)?.displayName || '...'
            }`;
    } else {
      headerSubtitle = isMyTurn
        ? 'Đến lượt của bạn!'
        : `Đang chờ lượt ${currentTurnPlayer?.displayName || '...'}`;
    }
  }

  return (
    <div
      className="fixed inset-0 z-[65] bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
      role="dialog"
      aria-modal="true"
      aria-label={meta.title}
    >
      <div className="cw-surface border cw-border rounded-3xl w-full max-w-lg max-h-[94dvh] flex flex-col overflow-hidden cw-popover-shadow">
        {/* Header */}
        <div className="px-4 py-3 border-b cw-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${meta.accentBg}`}
            >
              {renderHeaderIcon(game.gameType)}
            </span>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold cw-text-main truncate">{meta.title}</h3>
              <p className="text-[11px] cw-text-secondary truncate">{headerSubtitle}</p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            {isPlaying &&
              mePlayer &&
              !mePlayer.eliminated &&
              (game.gameType !== 'lucky_wheel' || isHost) && (
                <button
                  type="button"
                  onClick={() => onSurrender?.(game.gameId)}
                  title={game.gameType === 'lucky_wheel' ? 'Đóng vòng quay' : 'Xin thua / Đầu hàng'}
                  className="px-2.5 py-1.5 rounded-xl text-rose-500 hover:bg-rose-500/10 text-xs font-semibold inline-flex items-center gap-1 transition cursor-pointer"
                >
                  <Flag className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">
                    {game.gameType === 'lucky_wheel' ? 'Đóng' : 'Xin thua'}
                  </span>
                </button>
              )}

            {!isFinished && (
              <button
                type="button"
                onClick={onMinimize}
                title="Thu nhỏ để nhắn tin song song"
                aria-label="Thu nhỏ khung game"
                className="p-2 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition cursor-pointer"
              >
                <Minimize2 className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={isFinished ? onForceDismiss : onClose}
              title={isFinished ? 'Đóng' : 'Thu nhỏ / Đóng'}
              aria-label="Đóng khung game"
              className="p-2 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Thanh người chơi & đếm ngược lượt */}
        <div className="px-4 py-2.5 border-b cw-border bg-slate-50/70 dark:bg-slate-900/40 space-y-2 shrink-0">
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            {players.map((p) => {
              const isTurn = isPlaying && p.userId === game.currentTurnUserId;
              return (
                <div
                  key={p.userId}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-xs shrink-0 transition ${
                    p.eliminated
                      ? 'opacity-45 line-through cw-surface cw-border cw-text-secondary'
                      : isTurn
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs font-semibold'
                        : 'cw-surface cw-border cw-text-main'
                  }`}
                >
                  <Avatar src={p.avatarUrl} name={p.displayName} size="xs" />
                  <span className="max-w-[95px] truncate">
                    {p.userId === myId ? 'Bạn' : p.displayName}
                  </span>
                  {p.symbol && (
                    <span
                      className={`font-extrabold ${
                        isTurn
                          ? 'text-white'
                          : p.symbol === 'X' || p.symbol === 'W'
                            ? 'text-blue-600 dark:text-blue-400'
                            : 'text-rose-500'
                      }`}
                    >
                      ({p.symbol === 'W' ? 'Trắng' : p.symbol === 'B' ? 'Đen' : p.symbol})
                    </span>
                  )}
                </div>
              );
            })}
          </div>

          {showTimerBar && (
            <div className="space-y-1">
              <div className="flex items-center justify-between text-[11px] font-medium">
                <span
                  className={
                    isMyTurn ? 'text-blue-600 dark:text-blue-400 font-semibold' : 'cw-text-secondary'
                  }
                >
                  {headerSubtitle}
                </span>
                <span
                  className={`inline-flex items-center gap-1 font-mono font-bold ${
                    turnRemainingSec <= 5 ? 'text-rose-500 animate-pulse' : 'cw-text-main'
                  }`}
                >
                  <Clock className="w-3 h-3" />
                  {turnRemainingSec}s
                </span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-slate-200 dark:bg-slate-700 overflow-hidden">
                <div
                  style={{ width: `${turnPct}%` }}
                  className={`h-full transition-all duration-200 ${
                    turnRemainingSec <= 5 ? 'bg-rose-500' : 'bg-blue-500'
                  }`}
                />
              </div>
            </div>
          )}
        </div>

        {/* Nội dung chính */}
        <div className="p-3 sm:p-4 overflow-y-auto flex-1 min-h-0 space-y-3">
          {/* Banner kết quả khi kết thúc */}
          {isFinished && (
            <div className="p-3.5 rounded-2xl bg-gradient-to-r from-indigo-500/10 to-blue-500/10 border border-blue-500/25 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <Trophy className="w-6 h-6 text-amber-500 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-bold cw-text-main">
                    {game.status === 'cancelled'
                      ? 'Ván đấu đã hủy'
                      : game.summaryText ||
                        (game.isDraw
                          ? 'Hòa nhau!'
                          : game.winnerName
                            ? `${game.winnerName} chiến thắng!`
                            : 'Ván đấu đã kết thúc')}
                  </p>
                  {game.endReason && (
                    <p className="text-xs cw-text-secondary line-clamp-2">{game.endReason}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onPlayAgain?.(game.gameType)}
                className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Chơi lại</span>
              </button>
            </div>
          )}

          {/* Thông báo lỗi thao tác */}
          {actionError && (
            <div className="px-3 py-2 rounded-xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-400 flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                {actionError}
              </span>
              <button
                type="button"
                onClick={onClearError}
                className="p-0.5 hover:bg-rose-500/10 rounded cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          {/* Màn hình chờ người chơi */}
          {isWaiting ? (
            <div className="py-8 px-4 rounded-2xl cw-surface-secondary border cw-border text-center space-y-4">
              <div className="w-12 h-12 rounded-2xl cw-soft-blue cw-text-primary mx-auto flex items-center justify-center">
                <Users className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h4 className="text-sm font-bold cw-text-main">
                  {!isMultiLobby
                    ? 'Đang chờ đối thủ bấm "Tham gia chơi"...'
                    : players.length < minPlayers
                      ? `Đang chờ đủ tối thiểu ${minPlayers} người (${players.length}/${minPlayers})...`
                      : `Đã có ${players.length} người sẵn sàng! Tự bắt đầu sau ${lobbyRemainingSec}s`}
                </h4>
                <p className="text-xs cw-text-secondary">
                  Bạn có thể bấm nút thu nhỏ ở góc trên để nhắn tin gọi mọi người vào chơi.
                </p>
              </div>

              <div className="flex items-center justify-center gap-2 pt-1">
                {isMultiLobby && isHost && players.length >= minPlayers && (
                  <button
                    type="button"
                    onClick={() => onStartGame?.(game.gameId)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-xs cursor-pointer"
                  >
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>Bắt đầu ngay</span>
                  </button>
                )}
                {isHost && (
                  <button
                    type="button"
                    onClick={() => onSurrender?.(game.gameId)}
                    className="px-3.5 py-2 rounded-xl cw-surface border cw-border text-rose-500 hover:bg-rose-500/10 text-xs font-semibold cursor-pointer"
                  >
                    Hủy phòng
                  </button>
                )}
              </div>
            </div>
          ) : game.gameType === 'caro' ? (
            /* 1. Bàn cờ Caro 15x15 */
            <div className="w-full flex flex-col items-center">
              <div
                className="aspect-square w-full max-w-[420px] rounded-xl overflow-hidden border-2 border-slate-300 dark:border-slate-600 bg-amber-50/70 dark:bg-slate-800 shadow-inner grid"
                style={{
                  gridTemplateColumns: `repeat(${BOARD_SIZE}, minmax(0, 1fr))`,
                  gridTemplateRows: `repeat(${BOARD_SIZE}, minmax(0, 1fr))`,
                }}
              >
                {(game.board || []).map((rowArr, r) =>
                  rowArr.map((cell, c) => {
                    const cellKey = `${r}-${c}`;
                    const isLast = game.lastMove?.row === r && game.lastMove?.col === c;
                    const isWinCell = winningSet.has(cellKey);
                    const canClick = isPlaying && isMyTurn && cell === null;

                    return (
                      <button
                        key={cellKey}
                        type="button"
                        disabled={!canClick}
                        onClick={() => onCaroMove?.(game.gameId, r, c)}
                        aria-label={`Ô ${r + 1},${c + 1}`}
                        className={`relative border-[0.5px] border-slate-300/80 dark:border-slate-600/70 flex items-center justify-center text-[11px] sm:text-sm font-black leading-none transition-colors select-none ${
                          isWinCell
                            ? 'bg-emerald-400/35 dark:bg-emerald-500/35'
                            : isLast
                              ? 'bg-amber-300/45 dark:bg-amber-500/30'
                              : canClick
                                ? 'hover:bg-blue-500/15 cursor-pointer'
                                : 'cursor-default'
                        }`}
                      >
                        {cell === 'X' && (
                          <span className="text-blue-600 dark:text-blue-400">X</span>
                        )}
                        {cell === 'O' && <span className="text-rose-500">O</span>}
                      </button>
                    );
                  })
                )}
              </div>
              <p className="text-[11px] cw-text-secondary mt-2">
                {!mePlayer
                  ? 'Bạn đang ở chế độ xem trực tiếp.'
                  : isPlaying
                    ? isMyTurn
                      ? `Chạm vào ô trống để đánh quân ${mePlayer.symbol}`
                      : 'Đang chờ đối thủ đánh...'
                    : `Tổng cộng ${game.movesCount || 0} nước đi`}
              </p>
            </div>
          ) : game.gameType === 'word_chain' ? (
            /* 2. Nối Từ Tiếng Việt */
            <div className="space-y-3">
              <div className="p-4 rounded-2xl bg-gradient-to-br from-blue-500/10 to-emerald-500/10 border border-blue-500/20 text-center space-y-1.5">
                <p className="text-[11px] uppercase tracking-wider font-semibold cw-text-secondary">
                  Từ hiện tại
                </p>
                <div className="text-2xl sm:text-3xl font-extrabold cw-text-main flex items-center justify-center gap-2 flex-wrap">
                  <span>{firstSyllable}</span>
                  <span className="px-2.5 py-0.5 rounded-xl bg-blue-600 text-white shadow-xs">
                    {lastSyllable}
                  </span>
                </div>
                {isPlaying && lastSyllable && (
                  <p className="text-xs cw-text-secondary pt-1">
                    Nối tiếp từ 2 tiếng bắt đầu bằng{' '}
                    <span className="font-bold text-blue-600 dark:text-blue-400">
                      “{lastSyllable} ...”
                    </span>
                  </p>
                )}
              </div>

              <div className="p-3 rounded-2xl cw-surface-secondary border cw-border max-h-44 overflow-y-auto space-y-1.5">
                <p className="text-[11px] font-semibold cw-text-secondary">
                  Chuỗi từ đã nối ({game.wordHistory?.length || 0})
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {(game.wordHistory || []).map((item, idx) => (
                    <span
                      key={`${item.word}-${idx}`}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs border ${
                        idx === (game.wordHistory?.length || 0) - 1
                          ? 'bg-blue-600 text-white border-blue-600 font-semibold'
                          : 'cw-surface cw-border cw-text-main'
                      }`}
                      title={item.displayName}
                    >
                      <span>{item.word}</span>
                    </span>
                  ))}
                  <div ref={historyEndRef} />
                </div>
              </div>

              {isPlaying && mePlayer && !mePlayer.eliminated && (
                <form onSubmit={handleSubmitWord} className="flex items-center gap-2">
                  <input
                    ref={wordInputRef}
                    type="text"
                    value={wordInput}
                    onChange={(e) => {
                      setWordInput(e.target.value);
                      if (actionError) onClearError?.();
                    }}
                    disabled={!isMyTurn || submittingWord}
                    placeholder={
                      isMyTurn
                        ? `Nhập từ bắt đầu bằng "${lastSyllable} "...`
                        : `Đang chờ ${currentTurnPlayer?.displayName || '...'} nối từ...`
                    }
                    className="flex-1 cw-input rounded-xl py-2.5 px-3.5 text-sm disabled:opacity-50"
                  />
                  <button
                    type="submit"
                    disabled={!isMyTurn || !wordInput.trim() || submittingWord}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 cursor-pointer"
                  >
                    <Send className="w-4 h-4" />
                    <span>Gửi</span>
                  </button>
                </form>
              )}
            </div>
          ) : game.gameType === 'draw_guess' ? (
            /* 3. Vẽ Hình Đoán Chữ */
            <DrawGuessView
              game={game}
              myId={myId}
              isPlaying={isPlaying}
              onSendStroke={onDrawStroke}
              onClearCanvas={onClearCanvas}
              onSendGuess={onDrawGuess}
            />
          ) : game.gameType === 'who_is_spy' ? (
            /* 4. Ai Là Gián Điệp */
            <WhoIsSpyView
              game={game}
              myId={myId}
              isPlaying={isPlaying}
              isFinished={isFinished}
              onSendAction={onGameAction}
            />
          ) : game.gameType === 'lucky_wheel' ? (
            /* 5. Vòng Quay Chia Kèo */
            <LuckyWheelView
              game={game}
              isHost={isHost}
              isPlaying={isPlaying}
              isFinished={isFinished}
              onSendAction={onGameAction}
            />
          ) : game.gameType === 'bulls_cows' ? (
            /* 6. Đoán Số Bí Mật */
            <BullsCowsView
              game={game}
              myId={myId}
              isPlaying={isPlaying}
              isFinished={isFinished}
              isMyTurn={isMyTurn}
              onSendAction={onGameAction}
              onSendGuess={onBullsGuess}
            />
          ) : game.gameType === 'rps' ? (
            /* 7. Oẳn Tù Tì */
            <RpsView
              game={game}
              myId={myId}
              isPlaying={isPlaying}
              isFinished={isFinished}
              onSendAction={onGameAction}
            />
          ) : game.gameType === 'chess' ? (
            /* 8. Cờ Vua */
            <ChessView
              game={game}
              myId={myId}
              isPlaying={isPlaying}
              isMyTurn={isMyTurn}
              onSendMove={onChessMove}
              onSendAction={onGameAction}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
