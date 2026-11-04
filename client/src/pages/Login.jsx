import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ThemeSwitcher from '../components/ThemeSwitcher';
import { MessageSquare, Lock, User, AlertCircle, Loader2, Eye, EyeOff } from 'lucide-react';

export default function Login() {
  const [formData, setFormData] = useState({ login: '', password: '' });
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { login } = useAuth();
  const navigate = useNavigate();

  const handleSubmit = async (e) => {
    e.preventDefault();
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
      setError(
        err.response?.data?.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen cw-bg-app cw-text-main flex flex-col justify-center items-center p-4 sm:p-6 relative">
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
        <ThemeSwitcher variant="segmented" />
      </div>

      <div className="w-full max-w-md cw-surface border cw-border rounded-3xl p-7 sm:p-8 cw-card-shadow">
        <div className="flex flex-col items-center text-center mb-7">
          <div className="w-14 h-14 rounded-2xl bg-gradient-to-tr from-blue-600 to-blue-500 flex items-center justify-center shadow-lg shadow-blue-500/25 mb-4">
            <MessageSquare className="w-7 h-7 text-white" />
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
            <span>{error}</span>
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
            <label
              htmlFor="login-password"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Mật khẩu
            </label>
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
            disabled={submitting}
            className="w-full mt-2 py-3 px-4 rounded-xl cw-btn-primary font-semibold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Đang đăng nhập...</span>
              </>
            ) : (
              <span>Đăng nhập</span>
            )}
          </button>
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
          <div>
            <Link
              to="/status"
              className="text-xs cw-text-secondary hover:cw-text-primary transition"
            >
              Kiểm tra trạng thái hệ thống →
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
