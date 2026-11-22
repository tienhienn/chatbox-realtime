import React, { useId } from 'react';

/**
 * Logo chính thức của ChatWeb (Phương án 1: Pulse Bubble C/W).
 * - Bong bóng chat bo tròn gradient xanh dương -> indigo (#2563EB -> #4F46E5)
 * - Chữ C cách điệu kết hợp tín hiệu kết nối realtime
 * - Tối giản, sắc nét ở mọi kích thước (16px, 32px, 64px) và hỗ trợ light/dark/monochrome
 */
export default function ChatWebLogo({
  size = 40,
  variant = 'gradient', // 'gradient' | 'monochrome'
  showWordmark = false,
  wordmarkClassName = 'text-xl font-bold cw-text-main tracking-tight',
  className = '',
}) {
  const gradId = `cw-logo-grad-${useId().replace(/:/g, '')}`;
  const isMono = variant === 'monochrome';

  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 64 64"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        role="img"
        aria-label="ChatWeb Logo"
        className="shrink-0"
      >
        {!isMono && (
          <defs>
            <linearGradient id={gradId} x1="6" y1="8" x2="58" y2="56" gradientUnits="userSpaceOnUse">
              <stop offset="0%" stopColor="#2563EB" />
              <stop offset="100%" stopColor="#4F46E5" />
            </linearGradient>
          </defs>
        )}

        {/* Bong bóng chat bo tròn hiện đại */}
        <path
          d="M18 8H46C52.6274 8 58 13.3726 58 20V40C58 46.6274 52.6274 52 46 52H23.5L12.8 58.6C11.45 59.43 9.7 58.46 9.7 56.87V50.4C7.39 48.21 6 45.12 6 41.7V20C6 13.3726 11.3726 8 18 8Z"
          fill={isMono ? 'currentColor' : `url(#${gradId})`}
        />

        {/* Chữ C cách điệu */}
        <path
          d="M36.5 21.5C34.2 19.6 31.2 18.6 28 18.8C21.6 19.2 16.8 24.4 16.8 30.8C16.8 37.4 22 42.6 28.6 42.6C32.1 42.6 35.1 41.2 37.2 38.9"
          stroke={isMono ? '#FFFFFF' : '#FFFFFF'}
          strokeWidth="5.2"
          strokeLinecap="round"
        />

        {/* Tín hiệu kết nối realtime (Pulse dot + sóng phát) */}
        <circle cx="40.5" cy="29.5" r="3.4" fill="#FFFFFF" />
        <path
          d="M45.8 24.2C47.4 25.8 48.2 27.6 48.2 29.5C48.2 31.4 47.4 33.2 45.8 34.8"
          stroke="#FFFFFF"
          strokeOpacity="0.92"
          strokeWidth="3.2"
          strokeLinecap="round"
        />
      </svg>

      {showWordmark && <span className={wordmarkClassName}>ChatWeb</span>}
    </span>
  );
}
