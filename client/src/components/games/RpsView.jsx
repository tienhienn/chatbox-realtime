import React, { useState } from 'react';
import { CheckCircle2, HelpCircle } from 'lucide-react';

const CHOICES = [
  { id: 'scissors', label: 'Kéo', emoji: '✌️' },
  { id: 'rock', label: 'Búa', emoji: '✊' },
  { id: 'paper', label: 'Bao', emoji: '🖐️' },
];

function getChoiceMeta(choiceId) {
  return CHOICES.find((c) => c.id === choiceId) || null;
}

export default function RpsView({ game, myId, isPlaying, isFinished, onSendAction }) {
  const [busy, setBusy] = useState(false);

  const players = game.players || [];
  const p1 = players[0] || null;
  const p2 = players[1] || null;
  const mePlayer = players.find((p) => p.userId === myId);
  const scores = game.rpsScores || {};

  const isChoosing = isPlaying && game.rpsPhase === 'choosing';
  const isReveal = game.rpsPhase === 'reveal' || isFinished;
  const revealed = game.revealedChoices || null;

  const handlePick = async (choice) => {
    if (!isChoosing || !mePlayer || busy) return;
    setBusy(true);
    await onSendAction?.(game.gameId, { action: 'rps_choice', choice });
    setBusy(false);
  };

  return (
    <div className="space-y-4">
      {/* Bảng tỷ số Bo3 / Bo5 */}
      <div className="p-3.5 rounded-2xl bg-gradient-to-r from-rose-500/10 to-orange-500/10 border border-rose-500/20">
        <div className="text-center text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400 mb-2">
          Thắng {game.targetWins || 2}/{game.bestOf || 3} (Bo{game.bestOf || 3}) • Hiệp{' '}
          {game.rpsRound || 1}
        </div>
        <div className="grid grid-cols-3 items-center text-center gap-2">
          <div className="min-w-0">
            <p className="text-xs font-semibold cw-text-main truncate">
              {p1?.userId === myId ? 'Bạn' : p1?.displayName || 'Người 1'}
            </p>
            <p className="text-2xl font-black text-blue-600 dark:text-blue-400">
              {p1 ? scores[p1.userId] || 0 : 0}
            </p>
          </div>
          <div className="text-xs font-bold cw-text-secondary">VS</div>
          <div className="min-w-0">
            <p className="text-xs font-semibold cw-text-main truncate">
              {p2?.userId === myId ? 'Bạn' : p2?.displayName || 'Người 2'}
            </p>
            <p className="text-2xl font-black text-rose-500">
              {p2 ? scores[p2.userId] || 0 : 0}
            </p>
          </div>
        </div>
      </div>

      {/* Khu vực mở bài / trạng thái chọn bí mật */}
      <div className="grid grid-cols-2 gap-3">
        {[p1, p2].map((p, idx) => {
          if (!p) return null;
          const isMe = p.userId === myId;
          const revealedChoice = revealed ? getChoiceMeta(revealed[p.userId]) : null;
          const myPicked = isMe ? getChoiceMeta(game.myChoice) : null;
          const hasChosen = isMe ? Boolean(game.myChoice) : Boolean(game.opponentChosen);

          return (
            <div
              key={p.userId || idx}
              className="p-4 rounded-2xl cw-surface-secondary border cw-border flex flex-col items-center justify-center gap-2 min-h-[120px]"
            >
              <span className="text-xs font-bold cw-text-secondary truncate max-w-full">
                {isMe ? 'Bạn' : p.displayName}
              </span>

              {isReveal && revealedChoice ? (
                <>
                  <span className="text-4xl leading-none">{revealedChoice.emoji}</span>
                  <span className="text-xs font-bold cw-text-main">{revealedChoice.label}</span>
                </>
              ) : isMe && myPicked ? (
                <>
                  <span className="text-4xl leading-none">{myPicked.emoji}</span>
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Đã khóa ({myPicked.label})
                  </span>
                </>
              ) : hasChosen ? (
                <>
                  <CheckCircle2 className="w-9 h-9 text-emerald-500" />
                  <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    Đã chọn bí mật
                  </span>
                </>
              ) : (
                <>
                  <HelpCircle className="w-9 h-9 cw-text-secondary opacity-50" />
                  <span className="text-[11px] cw-text-secondary">Đang suy nghĩ...</span>
                </>
              )}
            </div>
          );
        })}
      </div>

      {/* Kết quả hiệp vừa mở */}
      {game.lastRoundOutcome && isReveal && (
        <div className="text-center text-xs font-bold text-amber-600 dark:text-amber-400">
          {game.lastRoundOutcome.isDraw
            ? '🤝 Hiệp này hòa nhau!'
            : `🎯 ${
                players.find((p) => p.userId === game.lastRoundOutcome.winnerId)?.displayName || ''
              } thắng hiệp này!`}
        </div>
      )}

      {/* 3 nút chọn Kéo / Búa / Bao */}
      {isChoosing && mePlayer && (
        <div className="grid grid-cols-3 gap-2.5">
          {CHOICES.map((c) => {
            const active = game.myChoice === c.id;
            return (
              <button
                key={c.id}
                type="button"
                disabled={busy}
                onClick={() => handlePick(c.id)}
                className={`py-3.5 px-2 rounded-2xl border-2 flex flex-col items-center gap-1.5 transition cursor-pointer ${
                  active
                    ? 'bg-rose-600 text-white border-rose-600 shadow-md scale-[1.02]'
                    : 'cw-surface cw-border hover:border-rose-400 cw-text-main'
                }`}
              >
                <span className="text-3xl leading-none">{c.emoji}</span>
                <span className="text-xs font-bold">{c.label}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
