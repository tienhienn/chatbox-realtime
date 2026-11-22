import React, { useEffect, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';

let turnstileScriptPromise = null;

function loadTurnstileScript() {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Không hỗ trợ ngoài trình duyệt.'));
  }
  if (window.turnstile) {
    return Promise.resolve(window.turnstile);
  }
  if (turnstileScriptPromise) {
    return turnstileScriptPromise;
  }

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector(
      'script[src*="challenges.cloudflare.com/turnstile/v0/api.js"]'
    );
    if (existing) {
      existing.addEventListener('load', () => resolve(window.turnstile));
      existing.addEventListener('error', () => {
        turnstileScriptPromise = null;
        reject(new Error('Không thể tải Cloudflare Turnstile.'));
      });
      return;
    }

    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.onload = () => {
      if (window.turnstile) {
        resolve(window.turnstile);
      } else {
        turnstileScriptPromise = null;
        reject(new Error('Turnstile chưa sẵn sàng.'));
      }
    };
    script.onerror = () => {
      turnstileScriptPromise = null;
      reject(new Error('Không thể kết nối Cloudflare Turnstile.'));
    };
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

/**
 * Widget Cloudflare Turnstile chống bot spam OTP.
 * Tự thích ứng Light/Dark mode và reset token khi resetTrigger thay đổi.
 */
export default function TurnstileWidget({ onToken, onExpire, resetTrigger = 0 }) {
  const containerRef = useRef(null);
  const widgetIdRef = useRef(null);
  const onTokenRef = useRef(onToken);
  const onExpireRef = useRef(onExpire);
  onTokenRef.current = onToken;
  onExpireRef.current = onExpire;

  const siteKey = (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim();
  const [ready, setReady] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [isDark, setIsDark] = useState(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : false
  );

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') return undefined;
    const observer = new MutationObserver(() => {
      setIsDark(document.documentElement.classList.contains('dark'));
    });
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!siteKey) return undefined;
    let cancelled = false;

    const renderWidget = async () => {
      try {
        await loadTurnstileScript();
        if (cancelled || !containerRef.current || !window.turnstile) return;

        if (widgetIdRef.current !== null) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch (_) {}
          widgetIdRef.current = null;
        }

        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: siteKey,
          theme: isDark ? 'dark' : 'light',
          callback: (token) => {
            onTokenRef.current?.(token);
          },
          'expired-callback': () => {
            onTokenRef.current?.('');
            onExpireRef.current?.();
          },
          'error-callback': () => {
            onTokenRef.current?.('');
          },
        });
        setReady(true);
        setErrorMsg('');
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err?.message || 'Không thể tải xác minh chống bot.');
        }
      }
    };

    renderWidget();
    return () => {
      cancelled = true;
      if (widgetIdRef.current !== null && window.turnstile) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch (_) {}
        widgetIdRef.current = null;
      }
    };
  }, [siteKey, isDark]);

  useEffect(() => {
    if (resetTrigger > 0 && widgetIdRef.current !== null && window.turnstile) {
      try {
        window.turnstile.reset(widgetIdRef.current);
      } catch (_) {}
      onTokenRef.current?.('');
    }
  }, [resetTrigger]);

  if (!siteKey) {
    return null;
  }

  return (
    <div className="flex flex-col items-center justify-center py-1">
      {errorMsg ? (
        <p className="text-xs text-rose-600 dark:text-rose-400 text-center">{errorMsg}</p>
      ) : (
        <div className="relative min-h-[65px] flex items-center justify-center">
          <div ref={containerRef} />
          {!ready && (
            <div className="flex items-center gap-2 text-xs cw-text-secondary">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Đang tải xác minh bảo mật...</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
