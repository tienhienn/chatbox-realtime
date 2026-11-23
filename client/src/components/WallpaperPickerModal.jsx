import React, { useState, useRef, useEffect } from 'react';
import { authService } from '../services/auth.service';
import { chatService } from '../services/chat.service';
import { WALLPAPER_PRESETS, getWallpaperThemeTokens } from '../utils/wallpapers';
import { useTheme } from '../context/ThemeContext';
import { X, Image as ImageIcon, Upload, RotateCcw, Check, Loader2, AlertCircle } from 'lucide-react';

export default function WallpaperPickerModal({
  isOpen,
  onClose,
  conversationId,
  conversationName,
  currentWallpaper,
  onSaved,
}) {
  const { isDark } = useTheme();
  const fileInputRef = useRef(null);
  const [scope, setScope] = useState(conversationId ? 'conversation' : 'default');
  const [selected, setSelected] = useState(currentWallpaper || { type: 'preset', value: 'default' });
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setScope(conversationId ? 'conversation' : 'default');
    setSelected(currentWallpaper || { type: 'preset', value: 'default' });
    setErrorMsg('');
  }, [isOpen, conversationId, currentWallpaper]);

  if (!isOpen) return null;

  const handleUploadImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setErrorMsg('');

    if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif'].includes(file.type)) {
      setErrorMsg('Vui lòng chọn tệp ảnh JPG, PNG, WEBP hoặc GIF.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Dung lượng ảnh nền tối đa 5MB.');
      return;
    }

    setUploading(true);
    try {
      const uploadRes = await chatService.uploadImage(file, null, 'wallpaper');
      if (uploadRes.success && uploadRes.data?.url) {
        setSelected({ type: 'image', value: uploadRes.data.url });
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể tải ảnh nền lên.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await authService.updateWallpaper({
        scope,
        conversationId: scope === 'conversation' ? conversationId : '',
        type: selected.type,
        value: selected.value,
      });
      if (res.user && onSaved) onSaved(res.user);
      onClose();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể lưu hình nền.');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (saving) return;
    setSaving(true);
    setErrorMsg('');
    try {
      const res = await authService.updateWallpaper({
        scope,
        conversationId: scope === 'conversation' ? conversationId : '',
        reset: true,
      });
      if (res.user && onSaved) onSaved(res.user);
      setSelected({ type: 'preset', value: 'default' });
      onClose();
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể khôi phục mặc định.');
    } finally {
      setSaving(false);
    }
  };

  const previewTokens = getWallpaperThemeTokens(selected, isDark);

  return (
    <div
      className="fixed inset-0 bg-slate-950/55 backdrop-blur-xs z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wallpaper-modal-title"
    >
      <div className="cw-surface border cw-border rounded-3xl w-full max-w-lg p-5 sm:p-6 cw-popover-shadow space-y-4 max-h-[90dvh] overflow-y-auto">
        <div className="flex items-center justify-between pb-3 border-b cw-border">
          <div>
            <h3 id="wallpaper-modal-title" className="text-base font-bold cw-text-main flex items-center gap-2">
              <ImageIcon className="w-4 h-4 cw-text-primary" />
              <span>Đổi hình nền trò chuyện</span>
            </h3>
            <p className="text-[11px] cw-text-secondary mt-0.5">
              Chọn để xem trước; chỉ thay đổi thật khi nhấn &quot;Áp dụng hình nền&quot;
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng hộp thoại đổi hình nền"
            className="p-1.5 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-400 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {conversationId && (
          <div className="flex items-center gap-2 p-1 rounded-2xl cw-surface-secondary border cw-border">
            <button
              type="button"
              onClick={() => setScope('conversation')}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition ${
                scope === 'conversation' ? 'cw-btn-primary shadow-xs' : 'cw-text-secondary hover:cw-text-main'
              }`}
            >
              Chỉ cuộc trò chuyện này
            </button>
            <button
              type="button"
              onClick={() => setScope('default')}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold transition ${
                scope === 'default' ? 'cw-btn-primary shadow-xs' : 'cw-text-secondary hover:cw-text-main'
              }`}
            >
              Mặc định tất cả
            </button>
          </div>
        )}

        {/* Xem trước khung chat đồng bộ palette thật */}
        <div
          className="rounded-2xl border cw-border p-4 space-y-2.5 min-h-[132px] flex flex-col justify-center cw-bg-chat"
          style={previewTokens.containerStyle}
        >
          <div className="flex justify-center">
            <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-medium ${previewTokens.datePillClass}`}>
              Hôm nay
            </span>
          </div>
          <div className={`self-start max-w-[78%] px-3.5 py-2 rounded-2xl rounded-bl-xs text-xs ${previewTokens.otherBubbleClass}`}>
            <p>Xin chào! Đây là xem trước hình nền {conversationName ? `cho "${conversationName}"` : 'mặc định'}.</p>
            <span className={`block text-[10px] mt-1 ${previewTokens.otherMetaClass}`}>10:30</span>
          </div>
          <div
            style={previewTokens.ownBubbleStyle}
            className={`self-end max-w-[78%] px-3.5 py-2 rounded-2xl rounded-br-xs text-xs ${previewTokens.ownBubbleClass}`}
          >
            <p>Màu bong bóng và chữ rất hài hòa!</p>
            <span className={`block text-[10px] mt-1 text-right ${previewTokens.ownMetaClass}`}>10:31</span>
          </div>
        </div>

        {/* Danh sách nền mặc định */}
        <div className="space-y-2">
          <p className="text-xs font-semibold cw-text-main">Hình nền có sẵn</p>
          <div className="grid grid-cols-4 gap-2.5">
            {WALLPAPER_PRESETS.map((preset) => {
              const isSelected = selected.type === 'preset' && selected.value === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => setSelected({ type: 'preset', value: preset.id })}
                  className={`group relative rounded-2xl p-1.5 border text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-blue-500 ring-2 ring-blue-500/30'
                      : 'cw-border hover:border-blue-400'
                  }`}
                >
                  <div
                    className="w-full h-11 rounded-xl border cw-border/50 flex items-center justify-center"
                    style={preset.previewStyle}
                  >
                    {isSelected && (
                      <span className="w-5 h-5 rounded-full bg-blue-600 text-white flex items-center justify-center shadow-xs">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-medium cw-text-main truncate mt-1 text-center">
                    {preset.name}
                  </p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Tải ảnh nền riêng */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t cw-border">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            onChange={handleUploadImage}
            className="hidden"
          />
          <button
            type="button"
            disabled={uploading || saving}
            onClick={() => fileInputRef.current?.click()}
            className="px-3.5 py-2 rounded-xl cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5 transition disabled:opacity-50"
          >
            {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />}
            <span>{uploading ? 'Đang tải ảnh...' : 'Tải ảnh nền riêng'}</span>
          </button>

          <button
            type="button"
            disabled={saving}
            onClick={handleReset}
            className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary hover:bg-rose-500/10 hover:text-rose-500 text-xs font-medium cw-text-secondary inline-flex items-center gap-1.5 transition"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Khôi phục mặc định</span>
          </button>
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-2 border-t cw-border">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border cw-border text-xs font-semibold cw-text-secondary hover:cw-text-main"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={saving || uploading}
            onClick={handleSave}
            className="px-5 py-2 rounded-xl cw-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
          >
            {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
            <span>Áp dụng hình nền</span>
          </button>
        </div>
      </div>
    </div>
  );
}
