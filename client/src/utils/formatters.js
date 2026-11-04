const BACKEND_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:5000/api').replace(
  /\/api\/?$/,
  ''
);

/**
 * Chuẩn hóa đường dẫn tệp phương tiện (hình ảnh, ảnh đại diện, tệp đính kèm)
 * Đảm bảo tải trực tiếp từ máy chủ Express kể cả khi đường dẫn tương đối (/uploads/...)
 */
export function resolveMediaUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed) return '';
  if (
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://')
  ) {
    return trimmed;
  }
  if (trimmed.startsWith('/')) {
    return `${BACKEND_ORIGIN}${trimmed}`;
  }
  return `${BACKEND_ORIGIN}/${trimmed}`;
}

/**
 * Kiểm tra xem một tệp đính kèm có phải là hình ảnh để hiển thị dạng thumbnail hay không
 */
export function isImageAttachment(attachment, messageType) {
  if (!attachment) return false;
  if (messageType === 'image') return true;
  const mime = (attachment.mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return true;
  const target = ((attachment.url || '') + ' ' + (attachment.name || '')).toLowerCase();
  return /\.(jpe?g|png|webp|gif|bmp|avif)(\?|$)/i.test(target);
}

/**
 * Định dạng kích thước tệp tin tự nhiên (B, KB, MB)
 */
export function formatFileSize(bytes) {
  if (!bytes || Number.isNaN(Number(bytes))) return '0 KB';
  const size = Number(bytes);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Định dạng giờ phút (HH:mm) chuẩn tiếng Việt
 */
export function formatTimeVN(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('vi-VN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

/**
 * Định dạng thời gian ngắn gọn trên danh sách cuộc trò chuyện ở thanh bên
 */
export function formatSidebarTimeVN(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';

  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  if (isToday) {
    return formatTimeVN(d);
  }

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();

  if (isYesterday) {
    return 'Hôm qua';
  }

  return d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
  });
}

/**
 * Định dạng nhãn phân cách ngày giữa các nhóm tin nhắn
 */
export function formatDateSeparatorVN(dateInput) {
  if (!dateInput) return '';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return '';

  const now = new Date();
  const isToday =
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear();

  if (isToday) return 'Hôm nay';

  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const isYesterday =
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear();

  if (isYesterday) return 'Hôm qua';

  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  if (year === now.getFullYear()) {
    return `Ngày ${day} tháng ${month}`;
  }
  return `Ngày ${day} tháng ${month}, ${year}`;
}

/**
 * Định dạng trạng thái hoạt động gần nhất bằng tiếng Việt tự nhiên
 */
export function formatLastSeenVN(dateInput) {
  if (!dateInput) return 'Ngoại tuyến';
  const d = new Date(dateInput);
  if (Number.isNaN(d.getTime())) return 'Ngoại tuyến';

  const diffMs = Date.now() - d.getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'Vừa mới truy cập';
  if (diffMin < 60) return `Hoạt động ${diffMin} phút trước`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Hoạt động ${diffHours} giờ trước`;

  return `Hoạt động lúc ${formatTimeVN(d)} ngày ${d.toLocaleDateString('vi-VN', {
    day: '2-digit',
    month: '2-digit',
  })}`;
}

/**
 * Kiểm tra xem 2 thời điểm có thuộc cùng một ngày dương lịch hay không
 */
export function isSameCalendarDay(d1, d2) {
  if (!d1 || !d2) return false;
  const a = new Date(d1);
  const b = new Date(d2);
  return (
    a.getDate() === b.getDate() &&
    a.getMonth() === b.getMonth() &&
    a.getFullYear() === b.getFullYear()
  );
}

/**
 * Định dạng thời lượng cuộc gọi thoại bằng tiếng Việt (05:32 hoặc 05 phút 32 giây)
 */
export function formatCallDurationVN(totalSeconds = 0, verbose = false) {
  const sec = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hours = Math.floor(sec / 3600);
  const minutes = Math.floor((sec % 3600) / 60);
  const remainingSeconds = sec % 60;

  if (verbose) {
    const parts = [];
    if (hours > 0) parts.push(`${hours} giờ`);
    if (minutes > 0 || hours > 0) parts.push(`${minutes} phút`);
    parts.push(`${remainingSeconds} giây`);
    return parts.join(' ');
  }

  const mm = String(minutes).padStart(2, '0');
  const ss = String(remainingSeconds).padStart(2, '0');
  if (hours > 0) {
    const hh = String(hours).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}


