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
import WallpaperPickerModal from '../components/WallpaperPickerModal';
import { WALLPAPER_PRESETS, resolveWallpaperConfig } from '../utils/wallpapers';
import { RINGTONES, DEFAULT_RINGTONE_ID, getRingtoneById } from '../config/ringtones';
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
  Palette,
  AlertTriangle,
  CheckCircle2,
  Image as ImageIcon,
  Music,
  Play,
  Pause,
  RotateCcw,
  MessageSquare,
} from 'lucide-react';

const PROFILE_TABS = [
  { id: 'personal', label: 'Thông tin cá nhân', mobileLabel: 'Cá nhân', icon: User },
  { id: 'security', label: 'Bảo mật tài khoản', mobileLabel: 'Bảo mật', icon: Lock },
  { id: 'linked', label: 'Tài khoản liên kết', mobileLabel: 'Liên kết', icon: Link2 },
  { id: 'appearance', label: 'Giao diện & Thông báo', mobileLabel: 'Giao diện', icon: Palette },
  { id: 'chat', label: 'Tùy chỉnh trò chuyện', mobileLabel: 'Trò chuyện', icon: MessageSquare },
];

export default function Profile() {
  const { user, updateProfile, syncUser, logout } = useAuth();
  const navigate = useNavigate();
  const avatarInputRef = useRef(null);
  const contentScrollRef = useRef(null);

  const [activeTab, setActiveTab] = useState('personal');
  const [showWallpaperModal, setShowWallpaperModal] = useState(false);

  useEffect(() => {
    contentScrollRef.current?.scrollTo({ top: 0 });
    soundService.stopPreview();
  }, [activeTab]);

  // Google Link / Unlink state
  const [googlePassword, setGooglePassword] = useState('');
  const [googleActionLoading, setGoogleActionLoading] = useState(false);
  const [googleStatusMsg, setGoogleStatusMsg] = useState('');
  const [googleErrorMsg, setGoogleErrorMsg] = useState('');

  // Bảo mật: Đổi mật khẩu / Thiết lập mật khẩu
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

  // Bảo mật: Email khôi phục (Liên kết / Đổi / Hủy liên kết)
  const [emailFormOpen, setEmailFormOpen] = useState(false);
  const [targetEmail, setTargetEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [emailGoogleToken, setEmailGoogleToken] = useState('');
  const [emailTurnstileToken, setEmailTurnstileToken] = useState('');
  const [emailTurnstileReset, setEmailTurnstileReset] = useState(0);
  const [emailChallengeId, setEmailChallengeId] = useState('');
  const [emailOtp, setEmailOtp] = useState('');
  const [emailCooldown, setEmailCooldown] = useState(0);
  const [emailLoading, setEmailLoading] = useState(false);
  const [emailErrorMsg, setEmailErrorMsg] = useState('');
  const [emailSuccessMsg, setEmailSuccessMsg] = useState('');
  const [showUnlinkEmailBox, setShowUnlinkEmailBox] = useState(false);
  const [unlinkEmailPassword, setUnlinkEmailPassword] = useState('');

  // Thông tin cá nhân
  const [formData, setFormData] = useState({
    displayName: user?.displayName || '',
    bio: user?.bio || '',
  });

  const [selectedAvatarFile, setSelectedAvatarFile] = useState(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [successMsg, setSuccessMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  // Giao diện & Âm thanh (Tách rõ 3 trạng thái: savedRingtoneId / draftRingtoneId / previewingRingtoneId)
  const [isSoundEnabled, setIsSoundEnabled] = useState(() => soundService.isSoundEnabled());
  const [isRingtoneEnabled, setIsRingtoneEnabled] = useState(() => soundService.isRingtoneEnabled());
  const [soundVolume, setSoundVolume] = useState(() => soundService.getVolume());
  const savedRingtoneId =
    user?.chatSettings?.incomingRingtone || soundService.getSelectedRingtoneId();
  const [draftRingtoneId, setDraftRingtoneId] = useState(() => savedRingtoneId);
  const [previewingRingtoneId, setPreviewingRingtoneId] = useState(null);
  const [ringtoneSaving, setRingtoneSaving] = useState(false);
  const [ringtoneStatusMsg, setRingtoneStatusMsg] = useState('');
  const [ringtoneErrorMsg, setRingtoneErrorMsg] = useState('');
  const isRingtoneDirty = draftRingtoneId !== savedRingtoneId;

  useEffect(() => {
    soundService.syncFromUser(user);
    if (user?.chatSettings?.incomingRingtone) {
      setDraftRingtoneId(user.chatSettings.incomingRingtone);
    }
  }, [user?.chatSettings?.incomingRingtone]);

  useEffect(() => {
    const unsubscribe = soundService.subscribe((_, state) => {
      if (state) {
        setIsSoundEnabled(state.soundEnabled);
        setIsRingtoneEnabled(state.ringtoneEnabled);
        setSoundVolume(state.volume);
        setPreviewingRingtoneId(state.previewingRingtoneId || null);
      }
    });
    return () => {
      unsubscribe();
      soundService.stopPreview();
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

  useEffect(() => {
    if (emailCooldown <= 0) return undefined;
    const t = setInterval(() => {
      setEmailCooldown((s) => (s <= 1 ? 0 : s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [emailCooldown]);

  const emailStatus = !user?.email
    ? 'unlinked'
    : user.emailVerified
      ? 'verified'
      : 'pending';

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

  const handleRequestEmailOtp = async (overrideGoogleToken = '') => {
    if (emailLoading) return;
    setEmailErrorMsg('');
    setEmailSuccessMsg('');

    const normalized = targetEmail.trim().toLowerCase();
    if (!normalized || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setEmailErrorMsg('Vui lòng nhập địa chỉ email hợp lệ.');
      return;
    }

    const googleTokenToUse = overrideGoogleToken || emailGoogleToken;
    if (user?.hasPassword && !emailCurrentPassword) {
      setEmailErrorMsg('Vui lòng nhập mật khẩu hiện tại để xác thực.');
      return;
    }
    if (!user?.hasPassword && user?.isGoogleLinked && !googleTokenToUse) {
      setEmailErrorMsg('Vui lòng bấm nút Google bên dưới để xác thực lại tài khoản.');
      return;
    }
    if (import.meta.env.VITE_TURNSTILE_SITE_KEY && !emailTurnstileToken) {
      setEmailErrorMsg('Vui lòng hoàn thành xác minh bảo mật trước khi gửi OTP.');
      return;
    }

    setEmailLoading(true);
    try {
      const data = await authService.requestEmailLinkOtp({
        email: normalized,
        currentPassword: emailCurrentPassword,
        googleIdToken: googleTokenToUse,
        turnstileToken: emailTurnstileToken,
      });
      setEmailChallengeId(data.challengeId);
      setEmailOtp('');
      setEmailCooldown(60);
      setEmailSuccessMsg(data.message || 'Đã gửi mã OTP 6 chữ số tới email của bạn.');
    } catch (err) {
      setEmailErrorMsg(
        err.response?.data?.message || 'Không thể gửi mã OTP xác minh email.'
      );
      if (err.response?.data?.retryAfterSeconds) {
        setEmailCooldown(Number(err.response.data.retryAfterSeconds));
      }
    } finally {
      setEmailLoading(false);
      setEmailTurnstileReset((c) => c + 1);
    }
  };

  const handleConfirmEmailOtp = async (e) => {
    e.preventDefault();
    if (emailLoading) return;
    setEmailErrorMsg('');
    setEmailSuccessMsg('');

    if (!/^\d{6}$/.test(emailOtp)) {
      setEmailErrorMsg('Vui lòng nhập đủ 6 chữ số OTP.');
      return;
    }

    setEmailLoading(true);
    try {
      const data = await authService.confirmEmailLinkOtp({
        challengeId: emailChallengeId,
        otp: emailOtp,
      });
      if (data.token && localStorage.getItem('token')) {
        localStorage.setItem('token', data.token);
      }
      if (data.user) syncUser(data.user);
      setEmailSuccessMsg(data.message || 'Đã liên kết và xác minh email thành công.');
      setEmailChallengeId('');
      setEmailOtp('');
      setEmailCurrentPassword('');
      setEmailGoogleToken('');
      setEmailFormOpen(false);
    } catch (err) {
      setEmailErrorMsg(err.response?.data?.message || 'Mã OTP không chính xác hoặc đã hết hạn.');
    } finally {
      setEmailLoading(false);
    }
  };

  const handleUnlinkEmail = async () => {
    if (emailLoading) return;
    setEmailErrorMsg('');
    setEmailSuccessMsg('');

    if (!unlinkEmailPassword) {
      setEmailErrorMsg('Vui lòng nhập mật khẩu hiện tại để xác nhận hủy liên kết email.');
      return;
    }

    setEmailLoading(true);
    try {
      const data = await authService.unlinkEmail({ currentPassword: unlinkEmailPassword });
      if (data.token && localStorage.getItem('token')) {
        localStorage.setItem('token', data.token);
      }
      if (data.user) syncUser(data.user);
      setShowUnlinkEmailBox(false);
      setUnlinkEmailPassword('');
      setEmailSuccessMsg(data.message || 'Đã hủy liên kết email khôi phục.');
    } catch (err) {
      setEmailErrorMsg(
        err.response?.data?.message || 'Không thể hủy liên kết email khôi phục.'
      );
    } finally {
      setEmailLoading(false);
    }
  };

  const defaultWallpaper = resolveWallpaperConfig(user, null);
  const defaultPresetInfo =
    defaultWallpaper?.type === 'preset'
      ? WALLPAPER_PRESETS.find((p) => p.id === defaultWallpaper.value)
      : null;

  return (
    <div className="h-screen h-[100dvh] w-full max-w-full overflow-hidden cw-bg-app cw-text-main flex flex-col lg:p-5 xl:p-6">
      <div className="w-full max-w-6xl mx-auto flex-1 min-h-0 flex flex-col cw-surface lg:border cw-border lg:rounded-3xl lg:cw-card-shadow overflow-hidden">
        {/* Header cố định phía trên */}
        <header className="shrink-0 px-4 py-3 sm:px-6 sm:py-3.5 border-b cw-border flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => navigate('/')}
            className="inline-flex items-center gap-1.5 sm:gap-2 text-xs sm:text-sm font-medium cw-text-secondary hover:cw-text-main px-2.5 sm:px-3 py-2 rounded-xl hover:bg-blue-500/10 transition shrink-0"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span className="hidden sm:inline">Quay lại cuộc trò chuyện</span>
            <span className="sm:hidden">Quay lại</span>
          </button>

          <h1 className="text-sm sm:text-base lg:text-lg font-bold cw-text-main truncate">
            Hồ sơ & Cài đặt tài khoản
          </h1>

          <div className="shrink-0">
            <ThemeSwitcher />
          </div>
        </header>

        {/* Khu vực thân cố định: Sidebar trái + Nội dung cuộn độc lập bên phải */}
        <div className="flex-1 min-h-0 flex flex-col lg:grid lg:grid-cols-12 overflow-hidden">
          {/* Sidebar cố định trên Desktop / Tab bar gọn trên Mobile */}
          <aside className="shrink-0 lg:col-span-4 xl:col-span-3 lg:min-h-0 lg:overflow-y-auto cw-surface-secondary/45 border-b lg:border-b-0 lg:border-r cw-border p-3.5 sm:p-5 flex flex-col gap-4">
            {/* Thông tin user gắn liền vào sidebar */}
            <div className="flex lg:flex-col items-center lg:text-center gap-3 pb-3.5 border-b cw-border">
              <Avatar
                src={avatarPreviewUrl || user?.avatarUrl}
                name={formData.displayName || user?.displayName || user?.username}
                size="lg"
              />
              <div className="min-w-0 flex-1 lg:w-full space-y-1">
                <h2 className="text-sm sm:text-base font-bold cw-text-main truncate">
                  {user?.displayName || user?.username}
                </h2>
                <p className="text-xs cw-text-primary font-medium truncate">@{user?.username}</p>
                <div className="flex flex-wrap lg:justify-center items-center gap-1.5 pt-0.5">
                  {emailStatus === 'verified' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                      <CheckCircle2 className="w-3 h-3" />
                      Đã xác minh email
                    </span>
                  )}
                  {emailStatus === 'pending' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                      <AlertTriangle className="w-3 h-3" />
                      Chờ xác minh
                    </span>
                  )}
                  {emailStatus === 'unlinked' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                      <AlertCircle className="w-3 h-3" />
                      Chưa liên kết email
                    </span>
                  )}
                  {user?.isGoogleLinked && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold cw-soft-blue cw-text-primary">
                      <ShieldCheck className="w-3 h-3" />
                      Google
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Menu tab Desktop (Sidebar dọc) & Mobile (5 tab gọn nhẹ, đủ vùng chạm 44x44px) */}
            <nav
              aria-label="Danh mục cài đặt hồ sơ"
              className="grid grid-cols-5 gap-1 lg:flex lg:flex-col lg:gap-1.5"
            >
              {PROFILE_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`relative flex flex-col lg:flex-row items-center justify-center lg:justify-start gap-1 lg:gap-3 min-h-[48px] lg:min-h-0 px-1.5 py-2 lg:px-3.5 lg:py-2.5 rounded-xl text-[11px] lg:text-sm font-semibold transition text-center lg:text-left cursor-pointer ${
                      isActive
                        ? 'cw-btn-primary shadow-xs'
                        : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="lg:hidden truncate max-w-full leading-tight">
                      {tab.mobileLabel}
                    </span>
                    <span className="hidden lg:inline truncate">{tab.label}</span>
                    {tab.id === 'security' && emailStatus !== 'verified' && (
                      <span
                        className={`absolute top-1.5 right-1.5 lg:static lg:ml-auto w-2 h-2 rounded-full shrink-0 ${
                          isActive ? 'bg-white' : 'bg-amber-500'
                        }`}
                        title="Cần liên kết/xác minh email khôi phục"
                      />
                    )}
                  </button>
                );
              })}
            </nav>

            {emailStatus !== 'verified' && (
              <button
                type="button"
                onClick={() => {
                  setActiveTab('security');
                  setEmailFormOpen(true);
                  if (user?.email) setTargetEmail(user.email);
                }}
                className="hidden lg:flex items-center justify-center gap-1.5 mt-auto px-3 py-2.5 rounded-xl cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white text-xs font-semibold transition"
              >
                <Mail className="w-3.5 h-3.5" />
                <span>{emailStatus === 'pending' ? 'Xác minh email ngay' : 'Liên kết email ngay'}</span>
              </button>
            )}
          </aside>

          {/* Cột phải: Vùng cuộn nội dung duy nhất */}
          <main
            ref={contentScrollRef}
            className="flex-1 min-h-0 min-w-0 lg:col-span-8 xl:col-span-9 overflow-y-auto overscroll-contain p-4 sm:p-6 lg:p-8 pb-[max(1.75rem,env(safe-area-inset-bottom))]"
          >
            <div className="w-full max-w-2xl mx-auto space-y-6">
            {/* TAB 1: THÔNG TIN CÁ NHÂN */}
            {activeTab === 'personal' && (
              <div className="space-y-6">
                <div>
                  <h2 className="text-base font-bold cw-text-main">Thông tin cá nhân</h2>
                  <p className="text-xs cw-text-secondary mt-0.5">
                    Cập nhật ảnh đại diện, tên hiển thị và tiểu sử công khai của bạn
                  </p>
                </div>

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
                        Đã chọn: {selectedAvatarFile.name} ({formatFileSize(selectedAvatarFile.size)}) — Nhấn &quot;Lưu thay đổi&quot; để áp dụng.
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
                        Email khôi phục
                      </label>
                      <div className="relative">
                        <Mail className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={user?.email || 'Chưa liên kết email'}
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

                  <div className="flex flex-wrap items-center justify-end gap-3 pt-4 border-t cw-border">
                    <button
                      type="button"
                      onClick={() => navigate('/')}
                      className="px-5 py-2.5 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 text-sm font-medium cw-text-main transition"
                    >
                      Hủy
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
              </div>
            )}

            {/* TAB 2: BẢO MẬT TÀI KHOẢN (Email khôi phục + Mật khẩu) */}
            {activeTab === 'security' && (
              <div className="space-y-5">
                {/* Card Email khôi phục */}
                <div className="rounded-2xl border cw-border cw-surface-secondary/25 p-5 sm:p-6 space-y-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex items-center justify-center shrink-0">
                        <Mail className="w-5 h-5" />
                      </div>
                      <div>
                        <h2 className="text-base font-bold cw-text-main">Email khôi phục</h2>
                        <p className="text-xs cw-text-secondary">
                          Quản lý email dùng để nhận mã OTP khôi phục mật khẩu
                        </p>
                      </div>
                    </div>

                    {emailStatus === 'verified' && (
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                        Đã xác minh email
                      </span>
                    )}
                    {emailStatus === 'pending' && (
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-amber-500/15 text-amber-600 dark:text-amber-400">
                        Đang chờ xác minh
                      </span>
                    )}
                    {emailStatus === 'unlinked' && (
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                        Chưa liên kết email
                      </span>
                    )}
                  </div>

                  {emailStatus !== 'verified' && (
                    <div className="p-3.5 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs flex items-start gap-2.5 leading-relaxed">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                      <span>
                        <strong>Hãy liên kết email để có thể khôi phục mật khẩu khi quên.</strong>{' '}
                        {emailStatus === 'pending'
                          ? `Email hiện tại (${user?.email}) chưa được xác minh OTP nên chưa thể dùng để khôi phục mật khẩu.`
                          : 'Nếu quên mật khẩu khi chưa có email xác minh và chưa liên kết Google, bạn sẽ không thể khôi phục bằng OTP.'}
                      </span>
                    </div>
                  )}

                  {emailErrorMsg && (
                    <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" />
                      <span>{emailErrorMsg}</span>
                    </div>
                  )}

                  {emailSuccessMsg && (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
                      <Check className="w-4 h-4 shrink-0" />
                      <span>{emailSuccessMsg}</span>
                    </div>
                  )}

                  {user?.email && (
                    <div className="p-3.5 rounded-2xl cw-surface-secondary border cw-border flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-[11px] cw-text-secondary">Email hiện tại</p>
                        <p className="text-sm font-semibold cw-text-main truncate">{user.email}</p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setEmailFormOpen((v) => !v);
                            setShowUnlinkEmailBox(false);
                            setEmailErrorMsg('');
                            setEmailSuccessMsg('');
                            if (!targetEmail && user?.email && !user.emailVerified) {
                              setTargetEmail(user.email);
                            }
                          }}
                          className="px-3.5 py-2 rounded-xl cw-soft-blue cw-text-primary text-xs font-semibold hover:bg-blue-600 hover:text-white transition"
                        >
                          {emailStatus === 'pending' ? 'Xác minh / Đổi email' : 'Đổi email'}
                        </button>
                        {user?.hasPassword && user?.isGoogleLinked ? (
                          <button
                            type="button"
                            onClick={() => {
                              setShowUnlinkEmailBox((v) => !v);
                              setEmailFormOpen(false);
                              setEmailErrorMsg('');
                            }}
                            className="px-3.5 py-2 rounded-xl border cw-border cw-surface hover:bg-rose-500/10 text-rose-500 text-xs font-semibold transition"
                          >
                            Hủy liên kết
                          </button>
                        ) : (
                          <span
                            className="text-[11px] cw-text-secondary"
                            title="Cần có ít nhất 1 phương án khôi phục/đăng nhập dự phòng"
                          >
                            (Không thể gỡ phương án khôi phục duy nhất)
                          </span>
                        )}
                      </div>
                    </div>
                  )}

                  {!user?.email && !emailFormOpen && (
                    <button
                      type="button"
                      onClick={() => {
                        setEmailFormOpen(true);
                        setEmailErrorMsg('');
                        setEmailSuccessMsg('');
                      }}
                      className="px-4 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold inline-flex items-center gap-2"
                    >
                      <Mail className="w-4 h-4" />
                      <span>Liên kết email khôi phục</span>
                    </button>
                  )}

                  {showUnlinkEmailBox && (
                    <div className="p-4 rounded-2xl border border-rose-500/30 bg-rose-500/5 space-y-3">
                      <p className="text-xs text-rose-600 dark:text-rose-300 leading-relaxed">
                        <strong>Cảnh báo:</strong> Sau khi hủy liên kết email, bạn sẽ không thể dùng OTP qua email để đặt lại mật khẩu (chỉ còn đăng nhập Google hoặc mật khẩu hiện tại). Các phiên đăng nhập khác cũng sẽ bị đăng xuất.
                      </p>
                      <input
                        type="password"
                        value={unlinkEmailPassword}
                        onChange={(e) => setUnlinkEmailPassword(e.target.value)}
                        placeholder="Nhập mật khẩu hiện tại để xác nhận..."
                        className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface text-sm cw-text-main"
                      />
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={emailLoading}
                          onClick={handleUnlinkEmail}
                          className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold disabled:opacity-50"
                        >
                          {emailLoading ? 'Đang xử lý...' : 'Xác nhận hủy liên kết email'}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowUnlinkEmailBox(false);
                            setUnlinkEmailPassword('');
                          }}
                          className="px-3.5 py-2 rounded-xl border cw-border text-xs cw-text-secondary"
                        >
                          Hủy
                        </button>
                      </div>
                    </div>
                  )}

                  {emailFormOpen && (
                    <div className="p-4 rounded-2xl cw-surface-secondary border cw-border space-y-3.5">
                      {!emailChallengeId ? (
                        <>
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                              <label className="block text-xs font-semibold cw-text-main mb-1">
                                Email muốn liên kết
                              </label>
                              <input
                                type="email"
                                value={targetEmail}
                                onChange={(e) => setTargetEmail(e.target.value)}
                                placeholder="ban@example.com"
                                className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface text-sm cw-text-main"
                              />
                            </div>
                            {user?.hasPassword && (
                              <div>
                                <label className="block text-xs font-semibold cw-text-main mb-1">
                                  Mật khẩu hiện tại (xác thực)
                                </label>
                                <input
                                  type="password"
                                  value={emailCurrentPassword}
                                  onChange={(e) => setEmailCurrentPassword(e.target.value)}
                                  placeholder="Nhập mật khẩu hiện tại"
                                  className="w-full px-3.5 py-2.5 rounded-xl border cw-border cw-surface text-sm cw-text-main"
                                />
                              </div>
                            )}
                          </div>

                          {!user?.hasPassword && user?.isGoogleLinked && (
                            <div className="space-y-1.5">
                              <p className="text-xs cw-text-secondary">
                                Xác thực lại bằng tài khoản Google đã liên kết:
                              </p>
                              <GoogleSignInButton
                                text="signin_with"
                                disabled={emailLoading}
                                loading={emailLoading}
                                onError={(msg) => setEmailErrorMsg(msg)}
                                onCredential={(tok) => {
                                  setEmailGoogleToken(tok);
                                  handleRequestEmailOtp(tok);
                                }}
                              />
                            </div>
                          )}

                          <TurnstileWidget
                            onToken={(t) => setEmailTurnstileToken(t)}
                            resetTrigger={emailTurnstileReset}
                          />

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={emailLoading || emailCooldown > 0}
                              onClick={() => handleRequestEmailOtp()}
                              className="px-4 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50"
                            >
                              {emailLoading ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Mail className="w-4 h-4" />
                              )}
                              <span>
                                {emailCooldown > 0
                                  ? `Gửi lại OTP (${emailCooldown}s)`
                                  : 'Gửi mã OTP xác minh'}
                              </span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEmailFormOpen(false);
                                setEmailErrorMsg('');
                              }}
                              className="px-3.5 py-2.5 rounded-xl border cw-border text-xs cw-text-secondary"
                            >
                              Hủy
                            </button>
                          </div>
                        </>
                      ) : (
                        <form onSubmit={handleConfirmEmailOtp} className="space-y-3">
                          <p className="text-xs cw-text-secondary">
                            Nhập mã OTP 6 chữ số đã gửi tới <strong>{targetEmail}</strong>:
                          </p>
                          <OtpCodeInput value={emailOtp} onChange={setEmailOtp} disabled={emailLoading} />
                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="submit"
                              disabled={emailLoading}
                              className="px-4 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold disabled:opacity-50"
                            >
                              {emailLoading ? 'Đang xác minh...' : 'Xác nhận liên kết email'}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEmailChallengeId('');
                                setEmailOtp('');
                              }}
                              className="px-3.5 py-2.5 rounded-xl border cw-border text-xs cw-text-secondary"
                            >
                              Nhập lại email
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  )}
                </div>

                {/* Card Đổi mật khẩu / Thiết lập mật khẩu */}
                <div className="rounded-2xl border cw-border cw-surface-secondary/25 p-5 sm:p-6 space-y-4">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex items-center justify-center shrink-0">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold cw-text-main">Mật khẩu đăng nhập</h2>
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
                        Tài khoản này đang dùng <strong>Google Login</strong> và chưa có mật khẩu cục bộ. Để thiết lập mật khẩu ChatWeb, vui lòng xác minh quyền sở hữu email{' '}
                        <strong>{user?.email || 'đã liên kết'}</strong> qua mã OTP 6 chữ số.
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
              </div>
            )}

            {/* TAB 3: TÀI KHOẢN LIÊN KẾT (GOOGLE) */}
            {activeTab === 'linked' && (
              <div className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex items-center justify-center shrink-0">
                      <ShieldCheck className="w-5 h-5" />
                    </div>
                    <div>
                      <h2 className="text-base font-bold cw-text-main">Liên kết tài khoản Google</h2>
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
                    Tài khoản này được tạo trực tiếp bằng Google và chưa có mật khẩu cục bộ nên không thể hủy liên kết Google. Bạn có thể thiết lập mật khẩu tại mục <strong>Bảo mật tài khoản</strong>.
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
            )}

            {/* TAB 4: GIAO DIỆN & THÔNG BÁO */}
            {activeTab === 'appearance' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-base font-bold cw-text-main">Giao diện & Thông báo</h2>
                  <p className="text-xs cw-text-secondary mt-0.5">
                    Tùy chỉnh chế độ sáng/tối và âm thanh thông báo cuộc gọi, tin nhắn
                  </p>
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
                <div className="pt-4 border-t cw-border space-y-4">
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
                      }}
                      className={`px-4 py-2 rounded-xl border cw-border transition flex items-center gap-2 text-xs font-medium cursor-pointer self-start sm:self-auto ${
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
                        Âm thanh cuộc gọi đến
                      </span>
                      <span className="text-[11px] cw-text-secondary">
                        Đang áp dụng: <strong>{getRingtoneById(savedRingtoneId).name}</strong>
                        {isRingtoneDirty && (
                          <span className="ml-1.5 text-amber-600 dark:text-amber-400 font-medium">
                            • Đã chọn tạm: {getRingtoneById(draftRingtoneId).name} (chưa lưu)
                          </span>
                        )}
                      </span>
                    </div>
                    <button
                      type="button"
                      disabled={!isSoundEnabled}
                      onClick={() => {
                        const nextState = soundService.toggleRingtone();
                        setIsRingtoneEnabled(nextState);
                      }}
                      className={`px-3.5 py-2 rounded-xl border cw-border transition text-xs font-medium disabled:opacity-40 cursor-pointer self-start sm:self-auto ${
                        isRingtoneEnabled && isSoundEnabled
                          ? 'cw-soft-blue cw-text-primary'
                          : 'text-slate-500 bg-slate-100 dark:bg-slate-800'
                      }`}
                    >
                      {isRingtoneEnabled ? 'Đang bật chuông' : 'Đã tắt chuông'}
                    </button>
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

                  {/* Mục lựa chọn Nhạc chuông cuộc gọi đến */}
                  <div className="pt-4 border-t cw-border space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <span className="text-xs font-semibold cw-text-main flex items-center gap-1.5">
                          <Music className="w-4 h-4 cw-text-primary" />
                          <span>Nhạc chuông cuộc gọi đến</span>
                        </span>
                        <span className="text-[11px] cw-text-secondary">
                          Bấm chọn để chuẩn bị hoặc Play để nghe thử; chỉ áp dụng thật khi bấm &quot;Lưu nhạc chuông&quot;
                        </span>
                      </div>

                      <button
                        type="button"
                        disabled={ringtoneSaving || draftRingtoneId === DEFAULT_RINGTONE_ID}
                        onClick={() => {
                          setDraftRingtoneId(DEFAULT_RINGTONE_ID);
                          setRingtoneStatusMsg('');
                          setRingtoneErrorMsg('');
                        }}
                        className="px-3 py-1.5 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 text-[11px] font-medium cw-text-secondary hover:cw-text-main inline-flex items-center gap-1 transition disabled:opacity-40 cursor-pointer"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Mặc định</span>
                      </button>
                    </div>

                    {ringtoneErrorMsg && (
                      <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{ringtoneErrorMsg}</span>
                      </div>
                    )}

                    {ringtoneStatusMsg && (
                      <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-600 dark:text-emerald-400 text-xs flex items-center gap-2">
                        <Check className="w-4 h-4 shrink-0" />
                        <span>{ringtoneStatusMsg}</span>
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      {RINGTONES.map((ringtone) => {
                        const isSaved = savedRingtoneId === ringtone.id;
                        const isDraft = draftRingtoneId === ringtone.id;
                        const isPlaying = previewingRingtoneId === ringtone.id;
                        return (
                          <div
                            key={ringtone.id}
                            onClick={async () => {
                              setDraftRingtoneId(ringtone.id);
                              setRingtoneStatusMsg('');
                              setRingtoneErrorMsg('');
                              const res = await soundService.previewRingtone(ringtone.id, {
                                forceRestart: true,
                              });
                              if (!res.ok && !res.stopped) {
                                setRingtoneErrorMsg(
                                  'Trình duyệt không cho phép tự phát âm thanh. Vui lòng bấm nút Phát trên bài nhạc.'
                                );
                              }
                            }}
                            role="button"
                            tabIndex={0}
                            onKeyDown={async (e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setDraftRingtoneId(ringtone.id);
                                await soundService.previewRingtone(ringtone.id, {
                                  forceRestart: true,
                                });
                              }
                            }}
                            className={`h-[84px] px-3.5 py-2.5 rounded-2xl border flex items-center justify-between gap-2.5 cursor-pointer box-border transition-colors ${
                              isDraft
                                ? 'cw-soft-blue border-blue-500 ring-1 ring-inset ring-blue-500/35'
                                : isSaved
                                  ? 'border-emerald-500/50 bg-emerald-500/5'
                                  : 'cw-surface-secondary/50 cw-border hover:border-blue-400/60'
                            }`}
                          >
                            <div className="min-w-0 flex-1 flex flex-col justify-center gap-1">
                              <div className="flex items-center gap-1.5 min-w-0 h-5">
                                <span className="text-xs font-semibold cw-text-main truncate">
                                  {ringtone.name}
                                </span>
                              </div>
                              <div className="flex items-center justify-between gap-1.5 h-4 min-w-0">
                                <span className="text-[11px] cw-text-secondary truncate">
                                  {isPlaying ? (
                                    <span className="text-blue-600 dark:text-blue-400 font-semibold">
                                      Đang phát nghe thử...
                                    </span>
                                  ) : (
                                    `${ringtone.durationHint} • MP3`
                                  )}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {isSaved && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 text-[10px] font-semibold leading-none">
                                      Đang áp dụng
                                    </span>
                                  )}
                                  {isDraft && !isSaved && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-blue-500/15 text-blue-600 dark:text-blue-400 text-[10px] font-semibold leading-none">
                                      Đã chọn
                                    </span>
                                  )}
                                  {ringtone.isDefault && !isSaved && !isDraft && (
                                    <span className="px-1.5 py-0.5 rounded-md bg-slate-500/15 cw-text-secondary text-[10px] font-semibold leading-none">
                                      Mặc định
                                    </span>
                                  )}
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={async (e) => {
                                e.stopPropagation();
                                setRingtoneErrorMsg('');
                                const res = await soundService.previewRingtone(ringtone.id);
                                if (!res.ok && !res.stopped) {
                                  setRingtoneErrorMsg(
                                    'Trình duyệt không cho phép phát âm thanh lúc này. Vui lòng thử chạm lại nút Phát.'
                                  );
                                }
                              }}
                              aria-label={isPlaying ? `Dừng nghe thử ${ringtone.name}` : `Nghe thử ${ringtone.name}`}
                              className={`w-8 h-8 rounded-xl border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                                isPlaying
                                  ? 'bg-blue-600 text-white border-blue-600'
                                  : 'cw-surface cw-border cw-text-main hover:bg-blue-500/10'
                              }`}
                            >
                              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                      {isRingtoneDirty && (
                        <button
                          type="button"
                          disabled={ringtoneSaving}
                          onClick={() => {
                            setDraftRingtoneId(savedRingtoneId);
                            setRingtoneStatusMsg('');
                            setRingtoneErrorMsg('');
                          }}
                          className="px-4 py-2.5 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 text-xs font-semibold cw-text-secondary hover:cw-text-main cursor-pointer"
                        >
                          Hủy chọn tạm
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={ringtoneSaving || !isRingtoneDirty}
                        onClick={async () => {
                          setRingtoneSaving(true);
                          setRingtoneErrorMsg('');
                          setRingtoneStatusMsg('');
                          try {
                            const res = await authService.updateRingtone(draftRingtoneId);
                            soundService.setSelectedRingtoneId(draftRingtoneId);
                            if (res.user) syncUser(res.user);
                            setRingtoneStatusMsg(
                              res.message || 'Đã lưu nhạc chuông cuộc gọi đến thành công.'
                            );
                          } catch (err) {
                            setRingtoneErrorMsg(
                              err.response?.data?.message || 'Không thể lưu nhạc chuông lúc này.'
                            );
                          } finally {
                            setRingtoneSaving(false);
                          }
                        }}
                        className="px-5 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-50 cursor-pointer"
                      >
                        {ringtoneSaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                        <span>{ringtoneSaving ? 'Đang lưu...' : 'Lưu nhạc chuông'}</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: TÙY CHỈNH TRÒ CHUYỆN */}
            {activeTab === 'chat' && (
              <div className="space-y-5">
                <div>
                  <h2 className="text-base font-bold cw-text-main">Tùy chỉnh trò chuyện</h2>
                  <p className="text-xs cw-text-secondary mt-0.5">
                    Thiết lập hình nền mặc định cho tất cả cuộc trò chuyện (có thể tùy chỉnh riêng từng nhóm/cuộc trò chuyện trong khung chat)
                  </p>
                </div>

                <div className="p-4 rounded-2xl cw-surface-secondary border cw-border flex flex-wrap items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold cw-text-main">Hình nền trò chuyện mặc định</p>
                    <p className="text-xs cw-text-secondary">
                      Đang dùng:{' '}
                      <strong>
                        {defaultWallpaper.type === 'image'
                          ? 'Ảnh tải lên riêng'
                          : defaultPresetInfo?.name || 'Mặc định'}
                      </strong>
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowWallpaperModal(true)}
                    className="px-4 py-2.5 rounded-xl cw-btn-primary text-xs font-semibold inline-flex items-center gap-2"
                  >
                    <ImageIcon className="w-4 h-4" />
                    <span>Đổi hình nền mặc định</span>
                  </button>
                </div>
              </div>
            )}
            </div>
          </main>
        </div>
      </div>

      <WallpaperPickerModal
        isOpen={showWallpaperModal}
        onClose={() => setShowWallpaperModal(false)}
        conversationId={null}
        currentWallpaper={defaultWallpaper}
        onSaved={(updatedUser) => syncUser(updatedUser)}
      />
    </div>
  );
}
