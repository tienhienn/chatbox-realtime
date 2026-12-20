import api from './api';
import { resolveMediaUrl } from '../utils/formatters';

// 1. In-memory cache (RAM) cho tốc độ truy xuất tức thì
// Map<rawUrl, { url: string, downloadUrl: string, name: string, expiresAt: number, userId: string | null }>
const signedUrlMemoryCache = new Map();
// Khử trùng lặp request đồng thời cho cùng 1 URL (tránh gọi trùng từ Chat + Lightbox + Sidebar)
const inFlightMediaRequests = new Map();

const SESSION_PREFIX = 'cw_smed_';
const SAFETY_MARGIN_MS = 30000; // 30 giây trừ hao an toàn trước khi URL hết hạn thực tế trên Cloudinary

/**
 * Tạo khóa lưu trữ an toàn trong sessionStorage (cô lập theo từng người dùng)
 */
function getStorageKey(rawUrl, userId = 'anon') {
  return `${SESSION_PREFIX}${userId}_${encodeURIComponent(rawUrl)}`;
}

/**
 * Đọc dữ liệu cache từ sessionStorage (tồn tại qua F5 nhưng tự hủy khi đóng tab/trình duyệt)
 */
function getFromSessionStorage(rawUrl, currentUserId) {
  try {
    if (typeof sessionStorage === 'undefined') return null;

    const key = getStorageKey(rawUrl, currentUserId || 'anon');
    const raw = sessionStorage.getItem(key);
    if (!raw) return null;

    const data = JSON.parse(raw);
    // Kiểm tra tính hợp lệ: thời hạn còn hiệu lực (đã tính safety margin) và đúng tài khoản
    if (data && typeof data.expiresAt === 'number' && data.expiresAt > Date.now()) {
      const isSameUser = currentUserId ? data.userId === currentUserId : !data.userId;
      if (isSameUser) {
        return data;
      }
    }
    // Đã hết hạn hoặc sai user -> xóa bỏ
    sessionStorage.removeItem(key);
  } catch {
    // Bỏ qua lỗi sessionStorage nếu bị hạn chế
  }
  return null;
}

/**
 * Lưu dữ liệu cache vào sessionStorage (tự động gắn userId để cách ly đa tài khoản)
 */
function saveToSessionStorage(rawUrl, data, currentUserId) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    const key = getStorageKey(rawUrl, currentUserId || 'anon');
    const payload = {
      ...data,
      userId: currentUserId || null,
    };
    sessionStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // QuotaExceeded hoặc Private Mode
  }
}

/**
 * Lấy Signed URL đồng bộ (Synchronous) từ RAM hoặc SessionStorage nếu còn hạn
 * Giúp React Component hiển thị ảnh ngay lập tức ở Frame 1 (Zero-Flicker & Zero Layout Shift)
 */
export function getCachedSecureMedia(rawUrl, currentUserId) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // Nếu là preview blob hoặc data URL
  if (trimmed.startsWith('blob:') || trimmed.startsWith('data:')) {
    return { url: trimmed, downloadUrl: trimmed, name: 'preview' };
  }

  // Nếu là avatar public trực tiếp từ Cloudinary
  if (
    (trimmed.startsWith('http://') || trimmed.startsWith('https://')) &&
    !trimmed.includes('/api/upload/secure')
  ) {
    return { url: trimmed, downloadUrl: trimmed, name: 'asset' };
  }

  // 1. Kiểm tra RAM cache
  const memCached = signedUrlMemoryCache.get(trimmed);
  if (memCached && typeof memCached.expiresAt === 'number' && memCached.expiresAt > Date.now()) {
    const isSameUser = currentUserId ? memCached.userId === currentUserId : !memCached.userId;
    if (isSameUser) {
      return memCached;
    }
  }

  // 2. Kiểm tra SessionStorage (còn lưu sau khi F5)
  const sessionCached = getFromSessionStorage(trimmed, currentUserId);
  if (sessionCached) {
    // Đồng bộ lại vào RAM cache
    signedUrlMemoryCache.set(trimmed, sessionCached);
    return sessionCached;
  }

  return null;
}

/**
 * Nạp sẵn URL cục bộ (blob:) vào RAM cache ngay sau khi người gửi vừa upload thành công.
 * Giúp ảnh vừa gửi hiện ra tức thì (0ms) mà không cần gọi lại /api/upload/secure hay tải lại từ Cloudinary.
 */
export function primeSecureMediaCache(rawUrl, localObjectUrl, currentUserId, name = 'image') {
  if (!rawUrl || !localObjectUrl) return;
  const trimmed = String(rawUrl).trim();
  if (!trimmed) return;
  signedUrlMemoryCache.set(trimmed, {
    url: localObjectUrl,
    downloadUrl: localObjectUrl,
    name,
    expiresAt: Date.now() + 10 * 60 * 1000, // Giữ 10 phút trong phiên hiện tại
    userId: currentUserId || null,
  });
}

