import api from './api';
import { resolveMediaUrl } from '../utils/formatters';

// In-memory cache lưu các Signed URL hợp lệ (tránh gọi API lặp lại khi cuộn chat)
// Map<rawUrl, { url: string, downloadUrl: string, name: string, expiresAt: number }>
const signedUrlCache = new Map();

/**
 * Lấy Signed URL hợp lệ từ máy chủ có xác thực (Bearer header hoặc Cookie)
 * Trả về { url, downloadUrl, name } sẵn sàng để hiển thị hoặc tải xuống
 */
export async function getSecureMedia(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;

  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Nếu là blob preview cục bộ hoặc data URL -> dùng trực tiếp
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return { url: trimmed, downloadUrl: trimmed, name: 'preview' };
  }

  // Nếu là ảnh avatar public trực tiếp từ Cloudinary (không phải secure proxy) -> dùng trực tiếp
  if (
    (trimmed.startsWith('http://') || trimmed.startsWith('https://')) &&
    !trimmed.includes('/api/upload/secure')
  ) {
    return { url: trimmed, downloadUrl: trimmed, name: 'asset' };
  }

  // Kiểm tra cache (còn hạn tối thiểu 30 giây)
  const cached = signedUrlCache.get(trimmed);
  if (cached && cached.expiresAt > Date.now() + 30000) {
    return cached;
  }

  try {
    const fullEndpoint = resolveMediaUrl(trimmed);
    const res = await api.get(fullEndpoint, {
      params: { json: 1 },
    });

    if (res.data?.success && res.data.url) {
      const expiresInSec = res.data.expiresIn || 300;
      const result = {
        url: res.data.url,
        downloadUrl: res.data.downloadUrl || res.data.url,
        name: res.data.name || 'attachment',
        expiresAt: Date.now() + Math.max(60, expiresInSec - 30) * 1000,
      };

      signedUrlCache.set(trimmed, result);
      return result;
    }
    return null;
  } catch (err) {
    console.warn(
      `[getSecureMedia Error] Không thể tải signed media cho "${trimmed}":`,
      err?.response?.data?.message || err.message
    );
    return null;
  }
}

/**
 * Thực hiện tải xuống tệp đính kèm an toàn qua Signed Download URL
 */
export async function triggerSecureDownload(att) {
  if (!att?.url) return;

  const resolved = await getSecureMedia(att.url);
  const targetUrl = resolved?.downloadUrl || resolveMediaUrl(att.url);
  const fileName = att.name || resolved?.name || 'download';

  try {
    const response = await fetch(targetUrl);
    if (response.ok) {
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = blobUrl;
      link.download = fileName;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
      return;
    }
  } catch (err) {
    // Fallback qua liên kết trực tiếp nếu fetch bị chặn
  }

  // Mở tab mới hoặc tạo thẻ a ẩn để kích hoạt tải xuống dự phòng
  const link = document.createElement('a');
  link.href = targetUrl;
  link.download = fileName;
  link.target = '_blank';
  link.rel = 'noreferrer noopener';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

