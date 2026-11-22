import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ThemeSwitcher from '../components/ThemeSwitcher';
import ChatWebLogo from '../components/ChatWebLogo';
import GoogleSignInButton from '../components/GoogleSignInButton';
import {
  Lock,
  User,
  Mail,
  Smile,
  AlertCircle,
  Loader2,
  Eye,
  EyeOff,
} from 'lucide-react';

export default function Register() {
  const [formData, setFormData] = useState({
    username: '',
    email: '',
    displayName: '',
    password: '',
    confirmPassword: '',
  });
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const { register, loginWithGoogle } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');

    const { username, email, displayName, password, confirmPassword } = formData;

    if (!username.trim() || !email.trim() || !displayName.trim() || !password) {
      setError('Vui lòng điền đầy đủ tất cả các thông tin bắt buộc.');
      return;
    }

    if (username.trim().length < 3) {
      setError('Tên đăng nhập phải có ít nhất 3 ký tự.');
      return;
    }

    if (!/^[a-zA-Z0-9_]+$/.test(username.trim())) {
      setError('Tên đăng nhập chỉ bao gồm chữ cái không dấu, chữ số và dấu gạch dưới.');
      return;
    }

    if (password.length < 6) {
      setError('Mật khẩu phải có độ dài từ 6 ký tự trở lên.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      await register({
        username: username.trim(),
        email: email.trim(),
        displayName: displayName.trim(),
        password,
      });
      navigate('/');
    } catch (err) {
      setError(
        err.response?.data?.message ||
        'Đăng ký tài khoản thất bại. Vui lòng kiểm tra lại thông tin.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full cw-bg-app cw-text-main flex flex-col justify-center items-center p-4 sm:p-6 relative">
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
        <ThemeSwitcher variant="segmented" />
      </div>

      <div className="w-full max-w-md cw-surface border cw-border rounded-3xl p-7 sm:p-8 cw-card-shadow my-8">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="mb-4 drop-shadow-md">
            <ChatWebLogo size={56} />
          </div>
          <h1 className="text-2xl font-bold cw-text-main tracking-tight">
            Tạo tài khoản mới
          </h1>
          <p className="text-sm cw-text-secondary mt-1">
            Tham gia trò chuyện trực tuyến trên ChatWeb
          </p>
        </div>

        {error && (
          <div className="mb-5 p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center gap-3 text-rose-600 dark:text-rose-300 text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="reg-displayname"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Tên hiển thị
            </label>
            <div className="relative">
              <Smile className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-displayname"
                type="text"
                value={formData.displayName}
                onChange={(e) =>
                  setFormData({ ...formData, displayName: e.target.value })
                }
                placeholder="Ví dụ: Nguyễn Văn An"
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-4 text-sm"
                disabled={submitting}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-username"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Tên đăng nhập
            </label>
            <div className="relative">
              <User className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-username"
                type="text"
                autoComplete="username"
                value={formData.username}
                onChange={(e) =>
                  setFormData({ ...formData, username: e.target.value })
                }
                placeholder="Ví dụ: nguyenvanan"
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-4 text-sm"
                disabled={submitting}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-email"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Địa chỉ email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-email"
                type="email"
                autoComplete="email"
                value={formData.email}
                onChange={(e) =>
                  setFormData({ ...formData, email: e.target.value })
                }
                placeholder="Ví dụ: vanan@example.com"
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-4 text-sm"
                disabled={submitting}
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="reg-password"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Mật khẩu (tối thiểu 6 ký tự)
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={formData.password}
                onChange={(e) =>
                  setFormData({ ...formData, password: e.target.value })
                }
                placeholder="Nhập mật khẩu"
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

          <div>
            <label
              htmlFor="reg-confirm-password"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Xác nhận mật khẩu
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="reg-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={formData.confirmPassword}
                onChange={(e) =>
                  setFormData({ ...formData, confirmPassword: e.target.value })
                }
                placeholder="Nhập lại mật khẩu"
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-10 text-sm"
                disabled={submitting}
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((v) => !v)}
                aria-label={showConfirmPassword ? 'Ẩn xác nhận mật khẩu' : 'Hiện xác nhận mật khẩu'}
                className="absolute right-3 top-1/2 -translate-y-1/2 cw-text-secondary hover:cw-text-main p-1 rounded-lg"
              >
                {showConfirmPassword ? (
                  <EyeOff className="w-4 h-4" />
                ) : (
                  <Eye className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting || googleSubmitting}
            className="w-full mt-2 py-3 px-4 rounded-xl cw-btn-primary font-semibold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang tạo tài khoản...</span>
              </>
            ) : (
              <span>Đăng ký tài khoản</span>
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
                        'Đăng ký bằng Google thất bại. Vui lòng thử lại.'
                    );
                  } finally {
                    setGoogleSubmitting(false);
                  }
                }}
              />
            </div>
          )}
        </form>

        <div className="mt-6 pt-5 border-t cw-border text-center">
          <p className="text-sm cw-text-secondary">
            Đã có tài khoản?{' '}
            <Link
              to="/login"
              className="cw-text-primary font-semibold hover:underline"
            >
              Đăng nhập ngay
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
