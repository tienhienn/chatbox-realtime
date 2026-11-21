import React, { useState, useEffect } from 'react';
import Avatar from './Avatar';
import { X, AlertTriangle, ShieldCheck, Loader2 } from 'lucide-react';

/**
 * Modal xác nhận chung thay thế hoàn toàn window.confirm / window.prompt
 */
export function AdminConfirmModal({
  isOpen,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  tone = 'primary', // 'primary' | 'danger' | 'warning'
  requireReason = false,
  reasonLabel = 'Lý do thực hiện (tùy chọn)',
  reasonPlaceholder = 'Nhập lý do...',
  defaultReason = '',
  submitting = false,
  error = '',
  onConfirm,
  onClose,
}) {
  const [reason, setReason] = useState(defaultReason);

  useEffect(() => {
    if (isOpen) setReason(defaultReason);
  }, [isOpen, defaultReason]);

  if (!isOpen) return null;

  const btnStyle =
    tone === 'danger'
      ? 'bg-rose-600 hover:bg-rose-700 text-white'
      : tone === 'warning'
      ? 'bg-amber-600 hover:bg-amber-700 text-white'
      : 'cw-btn-primary';

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-md cw-surface border cw-border rounded-2xl p-5 space-y-4 shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                tone === 'danger'
                  ? 'bg-rose-500/15 text-rose-500'
                  : tone === 'warning'
                  ? 'bg-amber-500/15 text-amber-500'
                  : 'bg-blue-500/15 text-blue-500'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 className="text-base font-bold cw-text-main">{title}</h3>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-500/10 cw-text-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs sm:text-sm cw-text-secondary leading-relaxed">{description}</p>

        {requireReason && (
          <div>
            <label className="block text-xs font-semibold cw-text-main mb-1.5">
              {reasonLabel}
            </label>
            <input
              type="text"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder={reasonPlaceholder}
              className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
            />
          </div>
        )}

        {error && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border cw-border text-xs font-semibold cw-text-main hover:bg-slate-500/10 cursor-pointer"
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => onConfirm(reason)}
            className={`px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer ${btnStyle}`}
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>{confirmLabel}</span>
          </button>
        </div>
      </div>
    </div>
  );
}

const DURATION_PRESETS = [
  { id: '1h', label: '1 giờ', hours: 1 },
  { id: '6h', label: '6 giờ', hours: 6 },
  { id: '12h', label: '12 giờ', hours: 12 },
  { id: '24h', label: '24 giờ', hours: 24 },
  { id: '7d', label: '7 ngày', hours: 168 },
  { id: 'unlimited', label: 'Không thời hạn', hours: null },
  { id: 'custom', label: 'Tùy chỉnh', hours: 'custom' },
];

/**
 * Modal cấp quyền nhắn tin liên tục (trusted_tester) đẹp, thay thế hoàn toàn window.prompt
 */
export function TrustedTesterModal({
  isOpen,
  targetUser,
  submitting = false,
  error = '',
  onConfirm,
  onClose,
}) {
  const [preset, setPreset] = useState('24h');
  const [customValue, setCustomValue] = useState('2');
  const [customUnit, setCustomUnit] = useState('hours'); // 'minutes' | 'hours' | 'days'
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    if (isOpen) {
      setPreset('24h');
      setCustomValue('2');
      setCustomUnit('hours');
      setReason('');
      setValidationError('');
    }
  }, [isOpen, targetUser?._id]);

  if (!isOpen || !targetUser) return null;

  const handleSubmit = (e) => {
    e.preventDefault();
    setValidationError('');

    let durationHours = null;
    if (preset === 'custom') {
      const num = Number(customValue);
      if (!Number.isFinite(num) || num <= 0) {
        setValidationError('Thời gian tùy chỉnh phải là số dương hợp lệ.');
        return;
      }
      if (customUnit === 'minutes') {
        if (num > 43200) {
          setValidationError('Thời gian tối đa theo phút là 43.200 phút (30 ngày).');
          return;
        }
        durationHours = num / 60;
      } else if (customUnit === 'hours') {
        if (num > 8760) {
          setValidationError('Thời gian tối đa theo giờ là 8.760 giờ (1 năm).');
          return;
        }
        durationHours = num;
      } else {
        if (num > 365) {
          setValidationError('Thời gian tối đa theo ngày là 365 ngày.');
          return;
        }
        durationHours = num * 24;
      }
    } else {
      const found = DURATION_PRESETS.find((p) => p.id === preset);
      durationHours = found ? found.hours : 24;
    }

    onConfirm({ durationHours, reason: reason.trim() });
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-lg cw-surface border cw-border rounded-2xl p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold cw-text-main">Cấp quyền nhắn tin liên tục</h3>
              <p className="text-[11px] cw-text-secondary">Quyền kiểm thử tốc độ cao (trusted_tester)</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-slate-500/10 cw-text-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Thông tin user */}
        <div className="p-3 rounded-xl border cw-border cw-surface-secondary flex items-center gap-3">
          <Avatar
            src={targetUser.avatarUrl}
            name={targetUser.displayName || targetUser.username}
            size="md"
          />
          <div className="min-w-0">
            <div className="text-sm font-bold cw-text-main truncate">{targetUser.displayName}</div>
            <div className="text-xs cw-text-secondary truncate">
              @{targetUser.username} • {targetUser.email}
            </div>
          </div>
        </div>

        {/* Giải thích & Cảnh báo */}
        <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-xs text-amber-700 dark:text-amber-300 space-y-1">
          <p className="font-semibold">Lưu ý về quyền trusted_tester:</p>
          <p>
            Tài khoản này sẽ được miễn các hình phạt chống spam thông thường để kiểm thử gửi tin
            liên tục, nhưng <strong>vẫn chịu giới hạn bảo vệ máy chủ (DoS)</strong> và vẫn bị khóa
            nếu trạng thái tài khoản chuyển sang đình chỉ.
          </p>
        </div>

        {/* Chọn thời hạn */}
        <div className="space-y-2">
          <label className="block text-xs font-semibold cw-text-main">Thời hạn hiệu lực</label>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {DURATION_PRESETS.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setPreset(item.id)}
                className={`px-2.5 py-2 rounded-xl border text-xs font-medium transition cursor-pointer ${
                  preset === item.id
                    ? 'border-blue-500 bg-blue-500/15 text-blue-600 dark:text-blue-400 font-semibold'
                    : 'cw-border cw-surface-secondary cw-text-main hover:bg-blue-500/5'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="number"
                min="1"
                step="1"
                value={customValue}
                onChange={(e) => setCustomValue(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-sm"
                placeholder="Nhập số dương..."
              />
              <select
                value={customUnit}
                onChange={(e) => setCustomUnit(e.target.value)}
                className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-sm"
              >
                <option value="minutes">Phút</option>
                <option value="hours">Giờ</option>
                <option value="days">Ngày</option>
              </select>
            </div>
          )}
        </div>

        {/* Lý do */}
        <div>
          <label className="block text-xs font-semibold cw-text-main mb-1">
            Lý do cấp quyền (tùy chọn)
          </label>
          <input
            type="text"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Ví dụ: Kiểm thử tải tin nhắn real-time..."
            className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-sm"
          />
        </div>

        {(validationError || error) && (
          <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
            {validationError || error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="px-4 py-2 rounded-xl border cw-border text-xs font-semibold cw-text-main cursor-pointer"
          >
            Hủy
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="px-4 py-2 rounded-xl cw-btn-primary text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
          >
            {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Xác nhận cấp quyền</span>
          </button>
        </div>
      </form>
    </div>
  );
}
