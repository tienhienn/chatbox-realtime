/**
 * Module quản lý lưu trữ JWT Token phía client
 * - Lưu trữ trong localStorage để duy trì phiên qua Authorization header và socket.auth
 * - Khắc phục triệt để vấn đề Safari / WebKit trên iOS chặn Third-Party Cookies (ITP)
 * - Tự động xóa sạch token khi đăng xuất
 */

const TOKEN_KEY = 'chatweb_auth_token';

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || null;
  } catch {
    return null;
  }
}

export function setAuthToken(token) {
  try {
    if (token && typeof token === 'string' && token.trim().length > 0) {
      localStorage.setItem(TOKEN_KEY, token.trim());
    } else {
      localStorage.removeItem(TOKEN_KEY);
    }
  } catch (err) {
    console.warn('[Token Storage] Không thể lưu token vào localStorage:', err?.message || err);
  }
}

export function clearAuthToken() {
  try {
    localStorage.removeItem(TOKEN_KEY);
  } catch (err) {
    console.warn('[Token Storage] Không thể xóa token khỏi localStorage:', err?.message || err);
  }
}

