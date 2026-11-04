/**
 * Module cấu hình môi trường tập trung phía Frontend (Vite Public Env)
 * - Không hardcode API_URL hay SOCKET_URL rải rác trong các component/service.
 * - Không cho phép fallback sang localhost trong bản đóng gói Production (import.meta.env.PROD).
 */

const isProd = Boolean(import.meta.env.PROD);

const rawApiUrl = (import.meta.env.VITE_API_URL || '').trim();
const rawSocketUrl = (import.meta.env.VITE_SOCKET_URL || '').trim();

if (!rawApiUrl) {
  const msg =
    '[ChatWeb Config Error] Thiếu biến môi trường bắt buộc VITE_API_URL. Vui lòng khai báo trong file client/.env.';
  if (isProd) {
    throw new Error(msg);
  } else {
    console.error(msg);
  }
}

if (!rawSocketUrl) {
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

export const API_BASE_URL = rawApiUrl;
export const SOCKET_URL = rawSocketUrl;
export const BACKEND_ORIGIN = rawApiUrl.replace(/\/api\/?$/, '');

/**
 * Xây dựng danh sách máy chủ STUN/TURN cho kết nối WebRTC RTCPeerConnection
 * Hỗ trợ cấu hình qua VITE_STUN_URLS, VITE_TURN_URL, VITE_TURN_USERNAME, VITE_TURN_CREDENTIAL
 */
export function getWebRTCIceServers() {
  const rawStunUrls = (import.meta.env.VITE_STUN_URLS || '').trim();
  const stunList = rawStunUrls
    ? rawStunUrls
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'];

  const iceServers = stunList.map((urls) => ({ urls }));

  const turnUrl = (import.meta.env.VITE_TURN_URL || '').trim();
  const turnUsername = (import.meta.env.VITE_TURN_USERNAME || '').trim();
  const turnCredential = (import.meta.env.VITE_TURN_CREDENTIAL || '').trim();

  if (turnUrl) {
    iceServers.push({
      urls: turnUrl,
      ...(turnUsername ? { username: turnUsername } : {}),
      ...(turnCredential ? { credential: turnCredential } : {}),
    });
  }

  return iceServers;
}

