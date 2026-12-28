import React, { useCallback, useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  X,
  QrCode,
  Camera,
  Image as ImageIcon,
  RotateCcw,
  Users,
  Loader2,
  AlertCircle,
  CheckCircle2,
  Link2,
} from 'lucide-react';
import Avatar from './Avatar';
import { chatService } from '../services/chat.service';

/**
 * Trích xuất mã mời nhóm (inviteCode) từ nội dung mã QR hoặc link dán vào:
 * - https://domain/join/<inviteCode>
 * - /join/<inviteCode>
 * - <inviteCode> thuần
 */
function extractInviteCode(rawText) {
  if (!rawText || typeof rawText !== 'string') return '';
  const trimmed = rawText.trim();
  if (!trimmed) return '';

  // Thử khớp đường dẫn /join/<code>
  const joinMatch = trimmed.match(/\/join\/([a-zA-Z0-9_-]{4,64})/i);
  if (joinMatch?.[1]) {
    return joinMatch[1];
  }

  // Nếu là mã thuần không chứa khoảng trắng hay dấu gạch chéo
  if (/^[a-zA-Z0-9_-]{6,64}$/.test(trimmed)) {
    return trimmed;
  }

  return '';
}

export default function QrScannerModal({ isOpen, onClose, onJoinedGroup, showToast }) {
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraState, setCameraState] = useState('idle'); // 'idle' | 'starting' | 'active' | 'error'
  const [cameraError, setCameraError] = useState('');
  const [manualInput, setManualInput] = useState('');

  const [loadingPreview, setLoadingPreview] = useState(false);
  const [previewGroup, setPreviewGroup] = useState(null); // { inviteCode, group, isMember }
  const [previewError, setPreviewError] = useState('');
  const [joining, setJoining] = useState(false);

  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const scanTimerRef = useRef(null);
  const fileInputRef = useRef(null);
  const handlingCodeRef = useRef(false);

  const stopCamera = useCallback(() => {
    if (scanTimerRef.current) {
      clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
  }, []);

  const handleDecodedRaw = useCallback(
    async (rawText) => {
      if (handlingCodeRef.current) return;
      const code = extractInviteCode(rawText);
      if (!code) {
        setPreviewError('Mã QR không phải là liên kết mời vào nhóm ChatWeb hợp lệ.');
        return;
      }

      handlingCodeRef.current = true;
      stopCamera();
      setCameraState('idle');
      setPreviewError('');
      setLoadingPreview(true);

      try {
        const res = await chatService.getGroupInvitePreview(code);
        if (res?.success && res.group) {
          setPreviewGroup({
            inviteCode: code,
            group: res.group,
            isMember: Boolean(res.isMember || res.group?.isMember),
          });
        } else {
          setPreviewError(res?.message || 'Link hoặc mã QR mời nhóm không hợp lệ hoặc đã bị thu hồi.');
        }
      } catch (err) {
        setPreviewError(
          err?.response?.data?.message || 'Mã QR mời nhóm không tồn tại hoặc đã hết hạn.'
        );
      } finally {
        setLoadingPreview(false);
        handlingCodeRef.current = false;
      }
    },
    [stopCamera]
  );

  // Khởi động camera & vòng lặp quét mã QR khi modal mở và chưa có kết quả preview
  useEffect(() => {
    if (!isOpen || previewGroup || loadingPreview) {
      stopCamera();
      return undefined;
    }

    let cancelled = false;
    setCameraError('');
    setCameraState('starting');

    const startCamera = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraState('error');
          setCameraError('Trình duyệt không hỗ trợ mở camera. Bạn có thể chọn ảnh QR bên dưới.');
        }
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facingMode },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const videoEl = videoRef.current;
        if (videoEl) {
          videoEl.setAttribute('playsinline', 'true');
          videoEl.setAttribute('webkit-playsinline', 'true');
          videoEl.muted = true;
          videoEl.srcObject = stream;
          await videoEl.play().catch(() => {});
        }
        setCameraState('active');

        scanTimerRef.current = setInterval(() => {
          const v = videoRef.current;
          const canvas = canvasRef.current;
          if (!v || !canvas || v.readyState < 2 || !v.videoWidth || !v.videoHeight) return;
          if (handlingCodeRef.current) return;

          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (!ctx) return;

          // Thu gọn độ phân giải quét để mượt trên cả điện thoại cấu hình thấp
          const maxScanDim = 640;
          const scale = Math.min(1, maxScanDim / Math.max(v.videoWidth, v.videoHeight));
          const w = Math.max(1, Math.floor(v.videoWidth * scale));
          const h = Math.max(1, Math.floor(v.videoHeight * scale));
          if (canvas.width !== w) canvas.width = w;
          if (canvas.height !== h) canvas.height = h;

          ctx.drawImage(v, 0, 0, w, h);
          const imageData = ctx.getImageData(0, 0, w, h);
          const result = jsQR(imageData.data, w, h, { inversionAttempts: 'dontInvert' });
          if (result?.data) {
            handleDecodedRaw(result.data);
          }
        }, 220);
      } catch (err) {
        if (!cancelled) {
          setCameraState('error');
          setCameraError(
            err?.name === 'NotAllowedError'
              ? 'Bạn đã từ chối quyền Camera. Hãy cấp quyền hoặc tải ảnh mã QR lên bên dưới.'
              : 'Không tìm thấy camera khả dụng. Bạn có thể chọn ảnh mã QR hoặc dán link mời bên dưới.'
          );
        }
      }
    };

    startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [isOpen, facingMode, previewGroup, loadingPreview, stopCamera, handleDecodedRaw]);

  // Reset state khi đóng modal
  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setPreviewGroup(null);
      setPreviewError('');
      setManualInput('');
      setCameraError('');
      setLoadingPreview(false);
      setJoining(false);
      handlingCodeRef.current = false;
    }
  }, [isOpen, stopCamera]);

  if (!isOpen) return null;

  const handleUploadQrImage = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setPreviewError('');

    let objUrl = '';
    try {
      objUrl = URL.createObjectURL(file);
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = objUrl;
      });

      const canvas = document.createElement('canvas');
      const maxDim = 1200;
      const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || img.width, img.naturalHeight || img.height));
      canvas.width = Math.max(1, Math.floor((img.naturalWidth || img.width) * scale));
      canvas.height = Math.max(1, Math.floor((img.naturalHeight || img.height) * scale));
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) {
        setPreviewError('Không thể đọc dữ liệu ảnh trên trình duyệt này.');
        return;
      }
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const decoded = jsQR(imgData.data, canvas.width, canvas.height, {
        inversionAttempts: 'attemptBoth',
      });

      if (!decoded?.data) {
        setPreviewError('Không tìm thấy mã QR hợp lệ trong hình ảnh bạn vừa chọn.');
        return;
      }
      await handleDecodedRaw(decoded.data);
    } catch {
      setPreviewError('Không thể đọc hình ảnh mã QR. Vui lòng thử ảnh rõ nét hơn.');
    } finally {
      if (objUrl) URL.revokeObjectURL(objUrl);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handleManualSubmit = (e) => {
    e.preventDefault();
    if (!manualInput.trim()) return;
    handleDecodedRaw(manualInput);
  };

  const handleJoinGroup = async () => {
    if (!previewGroup?.inviteCode || joining) return;
    setJoining(true);
    setPreviewError('');
    try {
      const res = await chatService.joinGroupByInviteCode(previewGroup.inviteCode);
      if (res?.success && res.conversation) {
        showToast?.(
          res.alreadyMember
            ? `Bạn đã là thành viên nhóm "${res.conversation.name}".`
            : `Đã tham gia nhóm "${res.conversation.name}" thành công!`,
          'success'
        );
        onJoinedGroup?.(res.conversation);
        onClose?.();
      } else {
        setPreviewError(res?.message || 'Không thể tham gia nhóm.');
      }
    } catch (err) {
      setPreviewError(err?.response?.data?.message || 'Không thể tham gia nhóm vào lúc này.');
    } finally {
      setJoining(false);
    }
  };

  const handleResetScan = () => {
    setPreviewGroup(null);
    setPreviewError('');
    setManualInput('');
  };

  return (
    <div
      className="fixed inset-0 z-[70] bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-scanner-modal-title"
    >
      <div
        className="cw-surface border cw-border rounded-3xl w-full max-w-md overflow-hidden cw-popover-shadow flex flex-col max-h-[90dvh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b cw-border flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <h3 id="qr-scanner-modal-title" className="text-sm sm:text-base font-bold cw-text-main truncate">
                Quét mã QR tham gia nhóm
              </h3>
              <p className="text-[11px] cw-text-secondary truncate">
                Đưa mã QR vào khung hoặc tải ảnh QR từ máy
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng cửa sổ quét mã QR"
            className="p-2 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Nội dung chính */}
        <div className="p-5 space-y-4 overflow-y-auto">
          <canvas ref={canvasRef} className="hidden" />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleUploadQrImage}
            className="hidden"
          />

          {previewError && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-xs text-rose-600 dark:text-rose-400 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{previewError}</span>
            </div>
          )}

          {loadingPreview ? (
            <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
              <Loader2 className="w-8 h-8 text-blue-500 animate-spin" />
              <p className="text-sm font-medium cw-text-main">Đang kiểm tra thông tin nhóm...</p>
            </div>
          ) : previewGroup ? (
            /* Thẻ xem trước nhóm sau khi quét thành công */
            <div className="p-5 rounded-2xl cw-surface-secondary border cw-border flex flex-col items-center text-center gap-3">
              <Avatar
                src={previewGroup.group?.avatarUrl}
                name={previewGroup.group?.name || 'Nhóm trò chuyện'}
                size="xl"
              />
              <div className="space-y-1">
                <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-semibold">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Đã nhận diện mã QR nhóm
                </span>
                <h4 className="text-base font-bold cw-text-main pt-1">
                  {previewGroup.group?.name || 'Nhóm trò chuyện'}
                </h4>
                <p className="text-xs cw-text-secondary inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  <span>{previewGroup.group?.membersCount || 0} thành viên</span>
                </p>
              </div>

              <div className="w-full flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={handleResetScan}
                  disabled={joining}
                  className="flex-1 py-2.5 px-3 rounded-xl cw-surface border cw-border cw-text-main hover:bg-blue-500/5 text-xs font-semibold transition cursor-pointer disabled:opacity-50"
                >
                  Quét mã khác
                </button>
                <button
                  type="button"
                  onClick={handleJoinGroup}
                  disabled={joining}
                  className="flex-1 py-2.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 shadow-sm transition cursor-pointer disabled:opacity-50"
                >
                  {joining ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Users className="w-4 h-4" />
                  )}
                  <span>{previewGroup.isMember ? 'Mở nhóm ngay' : 'Tham gia nhóm'}</span>
                </button>
              </div>
            </div>
          ) : (
            /* Khung camera quét trực tiếp */
            <>
              <div className="relative w-full aspect-square max-h-[290px] rounded-2xl overflow-hidden bg-black flex items-center justify-center border cw-border">
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${
                    cameraState === 'active' ? 'opacity-100' : 'opacity-0'
                  }`}
                />

                {cameraState === 'active' && (
                  <>
                    {/* Khung ngắm 4 góc */}
                    <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                      <div className="w-48 h-48 relative">
                        <span className="absolute top-0 left-0 w-7 h-7 border-t-4 border-l-4 border-blue-400 rounded-tl-xl" />
                        <span className="absolute top-0 right-0 w-7 h-7 border-t-4 border-r-4 border-blue-400 rounded-tr-xl" />
                        <span className="absolute bottom-0 left-0 w-7 h-7 border-b-4 border-l-4 border-blue-400 rounded-bl-xl" />
                        <span className="absolute bottom-0 right-0 w-7 h-7 border-b-4 border-r-4 border-blue-400 rounded-br-xl" />
                      </div>
                    </div>

                    {/* Nút chuyển camera trước/sau */}
                    <button
                      type="button"
                      onClick={() =>
                        setFacingMode((prev) => (prev === 'environment' ? 'user' : 'environment'))
                      }
                      title="Đổi camera trước / sau"
                      aria-label="Đổi camera trước sau"
                      className="absolute bottom-3 right-3 p-2.5 rounded-full bg-black/60 hover:bg-black/80 text-white backdrop-blur-xs transition cursor-pointer"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </>
                )}

                {cameraState === 'starting' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/90 p-4 text-center">
                    <Loader2 className="w-7 h-7 animate-spin text-blue-400" />
                    <span className="text-xs">Đang khởi động camera...</span>
                  </div>
                )}

                {cameraState === 'error' && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 text-neutral-300 p-5 text-center bg-neutral-900">
                    <Camera className="w-8 h-8 text-neutral-400" />
                    <p className="text-xs leading-relaxed">{cameraError}</p>
                  </div>
                )}
              </div>

              {/* Nút tải ảnh QR từ thư viện / máy tính */}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full py-2.5 px-4 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-main border cw-border text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <ImageIcon className="w-4 h-4 cw-text-primary" />
                <span>Chọn ảnh chứa mã QR từ máy / thư viện</span>
              </button>

              {/* Dán link mời hoặc nhập mã thủ công */}
              <form onSubmit={handleManualSubmit} className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Link2 className="w-3.5 h-3.5 cw-text-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={manualInput}
                    onChange={(e) => setManualInput(e.target.value)}
                    placeholder="Hoặc dán link / mã mời nhóm..."
                    className="w-full cw-input rounded-xl py-2 pl-8 pr-3 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={!manualInput.trim()}
                  className="px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition shrink-0 disabled:opacity-40 cursor-pointer"
                >
                  Mở
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
