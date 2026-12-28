import React, { useState } from 'react';
import { Shuffle, Check, Send, Eye, EyeOff, Lock } from 'lucide-react';

export default function BullsCowsView({
  game,
  myId,
  isPlaying,
  isFinished,
  isMyTurn,
  onSendAction,
  onSendGuess,
}) {
  const [secretInput, setSecretInput] = useState('');
  const [guessInput, setGuessInput] = useState('');
  const [hideSecret, setHideSecret] = useState(false);
  const [busy, setBusy] = useState(false);

  const players = game.players || [];
  const mePlayer = players.find((p) => p.userId === myId);
  const opponent = players.find((p) => p.userId !== myId);
  const isSetup = isPlaying && game.bcPhase === 'setup';
  const mySecretReady = Boolean(game.mySecretCode);
  const opponentReady = Boolean(
    opponent && (game.secretReadyUserIds || []).includes(opponent.userId)
  );

  const handleSetSecret = async (e) => {
    e.preventDefault();
    if (!secretInput.trim() || busy) return;
    setBusy(true);
    const res = await onSendAction?.(game.gameId, {
      action: 'set_secret',
      code: secretInput.trim(),
    });
    setBusy(false);
    if (res?.success) setSecretInput('');
  };

  const handleRandomSecret = async () => {
    if (busy) return;
    setBusy(true);
    await onSendAction?.(game.gameId, { action: 'set_secret', random: true });
    setBusy(false);
  };

  const handleSubmitGuess = async (e) => {
    e.preventDefault();
    if (!guessInput.trim() || !isMyTurn || busy) return;
    setBusy(true);
    const ok = await onSendGuess?.(game.gameId, guessInput.trim());
    setBusy(false);
    if (ok) setGuessInput('');
  };

  return (
    <div className="space-y-3">
      {/* Giai đoạn đặt số bí mật */}
      {isSetup && mePlayer && (
        <div className="p-4 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-sm font-bold cw-text-main flex items-center gap-1.5">
              <Lock className="w-4 h-4 text-cyan-600 dark:text-cyan-400" />
              Đặt dãy 4 chữ số bí mật khác nhau
            </h4>
            <span className="text-[11px] font-semibold cw-text-secondary">
              Đối thủ: {opponentReady ? 'Đã xong ✓' : 'Đang chọn...'}
            </span>
          </div>

          {mySecretReady ? (
            <div className="p-3 rounded-xl cw-surface border cw-border text-center space-y-1">
              <p className="text-xs cw-text-secondary">Dãy số bí mật của bạn đã khóa</p>
              <p className="text-2xl font-mono font-black tracking-[0.35em] text-cyan-600 dark:text-cyan-400">
                {game.mySecretCode}
              </p>
              <p className="text-[11px] cw-text-secondary">Đang chờ đối thủ hoàn tất...</p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <form onSubmit={handleSetSecret} className="flex items-center gap-2">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={secretInput}
                  onChange={(e) => setSecretInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
                  placeholder="VD: 4829"
                  className="flex-1 cw-input rounded-xl py-2.5 px-3.5 text-center font-mono text-lg font-bold tracking-[0.3em]"
                />
                <button
                  type="submit"
                  disabled={secretInput.length !== 4 || busy}
                  className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 cursor-pointer"
                >
                  <Check className="w-4 h-4" />
                  <span>Khóa số</span>
                </button>
              </form>
              <button
                type="button"
                onClick={handleRandomSecret}
                disabled={busy}
                className="w-full py-2 rounded-xl cw-surface border cw-border hover:border-cyan-400 text-xs font-semibold cw-text-main inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Shuffle className="w-3.5 h-3.5 text-cyan-500" />
                <span>Tạo 4 chữ số ngẫu nhiên</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Thẻ hiển thị số bí mật của mình khi đang chơi */}
      {!isSetup && mePlayer && game.mySecretCode && (
        <div className="px-3.5 py-2.5 rounded-2xl cw-surface-secondary border cw-border flex items-center justify-between gap-2">
          <div>
            <p className="text-[11px] cw-text-secondary">Số bí mật của bạn</p>
            <p className="text-base font-mono font-extrabold tracking-[0.25em] cw-text-main">
              {hideSecret ? '••••' : game.mySecretCode}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setHideSecret((v) => !v)}
            className="px-2.5 py-1.5 rounded-xl cw-surface border cw-border text-xs font-semibold cw-text-main inline-flex items-center gap-1 cursor-pointer"
          >
            {hideSecret ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span>{hideSecret ? 'Hiện' : 'Che'}</span>
          </button>
        </div>
      )}

      {/* Tiết lộ cả 2 dãy số khi kết thúc */}
      {isFinished && game.revealedSecrets && (
        <div className="p-3 rounded-2xl bg-cyan-500/10 border border-cyan-500/25 grid grid-cols-2 gap-2 text-center">
          {players.map((p) => (
            <div key={p.userId} className="p-2 rounded-xl cw-surface border cw-border">
              <p className="text-[11px] cw-text-secondary truncate">
                {p.userId === myId ? 'Số của bạn' : p.displayName}
              </p>
              <p className="text-lg font-mono font-black tracking-[0.25em] text-cyan-600 dark:text-cyan-400">
                {game.revealedSecrets[p.userId] || '----'}
              </p>
            </div>
          ))}
        </div>
      )}

      {/* Bảng lịch sử các lượt đoán */}
      {!isSetup && (
        <div className="p-3 rounded-2xl cw-surface-secondary border cw-border space-y-2 max-h-52 overflow-y-auto">
          <div className="flex items-center justify-between text-[11px] font-semibold cw-text-secondary">
            <span>Lịch sử đoán ({game.guessHistory?.length || 0})</span>
            <span>🟢 Đúng vị trí • 🟡 Sai vị trí</span>
          </div>

          {(game.guessHistory || []).length === 0 ? (
            <p className="text-xs cw-text-secondary text-center py-4">
              Hãy đoán dãy 4 chữ số khác nhau của đối thủ!
            </p>
          ) : (
            <div className="space-y-1.5">
              {(game.guessHistory || []).map((item, idx) => (
                <div
                  key={`${item.userId}-${idx}`}
                  className={`px-3 py-2 rounded-xl border flex items-center justify-between text-xs ${
                    item.userId === myId
                      ? 'bg-cyan-500/10 border-cyan-500/25'
                      : 'cw-surface cw-border'
                  }`}
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-semibold cw-text-secondary truncate max-w-[90px]">
                      {item.userId === myId ? 'Bạn' : item.displayName}
                    </span>
                    <span className="font-mono text-sm font-black tracking-[0.2em] cw-text-main">
                      {item.guess}
                    </span>
                  </div>
                  <div className="flex items-center gap-2 font-bold shrink-0">
                    <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      🟢 {item.bulls}B
                    </span>
                    <span className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400">
                      🟡 {item.cows}C
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Ô đoán số khi đến lượt */}
      {isPlaying && game.bcPhase === 'playing' && mePlayer && (
        <form onSubmit={handleSubmitGuess} className="flex items-center gap-2">
          <input
            type="text"
            inputMode="numeric"
            maxLength={4}
            value={guessInput}
            onChange={(e) => setGuessInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
            disabled={!isMyTurn || busy}
            placeholder={
              isMyTurn ? 'Nhập 4 chữ số khác nhau...' : 'Đang chờ đối thủ đoán...'
            }
            className="flex-1 cw-input rounded-xl py-2.5 px-3.5 text-center font-mono text-base font-bold tracking-[0.25em] disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!isMyTurn || guessInput.length !== 4 || busy}
            className="px-4 py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>Đoán</span>
          </button>
        </form>
      )}
    </div>
  );
}
