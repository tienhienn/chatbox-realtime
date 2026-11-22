import React, { useState, useEffect } from 'react';
import { Clock } from 'lucide-react';

const TIME_FORMAT_FULL = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

const TIME_FORMAT_COMPACT = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const DATE_FORMAT_VN = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function formatVietnamClockParts(date = new Date()) {
  return {
    fullTime: TIME_FORMAT_FULL.format(date),
    compactTime: TIME_FORMAT_COMPACT.format(date),
    dateText: DATE_FORMAT_VN.format(date),
  };
}

/**
 * Đồng hồ thời gian thực múi giờ Asia/Ho_Chi_Minh cho Admin Header.
 * Chỉ dùng 1 interval 1000ms cục bộ, tự động cleanup khi unmount và không gọi API.
 */
export default function AdminRealtimeClock() {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const timer = setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const { fullTime, compactTime, dateText } = formatVietnamClockParts(now);

  return (
    <div
      data-testid="admin-realtime-clock"
      title={`Giờ Việt Nam (Asia/Ho_Chi_Minh): ${fullTime} • ${dateText}`}
      className="flex items-center gap-2 px-2.5 sm:px-3 py-1.5 rounded-xl border cw-border cw-surface-secondary text-xs select-none shrink-0"
    >
      <Clock className="w-3.5 h-3.5 text-blue-500 shrink-0" />
      <div className="flex items-center gap-1.5 leading-none">
        <span className="font-mono font-bold cw-text-main sm:hidden">{compactTime}</span>
        <span className="font-mono font-bold cw-text-main hidden sm:inline">{fullTime}</span>
        <span className="hidden md:inline text-[11px] cw-text-secondary border-l cw-border pl-1.5">
          {dateText}
        </span>
      </div>
    </div>
  );
}
