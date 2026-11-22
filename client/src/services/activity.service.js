import api from './api';
import { getAuthToken } from '../utils/tokenStorage';

const SESSION_KEY_STORAGE = 'chatweb_activity_session_key';
const AUTH_SESSION_STORAGE = 'chatweb_auth_session_id';
const HEARTBEAT_INTERVAL_MS = 45000; // 45 giây
const IDLE_THRESHOLD_MS = 60000; // Không tương tác > 60 giây -> coi là idle

function generateId(prefix) {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

class ActivityTrackerService {
  constructor() {
    this.timer = null;
    this.lastInteractionAt = Date.now();
    this.isStarted = false;
    this.pendingFreshLogin = false;
    this.sessionKey = this.getOrCreateSessionKey();
    this.boundMarkInteraction = this.markInteraction.bind(this);
    this.boundHandleUnload = this.handleUnload.bind(this);
    this.boundHandlePageShow = this.handlePageShow.bind(this);
    this.boundHandleVisibilityChange = this.handleVisibilityChange.bind(this);
  }

  getOrCreateSessionKey() {
    if (typeof window === 'undefined') return '';
    try {
      let key = sessionStorage.getItem(SESSION_KEY_STORAGE);
      if (!key) {
        key = generateId('sess');
        sessionStorage.setItem(SESSION_KEY_STORAGE, key);
      }
      return key;
    } catch (_) {
      return generateId('sess');
    }
  }

  getOrCreateAuthSessionId() {
    if (typeof window === 'undefined') return '';
    try {
      let id = localStorage.getItem(AUTH_SESSION_STORAGE);
      if (!id) {
        id = generateId('auth');
        localStorage.setItem(AUTH_SESSION_STORAGE, id);
      }
      return id;
    } catch (_) {
      return generateId('auth');
    }
  }

  /**
   * Đánh dấu đây là một lần đăng nhập / đăng ký chủ động mới (không phải F5 / mở thêm tab)
   */
  markFreshLogin() {
    this.pendingFreshLogin = true;
    const newSessionKey = generateId('sess');
    const newAuthId = generateId('auth');
    this.sessionKey = newSessionKey;

    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(SESSION_KEY_STORAGE, newSessionKey);
      } catch (_) {}
      try {
        localStorage.setItem(AUTH_SESSION_STORAGE, newAuthId);
      } catch (_) {}
    }
  }

  markInteraction() {
    this.lastInteractionAt = Date.now();
  }

  handleVisibilityChange() {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      this.lastInteractionAt = Date.now();
      this.sendHeartbeat();
    }
  }

  handlePageShow(event) {
    // Khôi phục khi trình duyệt iOS Safari / Zalo mở lại trang từ bfcache
    if (event?.persisted && this.isStarted) {
      this.lastInteractionAt = Date.now();
      api
        .post('/activity/session', {
          sessionKey: this.sessionKey,
          authSessionId: this.getOrCreateAuthSessionId(),
          isNewLogin: false,
        })
        .catch(() => {});
    }
  }

  async start() {
    if (typeof window === 'undefined' || this.isStarted) return;
    this.isStarted = true;
    this.sessionKey = this.getOrCreateSessionKey();
    const authSessionId = this.getOrCreateAuthSessionId();
    const isNewLogin = this.pendingFreshLogin;
    this.pendingFreshLogin = false;
    this.lastInteractionAt = Date.now();

    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((evt) => {
      window.addEventListener(evt, this.boundMarkInteraction, { passive: true });
    });
    window.addEventListener('pagehide', this.boundHandleUnload);
    window.addEventListener('pageshow', this.boundHandlePageShow);
    document.addEventListener('visibilitychange', this.boundHandleVisibilityChange);

    try {
      await api.post('/activity/session', {
        sessionKey: this.sessionKey,
        authSessionId,
        isNewLogin,
      });
    } catch (_) {}

    this.timer = setInterval(() => {
      this.sendHeartbeat();
    }, HEARTBEAT_INTERVAL_MS);
  }

  async sendHeartbeat() {
    if (!this.isStarted) return;
    const isVisible =
      typeof document !== 'undefined' ? document.visibilityState === 'visible' : true;
    const hasRecentInteraction = Date.now() - this.lastInteractionAt <= IDLE_THRESHOLD_MS;

    try {
      await api.post('/activity/heartbeat', {
        sessionKey: this.sessionKey,
        isVisible,
        hasRecentInteraction,
      });
    } catch (_) {}
  }

  handleUnload() {
    if (!this.isStarted || !this.sessionKey) return;
    try {
      const base = api.defaults.baseURL || '/api';
      const token = getAuthToken();
      const headers = { 'Content-Type': 'application/json' };
      if (token) {
        headers.Authorization = `Bearer ${token}`;
      }
      fetch(`${base}/activity/end`, {
        method: 'POST',
        headers,
        credentials: 'include',
        keepalive: true,
        body: JSON.stringify({ sessionKey: this.sessionKey }),
      }).catch(() => {});
    } catch (_) {}
  }

  /**
   * Kết thúc phiên sạch trước khi logout xóa token/cookie, đồng thời xóa sessionKey/authSessionId
   * để lần đăng nhập tiếp theo luôn được tính là lượt truy cập mới.
   */
  async endBeforeLogout() {
    const key = this.sessionKey;
    this.teardownListeners();
    if (key) {
      try {
        await api.post('/activity/end', { sessionKey: key, isLogout: true });
      } catch (_) {}
    }
    this.clearStoredSessionKeys();
  }

  clearStoredSessionKeys() {
    this.pendingFreshLogin = false;
    this.sessionKey = '';
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(SESSION_KEY_STORAGE);
      } catch (_) {}
      try {
        localStorage.removeItem(AUTH_SESSION_STORAGE);
      } catch (_) {}
    }
  }

  teardownListeners() {
    this.isStarted = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (typeof window !== 'undefined') {
      ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((evt) => {
        window.removeEventListener(evt, this.boundMarkInteraction);
      });
      window.removeEventListener('pagehide', this.boundHandleUnload);
      window.removeEventListener('pageshow', this.boundHandlePageShow);
    }
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.boundHandleVisibilityChange);
    }
  }

  stop() {
    if (!this.isStarted) return;
    this.teardownListeners();
    this.handleUnload();
  }
}

export const activityTracker = new ActivityTrackerService();
