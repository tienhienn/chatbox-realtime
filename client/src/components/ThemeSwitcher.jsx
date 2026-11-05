import React, { useState, useRef, useEffect } from 'react';
import { Sun, Moon, Monitor } from 'lucide-react';
import { useTheme } from '../context/ThemeContext';

const THEME_OPTIONS = [
  { value: 'light', label: 'Giao diện sáng', shortLabel: 'Sáng', icon: Sun },
  { value: 'dark', label: 'Giao diện tối', shortLabel: 'Tối', icon: Moon },
  { value: 'system', label: 'Theo hệ thống', shortLabel: 'Hệ thống', icon: Monitor },
];

export default function ThemeSwitcher({
  variant = 'dropdown',
  placement = 'bottom-end',
  buttonClassName = '',
  iconClassName = 'w-4 h-4',
}) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const containerRef = useRef(null);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e) => {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  if (variant === 'segmented') {
    return (
      <div
        className="inline-flex items-center p-1 rounded-xl cw-surface-secondary border cw-border gap-1"
        role="group"
        aria-label="Chọn chế độ giao diện"
      >
        {THEME_OPTIONS.map((opt) => {
          const Icon = opt.icon;
          const active = theme === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              onClick={() => setTheme(opt.value)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                active
                  ? 'cw-surface cw-text-primary shadow-sm border cw-border'
                  : 'cw-text-secondary hover:cw-text-main'
              }`}
              aria-pressed={active}
              title={opt.label}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{opt.shortLabel}</span>
            </button>
          );
        })}
      </div>
    );
  }

  const CurrentIcon =
    theme === 'system' ? Monitor : resolvedTheme === 'dark' ? Moon : Sun;

  let menuPositionClass = 'right-0 mt-2';
  if (placement === 'right-end') {
    menuPositionClass = 'left-full bottom-0 ml-2.5';
  } else if (placement === 'top-center') {
    menuPositionClass = 'bottom-full left-1/2 -translate-x-1/2 mb-2';
  } else if (placement === 'bottom-start') {
    menuPositionClass = 'left-0 mt-2';
  }

  return (
    <div className="relative" ref={containerRef}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Đổi chế độ giao diện sáng hoặc tối"
        aria-expanded={open}
        title="Chế độ giao diện (Sáng / Tối / Hệ thống)"
        className={
          buttonClassName ||
          'p-2 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition flex items-center justify-center'
        }
      >
        <CurrentIcon className={iconClassName} />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute ${menuPositionClass} w-44 rounded-2xl cw-surface border cw-border cw-popover-shadow p-1.5 z-50 space-y-0.5`}
        >
          <div className="px-2.5 py-1 text-[11px] font-medium cw-text-secondary">
            Chế độ hiển thị
          </div>
          {THEME_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = theme === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="menuitem"
                onClick={() => {
                  setTheme(opt.value);
                  setOpen(false);
                }}
                className={`w-full flex items-center justify-between px-2.5 py-2 rounded-xl text-xs font-medium transition ${
                  active
                    ? 'cw-soft-blue cw-text-primary font-semibold'
                    : 'cw-text-main hover:bg-blue-500/10'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Icon className="w-4 h-4" />
                  <span>{opt.label}</span>
                </span>
                {active && (
                  <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

