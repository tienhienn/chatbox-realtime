import React, { useState, useEffect, useCallback } from 'react';
import {
  Users,
  UserPlus,
  UserCheck,
  UserX,
  Clock,
  MessageSquare,
  Check,
  X,
  Search,
  Loader2,
  ShieldAlert,
} from 'lucide-react';
import Avatar from './Avatar';
import { friendService } from '../services/friend.service';
import { socket } from '../services/socket';
import { formatLastSeenVN } from '../utils/formatters';

export default function FriendsModal({
  open,
  onClose,
  currentUser,
  onlineUserIds = new Set(),
  onSelectFriend,
  showToast,
  setConfirmDialog,
  onRequestCountChange,
  onFriendRemoved,
}) {
  const [activeTab, setActiveTab] = useState('friends'); // 'friends' | 'incoming' | 'outgoing'
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [friends, setFriends] = useState([]);
  const [incomingRequests, setIncomingRequests] = useState([]);
  const [outgoingRequests, setOutgoingRequests] = useState([]);
  const [processingId, setProcessingId] = useState(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [friendsRes, incomingRes, outgoingRes] = await Promise.all([
        friendService.getFriends(),
        friendService.getIncomingRequests(),
        friendService.getOutgoingRequests(),
      ]);

      if (friendsRes.success) setFriends(friendsRes.friends || []);
      if (incomingRes.success) {
        setIncomingRequests(incomingRes.requests || []);
        if (typeof onRequestCountChange === 'function') {
          onRequestCountChange(incomingRes.requests?.length || 0);
        }
      }
      if (outgoingRes.success) setOutgoingRequests(outgoingRes.requests || []);
    } catch (err) {
      console.error('[FriendsModal loadData error]', err);
    } finally {
      setLoading(false);
    }
  }, [onRequestCountChange]);

  useEffect(() => {
    if (open) {
      loadData();
    }
  }, [open, loadData]);

  // Đồng bộ thời gian thực trạng thái bạn bè & lời mời qua Socket.IO (không cần F5)
  useEffect(() => {
    const handleFriendUpdate = () => {
      loadData();
    };

    socket.on('friend:request-received', handleFriendUpdate);
    socket.on('friend:request-sent', handleFriendUpdate);
    socket.on('friend:request-accepted', handleFriendUpdate);
    socket.on('friend:request-rejected', handleFriendUpdate);
    socket.on('friend:request-cancelled', handleFriendUpdate);
    socket.on('friend:removed', handleFriendUpdate);

    return () => {
      socket.off('friend:request-received', handleFriendUpdate);
      socket.off('friend:request-sent', handleFriendUpdate);
      socket.off('friend:request-accepted', handleFriendUpdate);
      socket.off('friend:request-rejected', handleFriendUpdate);
      socket.off('friend:request-cancelled', handleFriendUpdate);
      socket.off('friend:removed', handleFriendUpdate);
    };
  }, [loadData]);

  // Chấp nhận lời mời kết bạn
  const handleAcceptRequest = async (targetUserId, requesterName) => {
    setProcessingId(targetUserId);
    try {
      const res = await friendService.acceptFriendRequest(targetUserId);
      if (res.success) {
        showToast(`Đã chấp nhận lời mời kết bạn từ ${requesterName || 'người dùng'}.`, 'success');
        await loadData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể chấp nhận lời mời.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  // Từ chối lời mời kết bạn
  const handleRejectRequest = async (targetUserId, requesterName) => {
    setProcessingId(targetUserId);
    try {
      const res = await friendService.rejectFriendRequest(targetUserId);
      if (res.success) {
        showToast(`Đã từ chối lời mời kết bạn từ ${requesterName || 'người dùng'}.`, 'info');
        await loadData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể từ chối lời mời.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  // Hủy lời mời đã gửi đi
  const handleCancelRequest = async (targetUserId, recipientName) => {
    setProcessingId(targetUserId);
    try {
      const res = await friendService.cancelFriendRequest(targetUserId);
      if (res.success) {
        showToast(`Đã hủy lời mời kết bạn tới ${recipientName || 'người dùng'}.`, 'info');
        await loadData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể hủy lời mời.', 'error');
    } finally {
      setProcessingId(null);
    }
  };

  // Hủy kết bạn (Xóa bạn)
  const handleRemoveFriend = (friend) => {
    const friendId = friend._id;
    const friendName = friend.displayName || friend.username || 'người dùng';

    // Đóng Quản lý bạn bè ngay lập tức để hiển thị hộp thoại xác nhận nổi trên ứng dụng
    if (typeof onClose === 'function') {
      onClose();
    }

    if (typeof setConfirmDialog === 'function') {
      setConfirmDialog({
        open: true,
        title: 'Hủy kết bạn?',
        description: `Bạn có chắc chắn muốn hủy kết bạn với ${friendName}? Hai người vẫn có thể nhắn tin qua yêu cầu tin nhắn.`,
        confirmText: 'Hủy kết bạn',
        cancelText: 'Giữ bạn bè',
        variant: 'danger',
        onConfirm: async () => {
          setConfirmDialog((prev) => ({ ...prev, open: false }));
          setProcessingId(friendId);
          try {
            const res = await friendService.removeFriend(friendId);
            if (res.success) {
              showToast(`Đã hủy kết bạn với ${friendName}.`, 'info');
              setFriends((prev) => prev.filter((f) => (f._id || f).toString() !== friendId.toString()));
              if (typeof onFriendRemoved === 'function') {
                onFriendRemoved(friendId);
              }
            }
          } catch (err) {
            showToast(err.response?.data?.message || 'Không thể hủy kết bạn.', 'error');
          } finally {
            setProcessingId(null);
          }
        },
        onCancel: () => {
          // Người dùng bấm Giữ bạn bè hoặc nhấn Escape, giữ nguyên bạn bè và đóng dialog
        },
      });
    }
  };

  if (!open) return null;

  // Lọc danh sách theo ô tìm kiếm
  const filteredFriends = friends.filter((f) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase();
    return (
      (f.displayName || '').toLowerCase().includes(q) ||
      (f.username || '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs">
      <div className="w-full max-w-lg rounded-2xl cw-surface border cw-border shadow-2xl overflow-hidden flex flex-col max-h-[85vh] animate-in fade-in zoom-in-95 duration-150">
        {/* Header */}
        <div className="p-4 sm:p-5 border-b cw-border flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold cw-text-main">Quản lý bạn bè</h3>
              <p className="text-xs cw-text-secondary">
                {friends.length} người bạn • {incomingRequests.length} lời mời chờ duyệt
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl cw-text-secondary hover:cw-surface-secondary transition"
            aria-label="Đóng"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation */}
        <div className="flex border-b cw-border px-4 sm:px-5 gap-2 bg-slate-50/50 dark:bg-slate-900/30">
          <button
            type="button"
            onClick={() => setActiveTab('friends')}
            className={`py-3 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition relative ${
              activeTab === 'friends'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent cw-text-secondary hover:cw-text-main'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Bạn bè</span>
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {friends.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('incoming')}
            className={`py-3 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition relative ${
              activeTab === 'incoming'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent cw-text-secondary hover:cw-text-main'
            }`}
          >
            <UserPlus className="w-4 h-4" />
            <span>Lời mời kết bạn</span>
            {incomingRequests.length > 0 && (
              <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-blue-600 text-white font-bold animate-pulse">
                {incomingRequests.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('outgoing')}
            className={`py-3 px-3 text-xs font-semibold flex items-center gap-1.5 border-b-2 transition relative ${
              activeTab === 'outgoing'
                ? 'border-blue-500 text-blue-600 dark:text-blue-400'
                : 'border-transparent cw-text-secondary hover:cw-text-main'
            }`}
          >
            <Clock className="w-4 h-4" />
            <span>Đã gửi</span>
            <span className="ml-1 px-1.5 py-0.2 rounded-full text-[10px] bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
              {outgoingRequests.length}
            </span>
          </button>
        </div>

        {/* Search bar inside friends tab */}
        {activeTab === 'friends' && friends.length > 0 && (
          <div className="p-3 border-b cw-border">
            <div className="relative">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 cw-text-muted" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Tìm bạn bè theo tên hoặc @username..."
                className="w-full pl-9 pr-3 py-1.5 rounded-xl text-xs cw-input"
              />
            </div>
          </div>
        )}

        {/* Content list */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-2.5">
          {loading ? (
            <div className="py-12 flex flex-col items-center justify-center text-center cw-text-secondary">
              <Loader2 className="w-6 h-6 animate-spin cw-text-primary mb-2" />
              <span className="text-xs">Đang tải danh sách...</span>
            </div>
          ) : activeTab === 'friends' ? (
            filteredFriends.length === 0 ? (
              <div className="py-12 text-center text-xs cw-text-secondary">
                <Users className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                {searchQuery.trim()
                  ? 'Không tìm thấy người bạn nào phù hợp.'
                  : 'Bạn chưa có người bạn nào. Hãy tìm kiếm người dùng và gửi lời mời kết bạn!'}
              </div>
            ) : (
              filteredFriends.map((f) => {
                const isOnline = onlineUserIds.has(f._id.toString());
                return (
                  <div
                    key={f._id}
                    className="p-3 rounded-2xl cw-surface-secondary border cw-border flex items-center justify-between gap-3 hover:border-blue-400/40 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={f.avatarUrl}
                        name={f.displayName || f.username}
                        size="md"
                        isOnline={isOnline}
                      />
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold cw-text-main truncate">
                          {f.displayName || f.username}
                        </h4>
                        <p className="text-[11px] cw-text-secondary truncate">
                          @{f.username} •{' '}
                          {isOnline ? (
                            <span className="text-emerald-500 font-medium">Đang trực tuyến</span>
                          ) : (
                            formatLastSeenVN(f.lastSeen)
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          if (typeof onSelectFriend === 'function') {
                            onSelectFriend(f);
                          }
                        }}
                        className="px-3 py-1.5 rounded-xl bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-950/50 dark:text-blue-400 text-xs font-semibold flex items-center gap-1.5 transition"
                        title="Nhắn tin với bạn bè"
                      >
                        <MessageSquare className="w-3.5 h-3.5" />
                        <span>Nhắn tin</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRemoveFriend(f)}
                        disabled={processingId === f._id}
                        className="p-2 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-500/10 transition"
                        title="Hủy kết bạn"
                        aria-label={`Hủy kết bạn với ${f.displayName || f.username}`}
                      >
                        <UserX className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : activeTab === 'incoming' ? (
            incomingRequests.length === 0 ? (
              <div className="py-12 text-center text-xs cw-text-secondary">
                <UserCheck className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                Không có lời mời kết bạn nào đang chờ duyệt.
              </div>
            ) : (
              incomingRequests.map((req) => {
                const requester = req.requesterId;
                if (!requester) return null;
                const isOnline = onlineUserIds.has(requester._id.toString());
                const isProcessing = processingId === requester._id.toString();

                return (
                  <div
                    key={req._id}
                    className="p-3.5 rounded-2xl cw-surface-secondary border cw-border flex items-center justify-between gap-3 hover:border-blue-400/40 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={requester.avatarUrl}
                        name={requester.displayName || requester.username}
                        size="md"
                        isOnline={isOnline}
                      />
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold cw-text-main truncate">
                          {requester.displayName || requester.username}
                        </h4>
                        <p className="text-[11px] cw-text-secondary truncate">
                          @{requester.username} • Muốn kết bạn với bạn
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleAcceptRequest(requester._id, requester.displayName)}
                        disabled={isProcessing}
                        className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5 shadow-2xs transition active:scale-95 disabled:opacity-50"
                      >
                        {isProcessing ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>Chấp nhận</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => handleRejectRequest(requester._id, requester.displayName)}
                        disabled={isProcessing}
                        className="px-2.5 py-1.5 rounded-xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-semibold transition"
                        title="Từ chối lời mời"
                      >
                        <span>Từ chối</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )
          ) : (
            // Outgoing requests tab
            outgoingRequests.length === 0 ? (
              <div className="py-12 text-center text-xs cw-text-secondary">
                <Clock className="w-8 h-8 mx-auto mb-2 text-slate-300 dark:text-slate-600" />
                Bạn chưa gửi lời mời kết bạn nào đang chờ phản hồi.
              </div>
            ) : (
              outgoingRequests.map((req) => {
                const recipient = req.recipientId;
                if (!recipient) return null;
                const isOnline = onlineUserIds.has(recipient._id.toString());
                const isProcessing = processingId === recipient._id.toString();

                return (
                  <div
                    key={req._id}
                    className="p-3.5 rounded-2xl cw-surface-secondary border cw-border flex items-center justify-between gap-3 hover:border-blue-400/40 transition"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar
                        src={recipient.avatarUrl}
                        name={recipient.displayName || recipient.username}
                        size="md"
                        isOnline={isOnline}
                      />
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold cw-text-main truncate">
                          {recipient.displayName || recipient.username}
                        </h4>
                        <p className="text-[11px] cw-text-secondary truncate">
                          @{recipient.username} • Đang chờ phản hồi
                        </p>
                      </div>
                    </div>

                    <div className="shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCancelRequest(recipient._id, recipient.displayName)}
                        disabled={isProcessing}
                        className="px-3 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-rose-600 hover:border-rose-300 dark:hover:border-rose-900 text-xs font-semibold transition"
                      >
                        {isProcessing ? 'Đang hủy...' : 'Hủy lời mời'}
                      </button>
                    </div>
                  </div>
                );
              })
            )
          )}
        </div>
      </div>
    </div>
  );
}

