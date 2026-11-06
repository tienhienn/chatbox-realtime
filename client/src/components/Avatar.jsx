import React, { useState, useEffect } from 'react';
import { resolveMediaUrl } from '../utils/formatters';

const SIZE_CLASSES = {
  xs: 'w-6 h-6 text-[10px]',
  sm: 'w-8 h-8 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-12 h-12 text-base',
  xl: 'w-24 h-24 text-2xl',
};

const DOT_CLASSES = {
  xs: 'w-2 h-2 border',
  sm: 'w-2.5 h-2.5 border-2',
  md: 'w-3 h-3 border-2',
  lg: 'w-3.5 h-3.5 border-2',
  xl: 'w-4 h-4 border-2',
};

function getInitials(name) {
  if (!name || typeof name !== 'string') return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export default function Avatar({
  src,
  name = 'Người dùng',
  size = 'md',
  isOnline = false,
  showStatus = false,
  statusColor = 'bg-emerald-500',
  className = '',
}) {
  const [imgError, setImgError] = useState(false);
  const resolvedSrc = resolveMediaUrl(src);

  useEffect(() => {
    setImgError(false);
  }, [resolvedSrc]);

  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;
  const dotClass = DOT_CLASSES[size] || DOT_CLASSES.md;

  return (
    <div className={`relative inline-flex shrink-0 select-none ${className}`}>
      {resolvedSrc && !imgError ? (
        <img
          src={resolvedSrc}
          alt={name}
          onError={() => setImgError(true)}
          className={`${sizeClass} rounded-full object-cover border cw-border bg-blue-50 dark:bg-slate-800`}
        />
      ) : (
        <div
          aria-label={name}
          className={`${sizeClass} rounded-full flex items-center justify-center font-semibold bg-gradient-to-br from-blue-500 to-blue-600 text-white border cw-border shadow-xs`}
        >
          {getInitials(name)}
        </div>
      )}

      {(showStatus || isOnline) && (
        <span
          className={`${dotClass} rounded-full absolute bottom-0 right-0 border-white dark:border-slate-900 ${
            showStatus ? statusColor : 'bg-emerald-500'
          }`}
          title={isOnline ? 'Đang hoạt động' : undefined}
        />
      )}
    </div>
  );
}

