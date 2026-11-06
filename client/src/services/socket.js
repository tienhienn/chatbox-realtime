import { io } from 'socket.io-client';
import { SOCKET_URL } from '../config/env';
import { getAuthToken } from '../utils/tokenStorage';

export const socket = io(SOCKET_URL, {
  autoConnect: false, // Quản lý kết nối chủ động sau khi xác thực
  withCredentials: true,
  // Thử kết nối polling trước để hoàn tất handshake an toàn qua iOS WebKit / 5G NAT, sau đó tự động nâng cấp lên WebSocket
  transports: ['polling', 'websocket'],
  reconnection: true,
  reconnectionAttempts: Infinity,
  reconnectionDelay: 1000,
  reconnectionDelayMax: 5000,
  timeout: 20000,
  auth: (cb) => {
    // Luôn cung cấp token mới nhất từ tokenStorage khi handshake hoặc reconnect
    const token = getAuthToken();
    cb(token ? { token } : {});
  },
});

// Chẩn đoán kết nối và vòng đời Socket phía client (Tuyệt đối không log token, cookie hay secret)
socket.on('connect', () => {
  const transportName = socket.io?.engine?.transport?.name || 'unknown';
  console.log(`[Socket] Kết nối thành công (id: ${socket.id}, transport: ${transportName})`);
});

socket.io?.engine?.on('upgrade', (transport) => {
  console.log(`[Socket] Giao thức nâng cấp thành công lên: ${transport.name}`);
});

socket.on('connect_error', (err) => {
  console.warn(`[Socket] Lỗi kết nối (connect_error): ${err?.message || 'Lỗi không xác định'}`, {
    type: err?.type,
    description: err?.description,
  });
});

socket.on('disconnect', (reason) => {
  console.warn(`[Socket] Ngắt kết nối (disconnect): ${reason}`);
  // Nếu máy chủ chủ động ngắt (io server disconnect), tự động thử kết nối lại
  if (reason === 'io server disconnect') {
    setTimeout(() => {
      connectSocket();
    }, 1000);
  }
});

export const connectSocket = (explicitToken) => {
  const token = explicitToken || getAuthToken();
  if (token) {
    socket.auth = { token };
  }
  if (!socket.connected) {
    socket.connect();
  }
};

export const disconnectSocket = () => {
  if (socket.connected) {
    socket.disconnect();
  }
};

/**
 * Quản lý vòng đời kết nối trên thiết bị di động (đặc biệt là Safari trên iPhone):
 * - Tự động phát hiện khi iPhone mở khóa màn hình (screen unlock)
 * - Tự động phát hiện khi chuyển từ ứng dụng khác quay lại Safari (app switch)
 * - Tự động phát hiện khi thiết bị khôi phục mạng Wi-Fi hoặc 5G
 */
export function setupSocketLifecycle() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};

  const handleResume = () => {
    const token = getAuthToken();
    if (!token) return; // Không có token đăng nhập thì không cố kết nối

    if (!socket.connected) {
      console.log('[Socket Lifecycle] Phát hiện ứng dụng quay lại hoạt động (foreground/online), kết nối lại...');
      connectSocket(token);
    }
  };

  const onVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      handleResume();
    }
  };

  document.addEventListener('visibilitychange', onVisibilityChange);
  window.addEventListener('pageshow', handleResume);
  window.addEventListener('focus', handleResume);
  window.addEventListener('online', handleResume);

  return () => {
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('pageshow', handleResume);
    window.removeEventListener('focus', handleResume);
    window.removeEventListener('online', handleResume);
  };
}
