import React, { useState } from 'react';
import { Plus, Trash2, Play, Sparkles } from 'lucide-react';

const SLICE_COLORS = [
  '#3B82F6',
  '#EC4899',
  '#10B981',
  '#F59E0B',
  '#8B5CF6',
  '#EF4444',
  '#06B6D4',
  '#84CC16',
  '#F97316',
  '#6366F1',
  '#14B8A6',
  '#D946EF',
];

function polarToCartesian(cx, cy, r, angleDeg) {
  const rad = ((angleDeg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

function describeSlicePath(cx, cy, r, startAngle, endAngle) {
  const start = polarToCartesian(cx, cy, r, endAngle);
  const end = polarToCartesian(cx, cy, r, startAngle);
  const largeArc = endAngle - startAngle <= 180 ? '0' : '1';
  return `M ${cx} ${cy} L ${start.x} ${start.y} A ${r} ${r} 0 ${largeArc} 0 ${end.x} ${end.y} Z`;
}

export default function LuckyWheelView({ game, isHost, isPlaying, isFinished, onSendAction }) {
  const options = game.wheelOptions || [];
  const [newOption, setNewOption] = useState('');
  const [busy, setBusy] = useState(false);

  const canEdit = isHost && isPlaying && !game.wheelSpinning && !isFinished;
  const sliceDeg = options.length > 0 ? 360 / options.length : 360;

  const updateOptions = async (nextOptions) => {
    setBusy(true);
    await onSendAction?.(game.gameId, {
      action: 'wheel_update_options',
      options: nextOptions,
    });
    setBusy(false);
  };

  const handleAddOption = async (e) => {
    e.preventDefault();
    const trimmed = newOption.trim();
    if (!trimmed || options.length >= 12 || !canEdit) return;
    setNewOption('');
    await updateOptions([...options, trimmed]);
  };

  const handleRemoveOption = async (idx) => {
    if (!canEdit || options.length <= 2) return;
    const next = options.filter((_, i) => i !== idx);
    await updateOptions(next);
  };

  const handleSpin = async () => {
    if (!canEdit || options.length < 2 || busy) return;
    setBusy(true);
    await onSendAction?.(game.gameId, { action: 'wheel_spin' });
    setBusy(false);
  };

  return (
    <div className="space-y-3.5">
      {/* Vòng quay SVG + kim chỉ cố định phía trên */}
      <div className="relative flex flex-col items-center pt-3">
        {/* Kim chỉ đỉnh trên */}
        <div
          className="w-0 h-0 border-l-[10px] border-l-transparent border-r-[10px] border-r-transparent border-t-[18px] border-t-rose-500 drop-shadow z-10 -mb-2"
          aria-hidden="true"
        />

        <div className="w-60 h-60 sm:w-64 sm:h-64 rounded-full p-1.5 bg-gradient-to-br from-fuchsia-500/30 to-blue-500/30 shadow-lg">
          <svg
            viewBox="0 0 240 240"
            className="w-full h-full rounded-full"
            style={{
              transform: `rotate(${game.wheelTargetAngle || 0}deg)`,
              transition: game.wheelSpinSeq
                ? 'transform 4s cubic-bezier(0.17, 0.67, 0.12, 0.99)'
                : 'none',
            }}
          >
            {options.map((opt, idx) => {
              const startAngle = idx * sliceDeg;
              const endAngle = startAngle + sliceDeg;
              const midAngle = startAngle + sliceDeg / 2;
              const labelPos = polarToCartesian(120, 120, 76, midAngle);
              const fill = SLICE_COLORS[idx % SLICE_COLORS.length];
              const label = opt.length > 13 ? `${opt.slice(0, 12)}…` : opt;

              return (
                <g key={`${opt}-${idx}`}>
                  <path
                    d={describeSlicePath(120, 120, 118, startAngle, endAngle)}
                    fill={fill}
                    stroke="#FFFFFF"
                    strokeWidth="1.5"
                  />
                  <text
                    x={labelPos.x}
                    y={labelPos.y}
                    fill="#FFFFFF"
                    fontSize={options.length > 8 ? '8.5' : '10'}
                    fontWeight="700"
                    textAnchor="middle"
                    dominantBaseline="middle"
                    transform={`rotate(${midAngle - 90}, ${labelPos.x}, ${labelPos.y})`}
                  >
                    {label}
                  </text>
                </g>
              );
            })}
            <circle cx="120" cy="120" r="18" fill="#FFFFFF" stroke="#E2E8F0" strokeWidth="3" />
            <circle cx="120" cy="120" r="7" fill="#EC4899" />
          </svg>
        </div>

        {/* Kết quả nổi bật */}
        {game.wheelWinnerText && !game.wheelSpinning && (
          <div className="mt-3 px-4 py-2 rounded-2xl bg-fuchsia-500/15 border border-fuchsia-500/30 text-sm font-extrabold text-fuchsia-700 dark:text-fuchsia-300 flex items-center gap-1.5">
            <Sparkles className="w-4 h-4" />
            <span>Kết quả: {game.wheelWinnerText}</span>
          </div>
        )}
      </div>

      {/* Nút quay cho Chủ phòng */}
      {isPlaying && (
        <div className="flex justify-center">
          {isHost ? (
            <button
              type="button"
              disabled={!canEdit || options.length < 2 || busy}
              onClick={handleSpin}
              className="px-6 py-2.5 rounded-2xl bg-gradient-to-r from-fuchsia-600 to-blue-600 hover:from-fuchsia-700 hover:to-blue-700 text-white text-sm font-bold inline-flex items-center gap-2 shadow-md disabled:opacity-50 cursor-pointer"
            >
              <Play className="w-4 h-4 fill-current" />
              <span>{game.wheelSpinning ? 'Đang quay...' : 'Quay ngay!'}</span>
            </button>
          ) : (
            <p className="text-xs cw-text-secondary">
              {game.wheelSpinning
                ? 'Vòng quay đang quay...'
                : `Đang chờ ${game.hostName} bấm quay...`}
            </p>
          )}
        </div>
      )}

      {/* Danh sách lựa chọn (Chủ phòng được thêm/xóa tối đa 12 mục) */}
      <div className="p-3 rounded-2xl cw-surface-secondary border cw-border space-y-2">
        <div className="flex items-center justify-between text-[11px] font-semibold cw-text-secondary">
          <span>Danh sách lựa chọn ({options.length}/12)</span>
          {canEdit && <span>Tối thiểu 2 mục</span>}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {options.map((opt, idx) => (
            <span
              key={`${opt}-${idx}`}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs cw-surface border cw-border cw-text-main"
            >
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: SLICE_COLORS[idx % SLICE_COLORS.length] }}
              />
              <span>{opt}</span>
              {canEdit && options.length > 2 && (
                <button
                  type="button"
                  onClick={() => handleRemoveOption(idx)}
                  aria-label={`Xóa ${opt}`}
                  className="text-rose-500 hover:bg-rose-500/10 rounded-full p-0.5 cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
        </div>

        {canEdit && options.length < 12 && (
          <form onSubmit={handleAddOption} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={newOption}
              onChange={(e) => setNewOption(e.target.value)}
              maxLength={40}
              placeholder="Thêm lựa chọn (món ăn, tên người, kèo)..."
              className="flex-1 cw-input rounded-xl py-2 px-3 text-xs"
            />
            <button
              type="submit"
              disabled={!newOption.trim() || busy}
              className="px-3 py-2 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
