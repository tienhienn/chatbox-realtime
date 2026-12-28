import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Eraser, Trash2, Send, CheckCircle2, Palette } from 'lucide-react';
import { socket } from '../../services/socket';

const COLORS = [
  '#111827',
  '#EF4444',
  '#F97316',
  '#EAB308',
  '#22C55E',
  '#3B82F6',
  '#8B5CF6',
  '#EC4899',
];

const BRUSH_SIZES = [3, 6, 12];

export default function DrawGuessView({
  game,
  myId,
  isPlaying,
  onSendStroke,
  onClearCanvas,
  onSendGuess,
}) {
  const canvasRef = useRef(null);
  const drawingRef = useRef(false);
  const currentPtsRef = useRef([]);
  const lastFlushRef = useRef(0);
  const feedEndRef = useRef(null);

  const [color, setColor] = useState('#111827');
  const [brushSize, setBrushSize] = useState(6);
  const [isEraser, setIsEraser] = useState(false);
  const [guessInput, setGuessInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const isDrawer = isPlaying && game.drawerId === myId;
  const hasGuessed = (game.guessedUserIds || []).includes(myId);
  const mePlayer = (game.players || []).find((p) => p.userId === myId);
  const drawerPlayer = (game.players || []).find((p) => p.userId === game.drawerId);

  const drawStrokeOnCanvas = useCallback((stroke) => {
    const canvas = canvasRef.current;
    if (!canvas || !stroke?.points || stroke.points.length < 2) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.save();
    ctx.strokeStyle = stroke.color || '#111827';
    ctx.lineWidth = stroke.width || 4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x * w, stroke.points[0].y * h);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x * w, stroke.points[i].y * h);
    }
    ctx.stroke();
    ctx.restore();
  }, []);

  const clearLocalCanvas = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }, []);

  // Khởi tạo / đồng bộ lại nét vẽ khi đổi vòng hoặc người vào sau
  useEffect(() => {
    clearLocalCanvas();
    if (Array.isArray(game.strokes)) {
      game.strokes.forEach((s) => drawStrokeOnCanvas(s));
    }
  }, [game.roundIndex, game.gameId, game.strokes?.length === 0, clearLocalCanvas, drawStrokeOnCanvas]);

  // Lắng nghe nét vẽ realtime trực tiếp qua socket (tránh re-render React liên tục)
  useEffect(() => {
    const handleStroke = ({ gameId, stroke }) => {
      if (gameId !== game.gameId) return;
      drawStrokeOnCanvas(stroke);
    };
    const handleCleared = ({ gameId }) => {
      if (gameId !== game.gameId) return;
      clearLocalCanvas();
    };
    socket.on('game:draw-stroke', handleStroke);
    socket.on('game:draw-cleared', handleCleared);
    return () => {
      socket.off('game:draw-stroke', handleStroke);
      socket.off('game:draw-cleared', handleCleared);
    };
  }, [game.gameId, drawStrokeOnCanvas, clearLocalCanvas]);

  // Cuộn khung đoán xuống cuối
  useEffect(() => {
    feedEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [game.guessFeed?.length]);

  const getNormalizedPoint = (e) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
    };
  };

  const flushStrokeBuffer = (keepLastPoint = false) => {
    const pts = currentPtsRef.current;
    if (pts.length < 2) return;
    const stroke = {
      color: isEraser ? '#FFFFFF' : color,
      width: isEraser ? Math.max(14, brushSize * 2) : brushSize,
      points: pts,
    };
    onSendStroke?.(game.gameId, stroke);
    currentPtsRef.current = keepLastPoint ? [pts[pts.length - 1]] : [];
    lastFlushRef.current = Date.now();
  };

  const handlePointerDown = (e) => {
    if (!isDrawer) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drawingRef.current = true;
    const pt = getNormalizedPoint(e);
    currentPtsRef.current = [pt];
    lastFlushRef.current = Date.now();
  };

  const handlePointerMove = (e) => {
    if (!isDrawer || !drawingRef.current) return;
    e.preventDefault();
    const pt = getNormalizedPoint(e);
    const prev = currentPtsRef.current[currentPtsRef.current.length - 1];
    if (prev && Math.hypot(pt.x - prev.x, pt.y - prev.y) < 0.004) return;

    currentPtsRef.current.push(pt);
    if (prev) {
      drawStrokeOnCanvas({
        color: isEraser ? '#FFFFFF' : color,
        width: isEraser ? Math.max(14, brushSize * 2) : brushSize,
        points: [prev, pt],
      });
    }

    // Gom nét vẽ theo nhịp ~40ms để tiết kiệm băng thông Render Free
    if (Date.now() - lastFlushRef.current >= 40 || currentPtsRef.current.length >= 16) {
      flushStrokeBuffer(true);
    }
  };

  const handlePointerUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    flushStrokeBuffer(false);
  };

  const handleClear = () => {
    if (!isDrawer) return;
    clearLocalCanvas();
    onClearCanvas?.(game.gameId);
  };

  const handleSubmitGuess = async (e) => {
    e.preventDefault();
    if (!guessInput.trim() || !isPlaying || isDrawer || hasGuessed || submitting) return;
    setSubmitting(true);
    const ok = await onSendGuess?.(game.gameId, guessInput.trim());
    setSubmitting(false);
    if (ok) setGuessInput('');
  };

  return (
    <div className="space-y-2.5">
      {/* Thanh từ khóa / gợi ý */}
      <div className="px-3.5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-500/10 to-orange-500/10 border border-amber-500/25 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-[11px] font-semibold cw-text-secondary">
            Vòng {(game.roundIndex || 0) + 1}/{game.totalRounds || game.players?.length || 1} • Họa sĩ:{' '}
            <span className="cw-text-main font-bold">
              {game.drawerId === myId ? 'Bạn' : drawerPlayer?.displayName || '...'}
            </span>
          </p>
          <p className="text-sm sm:text-base font-extrabold tracking-wide cw-text-main mt-0.5">
            {isDrawer || game.secretWord ? (
              <span className="text-amber-600 dark:text-amber-400">
                Từ khóa: {game.secretWord}
              </span>
            ) : (
              <span className="font-mono tracking-widest">{game.wordHint || '_ _ _'}</span>
            )}
          </p>
        </div>
        {hasGuessed && !isDrawer && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Đã đoán đúng
          </span>
        )}
      </div>

      {/* Bảng vẽ Canvas cảm ứng mượt */}
      <div className="relative rounded-2xl overflow-hidden border-2 border-slate-200 dark:border-slate-700 bg-white shadow-inner">
        <canvas
          ref={canvasRef}
          width={640}
          height={400}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onPointerLeave={handlePointerUp}
          style={{ touchAction: 'none' }}
          className={`w-full aspect-[16/10] block bg-white ${
            isDrawer ? 'cursor-crosshair' : 'cursor-default'
          }`}
        />
      </div>

      {/* Thanh công cụ vẽ dành riêng cho Họa sĩ */}
      {isDrawer && (
        <div className="p-2 rounded-2xl cw-surface-secondary border cw-border flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 flex-wrap">
            <Palette className="w-4 h-4 cw-text-secondary mr-0.5" />
            {COLORS.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => {
                  setColor(c);
                  setIsEraser(false);
                }}
                aria-label={`Màu ${c}`}
                style={{ backgroundColor: c }}
                className={`w-6 h-6 rounded-full border-2 transition cursor-pointer ${
                  !isEraser && color === c
                    ? 'border-blue-500 scale-110 ring-2 ring-blue-400/40'
                    : 'border-white dark:border-slate-800'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            {BRUSH_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => {
                  setBrushSize(sz);
                  setIsEraser(false);
                }}
                title={`Cỡ nét ${sz}px`}
                className={`w-7 h-7 rounded-lg flex items-center justify-center border transition cursor-pointer ${
                  !isEraser && brushSize === sz
                    ? 'bg-blue-600 text-white border-blue-600'
                    : 'cw-surface cw-border cw-text-main'
                }`}
              >
                <span
                  style={{ width: Math.min(14, sz + 2), height: Math.min(14, sz + 2) }}
                  className="rounded-full bg-current block"
                />
              </button>
            ))}

            <button
              type="button"
              onClick={() => setIsEraser((v) => !v)}
              title="Tẩy"
              className={`px-2 py-1.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1 border transition cursor-pointer ${
                isEraser
                  ? 'bg-amber-500 text-white border-amber-500'
                  : 'cw-surface cw-border cw-text-main'
              }`}
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleClear}
              title="Xóa toàn bộ bảng"
              className="px-2 py-1.5 rounded-lg text-xs font-semibold text-rose-500 cw-surface border cw-border hover:bg-rose-500/10 inline-flex items-center gap-1 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Bảng điểm nhỏ gọn */}
      <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
        {[...(game.players || [])]
          .sort((a, b) => (b.score || 0) - (a.score || 0))
          .map((p) => (
            <span
              key={p.userId}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-semibold cw-surface-secondary border cw-border shrink-0"
            >
              <span className="truncate max-w-[80px]">
                {p.userId === myId ? 'Bạn' : p.displayName}
              </span>
              <span className="text-amber-600 dark:text-amber-400 font-bold">{p.score || 0}đ</span>
            </span>
          ))}
      </div>

      {/* Luồng đoán từ */}
      <div className="p-2.5 rounded-2xl cw-surface-secondary border cw-border max-h-28 overflow-y-auto space-y-1 text-xs">
        {(game.guessFeed || []).length === 0 ? (
          <p className="cw-text-secondary text-center py-2">
            Chưa có đáp án nào. Hãy đoán hình họa sĩ đang vẽ!
          </p>
        ) : (
          (game.guessFeed || []).map((item, idx) => (
            <div
              key={item.id || `${item.userId || 'ok'}-${idx}`}
              className={
                item.isCorrect
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'cw-text-main'
              }
            >
              {!item.isCorrect && item.displayName && (
                <span className="font-bold">{item.displayName}: </span>
              )}
              <span>{item.text}</span>
            </div>
          ))
        )}
        <div ref={feedEndRef} />
      </div>

      {/* Ô nhập đáp án cho người đoán */}
      {isPlaying && mePlayer && !isDrawer && !hasGuessed && (
        <form onSubmit={handleSubmitGuess} className="flex items-center gap-2">
          <input
            type="text"
            value={guessInput}
            onChange={(e) => setGuessInput(e.target.value)}
            disabled={submitting}
            placeholder="Nhập đáp án bạn đoán được..."
            className="flex-1 cw-input rounded-xl py-2.5 px-3.5 text-sm"
          />
          <button
            type="submit"
            disabled={!guessInput.trim() || submitting}
            className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0 disabled:opacity-40 cursor-pointer"
          >
            <Send className="w-4 h-4" />
            <span>Đoán</span>
          </button>
        </form>
      )}
    </div>
  );
}
