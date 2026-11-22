import React, { useState, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/auth.service';
import { chatService } from '../services/chat.service';
import Avatar from '../components/Avatar';
import ThemeSwitcher from '../components/ThemeSwitcher';
import GoogleSignInButton from '../components/GoogleSignInButton';
import TurnstileWidget from '../components/TurnstileWidget';
import OtpCodeInput from '../components/OtpCodeInput';
import { formatFileSize } from '../utils/formatters';
import { soundService } from '../services/sound.service';
import {
  User,
  Mail,
  Smile,
  FileText,
  ArrowLeft,
  Check,
  AlertCircle,
  Loader2,
  Camera,
  Upload,
  X,
  Volume2,
  VolumeX,
  ShieldCheck,
  Link2,
  Unlink,
  Lock,
  Eye,
  EyeOff,
  Clock,
} from 'lucide-react';

export default function Profile() {
  const { user, updateProfile, syncUser, logout } = useAuth();
  const navigate = useNavigate();
  const avatarInputRef = useRef(null);

  const [googlePassword, setGooglePassword] = useState('');
  const [googleActionLoading, setGoogleActionLoading] = useState(false);
  const [googleStatusMsg, setGoogleStatusMsg] = useState('');
  const [googleErrorMsg, setGoogleErrorMsg] = useState('');

  // State Bảo mật tài khoản (Đổi mật khẩu / Thiết lập mật khẩu cho Google-only)
  const [pwdForm, setPwdForm] = useState({
    currentPassword: '',
    newPassword: '',
    confirmPassword: '',
  });
  const [showPwdFields, setShowPwdFields] = useState(false);
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdErrorMsg, setPwdErrorMsg] = useState('');
  const [pwdSuccessMsg, setPwdSuccessMsg] = useState('');

  const [setPwdChallengeId, setSetPwdChallengeId] = useState('');
  const [setPwdOtp, setSetPwdOtp] = useState('');
  const [setPwdTurnstileToken, setSetPwdTurnstileToken] = useState('');
  const [setPwdTurnstileReset, setSetPwdTurnstileReset] = useState(0);
  const [setPwdCooldown, setSetPwdCooldown] = useState(0);

  const [formData, setFormData] = useState({
    displayName: user?.displayName || '',
    bio: user?.bio || '',
  });

  // Trạng thái chọn tệp ảnh đại diện từ máy tính
  const [selectedAvatarFile, setSelectedAvatarFile] = useState(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [isSoundEnabled, setIsSoundEnabled] = useState(() => soundService.isSoundEnabled());
  const [isRingtoneEnabled, setIsRingtoneEnabled] = useState(() => soundService.isRingtoneEnabled());
  const [soundVolume, setSoundVolume] = useState(() => soundService.getVolume());
  const [isPreviewingRingtone, setIsPreviewingRingtone] = useState(false);

  useEffect(() => {
    const unsubscribe = soundService.subscribe((_, state) => {
      if (state) {
        setIsSoundEnabled(state.soundEnabled);
        setIsRingtoneEnabled(state.ringtoneEnabled);
        setSoundVolume(state.volume);
      }
    });
    return () => {
      unsubscribe();
      soundService.stopCallRingtones();
    };
  }, []);

  useEffect(() => {
    if (setPwdCooldown <= 0) return undefined;
    const t = setInterval(() => {
      setSetPwdCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [setPwdCooldown]);

  const handleAvatarFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setSuccessMsg('');
    setErrorMsg('');

    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    const ext = file.name.includes('.')
      ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
      : '';
    const allowedExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

    if (!allowedMimes.includes(file.type) && !allowedExts.includes(ext)) {
      setErrorMsg('Định dạng ảnh không hợp lệ. Vui lòng chọn tệp JPG, JPEG, PNG, WEBP hoặc GIF.');
      if (avatarInputRef.current) avatarInputRef.current.value = '';
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Dung lượng ảnh đại diện vượt quá giới hạn tối đa 5MB.');
      if (avatarInputRef.current) avatarInputRef.current.value = '';
      return;
    }

    if (avatarPreviewUrl) {
      URL.revokeObjectURL(avatarPreviewUrl);
    }
    setSelectedAvatarFile(file);
    setAvatarPreviewUrl(URL.createObjectURL(file));
  };

  const clearSelectedAvatar = () => {
    if (avatarPreviewUrl) {
      URL.revokeObjectURL(avatarPreviewUrl);
    }
    setSelectedAvatarFile(null);
    setAvatarPreviewUrl(null);
    setUploadProgress(0);
    if (avatarInputRef.current) {
      avatarInputRef.current.value = '';
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSuccessMsg('');
    setErrorMsg('');

    if (!formData.displayName.trim()) {
      setErrorMsg('Tên hiển thị không được để trống.');
      return;
    }

    setSubmitting(true);
    try {
      let nextAvatarUrl = user?.avatarUrl || '';

      // Nếu người dùng đã chọn tệp ảnh đại diện mới từ máy tính, tải lên trước khi lưu hồ sơ
      if (selectedAvatarFile) {
        setUploadingAvatar(true);
        setUploadProgress(0);
        const uploadRes = await chatService.uploadImage(
          selectedAvatarFile,
          (pct) => setUploadProgress(pct),
          'avatar'
        );
        if (uploadRes.success && uploadRes.data?.url) {
          nextAvatarUrl = uploadRes.data.url;
        }
        setUploadingAvatar(false);
      }

      await updateProfile({
        displayName: formData.displayName.trim(),
        bio: formData.bio.trim(),
        avatarUrl: nextAvatarUrl,
      });

      clearSelectedAvatar();
      setSuccessMsg('Đã lưu thông tin hồ sơ cá nhân thành công.');
    } catch (err) {
      setUploadingAvatar(false);
      setErrorMsg(
        err.response?.data?.message || 'Có lỗi xảy ra khi cập nhật hồ sơ cá nhân.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full cw-bg-app cw-text-main flex flex-col justify-center items-center p-4 sm:p-6">
      <div className="w-full max-w-xl cw-surface border cw-border rounded-3xl p-6 sm:p-8 cw-card-shadow space-y-6">
        {/* Thanh điều hướng trên cùng */}
        <div className="flex items-center justify-between pb-4 border-b cw-border gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-2 text-xs sm:text-sm font-medium cw-text-secondary hover:cw-text-main px-3 py-2 rounded-xl hover:bg-blue-500/10 transition"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Quay lại cuộc trò chuyện</span>
          </button>

          <h1 className="text-base sm:text-lg font-bold cw-text-main">
            Hồ sơ cá nhân
          </h1>

          <ThemeSwitcher />
        </div>

        {/* Thông báo phản hồi */}
        {successMsg && (
          <div className="p-4 rounded-2xl bg-emerald-500/10 border border-emerald-500/25 flex items-center gap-3 text-emerald-700 dark:text-emerald-300 text-sm font-medium">
            <Check className="w-5 h-5 shrink-0" />
            <span>{successMsg}</span>
          </div>
        )}

        {errorMsg && (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 flex items-center gap-3 text-rose-600 dark:text-rose-300 text-sm font-medium">
            <AlertCircle className="w-5 h-5 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* Khu vực Ảnh đại diện & chọn tệp từ máy tính */}
        <div className="flex flex-col sm:flex-row items-center gap-5 p-5 rounded-2xl cw-surface-secondary border cw-border">
          <div className="relative group shrink-0">
            <Avatar
              src={avatarPreviewUrl || user?.avatarUrl}
              name={formData.displayName || user?.displayName || user?.username}
              size="xl"
            />
            <button
              type="button"
              onClick={() => avatarInputRef.current?.click()}
              aria-label="Chọn ảnh đại diện từ máy tính"
              title="Đổi ảnh đại diện"
              className="absolute bottom-0 right-0 p-2 rounded-full cw-btn-primary shadow-md border-2 border-white dark:border-slate-900"
            >
              <Camera className="w-4 h-4" />
            </button>
          </div>

          <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
            <div>
              <h2 className="text-base font-bold cw-text-main truncate">
                {user?.displayName}
              </h2>
              <p className="text-xs cw-text-primary font-medium">@{user?.username}</p>
            </div>

            <p className="text-xs cw-text-secondary">
              Ảnh đại diện: Hỗ trợ định dạng JPG, PNG, WEBP hoặc GIF (tối đa 5MB).
            </p>

            <input
              ref={avatarInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              onChange={handleAvatarFileChange}
              className="hidden"
            />

            <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
              <button
                type="button"
                onClick={() => avatarInputRef.current?.click()}
                disabled={submitting}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white transition"
              >
                <Upload className="w-3.5 h-3.5" />
                <span>{selectedAvatarFile ? 'Chọn ảnh khác' : 'Chọn ảnh từ máy tính'}</span>
              </button>

              {selectedAvatarFile && (
                <button
                  type="button"
                  onClick={clearSelectedAvatar}
                  disabled={submitting}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-medium cw-surface cw-text-secondary hover:cw-text-main border cw-border transition"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Hủy ảnh mới</span>
                </button>
              )}
            </div>

            {selectedAvatarFile && (
              <p className="text-[11px] cw-text-primary font-medium truncate">
                Đã chọn: {selectedAvatarFile.name} ({formatFileSize(selectedAvatarFile.size)}) — Nhấn "Lưu thay đổi" để áp dụng.
              </p>
            )}

            {uploadingAvatar && (
              <div className="space-y-1 pt-1">
                <div className="flex items-center justify-between text-[11px] font-medium cw-text-primary">
                  <span>Đang tải ảnh đại diện lên...</span>
                  <span>{uploadProgress}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-blue-200 dark:bg-slate-700 overflow-hidden">
                  <div
                    className="h-full bg-blue-500 transition-all duration-150"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Biểu mẫu thông tin cá nhân */}
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold cw-text-secondary mb-1.5">
                Tên đăng nhập
              </label>
              <div className="relative">
                <User className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={user?.username || ''}
                  disabled
                  aria-label="Tên đăng nhập"
                  className="w-full cw-surface-secondary border cw-border rounded-xl py-2.5 pl-10 pr-4 cw-text-secondary text-sm cursor-not-allowed opacity-75"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold cw-text-secondary mb-1.5">
                Địa chỉ email
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={user?.email || ''}
                  disabled
                  aria-label="Địa chỉ email"
                  className="w-full cw-surface-secondary border cw-border rounded-xl py-2.5 pl-10 pr-4 cw-text-secondary text-sm cursor-not-allowed opacity-75"
                />
              </div>
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-display-name"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Tên hiển thị
            </label>
            <div className="relative">
              <Smile className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="profile-display-name"
                type="text"
                maxLength={50}
                value={formData.displayName}
                onChange={(e) =>
                  setFormData({ ...formData, displayName: e.target.value })
                }
                placeholder="Nhập tên hiển thị của bạn"
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-4 text-sm"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="profile-bio"
              className="block text-xs font-semibold cw-text-main mb-1.5"
            >
              Giới thiệu bản thân
            </label>
            <div className="relative">
              <FileText className="w-4 h-4 cw-text-secondary absolute left-3.5 top-3" />
              <textarea
                id="profile-bio"
                rows={3}
                maxLength={200}
                value={formData.bio}
                onChange={(e) => setFormData({ ...formData, bio: e.target.value })}
                placeholder="Chia sẻ đôi nét giới thiệu về bản thân bạn..."
                className="w-full cw-input rounded-xl py-2.5 pl-10 pr-4 text-sm resize-none leading-relaxed"
              />
            </div>
            <div className="flex justify-end mt-1">
              <span className="text-[11px] cw-text-secondary">
                {formData.bio.length}/200 ký tự
              </span>
            </div>
          </div>

          {/* Tùy chọn giao diện */}
          <div className="pt-2 border-t cw-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <span className="text-xs font-semibold cw-text-main block">
                Chế độ giao diện
              </span>
              <span className="text-[11px] cw-text-secondary">
                Tùy chỉnh màu sắc hiển thị theo sở thích của bạn
              </span>
            </div>
            <ThemeSwitcher variant="segmented" />
          </div>

          {/* Tùy chọn âm thanh thông báo & nhạc chuông */}
          <div className="pt-3 border-t cw-border space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-semibold cw-text-main block">
                  Âm thanh thông báo tổng thể
                </span>
                <span className="text-[11px] cw-text-secondary">
                  Bật hoặc tắt tất cả âm báo tin nhắn và cuộc gọi
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  const nextState = soundService.toggleSound();
                  setIsSoundEnabled(nextState);
                  if (!nextState) setIsPreviewingRingtone(false);
                }}
                className={`px-4 py-2 rounded-xl border cw-border transition flex items-center gap-2 text-xs font-medium cursor-pointer ${
                  isSoundEnabled
                    ? 'cw-soft-blue cw-text-primary'
                    : 'text-slate-500 bg-slate-100 dark:bg-slate-800'
                }`}
              >
                {isSoundEnabled ? (
                  <>
                    <Volume2 className="w-4 h-4 text-blue-500" />
                    <span>Đang bật âm thanh</span>
                  </>
                ) : (
                  <>
                    <VolumeX className="w-4 h-4 text-slate-400" />
                    <span>Đã tắt âm thanh</span>
                  </>
                )}
              </button>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-semibold cw-text-main block">
                  Nhạc chuông cuộc gọi đến (Piano)
                </span>
                <span className="text-[11px] cw-text-secondary">
                  Giai điệu Piano lãng mạn, lặp mượt khi có cuộc gọi đến
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!isSoundEnabled || !isRingtoneEnabled}
                  onClick={() => {
                    if (isPreviewingRingtone) {
                      soundService.stopCallRingtones();
                      setIsPreviewingRingtone(false);
                    } else {
                      soundService.playIncomingRingtone();
                      setIsPreviewingRingtone(true);
                    }
                  }}
                  className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 text-xs font-medium cw-text-main transition disabled:opacity-40 cursor-pointer"
                >
                  {isPreviewingRingtone ? 'Dừng nghe thử' : 'Nghe thử'}
                </button>
                <button
                  type="button"
                  disabled={!isSoundEnabled}
                  onClick={() => {
                    const nextState = soundService.toggleRingtone();
                    setIsRingtoneEnabled(nextState);
                    if (!nextState) setIsPreviewingRingtone(false);
                  }}
                  className={`px-3.5 py-2 rounded-xl border cw-border transition text-xs font-medium disabled:opacity-40 cursor-pointer ${
                    isRingtoneEnabled && isSoundEnabled
                      ? 'cw-soft-blue cw-text-primary'
                      : 'text-slate-500 bg-slate-100 dark:bg-slate-800'
                  }`}
                >
                  {isRingtoneEnabled ? 'Đang bật chuông' : 'Đã tắt chuông'}
                </button>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <span className="text-xs font-semibold cw-text-main block">
                  Âm lượng ({Math.round(soundVolume * 100)}%)
                </span>
                <span className="text-[11px] cw-text-secondary">
                  Điều chỉnh mức âm lượng nhạc chuông và tin nhắn
                </span>
              </div>
              <div className="flex items-center gap-3 w-full sm:w-52">
                <VolumeX className="w-3.5 h-3.5 cw-text-secondary shrink-0" />
                <input
                  type="range"
                  min="0"
                  max="1"
                  step="0.05"
                  value={soundVolume}
                  disabled={!isSoundEnabled}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    soundService.setVolume(val);
                    setSoundVolume(val);
                  }}
                  aria-label="Âm lượng thông báo"
                  className="w-full accent-blue-500 cursor-pointer disabled:opacity-40"
                />
                <Volume2 className="w-3.5 h-3.5 cw-text-secondary shrink-0" />
              </div>
            </div>
          </div>

          {/* Nút hành động */}
          <div className="flex items-center justify-end gap-3 pt-4 border-t cw-border">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="px-5 py-2.5 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 text-sm font-medium cw-text-main transition"
            >
              Quay lại cuộc trò chuyện
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-6 py-2.5 rounded-xl cw-btn-primary text-sm font-semibold shadow-md shadow-blue-500/20 flex items-center gap-2 disabled:opacity-50"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Đang lưu...</span>
                </>
              ) : (
                <span>Lưu thay đổi</span>
              )}
            </button>
          </div>
        </form>

        {/* Bảo mật tài khoản: Đổi mật khẩu hoặc Thiết lập mật khẩu cho Google-only */}
        <div className="cw-surface border cw-border rounded-3xl p-6 sm:p-8 cw-card-shadow space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex items-center justify-center shrink-0">
              <Lock className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-bold cw-text-main">Bảo mật tài khoản</h2>
              <p className="text-xs cw-text-secondary">
                {user?.hasPassword
                  ? 'Đổi mật khẩu định kỳ để bảo vệ tài khoản ChatWeb của bạn'
                  : 'Thiết lập mật khẩu ChatWeb để có thể đăng nhập bằng cả Google và mật khẩu'}
              </p>
            </div>
          </div>

          {pwdErrorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{pwdErrorMsg}</span>
            </div>
          )}

          {pwdSuccessMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{pwdSuccessMsg}</span>
            </div>
          )}

          {user?.hasPassword ? (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (pwdLoading) return;
                setPwdErrorMsg('');
                setPwdSuccessMsg('');

                if (!pwdForm.currentPassword) {
                  setPwdErrorMsg('Vui lòng nhập mật khẩu hiện tại.');
                  return;
                }
                if (
                  pwdForm.newPassword.length < 8 ||
                  !/[A-Z]/.test(pwdForm.newPassword) ||
                  !/[a-z]/.test(pwdForm.newPassword) ||
                  !/\d/.test(pwdForm.newPassword)
                ) {
                  setPwdErrorMsg(
                    'Mật khẩu mới phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường và chữ số.'
                  );
                  return;
                }
                if (pwdForm.newPassword !== pwdForm.confirmPassword) {
                  setPwdErrorMsg('Mật khẩu xác nhận không khớp.');
                  return;
                }

                setPwdLoading(true);
                try {
                  const data = await authService.changePassword({
                    currentPassword: pwdForm.currentPassword,
                    newPassword: pwdForm.newPassword,
                  });
                  setPwdSuccessMsg(data.message || 'Đổi mật khẩu thành công. Đang đăng xuất...');
                  setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
                  setTimeout(async () => {
                    await logout();
                    navigate('/login');
                  }, 1200);
                } catch (err) {
                  setPwdErrorMsg(
                    err.response?.data?.message || 'Không thể đổi mật khẩu. Vui lòng thử lại.'
                  );
                } finally {
                  setPwdLoading(false);
                }
              }}
              className="space-y-3"
            >
              <div>
                <label className="block text-xs font-semibold cw-text-main mb-1">
                  Mật khẩu hiện tại
                </label>
                <div className="relative">
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    value={pwdForm.currentPassword}
                    onChange={(e) =>
                      setPwdForm((p) => ({ ...p, currentPassword: e.target.value }))
                    }
                    placeholder="Nhập mật khẩu hiện tại"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwdFields((v) => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 cw-text-secondary p-1"
                    aria-label="Hiện/ẩn mật khẩu"
                  >
                    {showPwdFields ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold cw-text-main mb-1">
                    Mật khẩu mới
                  </label>
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    value={pwdForm.newPassword}
                    onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))}
                    placeholder="Tối thiểu 8 ký tự, Hoa/thường/số"
                    className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold cw-text-main mb-1">
                    Xác nhận mật khẩu mới
                  </label>
                  <input
                    type={showPwdFields ? 'text' : 'password'}
                    value={pwdForm.confirmPassword}
                    onChange={(e) =>
                      setPwdForm((p) => ({ ...p, confirmPassword: e.target.value }))
                    }
                    placeholder="Nhập lại mật khẩu mới"
                    className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={pwdLoading}
                className="px-5 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                {pwdLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>{pwdLoading ? 'Đang cập nhật...' : 'Đổi mật khẩu'}</span>
              </button>
            </form>
          ) : (
            <div className="space-y-4">
              <div className="p-3 rounded-xl cw-surface-secondary border cw-border text-xs cw-text-secondary">
                Tài khoản này đang dùng <strong>Google Login</strong> và chưa có mật khẩu cục bộ. Để thiết lập mật khẩu ChatWeb, vui lòng xác minh quyền sở hữu email <strong>{user?.email}</strong> qua mã OTP 6 chữ số.
              </div>

              {!setPwdChallengeId ? (
                <div className="space-y-3">
                  <TurnstileWidget
                    onToken={(t) => setSetPwdTurnstileToken(t)}
                    resetTrigger={setPwdTurnstileReset}
                  />
                  <button
                    type="button"
                    disabled={pwdLoading || setPwdCooldown > 0}
                    onClick={async () => {
                      if (pwdLoading) return;
                      setPwdErrorMsg('');
                      setPwdSuccessMsg('');
                      if (import.meta.env.VITE_TURNSTILE_SITE_KEY && !setPwdTurnstileToken) {
                        setPwdErrorMsg('Vui lòng hoàn thành xác minh bảo mật trước.');
                        return;
                      }
                      setPwdLoading(true);
                      try {
                        const data = await authService.requestSetPasswordOtp({
                          turnstileToken: setPwdTurnstileToken,
                        });
                        setSetPwdChallengeId(data.challengeId);
                        setSetPwdCooldown(60);
                        setPwdSuccessMsg(data.message || 'Đã gửi mã OTP tới email của bạn.');
                      } catch (err) {
                        setPwdErrorMsg(
                          err.response?.data?.message || 'Không thể gửi mã OTP lúc này.'
                        );
                      } finally {
                        setPwdLoading(false);
                        setSetPwdTurnstileReset((c) => c + 1);
                      }
                    }}
                    className="px-4 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    {pwdLoading ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Mail className="w-4 h-4" />
                    )}
                    <span>
                      {setPwdCooldown > 0
                        ? `Gửi lại OTP (${setPwdCooldown}s)`
                        : 'Thiết lập mật khẩu ChatWeb (Gửi OTP)'}
                    </span>
                  </button>
                </div>
              ) : (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (pwdLoading) return;
                    setPwdErrorMsg('');
                    setPwdSuccessMsg('');
                    if (!/^\d{6}$/.test(setPwdOtp)) {
                      setPwdErrorMsg('Vui lòng nhập đủ 6 chữ số OTP.');
                      return;
                    }
                    if (
                      pwdForm.newPassword.length < 8 ||
                      !/[A-Z]/.test(pwdForm.newPassword) ||
                      !/[a-z]/.test(pwdForm.newPassword) ||
                      !/\d/.test(pwdForm.newPassword)
                    ) {
                      setPwdErrorMsg(
                        'Mật khẩu mới phải có ít nhất 8 ký tự, gồm chữ hoa, chữ thường và chữ số.'
                      );
                      return;
                    }
                    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
                      setPwdErrorMsg('Mật khẩu xác nhận không khớp.');
                      return;
                    }
                    setPwdLoading(true);
                    try {
                      const data = await authService.confirmSetPassword({
                        challengeId: setPwdChallengeId,
                        otp: setPwdOtp,
                        newPassword: pwdForm.newPassword,
                      });
                      setPwdSuccessMsg(
                        data.message || 'Thiết lập mật khẩu thành công. Đang đăng xuất...'
                      );
                      setTimeout(async () => {
                        await logout();
                        navigate('/login');
                      }, 1200);
                    } catch (err) {
                      setPwdErrorMsg(
                        err.response?.data?.message || 'Không thể thiết lập mật khẩu.'
                      );
                    } finally {
                      setPwdLoading(false);
                    }
                  }}
                  className="space-y-3"
                >
                  <OtpCodeInput value={setPwdOtp} onChange={setSetPwdOtp} disabled={pwdLoading} />
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type={showPwdFields ? 'text' : 'password'}
                      value={pwdForm.newPassword}
                      onChange={(e) => setPwdForm((p) => ({ ...p, newPassword: e.target.value }))}
                      placeholder="Mật khẩu mới (8+ ký tự, Hoa/thường/số)"
                      className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                    />
                    <input
                      type={showPwdFields ? 'text' : 'password'}
                      value={pwdForm.confirmPassword}
                      onChange={(e) =>
                        setPwdForm((p) => ({ ...p, confirmPassword: e.target.value }))
                      }
                      placeholder="Xác nhận mật khẩu mới"
                      className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                    />
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="submit"
                      disabled={pwdLoading}
                      className="px-4 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                    >
                      {pwdLoading ? 'Đang lưu...' : 'Xác nhận thiết lập mật khẩu'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowPwdFields((v) => !v)}
                      className="px-3 py-2.5 rounded-xl border cw-border text-xs cw-text-secondary cursor-pointer"
                    >
                      {showPwdFields ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSetPwdChallengeId('');
                        setSetPwdOtp('');
                      }}
                      className="px-3 py-2.5 rounded-xl border cw-border text-xs cw-text-secondary cursor-pointer"
                    >
                      Hủy
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </div>

        {/* Liên kết & Hủy liên kết tài khoản Google */}
        <div className="cw-surface border cw-border rounded-3xl p-6 sm:p-8 cw-card-shadow space-y-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold cw-text-main">Liên kết tài khoản Google</h2>
                <p className="text-xs cw-text-secondary">
                  Đăng nhập nhanh bằng Google sau khi đã xác thực lại mật khẩu ChatWeb
                </p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold shrink-0 ${
                user?.isGoogleLinked
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'bg-slate-500/15 cw-text-secondary'
              }`}
            >
              {user?.isGoogleLinked ? 'Đã liên kết' : 'Chưa liên kết'}
            </span>
          </div>

          {googleErrorMsg && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{googleErrorMsg}</span>
            </div>
          )}

          {googleStatusMsg && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
              <Check className="w-4 h-4 shrink-0" />
              <span>{googleStatusMsg}</span>
            </div>
          )}

          {user?.isGoogleLinked && !user?.hasPassword ? (
            <p className="text-xs cw-text-secondary leading-relaxed">
              Tài khoản này được tạo trực tiếp bằng Google và chưa có mật khẩu cục bộ nên không thể hủy liên kết Google.
            </p>
          ) : (
            <div className="space-y-3">
              <div>
                <label className="block text-xs font-semibold cw-text-main mb-1.5">
                  Mật khẩu ChatWeb hiện tại (bắt buộc để xác thực)
                </label>
                <input
                  type="password"
                  value={googlePassword}
                  onChange={(e) => setGooglePassword(e.target.value)}
                  placeholder="Nhập mật khẩu hiện tại..."
                  className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface-secondary text-sm cw-text-main"
                />
              </div>

              {user?.isGoogleLinked ? (
                <button
                  type="button"
                  disabled={googleActionLoading}
                  onClick={async () => {
                    setGoogleErrorMsg('');
                    setGoogleStatusMsg('');
                    if (!googlePassword) {
                      setGoogleErrorMsg('Vui lòng nhập mật khẩu hiện tại để xác nhận hủy liên kết.');
                      return;
                    }
                    setGoogleActionLoading(true);
                    try {
                      const data = await authService.unlinkGoogle({ currentPassword: googlePassword });
                      if (data.user) syncUser(data.user);
                      setGooglePassword('');
                      setGoogleStatusMsg(data.message || 'Đã hủy liên kết Google.');
                    } catch (err) {
                      setGoogleErrorMsg(
                        err.response?.data?.message || 'Không thể hủy liên kết tài khoản Google.'
                      );
                    } finally {
                      setGoogleActionLoading(false);
                    }
                  }}
                  className="px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
                >
                  <Unlink className="w-4 h-4" />
                  <span>{googleActionLoading ? 'Đang xử lý...' : 'Hủy liên kết Google'}</span>
                </button>
              ) : (
                <div className="space-y-2">
                  <div className="text-xs cw-text-secondary flex items-center gap-1.5">
                    <Link2 className="w-3.5 h-3.5" />
                    <span>Nhập mật khẩu phía trên rồi bấm nút Google bên dưới để liên kết:</span>
                  </div>
                  <GoogleSignInButton
                    text="signin_with"
                    disabled={googleActionLoading || !googlePassword}
                    loading={googleActionLoading}
                    onError={(msg) => setGoogleErrorMsg(msg)}
                    onCredential={async (idToken) => {
                      setGoogleErrorMsg('');
                      setGoogleStatusMsg('');
                      if (!googlePassword) {
                        setGoogleErrorMsg('Vui lòng nhập mật khẩu hiện tại trước khi liên kết Google.');
                        return;
                      }
                      setGoogleActionLoading(true);
                      try {
                        const data = await authService.linkGoogle({
                          idToken,
                          currentPassword: googlePassword,
                        });
                        if (data.user) syncUser(data.user);
                        setGooglePassword('');
                        setGoogleStatusMsg(data.message || 'Đã liên kết Google thành công.');
                      } catch (err) {
                        setGoogleErrorMsg(
                          err.response?.data?.message || 'Không thể liên kết tài khoản Google.'
                        );
                      } finally {
                        setGoogleActionLoading(false);
                      }
                    }}
                  />
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
