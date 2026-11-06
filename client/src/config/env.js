/**
 * Module cấu hình môi trường tập trung phía Frontend (Vite Public Env)
 * - Không hardcode API_URL hay SOCKET_URL rải rác trong các component/service.
 * - Không cho phép fallback sang localhost trong bản đóng gói Production (import.meta.env.PROD).
 */

const metaEnv = (typeof import.meta !== 'undefined' && import.meta.env) ? import.meta.env : {};
const isProd = Boolean(metaEnv.PROD);
const isTest = typeof process !== 'undefined' && process.env?.NODE_ENV === 'test';

const rawApiUrl = (metaEnv.VITE_API_URL || '').trim();
const rawSocketUrl = (metaEnv.VITE_SOCKET_URL || '').trim();

if (!isTest && !rawApiUrl) {
  const msg =
    '[ChatWeb Config Error] Thiếu biến môi trường bắt buộc VITE_API_URL. Vui lòng khai báo trong file client/.env.';
  if (isProd) {
    throw new Error(msg);
  } else {
    console.error(msg);
  }
}

if (!isTest && !rawSocketUrl) {
  const msg =
    '[ChatWeb Config Error] Thiếu biến môi trường bắt buộc VITE_SOCKET_URL. Vui lòng khai báo trong file client/.env.';
  if (isProd) {
    throw new Error(msg);
  } else {
    console.error(msg);
  }
}

if (isProd && (/(localhost|127\.0\.0\.1)/i.test(rawApiUrl) || /(localhost|127\.0\.0\.1)/i.test(rawSocketUrl))) {
  console.warn(
    '[ChatWeb Production Warning] VITE_API_URL hoặc VITE_SOCKET_URL đang trỏ tới localhost trong bản build production.'
  );
}

/**
 * Chuẩn hóa URL API Backend:
 * - Loại bỏ khoảng trắng và dấu gạch chéo cuối chuỗi.
 * - Đảm bảo URL luôn kết thúc bằng đúng 1 tiền tố '/api' duy nhất.
 * - Tự động bổ sung '/api' nếu người dùng chỉ cấu hình URL gốc (ví dụ: https://chatweb-api-xk7a.onrender.com).
 * - Chống lặp tiền tố '/api/api' nếu người dùng đã cấu hình sẵn '/api'.
 */
export function normalizeApiUrl(url) {
  if (!url || typeof url !== 'string') return '';
  let trimmed = url.trim().replace(/\/+$/, '');
  if (!trimmed) return '';

  // Xóa mọi /api lặp ở cuối nếu có: ví dụ /api/api -> giữ lại 1 /api
  trimmed = trimmed.replace(/(?:\/api)+$/i, '/api');

  // Nếu url chưa có /api ở cuối (ví dụ https://chatweb-api-xk7a.onrender.com hoặc http://localhost:5000)
  if (!/\/api$/i.test(trimmed)) {
    trimmed = `${trimmed}/api`;
  }

  return trimmed;
}

/**
 * Chuẩn hóa URL máy chủ WebSocket / Socket.IO:
 * - Socket.IO kết nối trực tiếp vào HTTP server gốc của backend, KHÔNG dùng tiền tố '/api'.
 * - Tự động loại bỏ '/api' nếu người dùng vô tình cấu hình kèm '/api'.
 * - Nếu không cung cấp VITE_SOCKET_URL, tự động suy ra từ gốc của VITE_API_URL.
 */
export function normalizeSocketUrl(socketUrl, apiUrl = '') {
  const target = socketUrl && socketUrl.trim() ? socketUrl.trim() : apiUrl.trim();
  if (!target) return '';
  return target.replace(/\/+$/, '').replace(/(?:\/api)+$/i, '');
}

export const API_BASE_URL = normalizeApiUrl(rawApiUrl);
export const SOCKET_URL = normalizeSocketUrl(rawSocketUrl, rawApiUrl);
export const BACKEND_ORIGIN = SOCKET_URL;

/**
 * Xây dựng danh sách máy chủ STUN/TURN cho kết nối WebRTC RTCPeerConnection
 * Hỗ trợ cấu hình qua VITE_STUN_URLS, VITE_TURN_URL, VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL
 */
export function getWebRTCIceServers() {
  const rawStunUrls = (metaEnv.VITE_STUN_URLS || '').trim();
  const stunList = rawStunUrls
    ? rawStunUrls
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

  const iceServers = stunList.map((urls) => ({ urls }));

  const turnUrl = (metaEnv.VITE_TURN_URL || '').trim();
  const turnUsername = (metaEnv.VITE_TURN_USERNAME || '').trim();
  const turnCredential = (metaEnv.VITE_TURN_CREDENTIAL || '').trim();

  if (turnUrl) {
    iceServers.push({
      urls: turnUrl,
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    });
  }

  return iceServers;
}