/**
 * Lấy Signed URL hợp lệ từ máy chủ có xác thực (Bearer header hoặc Cookie)
 * Trả về { url, downloadUrl, name } sẵn sàng để hiển thị hoặc tải xuống
 */
export async function getSecureMedia(rawUrl, currentUserId, options = {}) {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  // 1. Thử lấy từ cache đồng bộ trước nếu không yêu cầu bypassCache
  if (!options?.bypassCache) {
    const cached = getCachedSecureMedia(trimmed, currentUserId);
    if (cached) {
      return cached;
    }
  } else {
    invalidateSecureMedia(trimmed);
  }

  const inflightKey = `${currentUserId || 'anon'}::${trimmed}`;
  if (!options?.bypassCache && inFlightMediaRequests.has(inflightKey)) {
    return inFlightMediaRequests.get(inflightKey);
  }

  // 2. Gọi backend lấy Signed URL với time-bucket mới
  const requestPromise = (async () => {
    try {
      const fullEndpoint = resolveMediaUrl(trimmed);
      const res = await api.get(fullEndpoint, {
        params: { json: 1 },
      });

      if (res.data?.success && res.data.url) {
        // Xác định thời điểm hết hạn thực tế từ server
        let actualExpiresAtMs = null;
        if (typeof res.data.expiresAt === 'number') {
          actualExpiresAtMs = res.data.expiresAt * 1000;
        } else {
          // Fallback: parse trực tiếp từ tham số query expires_at trong signed URL
          try {
            const parsed = new URL(res.data.url, window.location.origin);
            const expParam = parsed.searchParams.get('expires_at');
            if (expParam) {
              actualExpiresAtMs = parseInt(expParam, 10) * 1000;
            }
          } catch {
            // ignore
          }
        }

        // Thời điểm hết hạn phía client = Expiration thực tế - 30 giây an toàn
        const clientExpiresAt = actualExpiresAtMs
          ? actualExpiresAtMs - SAFETY_MARGIN_MS
          : Date.now() + Math.max(30, (res.data.expiresIn || 120) - 30) * 1000;

        const result = {
          url: res.data.url,
          downloadUrl: res.data.downloadUrl || res.data.url,
          name: res.data.name || 'attachment',
          expiresAt: clientExpiresAt,
          userId: currentUserId || null,
        };

        // Chỉ lưu cache nếu thời hạn còn tối thiểu 15 giây
        if (clientExpiresAt > Date.now() + 15000) {
          signedUrlMemoryCache.set(trimmed, result);
          saveToSessionStorage(trimmed, result, currentUserId);
        }
        return result;
      }
      return null;
    } catch (err) {
      console.warn(
        `[getSecureMedia Error] Không thể tải signed media cho "${trimmed}":`,
        err?.response?.data?.message || err.message
      );
      return null;
    } finally {
      inFlightMediaRequests.delete(inflightKey);
    }
  })();

  inFlightMediaRequests.set(inflightKey, requestPromise);
  return requestPromise;
}

/**
 * Xóa toàn bộ bộ nhớ đệm media (gọi khi đăng xuất hoặc mất quyền để cô lập tuyệt đối)
 */
export function clearSecureMediaCache(userId) {
  signedUrlMemoryCache.clear();
  try {
    if (typeof sessionStorage !== 'undefined') {
      const keysToRemove = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(SESSION_PREFIX)) {
          if (!userId || k.startsWith(`${SESSION_PREFIX}${userId}_`)) {
            keysToRemove.push(k);
          }
        }
      }
      for (const k of keysToRemove) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Hủy cache cho 1 tài nguyên cụ thể (khi tin nhắn bị thu hồi, xóa, hoặc khi gặp lỗi 401 cần retry)
 */
export function invalidateSecureMedia(rawUrlOrPublicId) {
  if (!rawUrlOrPublicId) return;
  const keyMatch = typeof rawUrlOrPublicId === 'string' ? rawUrlOrPublicId : '';

  // Xóa khỏi RAM
  for (const k of signedUrlMemoryCache.keys()) {
    if (k.includes(keyMatch) || keyMatch.includes(k)) {
      signedUrlMemoryCache.delete(k);
    }
  }

  // Xóa khỏi SessionStorage
  try {
    if (typeof sessionStorage !== 'undefined') {
      const keysToRemove = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const k = sessionStorage.key(i);
        if (k && k.startsWith(SESSION_PREFIX)) {
          const decodedKey = decodeURIComponent(k);
          if (
            decodedKey.includes(keyMatch) ||
            k.includes(encodeURIComponent(keyMatch)) ||
            k.includes(keyMatch)
          ) {
            keysToRemove.push(k);
          }
        }
      }
      for (const k of keysToRemove) {
        sessionStorage.removeItem(k);
      }
    }
  } catch {
    // ignore
  }
}

/**
 * Thực hiện tải xuống tệp đính kèm an toàn qua Signed Download URL
 */
export async function triggerSecureDownload(att, currentUserId) {
  if (!att?.url) return;

  const resolved = await getSecureMedia(att.url, currentUserId);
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
  } catch {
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
