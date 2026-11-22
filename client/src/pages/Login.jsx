import React, { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ThemeSwitcher from '../components/ThemeSwitcher';
import ChatWebLogo from '../components/ChatWebLogo';
import GoogleSignInButton from '../components/GoogleSignInButton';
import { Lock, User, AlertCircle, Loader2, Eye, EyeOff } from 'lucide-react';

function formatCooldownVN(seconds) {
  if (seconds >= 60) {
    const mins = Math.floor(seconds / 60);
    const rem = seconds % 60;
    return rem > 0 ? `${mins} phút ${rem} giây` : `${mins} phút`;
  }
  return `${seconds} giây`;
}

export default function Login() {
  const [formData, setFormData] = useState({ login: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [cooldownSeconds, setCooldownSeconds] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const { login, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  useEffect(() => {
    if (cooldownSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldownSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSeconds]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting || cooldownSeconds > 0) return;
    setError('');

    if (!formData.login.trim() || !formData.password) {
      setError('Vui lòng nhập đầy đủ tên đăng nhập (hoặc email) và mật khẩu.');
      return;
    }

    setSubmitting(true);
    try {
      await login(formData);
      navigate('/');
    } catch (err) {
      if (err.response?.status === 429) {
        const retryHeader = parseInt(err.response?.headers?.['retry-after'], 10);
        const retryBody = Number(err.response?.data?.retryAfterSeconds);
        const waitSec =
          Number.isFinite(retryBody) && retryBody > 0
            ? retryBody
            : Number.isFinite(retryHeader) && retryHeader > 0
            ? retryHeader
            : 60;
        setCooldownSeconds(waitSec);
        setError(`Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ${formatCooldownVN(waitSec)}.`);
      } else {
        setError(
          err.response?.data?.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.'
        );
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full cw-bg-app cw-text-main flex flex-col justify-center items-center p-4 sm:p-6 relative">
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
        <ThemeSwitcher variant="segmented" />
      </div>

      <div className="w-full max-w-md cw-surface border cw-border rounded-3xl p-7 sm:p-8 cw-card-shadow">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="mb-4 drop-shadow-md">
            <ChatWebLogo size={56} />
          </div>
          <h1 className="text-2xl font-bold cw-text-main tracking-tight">
            Đăng nhập ChatWeb
          </h1>
          <p className="text-sm cw-text-secondary mt-1">
            Ứng dụng nhắn tin thời gian thực an toàn và hiện đại
          </p>
        </div>

        {error && (
          <div className="mb-6 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center gap-3 text-rose-600 dark:text-rose-300 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>
              {cooldownSeconds > 0
                ? `Bạn đã thử đăng nhập quá nhiều lần. Vui lòng thử lại sau ${formatCooldownVN(
                    cooldownSeconds
                  )}.`
                : error}
            </span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-identifier"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Tên đăng nhập hoặc địa chỉ email
            </label>
            <div className="relative">
              <User className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-identifier"
                type="text"
                autoComplete="username"
                value={formData.login}
                onChange={(e) => setFormData({ ...formData, login: e.target.value })}
                placeholder="Nhập tên đăng nhập hoặc email"
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-4 text-sm"
                disabled={submitting}
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold cw-text-main"
              >
                Mật khẩu
              </label>
              <Link
                to="/forgot-password"
                className="text-xs cw-text-primary font-semibold hover:underline"
              >
                Quên mật khẩu?
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                value={formData.password}
                onChange={(e) => setFormData({ ...formData, password: e.target.value })}
                placeholder="Nhập mật khẩu của bạn"
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-10 text-sm"
                disabled={submitting}
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                className="absolute right-3 top-1/2 -translate-y-1/2 cw-text-secondary hover:cw-text-main p-1 rounded-lg"
              >
                {showPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || googleSubmitting || cooldownSeconds > 0}
            className="w-full mt-2 py-3 px-4 rounded-xl cw-btn-primary font-semibold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang đăng nhập...</span>
              </>
            ) : cooldownSeconds > 0 ? (
              <span>Vui lòng đợi ({formatCooldownVN(cooldownSeconds)})</span>
            ) : (
              <span>Đăng nhập</span>
            )}
          </button>

          {Boolean(import.meta.env.VITE_GOOGLE_CLIENT_ID) && (
            <div className="pt-2 space-y-3">
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t cw-border" />
                <span className="px-3 text-xs cw-text-secondary cw-surface whitespace-nowrap">
                  Hoặc tiếp tục với
                </span>
                <div className="w-full border-t cw-border" />
              </div>

              <GoogleSignInButton
                text="continue_with"
                disabled={submitting || googleSubmitting}
                loading={googleSubmitting}
                onError={(msg) => setError(msg)}
                onCredential={async (idToken) => {
                  if (googleSubmitting || submitting) return;
                  setError('');
                  setGoogleSubmitting(true);
                  try {
                    await loginWithGoogle(idToken);
                    navigate('/');
                  } catch (err) {
                    setError(
                      err.response?.data?.message ||
                        'Đăng nhập bằng Google thất bại. Vui lòng thử lại.'
                    );
                  } finally {
                    setGoogleSubmitting(false);
                  }
                }}
              />
            </div>
          )}
        </form>

        <div className="mt-7 pt-5 border-t cw-border text-center space-y-2.5">
          <p className="text-sm cw-text-secondary">
            Chưa có tài khoản?{' '}
            <Link
              to="/register"
              className="cw-text-primary font-semibold hover:underline"
            >
              Đăng ký ngay
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
