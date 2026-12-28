import React, { useState } from 'react';
import { Eye, EyeOff, Send, Vote, ShieldAlert, CheckCircle2 } from 'lucide-react';
import Avatar from '../Avatar';

export default function WhoIsSpyView({
  game,
  myId,
  isPlaying,
  isFinished,
  onSendAction,
}) {
  const [hideWord, setHideWord] = useState(false);
  const [descInput, setDescInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const players = game.players || [];
  const mePlayer = players.find((p) => p.userId === myId);
  const isMyDescribeTurn =
    isPlaying && game.spyPhase === 'describe' && game.currentTurnUserId === myId && !mePlayer?.eliminated;
  const isVotePhase = isPlaying && game.spyPhase === 'vote';
  const myVoteTargetId = game.myVoteTargetId || null;

  const handleSubmitDescribe = async (e) => {
    e.preventDefault();
    if (!descInput.trim() || !isMyDescribeTurn || submitting) return;
    setSubmitting(true);
    const res = await onSendAction?.(game.gameId, {
      action: 'spy_describe',
      text: descInput.trim(),
    });
    setSubmitting(false);
    if (res?.success) setDescInput('');
  };

  const handleVote = async (targetUserId) => {
    if (!isVotePhase || !mePlayer || mePlayer.eliminated || targetUserId === myId) return;
    await onSendAction?.(game.gameId, {
      action: 'spy_vote',
      targetUserId,
    });
  };

  return (
    <div className="space-y-3">
      {/* Thẻ từ khóa bí mật cá nhân */}
      {mePlayer && (
        <div className="p-3.5 rounded-2xl bg-gradient-to-r from-violet-500/15 to-fuchsia-500/15 border border-violet-500/25 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] uppercase tracking-wider font-semibold text-violet-600 dark:text-violet-300">
              Từ khóa bí mật của bạn • Vòng {game.spyRound || 1}
            </p>
            <p className="text-lg font-extrabold cw-text-main mt-0.5">
              {hideWord ? '••••••••' : game.mySecretWord || 'Đang phát từ...'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setHideWord((v) => !v)}
            className="px-2.5 py-1.5 rounded-xl cw-surface border cw-border text-xs font-semibold cw-text-main inline-flex items-center gap-1 shrink-0 cursor-pointer"
          >
            {hideWord ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{hideWord ? 'Hiện' : 'Che'}</span>
          </button>
        </div>
      )}

      {/* Tiết lộ gián điệp khi kết thúc */}
      {isFinished && game.revealedSpyId && (
        <div className="p-3 rounded-2xl bg-violet-500/10 border border-violet-500/30 text-xs space-y-1">
          <p className="font-bold text-violet-700 dark:text-violet-300 flex items-center gap-1.5">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              Gián điệp là:{' '}
              {players.find((p) => p.userId === game.revealedSpyId)?.displayName || 'Ẩn danh'}
            </span>
          </p>
          <p className="cw-text-secondary">
            Từ Dân thường: <strong className="cw-text-main">{game.revealedCivilianWord}</strong> •
            Từ Gián điệp: <strong className="text-rose-500">{game.revealedSpyWord}</strong>
          </p>
        </div>
      )}

      {/* Danh sách mô tả vòng này */}
      <div className="p-3 rounded-2xl cw-surface-secondary border cw-border space-y-2 max-h-44 overflow-y-auto">
        <p className="text-[11px] font-semibold cw-text-secondary">
          Mô tả trong vòng ({game.descriptions?.length || 0})
        </p>
        {(game.descriptions || []).length === 0 ? (
          <p className="text-xs cw-text-secondary py-2 text-center">
            Lần lượt từng người gửi 1 câu mô tả ngắn (không nói trực tiếp từ khóa).
          </p>
        ) : (
          (game.descriptions || []).map((item, idx) => (
            <div
              key={`${item.userId}-${idx}`}
              className="px-3 py-2 rounded-xl cw-surface border cw-border text-xs"
            >
              <span className="font-bold text-violet-600 dark:text-violet-400">
                {item.userId === myId ? 'Bạn' : item.displayName}:{' '}
              </span>
              <span className="cw-text-main">{item.text}</span>
            </div>
          ))
        )}
      </div>

      {/* Ô nhập câu mô tả khi đến lượt */}
      {isPlaying && game.spyPhase === 'describe' && mePlayer && !mePlayer.eliminated && (
        <form onSubmit={handleSubmitDescribe} className="flex items-center gap-2">
          <input
            type="text"
            value={descInput}
            onChange={(e) => setDescInput(e.target.value)}
            disabled={!isMyDescribeTurn || submitting}
            maxLength={120}
            placeholder={
              isMyDescribeTurn
                ? 'Nhập 1 câu mô tả gợi ý (không chứa từ khóa)...'
                : 'Đang chờ thành viên khác mô tả...'
            }
            className="flex-1 cw-input rounded-xl py-2.5 px-3.5 text-sm disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!isMyDescribeTurn || !descInput.trim() || submitting}
            className="px-4 py-2.5 rounded-xl bg-violet-600 hover:bg-violet-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>Gửi</span>
          </button>
        </form>
      )}

      {/* Vòng bỏ phiếu tìm Gián điệp */}
      {isVotePhase && (
        <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-1.5">
              <Vote className="w-4 h-4" />
              Bỏ phiếu loại người nghi là Gián điệp
            </p>
            <span className="text-[11px] cw-text-secondary">
              Đã bỏ phiếu: {(game.votedUserIds || []).length}/
              {players.filter((p) => !p.eliminated).length}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            {players
              .filter((p) => !p.eliminated)
              .map((p) => {
                const isSelf = p.userId === myId;
                const isSelected = myVoteTargetId === p.userId;
                const canVote = Boolean(mePlayer && !mePlayer.eliminated && !isSelf);
                return (
                  <button
                    key={p.userId}
                    type="button"
                    disabled={!canVote}
                    onClick={() => handleVote(p.userId)}
                    className={`p-2 rounded-xl border text-left flex items-center justify-between gap-2 text-xs transition ${
                      isSelected
                        ? 'bg-rose-600 text-white border-rose-600 font-semibold'
                        : canVote
                          ? 'cw-surface cw-border hover:border-rose-400 cursor-pointer'
                          : 'cw-surface cw-border opacity-50 cursor-default'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Avatar src={p.avatarUrl} name={p.displayName} size="xs" />
                      <span className="truncate">{isSelf ? 'Bạn' : p.displayName}</span>
                    </div>
                    {isSelected && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                  </button>
                );
              })}
          </div>
        </div>
      )}
    </div>
  );
}
