import React, { useEffect, useMemo, useState } from 'react';
import Avatar from './Avatar';
import { X, Smile } from 'lucide-react';

/**
 * Modal / Bottom Sheet hiển thị chi tiết danh sách người đã thả cảm xúc vào tin nhắn.
 * - Mobile: dạng bottom sheet dễ chạm.
 * - Desktop: dạng modal căn giữa gọn gàng.
 * - Cập nhật realtime từ message.reactions và hỗ trợ lọc theo emoji.
 */
export default function ReactionDetailsModal({
  isOpen,
  onClose,
  reactions = [],
  initialEmoji = 'all',
  currentUserId = '',
  onRemoveMyReaction,
}) {
  const [selectedEmoji, setSelectedEmoji] = useState(initialEmoji || 'all');

  useEffect(() => {
    if (isOpen) {
      setSelectedEmoji(initialEmoji || 'all');
    }
  }, [isOpen, initialEmoji]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const normalizedReactions = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const r of reactions || []) {
      const userObj = r.user || (typeof r.userId === 'object' ? r.userId : null);
      const uid = userObj?._id?.toString() || r.userId?.toString() || '';
      if (!uid || !r.emoji) continue;
      const dedupeKey = `${uid}:${r.emoji}`;
      if (seen.has(dedupeKey)) continue;
      seen.add(dedupeKey);
      list.push({
        uid,
        emoji: r.emoji,
        createdAt: r.createdAt || null,
        username: userObj?.username || '',
        displayName: userObj?.displayName || userObj?.username || 'Người dùng',
        avatarUrl: userObj?.avatarUrl || '',
      });
    }
    return list;
  }, [reactions]);

  const emojiTabs = useMemo(() => {
    const counts = new Map();
    for (const r of normalizedReactions) {
      counts.set(r.emoji, (counts.get(r.emoji) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([emoji, count]) => ({ emoji, count }));
  }, [normalizedReactions]);

  // Nếu tab emoji đang chọn không còn reaction nào (vừa bị gỡ realtime) -> quay về 'all'
  useEffect(() => {
    if (selectedEmoji !== 'all' && !emojiTabs.some((t) => t.emoji === selectedEmoji)) {
      setSelectedEmoji('all');
    }
  }, [selectedEmoji, emojiTabs]);

  const filteredList = useMemo(() => {
    if (selectedEmoji === 'all') return normalizedReactions;
    return normalizedReactions.filter((r) => r.emoji === selectedEmoji);
  }, [normalizedReactions, selectedEmoji]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Chi tiết cảm xúc tin nhắn"
    >
      <div
        className="w-full sm:max-w-md cw-surface border cw-border rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[78dvh] sm:max-h-[70vh] animate-in fade-in duration-150"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="px-5 py-4 border-b cw-border flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <Smile className="w-4 h-4 text-blue-500" />
            <h3 className="text-sm font-bold cw-text-main">
              Cảm xúc ({normalizedReactions.length})
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="p-1.5 rounded-xl hover:bg-slate-500/10 cw-text-secondary cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Bộ lọc theo Emoji */}
        <div className="px-4 py-2.5 border-b cw-border flex items-center gap-1.5 overflow-x-auto shrink-0">
          <button
            type="button"
            onClick={() => setSelectedEmoji('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 transition cursor-pointer ${
              selectedEmoji === 'all'
                ? 'bg-blue-600 text-white'
                : 'cw-surface-secondary cw-text-secondary hover:cw-text-main'
            }`}
          >
            Tất cả ({normalizedReactions.length})
          </button>
          {emojiTabs.map((tab) => (
            <button
              key={tab.emoji}
              type="button"
              onClick={() => setSelectedEmoji(tab.emoji)}
              className={`px-3 py-1.5 rounded-full text-xs font-semibold shrink-0 inline-flex items-center gap-1 transition cursor-pointer ${
                selectedEmoji === tab.emoji
                  ? 'bg-blue-600 text-white'
                  : 'cw-surface-secondary cw-text-main hover:bg-blue-500/10'
              }`}
            >
              <span>{tab.emoji}</span>
              <span>{tab.count}</span>
            </button>
          ))}
        </div>

        {/* Danh sách người đã thả reaction */}
        <div className="flex-1 min-h-0 overflow-y-auto p-3 space-y-1.5">
          {filteredList.length === 0 ? (
            <p className="text-center text-xs cw-text-secondary py-8">
              Chưa có ai thả cảm xúc này.
            </p>
          ) : (
            filteredList.map((item) => {
              const isMe = String(item.uid) === String(currentUserId);
              return (
                <div
                  key={`${item.uid}:${item.emoji}`}
                  className="flex items-center justify-between gap-3 p-2.5 rounded-2xl hover:bg-slate-500/5 transition"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <Avatar src={item.avatarUrl} name={item.displayName} size="sm" />
                    <div className="min-w-0">
                      <div className="text-xs sm:text-sm font-semibold cw-text-main truncate">
                        {item.displayName}
                        {isMe && (
                          <span className="ml-1.5 text-[10px] px-1.5 py-0.5 rounded-full cw-soft-blue cw-text-primary">
                            Bạn
                          </span>
                        )}
                      </div>
                      {item.username && (
                        <div className="text-[11px] cw-text-secondary truncate">
                          @{item.username}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-lg leading-none">{item.emoji}</span>
                    {isMe && onRemoveMyReaction && (
                      <button
                        type="button"
                        onClick={() => onRemoveMyReaction(item.emoji)}
                        className="text-[11px] px-2 py-1 rounded-lg border cw-border cw-text-secondary hover:text-rose-600 hover:border-rose-500/30 cursor-pointer"
                      >
                        Gỡ
                      </button>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
