import React, { useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import { Handshake, Check, X } from 'lucide-react';

const PIECE_UNICODE = {
  wp: '♙',
  wn: '♘',
  wb: '♗',
  wr: '♖',
  wq: '♕',
  wk: '♔',
  bp: '♟',
  bn: '♞',
  bb: '♝',
  br: '♜',
  bq: '♛',
  bk: '♚',
};

const PROMO_PIECES = [
  { id: 'q', label: 'Hậu', w: '♕', b: '♛' },
  { id: 'r', label: 'Xe', w: '♖', b: '♜' },
  { id: 'b', label: 'Tượng', w: '♗', b: '♝' },
  { id: 'n', label: 'Mã', w: '♘', b: '♞' },
];

export default function ChessView({
  game,
  myId,
  isPlaying,
  isMyTurn,
  onSendMove,
  onSendAction,
}) {
  const [selectedSquare, setSelectedSquare] = useState(null);
  const [pendingPromotion, setPendingPromotion] = useState(null);

  const players = game.players || [];
  const mePlayer = players.find((p) => p.userId === myId);
  const myColor = mePlayer?.symbol === 'B' ? 'b' : mePlayer?.symbol === 'W' ? 'w' : null;
  const flipped = myColor === 'b';

  const chessInstance = useMemo(() => {
    try {
      return new Chess(game.fen || undefined);
    } catch {
      return new Chess();
    }
  }, [game.fen]);

  const legalMovesFromSelected = useMemo(() => {
    if (!selectedSquare || !isPlaying || !isMyTurn) return [];
    try {
      return chessInstance.moves({ square: selectedSquare, verbose: true });
    } catch {
      return [];
    }
  }, [chessInstance, selectedSquare, isPlaying, isMyTurn]);

  const legalTargetSet = useMemo(() => {
    const s = new Set();
    legalMovesFromSelected.forEach((m) => s.add(m.to));
    return s;
  }, [legalMovesFromSelected]);

  const board = chessInstance.board();
  const rowIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const colIndices = flipped ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];

  const handleSquareClick = async (squareName, piece) => {
    if (!isPlaying || !isMyTurn || !myColor) return;

    // Nếu đã chọn quân và bấm vào ô đích hợp lệ -> thực hiện đi
    if (selectedSquare && legalTargetSet.has(squareName)) {
      const matchingMoves = legalMovesFromSelected.filter((m) => m.to === squareName);
      const isPromo = matchingMoves.some((m) => Boolean(m.promotion));
      if (isPromo) {
        setPendingPromotion({ from: selectedSquare, to: squareName });
        return;
      }
      const from = selectedSquare;
      setSelectedSquare(null);
      await onSendMove?.(game.gameId, { from, to: squareName });
      return;
    }

    // Chọn quân của mình
    if (piece && piece.color === myColor) {
      setSelectedSquare(squareName === selectedSquare ? null : squareName);
    } else {
      setSelectedSquare(null);
    }
  };

  const handleConfirmPromotion = async (promoPiece) => {
    if (!pendingPromotion) return;
    const { from, to } = pendingPromotion;
    setPendingPromotion(null);
    setSelectedSquare(null);
    await onSendMove?.(game.gameId, { from, to, promotion: promoPiece });
  };

  const incomingDrawOffer = Boolean(
    isPlaying && game.drawOfferBy && mePlayer && game.drawOfferBy !== myId
  );
  const myDrawOfferPending = Boolean(isPlaying && game.drawOfferBy && game.drawOfferBy === myId);

  return (
    <div className="space-y-2.5 flex flex-col items-center">
      {/* Banner đề nghị cầu hòa */}
      {incomingDrawOffer && (
        <div className="w-full p-2.5 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-between gap-2 text-xs">
          <span className="font-semibold text-amber-700 dark:text-amber-300">
            Đối thủ đề nghị hòa cờ!
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                onSendAction?.(game.gameId, { action: 'chess_respond_draw', accept: true })
              }
              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              Đồng ý
            </button>
            <button
              type="button"
              onClick={() =>
                onSendAction?.(game.gameId, { action: 'chess_respond_draw', accept: false })
              }
              className="px-2.5 py-1 rounded-lg bg-slate-500 text-white font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
              Từ chối
            </button>
          </div>
        </div>
      )}

      {/* Bàn cờ 8x8 vuông vức khít màn hình điện thoại */}
      <div className="relative aspect-square w-full max-w-[420px] rounded-xl overflow-hidden border-2 border-slate-400 dark:border-slate-600 shadow-inner grid grid-cols-8 grid-rows-8 select-none">
        {rowIndices.map((r) =>
          colIndices.map((c) => {
            const fileChar = String.fromCharCode(97 + c);
            const rankNum = 8 - r;
            const squareName = `${fileChar}${rankNum}`;
            const piece = board[r][c];
            const isLight = (r + c) % 2 === 0;
            const isSelected = selectedSquare === squareName;
            const isLegalTarget = legalTargetSet.has(squareName);
            const isLastMove =
              game.lastMove?.from === squareName || game.lastMove?.to === squareName;
            const isKingInCheck =
              game.inCheck && piece?.type === 'k' && piece?.color === game.turnColor;

            const pieceGlyph = piece ? PIECE_UNICODE[`${piece.color}${piece.type}`] : '';

            return (
              <button
                key={squareName}
                type="button"
                onClick={() => handleSquareClick(squareName, piece)}
                aria-label={`Ô ${squareName}`}
                className={`relative flex items-center justify-center text-2xl sm:text-3xl leading-none transition-colors ${
                  isKingInCheck
                    ? 'bg-rose-500/80'
                    : isSelected
                      ? 'bg-blue-400/80'
                      : isLastMove
                        ? isLight
                          ? 'bg-amber-200'
                          : 'bg-amber-400/80'
                        : isLight
                          ? 'bg-[#F0D9B5]'
                          : 'bg-[#B58863]'
                } ${isPlaying && isMyTurn ? 'cursor-pointer' : 'cursor-default'}`}
              >
                {pieceGlyph && (
                  <span
                    className={
                      piece.color === 'w'
                        ? 'text-white drop-shadow-[0_1px_2px_rgba(15,23,42,0.9)]'
                        : 'text-slate-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.5)]'
                    }
                  >
                    {pieceGlyph}
                  </span>
                )}

                {/* Gợi ý nước đi hợp lệ */}
                {isLegalTarget && !piece && (
                  <span className="w-3 h-3 rounded-full bg-slate-900/30 pointer-events-none" />
                )}
                {isLegalTarget && piece && (
                  <span className="absolute inset-0.5 rounded-full border-[3px] border-rose-600/70 pointer-events-none" />
                )}
              </button>
            );
          })
        )}

        {/* Popup chọn quân khi phong cấp tốt */}
        {pendingPromotion && (
          <div className="absolute inset-0 bg-slate-950/70 flex items-center justify-center p-4 z-20">
            <div className="cw-surface border cw-border rounded-2xl p-4 space-y-3 text-center shadow-xl">
              <p className="text-xs font-bold cw-text-main">Chọn quân phong cấp</p>
              <div className="flex items-center gap-2">
                {PROMO_PIECES.map((pp) => (
                  <button
                    key={pp.id}
                    type="button"
                    onClick={() => handleConfirmPromotion(pp.id)}
                    className="w-12 h-14 rounded-xl cw-surface-secondary border cw-border hover:border-blue-500 flex flex-col items-center justify-center gap-0.5 cursor-pointer"
                  >
                    <span className="text-2xl leading-none">
                      {myColor === 'b' ? pp.b : pp.w}
                    </span>
                    <span className="text-[10px] font-semibold cw-text-secondary">{pp.label}</span>
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => setPendingPromotion(null)}
                className="text-xs cw-text-secondary hover:underline cursor-pointer"
              >
                Hủy
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Thanh trạng thái & nút Cầu hòa */}
      <div className="w-full flex items-center justify-between gap-2 text-xs px-1">
        <span className="cw-text-secondary">
          {game.inCheck && isPlaying ? (
            <strong className="text-rose-500">Chiếu tướng!</strong>
          ) : !mePlayer ? (
            'Đang xem trực tiếp'
          ) : isPlaying ? (
            isMyTurn ? (
              `Lượt của bạn (${myColor === 'w' ? 'Trắng' : 'Đen'})`
            ) : (
              'Đang chờ đối thủ đi...'
            )
          ) : (
            `Tổng ${game.movesCount || 0} nước đi`
          )}
        </span>

        {isPlaying && mePlayer && !incomingDrawOffer && (
          <button
            type="button"
            disabled={myDrawOfferPending}
            onClick={() => onSendAction?.(game.gameId, { action: 'chess_offer_draw' })}
            className="px-2.5 py-1 rounded-xl cw-surface border cw-border hover:border-amber-400 text-[11px] font-semibold cw-text-main inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer"
          >
            <Handshake className="w-3.5 h-3.5 text-amber-500" />
            <span>{myDrawOfferPending ? 'Đã gửi cầu hòa' : 'Cầu hòa'}</span>
          </button>
        )}
      </div>
    </div>
  );
}
