import React, { useEffect, useRef, useState } from 'react';
import { Loader2, AlertCircle } from 'lucide-react';
import { detectInAppBrowser } from '../utils/webrtcMedia';

let gisScriptPromise = null;

function loadGoogleIdentityScript() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Không hỗ trợ ngoài trình duyệt.'));
  }
  if (window.google?.accounts?.id) {
    return Promise.resolve(window.google);
  }
  if (gisScriptPromise) {
    return gisScriptPromise;
  }

  gisScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[src="https://accounts.google.com/gsi/client"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(window.google));
      existing.addEventListener('error', () => {
        gisScriptPromise = null;
        reject(new Error('Không thể tải Google Identity Services.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.google?.accounts?.id) {
        resolve(window.google);
      } else {
        gisScriptPromise = null;
        reject(new Error('Google Identity Services chưa sẵn sàng.'));
      }
    };
    script.onerror = () => {
      gisScriptPromise = null;
      reject(new Error('Không thể kết nối tới Google. Vui lòng kiểm tra mạng hoặc trình duyệt.'));
    };
    document.head.appendChild(script);
  });

  return gisScriptPromise;
}

/**
 * Nút đăng nhập / liên kết chính thức bằng Google Identity Services (GIS).
 * - Chỉ nhận Google ID Token rồi gửi về backend xác minh, không dùng Client Secret ở frontend.
 * - Tự thích ứng Light/Dark mode, responsive và cảnh báo khi mở trong In-App Browser (Zalo, Messenger...).
 */
export default function GoogleSignInButton({
  onCredential,
  onError,
  disabled = false,
  loading = false,
  text = 'continue_with', // 'continue_with' | 'signin_with' | 'signup_with'
}) {
  const buttonContainerRef = useRef(null);
  const onCredentialRef = useRef(onCredential);
  const onErrorRef = useRef(onError);
  onCredentialRef.current = onCredential;
  onErrorRef.current = onError;

  const clientId = (import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
  const inAppInfo = detectInAppBrowser();

  const [sdkReady, setSdkReady] = useState(false);
  const [sdkError, setSdkError] = useState('');
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  // Theo dõi thay đổi Light/Dark mode để render theme nút Google đồng bộ
  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!clientId) return undefined;

    let cancelled = false;

    const initAndRender = async () => {
      try {
        await loadGoogleIdentityScript();
        if (cancelled || !buttonContainerRef.current || !window.google?.accounts?.id) return;

        window.google.accounts.id.initialize({
          client_id: clientId,
          callback: (response) => {
            if (response?.credential) {
              onCredentialRef.current?.(response.credential);
            } else {
              onErrorRef.current?.('Không nhận được mã xác thực từ Google. Vui lòng thử lại.');
            }
          },
          ux_mode: 'popup',
          cancel_on_tap_outside: true,
        });

        buttonContainerRef.current.innerHTML = '';
        const containerWidth = Math.min(380, Math.max(240, buttonContainerRef.current.offsetWidth || 320));

        window.google.accounts.id.renderButton(buttonContainerRef.current, {
          type: 'standard',
          theme: isDark ? 'filled_black' : 'outline',
          size: 'large',
          text,
          shape: 'pill',
          logo_alignment: 'left',
          width: containerWidth,
          locale: 'vi',
        });

        setSdkReady(true);
        setSdkError('');
      } catch (err) {
        if (!cancelled) {
          setSdkError(
            inAppInfo.isInApp
              ? `Trình duyệt trong ${inAppInfo.appName} không hỗ trợ Google Login. Vui lòng mở ChatWeb bằng ${inAppInfo.recommendedBrowser}.`
              : err?.message || 'Không thể khởi tạo nút đăng nhập Google.'
          );
        }
      }
    };

    initAndRender();
    return () => {
      cancelled = true;
    };
  }, [clientId, isDark, text, inAppInfo.isInApp, inAppInfo.appName, inAppInfo.recommendedBrowser]);

  if (!clientId) {
    return null;
  }

  return (
    <div className="space-y-2.5 w-full">
      {inAppInfo.isInApp && (
        <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-2 text-left">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>
            Bạn đang mở trong {inAppInfo.appName}. Nếu đăng nhập Google bị chặn popup, hãy mở liên kết bằng{' '}
            <strong>{inAppInfo.recommendedBrowser}</strong>.
          </span>
        </div>
      )}

      {sdkError ? (
        <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs text-center">
          {sdkError}
        </div>
      ) : (
        <div className="relative w-full flex justify-center">
          <div
            ref={buttonContainerRef}
            className={`w-full flex justify-center min-h-[42px] transition-opacity ${
              disabled || loading ? 'opacity-50 pointer-events-none' : ''
            }`}
          />

          {!sdkReady && !sdkError && (
            <div className="absolute inset-0 flex items-center justify-center rounded-full border cw-border cw-surface-secondary text-xs cw-text-secondary gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Đang tải Google...</span>
            </div>
          )}

          {loading && (
            <div className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-900/25 dark:bg-slate-950/50 backdrop-blur-[1px] text-xs font-semibold text-white gap-2">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Đang xác thực Google...</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
