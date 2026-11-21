import api from './api';

const SESSION_KEY_STORAGE = 'chatweb_activity_session_key';
const HEARTBEAT_INTERVAL_MS = 45000; // 45 giây
const IDLE_THRESHOLD_MS = 60000; // Không tương tác > 60 giây -> coi là idle

class ActivityTrackerService {
  constructor() {
    this.timer = null;
    this.lastInteractionAt = Date.now();
    this.isStarted = false;
    this.sessionKey = this.getOrCreateSessionKey();
    this.boundMarkInteraction = this.markInteraction.bind(this);
    this.boundHandleUnload = this.handleUnload.bind(this);
  }

  getOrCreateSessionKey() {
    if (typeof window === 'undefined') return '';
    try {
      let key = sessionStorage.getItem(SESSION_KEY_STORAGE);
      if (!key) {
        key = `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        sessionStorage.setItem(SESSION_KEY_STORAGE, key);
      }
      return key;
    } catch (_) {
      return `sess_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
    }
  }

  markInteraction() {
    this.lastInteractionAt = Date.now();
  }

  async start() {
    if (typeof window === 'undefined' || this.isStarted) return;
    this.isStarted = true;
    this.sessionKey = this.getOrCreateSessionKey();
    this.lastInteractionAt = Date.now();

    ['pointerdown', 'keydown', 'scroll', 'touchstart'].forEach((evt) => {
      window.addEventListener(evt, this.boundMarkInteraction, { passive: true });
    });
    window.addEventListener('pagehide', this.boundHandleUnload);

    try {
      await api.post('/activity/session', { sessionKey: this.sessionKey });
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
      fetch(`${base}/activity/end`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        keepalive: true,
        body: JSON.stringify({ sessionKey: this.sessionKey }),
      }).catch(() => {});
    } catch (_) {}
  }

  stop() {
    if (!this.isStarted) return;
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
    }
    this.handleUnload();
  }
}

export const activityTracker = new ActivityTrackerService();
