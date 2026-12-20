import React, { useState, useEffect, useRef } from 'react';
import { ZoomIn, Download, AlertTriangle, Loader2 } from 'lucide-react';
import {
  getSecureMedia,
  triggerSecureDownload,
  getCachedSecureMedia,
  invalidateSecureMedia,
} from '../services/mediaService';
import { useAuth } from '../context/AuthContext';

export default function SecureImage({
  att,
  alt,
  onOpenLightbox,
  className = '',
  containerClassName = '',
  currentUserId,
}) {
  let authUser = null;
  try {
    const auth = useAuth();
    authUser = auth?.user;
  } catch {
    // Không nằm trong AuthProvider
  }
  const activeUserId = currentUserId || authUser?._id;

  // Lấy ngay cache đã có để render tức thì ở frame 1 mà không giật layout hay delay useEffect
  const initialCache = att?.url ? getCachedSecureMedia(att.url, activeUserId) : null;
  const [media, setMedia] = useState(initialCache);
  const [loading, setLoading] = useState(!initialCache);
  const [failed, setFailed] = useState(false);
  const [imageLoaded, setImageLoaded] = useState(false);
  const [isVisible, setIsVisible] = useState(false);

  const containerRef = useRef(null);
  const imgRef = useRef(null);
  const retryCountRef = useRef(0);

  // Reset retry count khi đổi attachment
  useEffect(() => {
    retryCountRef.current = 0;
  }, [att?.url]);

  // Lazy loading: IntersectionObserver theo dõi khi ảnh cuộn tới gần viewport
  useEffect(() => {
    // Nếu đã có cache thì cho phép nạp và hiển thị ngay
    if (initialCache) {
      setIsVisible(true);
      return;
    }

    if (!containerRef.current) {
      setIsVisible(true);
      return;
    }

    if (typeof IntersectionObserver === 'undefined') {
      setIsVisible(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            setIsVisible(true);
            observer.disconnect();
          }
        });
      },
      {
        rootMargin: '600px 0px', // Nạp trước sớm khi người dùng cuộn tới gần 600px
      }
    );

    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
    };
  }, [att?.url, initialCache]);

  // Nạp signed URL khi item đã visible hoặc thay đổi URL
  useEffect(() => {
    let isMounted = true;
    if (!att || !att.url) {
      setLoading(false);
      setFailed(true);
      return;
    }

    // Kiểm tra synchronous cache nếu prop thay đổi
    const cached = getCachedSecureMedia(att.url, activeUserId);
    if (cached) {
      setMedia(cached);
      setLoading(false);
      setFailed(false);
      return;
    }

    // Nếu chưa vào vùng hiển thị thì hoãn gọi API
    if (!isVisible) {
      return;
    }

    setLoading(true);
    setFailed(false);

    getSecureMedia(att.url, activeUserId)
      .then((data) => {
        if (!isMounted) return;
        if (data && data.url) {
          setMedia(data);
          setFailed(false);
        } else {
          setFailed(true);
        }
      })
      .catch(() => {
        if (isMounted) setFailed(true);
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
    };
  }, [att?.url, activeUserId, isVisible]);

  // Kiểm tra nếu ảnh đã được browser giải mã từ disk cache/memory cache
  useEffect(() => {
    if (imgRef.current && imgRef.current.complete && imgRef.current.naturalWidth > 0) {
      setImageLoaded(true);
    }
  }, [media?.url]);

  // Tự động làm mới Signed URL 1 lần duy nhất khi ảnh bị lỗi (do URL cũ hết hạn hoặc ranh giới bucket)
  const handleImageError = () => {
    if (retryCountRef.current < 1 && att?.url) {
      retryCountRef.current += 1;
      setImageLoaded(false);
      invalidateSecureMedia(att.url);
      getSecureMedia(att.url, activeUserId, { bypassCache: true })
        .then((data) => {
          if (data?.url) {
            setMedia(data);
            setFailed(false);
          } else {
            setFailed(true);
          }
        })
        .catch(() => setFailed(true));
      return;
    }
    setFailed(true);
  };

  const handleRetry = () => {
    if (!att?.url) return;
    retryCountRef.current = 0;
    invalidateSecureMedia(att.url);
    setFailed(false);
    setLoading(true);
    setImageLoaded(false);
    getSecureMedia(att.url, activeUserId, { bypassCache: true })
      .then((data) => {
        if (data?.url) {
          setMedia(data);
          setFailed(false);
        } else {
          setFailed(true);
        }
      })
      .catch(() => setFailed(true))
      .finally(() => setLoading(false));
  };

  if (failed) {
    return (
      <div
        ref={containerRef}
        className={
          containerClassName ||
          'p-3.5 rounded-xl cw-surface-secondary cw-text-secondary text-xs flex flex-col gap-2 border cw-border max-w-sm'
        }
      >
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
          <span className="truncate">Không thể hiển thị hình ảnh này</span>
        </div>
        <button
          type="button"
          onClick={handleRetry}
          className="self-start text-[11px] text-blue-500 hover:underline font-medium cursor-pointer"
        >
          Thử tải lại
        </button>
      </div>
    );
  }

  if (loading && !media?.url) {
    return (
      <div
        ref={containerRef}
        className={
          containerClassName ||
          'w-64 h-48 max-w-full rounded-xl bg-slate-200/60 dark:bg-slate-800/60 flex flex-col items-center justify-center p-4 gap-2 animate-pulse'
        }
        style={{ aspectRatio: '4 / 3' }}
      >
        <Loader2 className="w-5 h-5 text-blue-500 animate-spin" />
        <span className="text-[11px] cw-text-secondary font-medium">Đang tải hình ảnh...</span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className={
        containerClassName ||
        'relative group/img overflow-hidden rounded-xl border border-black/10 dark:border-white/10 bg-slate-100 dark:bg-slate-900 min-w-[160px] min-h-[120px] max-w-[360px] max-h-80 flex items-center justify-center'
      }
    >
      {/* Placeholder trong lúc browser decode ảnh */}
      {!imageLoaded && (
        <div className="absolute inset-0 bg-slate-200/60 dark:bg-slate-800/60 flex items-center justify-center animate-pulse z-0">
          <Loader2 className="w-5 h-5 text-blue-500 animate-spin" />
        </div>
      )}

      <img
        ref={imgRef}
        src={media?.url}
        alt={alt || att?.name || 'Hình ảnh đính kèm'}
        loading="eager"
        decoding="async"
        onLoad={() => setImageLoaded(true)}
        onError={handleImageError}
        onClick={() => {
          if (typeof onOpenLightbox === 'function' && media?.url) {
            onOpenLightbox({
              url: media.url,
              downloadUrl: media.downloadUrl || media.url,
              name: att.name || 'Hình ảnh',
            });
          }
        }}
        className={`${
          className ||
          'max-h-80 w-auto max-w-full object-contain rounded-xl cursor-zoom-in transition-all duration-300 group-hover/img:scale-[1.01]'
        } ${imageLoaded ? 'opacity-100' : 'opacity-0'}`}
      />

      <div className="absolute top-2 right-2 opacity-0 group-hover/img:opacity-100 transition duration-150 flex items-center gap-1.5 z-10 pointer-events-auto">
        <button
          type="button"
          onClick={() => {
            if (typeof onOpenLightbox === 'function' && media?.url) {
              onOpenLightbox({
                url: media.url,
                downloadUrl: media.downloadUrl || media.url,
                name: att.name || 'Hình ảnh',
              });
            }
          }}
          aria-label="Xem ảnh kích thước đầy đủ"
          title="Xem ảnh lớn"
          className="p-1.5 rounded-lg bg-slate-900/75 text-white hover:bg-slate-900 transition shadow-sm cursor-pointer"
        >
          <ZoomIn className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => triggerSecureDownload(att, activeUserId)}
          aria-label="Tải xuống hình ảnh"
          title="Tải xuống"
          className="p-1.5 rounded-lg bg-slate-900/75 text-white hover:bg-slate-900 transition shadow-sm cursor-pointer"
        >
          <Download className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
