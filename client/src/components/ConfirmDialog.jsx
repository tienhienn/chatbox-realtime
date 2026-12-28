import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, X } from 'lucide-react';

export default function ConfirmDialog({
  open,
  title = 'Xác nhận thao tác',
  description = '',
  confirmText = 'Xác nhận',
  cancelText = 'Hủy',
  variant = 'danger',
  onConfirm,
  onCancel,
}) {
  const cancelBtnRef = useRef(null);
  const previouslyFocusedElement = useRef(null);

  useEffect(() => {
    if (!open) return;

    // Lưu lại phần tử đang được focus trước khi mở hộp thoại
    previouslyFocusedElement.current = document.activeElement;

    // Focus vào nút hành động an toàn (Hủy / Giữ bạn bè)
    const timer = setTimeout(() => {
      cancelBtnRef.current?.focus();
    }, 40);

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onCancel?.();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      clearTimeout(timer);
      document.removeEventListener('keydown', handleKeyDown);
      // Phục hồi focus sau khi hộp thoại đóng
      if (previouslyFocusedElement.current?.focus) {
        previouslyFocusedElement.current.focus();
      }
    };
  }, [open, onCancel]);

  if (!open) return null;

  const content = (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={onCancel}
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      aria-describedby={description ? 'confirm-dialog-desc' : undefined}
    >
      <div
        className="w-full max-w-md rounded-2xl cw-surface border cw-border cw-popover-shadow p-6 space-y-4 animate-in zoom-in-95 duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                variant === 'danger'
                  ? 'bg-rose-500/10 text-rose-500'
                  : 'cw-soft-blue cw-text-primary'
              }`}
            >
              <AlertTriangle className="w-5 h-5" />
            </div>
            <h3 id="confirm-dialog-title" className="text-base font-semibold cw-text-main">
              {title}
            </h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Đóng hộp thoại"
            className="p-1.5 rounded-lg cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {description && (
          <p id="confirm-dialog-desc" className="text-sm cw-text-secondary leading-relaxed">
            {description}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            ref={cancelBtnRef}
            type="button"
            onClick={onCancel}
            className="px-4 py-2 rounded-xl text-xs font-medium cw-surface-secondary cw-text-main border cw-border hover:bg-blue-500/10 transition cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-blue-500/40"
          >
            {cancelText}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className={`px-4 py-2 rounded-xl text-xs font-semibold text-white shadow-xs transition cursor-pointer focus:outline-hidden focus:ring-2 focus:ring-rose-500/40 ${
              variant === 'danger'
                ? 'bg-rose-600 hover:bg-rose-700'
                : 'cw-btn-primary'
            }`}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
}
