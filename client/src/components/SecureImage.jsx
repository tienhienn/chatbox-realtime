import React, { useState, useEffect } from 'react';
import { ZoomIn, Download, AlertTriangle, Loader2 } from 'lucide-react';
import { getSecureMedia, triggerSecureDownload } from '../services/mediaService';

export default function SecureImage({
  att,
  alt,
  onOpenLightbox,
  className = '',
  containerClassName = '',
}) {
  const [media, setMedia] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let isMounted = true;
    if (!att || !att.url) {
      setLoading(false);
      setFailed(true);
      return;
    }

    setLoading(true);
    setFailed(false);

    getSecureMedia(att.url)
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
  }, [att?.url]);

  if (loading) {
    return (
      <div
        className={
          containerClassName ||
          'w-56 h-40 max-w-full rounded-xl bg-slate-200/60 dark:bg-slate-800/60 flex flex-col items-center justify-center p-4 gap-2 animate-pulse'
        }
      >
        <Loader2 className="w-5 h-5 text-blue-500 animate-spin" />
        {!containerClassName && (
          <span className="text-[11px] cw-text-secondary font-medium">Đang tải hình ảnh...</span>
        )}
      </div>
    );
  }

  if (failed || !media?.url) {
    return (
      <div
        className={
          containerClassName ||
          'p-4 rounded-xl cw-surface-secondary cw-text-secondary text-xs flex items-center gap-2 border cw-border'
        }
      >
        <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
        <span className="truncate">Không thể hiển thị hình ảnh này</span>
      </div>
    );
  }

  return (
    <div
      className={
        containerClassName ||
        'relative group/img overflow-hidden rounded-xl border border-black/10 dark:border-white/10 bg-black/5'
      }
    >
      <img
        src={media.url}
        alt={alt || att?.name || 'Hình ảnh đính kèm'}
        loading="lazy"
        onError={() => setFailed(true)}
        onClick={() => {
          if (typeof onOpenLightbox === 'function') {
            onOpenLightbox({
              url: media.url,
              downloadUrl: media.downloadUrl || media.url,
              name: att.name || 'Hình ảnh',
            });
          }
        }}
        className={
          className ||
          'max-h-72 w-auto max-w-full object-contain rounded-xl cursor-zoom-in transition duration-200 group-hover/img:scale-[1.01]'
        }
      />
      <div className="absolute top-2 right-2 opacity-0 group-hover/img:opacity-100 transition flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => {
            if (typeof onOpenLightbox === 'function') {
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
          onClick={() => triggerSecureDownload(att)}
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
