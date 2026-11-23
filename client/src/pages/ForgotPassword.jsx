import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authService } from '../services/auth.service';
import ThemeSwitcher from '../components/ThemeSwitcher';
import ChatWebLogo from '../components/ChatWebLogo';
import TurnstileWidget from '../components/TurnstileWidget';
import OtpCodeInput from '../components/OtpCodeInput';
import {
  Mail,
  Lock,
  ArrowLeft,
  AlertCircle,
  CheckCircle2,
  Loader2,
  Eye,
  EyeOff,
  Clock,
} from 'lucide-react';

function formatTimerMMSS(seconds = 0) {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function ForgotPassword() {
  const navigate = useNavigate();

  const [step, setStep] = useState('email'); // 'email' | 'otp' | 'reset' | 'done'
  const [email, setEmail] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [turnstileResetCounter, setTurnstileResetCounter] = useState(0);

  const [challengeId, setChallengeId] = useState('');
  const [otp, setOtp] = useState('');
  const [resetToken, setResetToken] = useState('');

  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showNewPassword, setShowNewPassword] = useState(false);

  const [otpExpirySec, setOtpExpirySec] = useState(0);
  const [resendCooldownSec, setResendCooldownSec] = useState(0);

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [infoMsg, setInfoMsg] = useState('');

  useEffect(() => {
    if (otpExpirySec <= 0) return undefined;
    const t = setInterval(() => {
      setOtpExpirySec((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [otpExpirySec]);

  useEffect(() => {
    if (resendCooldownSec <= 0) return undefined;
    const t = setInterval(() => {
      setResendCooldownSec((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [resendCooldownSec]);

  const handleRequestOtp = async (e) => {
    if (e) e.preventDefault();
    if (submitting) return;
    setErrorMsg('');
    setInfoMsg('');

    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setErrorMsg('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }

    if (import.meta.env.VITE_TURNSTILE_SITE_KEY && !turnstileToken) {
      setErrorMsg('Vui lòng hoàn thành xác minh bảo mật trước khi gửi yêu cầu.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await authService.requestForgotPasswordOtp({
        email: trimmedEmail,
        turnstileToken,
      });
      setChallengeId(data.challengeId || '');
      setOtp('');
      setOtpExpirySec(data.expiresInSeconds || 300);
      setResendCooldownSec(60);
      setInfoMsg(
        data.message ||
          'Nếu email tồn tại trên ChatWeb, mã OTP 6 chữ số đã được gửi tới hộp thư của bạn.'
      );
      setStep('otp');
    } catch (err) {
      setErrorMsg(
        err.response?.data?.message || 'Không thể gửi yêu cầu khôi phục mật khẩu. Vui lòng thử lại.'
      );
      if (err.response?.data?.retryAfterSeconds) {
        setResendCooldownSec(Number(err.response.data.retryAfterSeconds));
      }
    } finally {
      setSubmitting(false);
      setTurnstileResetCounter((c) => c + 1);
    }
  };

  const handleVerifyOtp = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    if (!/^\d{6}$/.test(otp)) {
      setErrorMsg('Vui lòng nhập đủ 6 chữ số OTP.');
      return;
    }

    setSubmitting(true);
    try {
      const data = await authService.verifyForgotPasswordOtp({ challengeId, otp });
      setResetToken(data.resetToken);
      setStep('reset');
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Mã OTP không chính xác hoặc đã hết hạn.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg('');

    if (newPassword.length < 8 || !/[A-Z]/.test(newPassword) || !/[a-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      setErrorMsg('Mật khẩu mới phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường và chữ số.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMsg('Mật khẩu xác nhận không khớp.');
      return;
    }

    setSubmitting(true);
    try {
      await authService.resetForgotPassword({ challengeId, resetToken, newPassword });
      setStep('done');
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể đặt lại mật khẩu. Vui lòng thử lại.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full cw-bg-app cw-text-main flex flex-col justify-center items-center p-4 sm:p-6 relative">
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
        <ThemeSwitcher variant="segmented" />
      </div>

      <div className="w-full max-w-md cw-surface border cw-border rounded-3xl p-6 sm:p-8 cw-card-shadow space-y-5">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 drop-shadow-md">
            <ChatWebLogo size={52} />
          </div>
          <h1 className="text-xl sm:text-2xl font-bold cw-text-main tracking-tight">
            Khôi phục mật khẩu
          </h1>
          <p className="text-xs sm:text-sm cw-text-secondary mt-1">
            {step === 'email' && 'Nhập email đã liên kết & xác minh để nhận mã OTP 6 chữ số'}
            {step === 'otp' && 'Nhập mã OTP 6 chữ số vừa được gửi đến email của bạn'}
            {step === 'reset' && 'Tạo mật khẩu mới an toàn cho tài khoản ChatWeb'}
            {step === 'done' && 'Mật khẩu của bạn đã được cập nhật thành công'}
          </p>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs sm:text-sm flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{errorMsg}</span>
          </div>
        )}

        {infoMsg && step === 'otp' && !errorMsg && (
          <div className="p-3.5 rounded-2xl bg-blue-500/10 border border-blue-500/25 text-blue-700 dark:text-blue-300 text-xs leading-relaxed">
            {infoMsg}
          </div>
        )}

        {step === 'email' && (
          <form onSubmit={handleRequestOtp} className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="forgot-email" className="block text-sm font-semibold cw-text-main">
                Email tài khoản
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  id="forgot-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="ban@example.com"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>
            </div>

            <TurnstileWidget
              onToken={(token) => setTurnstileToken(token)}
              resetTrigger={turnstileResetCounter}
            />

            <div className="p-3 rounded-xl cw-surface-secondary border cw-border text-xs cw-text-secondary leading-relaxed">
              Chỉ các tài khoản đã <strong>liên kết và xác minh email</strong> mới nhận được mã OTP khôi phục. Nếu tài khoản có liên kết Google, bạn có thể quay lại và chọn <strong>Tiếp tục với Google</strong>. Nếu tài khoản chỉ dùng mật khẩu và chưa liên kết email, OTP không thể khôi phục tự động.
            </div>

            <button
              type="submit"
              disabled={submitting || resendCooldownSec > 0}
              className="w-full py-3 px-4 rounded-xl cw-btn-primary font-semibold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang gửi OTP...</span>
                </>
              ) : resendCooldownSec > 0 ? (
                <span>Vui lòng chờ {resendCooldownSec}s</span>
              ) : (
                <span>Gửi mã OTP khôi phục</span>
              )}
            </button>
          </form>
        )}

        {step === 'otp' && (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <OtpCodeInput value={otp} onChange={setOtp} disabled={submitting} />

            <div className="flex items-center justify-between text-xs cw-text-secondary px-1">
              <span className="inline-flex items-center gap-1">
                <Clock className="w-3.5 h-3.5" />
                {otpExpirySec > 0
                  ? `Hết hạn sau ${formatTimerMMSS(otpExpirySec)}`
                  : 'Mã OTP đã hết hạn'}
              </span>
              <button
                type="button"
                disabled={submitting || resendCooldownSec > 0}
                onClick={() => {
                  setStep('email');
                  setErrorMsg('');
                }}
                className="cw-text-primary font-semibold hover:underline disabled:opacity-40 cursor-pointer"
              >
                {resendCooldownSec > 0 ? `Gửi lại (${resendCooldownSec}s)` : 'Gửi lại mã mới'}
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting || otp.length !== 6 || otpExpirySec === 0}
              className="w-full py-3 px-4 rounded-xl cw-btn-primary font-semibold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang xác minh...</span>
                </>
              ) : (
                <span>Xác minh mã OTP</span>
              )}
            </button>
          </form>
        )}

        {step === 'reset' && (
          <form onSubmit={handleResetPassword} className="space-y-4">
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold cw-text-main">Mật khẩu mới</label>
              <div className="relative">
                <Lock className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Ít nhất 8 ký tự, chữ hoa, thường, số"
                  className="w-full pl-10 pr-10 py-3 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                />
                <button
                  type="button"
                  onClick={() => setShowNewPassword((v) => !v)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 cw-text-secondary p-1"
                >
                  {showNewPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold cw-text-main">Xác nhận mật khẩu mới</label>
              <div className="relative">
                <Lock className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showNewPassword ? 'text' : 'password'}
                  required
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Nhập lại mật khẩu mới"
                  className="w-full pl-10 pr-4 py-3 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3 px-4 rounded-xl cw-btn-primary font-semibold text-sm shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang cập nhật...</span>
                </>
              ) : (
                <span>Đặt lại mật khẩu</span>
              )}
            </button>
          </form>
        )}

        {step === 'done' && (
          <div className="space-y-4 text-center py-2">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <p className="text-sm cw-text-main font-medium">
              Mật khẩu đã được đặt lại thành công. Mọi phiên đăng nhập cũ đã được đăng xuất để bảo vệ tài khoản.
            </p>
            <button
              type="button"
              onClick={() => navigate('/login')}
              className="w-full py-3 px-4 rounded-xl cw-btn-primary font-semibold text-sm cursor-pointer"
            >
              Đăng nhập ngay
            </button>
          </div>
        )}

        <div className="pt-3 border-t cw-border text-center">
          <Link
            to="/login"
            className="inline-flex items-center gap-1.5 text-sm cw-text-primary font-semibold hover:underline"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại đăng nhập</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
