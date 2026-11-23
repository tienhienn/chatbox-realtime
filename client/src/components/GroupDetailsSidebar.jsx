import React, { useState, useEffect, useRef, useCallback } from 'react';
import QRCode from 'qrcode';
import Avatar from './Avatar';
import SecureImage from './SecureImage';
import { triggerSecureDownload } from '../services/mediaService';
import { chatService } from '../services/chat.service';
import { authService } from '../services/auth.service';
import {
  resolveMediaUrl,
  formatFileSize,
  formatTimeVN,
} from '../utils/formatters';
import {
  X,
  Edit2,
  Camera,
  Check,
  Users,
  Shield,
  UserPlus,
  UserMinus,
  LogOut,
  Bell,
  BellOff,
  Image as ImageIcon,
  FileText,
  Download,
  ZoomIn,
  ChevronDown,
  ChevronRight,
  Search,
  Loader2,
  Ban,
  Unlock,
  Phone,
  Video,
  AlertTriangle,
  Trash2,
  QrCode,
  Copy,
  RefreshCw,
  Link2,
} from 'lucide-react';

function getFileExtensionBadge(filename = '') {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return 'FILE';
  return filename.slice(idx + 1).toUpperCase().slice(0, 5) || 'FILE';
}

/**
 * Thanh bên phải (Right Sidebar / Mobile Drawer) hiển thị Thông tin nhóm hoặc Thông tin hội thoại 1-1:
 * - Đổi tên nhóm & Đổi ảnh đại diện từ máy tính (có xem trước trước khi lưu)
 * - Quản lý thành viên nhóm (Phân quyền Quản trị viên / Thành viên, Thêm, Xóa, Rời nhóm)
 * - Ảnh và video đã chia sẻ (Thumbnail thật, mở Lightbox, tải xuống bảo mật, phân trang)
 * - Tệp đã chia sẻ (PDF, DOCX, ZIP, TXT... kèm dung lượng, thời gian, tải xuống)
 * - Cài đặt thông báo (Tắt thông báo / Bật thông báo) & Chặn người dùng (cho chat 1-1)
 */
export default function GroupDetailsSidebar({
  open,
  onClose,
  conversation,
  currentUser,
  onlineUserIds,
  onConversationUpdated,
  onLeaveGroupSuccess,
  onDeleteConversationSuccess,
  onOpenLightbox,
  onToggleBlockUser,
  onStartCall,
  showToast,
  setConfirmDialog,
  refreshTrigger = 0,
}) {
  const isGroup = conversation?.type === 'group';
  const isCurrentMember =
    isGroup &&
    (conversation?.members || []).some(
      (m) => (m._id || m).toString() === currentUser?._id?.toString()
    );
  const isCurrentAdmin =
    isGroup &&
    (conversation?.admins || []).some(
      (a) => (a._id || a).toString() === currentUser?._id?.toString()
    );
  const canInviteMembers =
    isCurrentMember && (conversation?.allowMemberInvite !== false || isCurrentAdmin);

  // Chỉnh sửa tên nhóm
  const [isEditingName, setIsEditingName] = useState(false);
  const [newName, setNewName] = useState('');
  const [savingName, setSavingName] = useState(false);

  // Tải ảnh đại diện nhóm từ tệp máy tính
  const [selectedAvatarFile, setSelectedAvatarFile] = useState(null);
  const [avatarPreviewUrl, setAvatarPreviewUrl] = useState(null);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarUploadProgress, setAvatarUploadProgress] = useState(0);
  const avatarInputRef = useRef(null);

  // Tìm kiếm & thêm thành viên
  const [showAddMemberBox, setShowAddMemberBox] = useState(false);
  const [memberSearchQuery, setMemberSearchQuery] = useState('');
  const [memberSearchResults, setMemberSearchResults] = useState([]);
  const [searchingMembers, setSearchingMembers] = useState(false);
  const [addingMemberId, setAddingMemberId] = useState(null);

  // Link & Mã QR mời tham gia nhóm
  const [inviteCode, setInviteCode] = useState(conversation?.inviteCode || '');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [loadingInviteLink, setLoadingInviteLink] = useState(false);
  const [copiedInviteLink, setCopiedInviteLink] = useState(false);
  const [showQrPanel, setShowQrPanel] = useState(false);

  useEffect(() => {
    setInviteCode(conversation?.inviteCode || '');
  }, [conversation?._id, conversation?.inviteCode]);

  useEffect(() => {
    if (!inviteCode || !showQrPanel) {
      setQrDataUrl('');
      return;
    }
    const url = `${window.location.origin}/join/${inviteCode}`;
    QRCode.toDataURL(url, { width: 220, margin: 2 })
      .then((dataUrl) => setQrDataUrl(dataUrl))
      .catch(() => setQrDataUrl(''));
  }, [inviteCode, showQrPanel]);

  // Các mục thu gọn / mở rộng (Accordion sections)
  const [expandedSections, setExpandedSections] = useState({
    members: true,
    media: true,
    files: true,
    settings: true,
  });

  // Ảnh đã chia sẻ (Shared images)
  const [sharedImages, setSharedImages] = useState([]);
  const [imagesPage, setImagesPage] = useState(1);
  const [hasMoreImages, setHasMoreImages] = useState(false);
  const [totalImages, setTotalImages] = useState(0);
  const [loadingImages, setLoadingImages] = useState(false);

  // Tệp đã chia sẻ (Shared files)
  const [sharedFiles, setSharedFiles] = useState([]);
  const [filesPage, setFilesPage] = useState(1);
  const [hasMoreFiles, setHasMoreFiles] = useState(false);
  const [totalFiles, setTotalFiles] = useState(0);
  const [loadingFiles, setLoadingFiles] = useState(false);

  // Cài đặt thông báo (Mute/Unmute)
  const [togglingMute, setTogglingMute] = useState(false);

  const toggleSection = (key) => {
    setExpandedSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  // Đồng bộ tên nhóm khi chuyển cuộc trò chuyện
  useEffect(() => {
    if (conversation) {
      setNewName(conversation.name || '');
      setIsEditingName(false);
      clearAvatarSelection();
      setShowAddMemberBox(false);
      setMemberSearchQuery('');
      setMemberSearchResults([]);
    }
  }, [conversation?._id, conversation?.name]);

  const clearAvatarSelection = () => {
    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    setSelectedAvatarFile(null);
    setAvatarPreviewUrl(null);
    setAvatarUploadProgress(0);
    if (avatarInputRef.current) avatarInputRef.current.value = '';
  };

  useEffect(() => {
    return () => {
      if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    };
  }, [avatarPreviewUrl]);

  // Nạp danh sách Ảnh và Tệp đã chia sẻ
  const fetchSharedMedia = useCallback(
    async (pageToLoad = 1, append = false) => {
      if (!conversation?._id) return;
      setLoadingImages(true);
      try {
        const res = await chatService.getConversationAttachments(
          conversation._id,
          'image',
          pageToLoad,
          9
        );
        if (res.success) {
          setSharedImages((prev) => (append ? [...prev, ...res.items] : res.items));
          setImagesPage(pageToLoad);
          setHasMoreImages(res.hasMore);
          setTotalImages(res.total || 0);
        }
      } catch (err) {
        console.error('Lỗi tải danh sách ảnh đã chia sẻ:', err);
      } finally {
        setLoadingImages(false);
      }
    },
    [conversation?._id]
  );

  const fetchSharedFiles = useCallback(
    async (pageToLoad = 1, append = false) => {
      if (!conversation?._id) return;
      setLoadingFiles(true);
      try {
        const res = await chatService.getConversationAttachments(
          conversation._id,
          'file',
          pageToLoad,
          8
        );
        if (res.success) {
          setSharedFiles((prev) => (append ? [...prev, ...res.items] : res.items));
          setFilesPage(pageToLoad);
          setHasMoreFiles(res.hasMore);
          setTotalFiles(res.total || 0);
        }
      } catch (err) {
        console.error('Lỗi tải danh sách tệp đã chia sẻ:', err);
      } finally {
        setLoadingFiles(false);
      }
    },
    [conversation?._id]
  );

  useEffect(() => {
    if (open && conversation?._id) {
      fetchSharedMedia(1, false);
      fetchSharedFiles(1, false);
    }
  }, [open, conversation?._id, refreshTrigger, fetchSharedMedia, fetchSharedFiles]);

  // Tìm kiếm người dùng để thêm vào nhóm
  useEffect(() => {
    if (!memberSearchQuery.trim() || !isGroup || !conversation) {
      setMemberSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      setSearchingMembers(true);
      try {
        const res = await authService.searchUsers(memberSearchQuery.trim());
        if (res.success) {
          const existingIds = new Set(
            (conversation.members || []).map((m) => (m._id || m).toString())
          );
          setMemberSearchResults(
            (res.users || []).filter((u) => !existingIds.has(u._id.toString()))
          );
        }
      } catch (err) {
        console.error('Lỗi tìm kiếm thành viên:', err);
      } finally {
        setSearchingMembers(false);
      }
    }, 260);
    return () => clearTimeout(timer);
  }, [memberSearchQuery, isGroup, conversation]);

  if (!open || !conversation) return null;

  // Xử lý đổi tên nhóm
  const handleSaveGroupName = async (e) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed) {
      showToast('Tên nhóm không được để trống.', 'error');
      return;
    }
    if (trimmed === conversation.name) {
      setIsEditingName(false);
      return;
    }

    setSavingName(true);
    try {
      const res = await chatService.updateConversation(conversation._id, {
        name: trimmed,
      });
      if (res.success && res.conversation) {
        onConversationUpdated(res.conversation);
        setIsEditingName(false);
        showToast('Đã đổi tên nhóm thành công.', 'success');
      }
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Không thể đổi tên nhóm.',
        'error'
      );
    } finally {
      setSavingName(false);
    }
  };

  // Xử lý chọn tệp ảnh đại diện nhóm từ máy tính
  const handleSelectGroupAvatar = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : '';
    const allowedExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

    if (!allowedMimes.includes(file.type) && !allowedExts.includes(ext)) {
      showToast('Chỉ hỗ trợ định dạng ảnh JPG, JPEG, PNG, WEBP hoặc GIF.', 'error');
      return;
    }

    if (file.size > 5 * 1024 * 1024) {
      showToast('Dung lượng ảnh đại diện nhóm tối đa là 5MB.', 'error');
      return;
    }

    if (avatarPreviewUrl) URL.revokeObjectURL(avatarPreviewUrl);
    setSelectedAvatarFile(file);
    setAvatarPreviewUrl(URL.createObjectURL(file));
  };

  // Lưu ảnh đại diện nhóm mới
  const handleSaveGroupAvatar = async () => {
    if (!selectedAvatarFile) return;
    setUploadingAvatar(true);
    setAvatarUploadProgress(0);
    try {
      const uploadRes = await chatService.uploadImage(
        selectedAvatarFile,
        (pct) => setAvatarUploadProgress(pct),
        'avatar'
      );
      if (uploadRes.success && uploadRes.data?.url) {
        const updateRes = await chatService.updateConversation(conversation._id, {
          avatarUrl: uploadRes.data.url,
        });
        if (updateRes.success && updateRes.conversation) {
          onConversationUpdated(updateRes.conversation);
          clearAvatarSelection();
          showToast('Đã cập nhật ảnh đại diện nhóm thành công.', 'success');
        }
      }
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Không thể cập nhật ảnh đại diện nhóm.',
        'error'
      );
    } finally {
      setUploadingAvatar(false);
      setAvatarUploadProgress(0);
    }
  };

  // Thêm thành viên vào nhóm
  const handleAddMember = async (targetUser) => {
    setAddingMemberId(targetUser._id);
    try {
      const res = await chatService.addMembers(conversation._id, [targetUser._id]);
      if (res.success) {
        if (res.conversation && (res.addedMemberIds || []).length > 0) {
          onConversationUpdated?.(res.conversation);
        }
        setMemberSearchQuery('');
        setMemberSearchResults([]);
        setShowAddMemberBox(false);
        showToast(
          res.message || `Đã xử lý lời mời cho ${targetUser.displayName || targetUser.username}.`,
          'success'
        );
      }
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Không thể thêm thành viên.',
        'error'
      );
    } finally {
      setAddingMemberId(null);
    }
  };

  // Xóa thành viên khỏi nhóm
  const handleRemoveMember = (member) => {
    const memberId = (member._id || member).toString();
    setConfirmDialog({
      open: true,
      title: 'Xóa thành viên khỏi nhóm?',
      description: `Bạn có chắc chắn muốn xóa ${
        member.displayName || member.username
      } khỏi nhóm trò chuyện này?`,
      confirmText: 'Xóa thành viên',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, open: false }));
        try {
          const res = await chatService.removeMember(conversation._id, memberId);
          if (res.success && res.conversation) {
            onConversationUpdated(res.conversation);
            showToast('Đã xóa thành viên khỏi nhóm.', 'info');
          }
        } catch (err) {
          showToast(
            err.response?.data?.message || 'Không thể xóa thành viên.',
            'error'
          );
        }
      },
    });
  };

  // Rời khỏi nhóm
  const handleLeaveGroup = () => {
    setConfirmDialog({
      open: true,
      title: 'Rời khỏi nhóm trò chuyện?',
      description: 'Bạn sẽ không còn nhận được tin nhắn mới từ nhóm này nữa.',
      confirmText: 'Rời khỏi nhóm',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, open: false }));
        try {
          const res = await chatService.removeMember(conversation._id, currentUser._id);
          if (res.success) {
            onLeaveGroupSuccess(conversation._id);
          }
        } catch (err) {
          showToast(
            err.response?.data?.message || 'Không thể rời khỏi nhóm.',
            'error'
          );
        }
      },
    });
  };

  // Xóa cuộc trò chuyện khỏi danh sách của riêng người dùng này (Delete for me)
  const handleDeleteConversationForMe = () => {
    if (!conversation?._id) return;
    setConfirmDialog({
      open: true,
      title: 'Xóa cuộc trò chuyện?',
      description: isGroup
        ? 'Cuộc trò chuyện nhóm này sẽ bị xóa khỏi danh sách của bạn và lịch sử tin nhắn cũ sẽ không còn hiển thị ở phía bạn. Bạn vẫn là thành viên của nhóm và các thành viên khác không bị ảnh hưởng.'
        : 'Cuộc trò chuyện này sẽ bị xóa khỏi danh sách của bạn và lịch sử tin nhắn cũ sẽ không còn hiển thị ở phía bạn. Đối phương vẫn giữ nguyên cuộc trò chuyện này.',
      confirmText: 'Xóa cuộc trò chuyện',
      variant: 'danger',
      onConfirm: async () => {
        setConfirmDialog((prev) => ({ ...prev, open: false }));
        try {
          const res = await chatService.deleteConversationForMe(conversation._id);
          if (res.success) {
            if (typeof onDeleteConversationSuccess === 'function') {
              onDeleteConversationSuccess(conversation._id);
            }
            if (typeof onClose === 'function') {
              onClose();
            }
          }
        } catch (err) {
          showToast(
            err.response?.data?.message || 'Không thể xóa cuộc trò chuyện.',
            'error'
          );
        }
      },
    });
  };

  // Bật / Tắt thông báo cuộc trò chuyện
  const handleToggleMute = async () => {
    if (togglingMute) return;
    setTogglingMute(true);
    const nextMuted = !conversation.isMuted;
    try {
      const res = await chatService.setConversationMute(conversation._id, nextMuted);
      if (res.success) {
        onConversationUpdated({
          ...conversation,
          isMuted: nextMuted,
        });
        showToast(
          nextMuted
            ? 'Đã tắt thông báo cho cuộc trò chuyện này.'
            : 'Đã bật thông báo cho cuộc trò chuyện này.',
          'info'
        );
      }
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Không thể thay đổi cài đặt thông báo.',
        'error'
      );
    } finally {
      setTogglingMute(false);
    }
  };

  if (!open || !conversation) return null;

  // Thông tin đối phương nếu là chat 1-1
  const otherUser = !isGroup
    ? (conversation.members || []).find(
        (m) => (m._id || m).toString() !== currentUser?._id?.toString()
      ) || conversation.members?.[0]
    : null;

  const isOtherOnline = otherUser
    ? onlineUserIds.has((otherUser._id || otherUser).toString())
    : false;

  const isBlockedByMe = Boolean(conversation.blockStatus?.isBlockedByMe);
  const isBlockedByOther = Boolean(conversation.blockStatus?.isBlockedByOther);

  return (
    <>
      {/* Lớp phủ mờ trên thiết bị di động / màn hình nhỏ */}
      <div
        className="fixed inset-0 bg-slate-950/40 backdrop-blur-xs z-30 lg:hidden"
        onClick={onClose}
        aria-hidden="true"
      />

      <aside
        aria-label={isGroup ? 'Thông tin nhóm' : 'Thông tin cuộc trò chuyện'}
        className="fixed inset-y-0 right-0 z-40 w-full max-w-sm lg:static lg:z-10 lg:w-80 xl:w-96 cw-surface border-l cw-border flex flex-col shrink-0 h-full shadow-xl lg:shadow-none transition-all duration-200"
      >
        {/* Thanh tiêu đề Sidebar */}
        <div className="h-16 px-4 border-b cw-border flex items-center justify-between shrink-0">
          <h3 className="text-sm font-bold cw-text-main">
            {isGroup ? 'Thông tin nhóm' : 'Thông tin hội thoại'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng bảng thông tin"
            title="Đóng"
            className="p-2 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Nội dung cuộn */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* ========================================================== */}
          {/* 1. THẺ THÔNG TIN CHÍNH (AVATAR, TÊN, HÀNH ĐỘNG NHANH)      */}
          {/* ========================================================== */}
          <div className="cw-surface-secondary border cw-border rounded-2xl p-4 flex flex-col items-center text-center space-y-3">
            <div className="relative group">
              <Avatar
                src={
                  avatarPreviewUrl ||
                  (isGroup ? conversation.avatarUrl : otherUser?.avatarUrl)
                }
                name={isGroup ? conversation.name : otherUser?.displayName || otherUser?.username}
                size="xl"
                isOnline={!isGroup ? isOtherOnline : undefined}
              />

              {isGroup && isCurrentMember && (
                <>
                  <input
                    ref={avatarInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    onChange={handleSelectGroupAvatar}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => avatarInputRef.current?.click()}
                    aria-label="Đổi ảnh đại diện nhóm"
                    title="Đổi ảnh đại diện (Dành cho mọi thành viên nhóm)"
                    className="absolute -bottom-1 -right-1 p-2 rounded-full cw-btn-primary shadow-md hover:scale-105 transition cursor-pointer"
                  >
                    <Camera className="w-3.5 h-3.5" />
                  </button>
                </>
              )}
            </div>

            {/* Nếu thành viên vừa chọn ảnh đại diện mới -> hiển thị nút Lưu / Hủy */}
            {selectedAvatarFile && (
              <div className="w-full p-2.5 rounded-xl cw-surface border cw-border space-y-2 text-xs">
                <p className="font-medium cw-text-main truncate">
                  {selectedAvatarFile.name} ({formatFileSize(selectedAvatarFile.size)})
                </p>
                {uploadingAvatar && (
                  <div className="w-full h-1.5 rounded-full bg-blue-200 dark:bg-slate-700 overflow-hidden">
                    <div
                      className="h-full bg-blue-500 transition-all duration-150"
                      style={{ width: `${avatarUploadProgress}%` }}
                    />
                  </div>
                )}
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={clearAvatarSelection}
                    disabled={uploadingAvatar}
                    className="px-3 py-1 rounded-lg cw-surface-secondary cw-text-main border cw-border font-medium"
                  >
                    Hủy
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveGroupAvatar}
                    disabled={uploadingAvatar}
                    className="px-3 py-1 rounded-lg cw-btn-primary font-semibold flex items-center gap-1"
                  >
                    {uploadingAvatar ? (
                      <>
                        <Loader2 className="w-3 h-3 animate-spin" />
                        <span>Đang lưu...</span>
                      </>
                    ) : (
                      <>
                        <Check className="w-3 h-3" />
                        <span>Lưu ảnh đại diện</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Tên nhóm hoặc Tên người dùng */}
            {isGroup ? (
              <div className="w-full space-y-1">
                {isEditingName ? (
                  <form onSubmit={handleSaveGroupName} className="space-y-2">
                    <input
                      type="text"
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      maxLength={100}
                      placeholder="Nhập tên nhóm..."
                      className="w-full cw-input rounded-xl px-3 py-1.5 text-sm text-center font-semibold"
                      autoFocus
                    />
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingName(false);
                          setNewName(conversation.name || '');
                        }}
                        disabled={savingName}
                        className="px-3 py-1 rounded-lg text-xs font-medium cw-surface cw-text-main border cw-border"
                      >
                        Hủy
                      </button>
                      <button
                        type="submit"
                        disabled={savingName || !newName.trim()}
                        className="px-3 py-1 rounded-lg text-xs font-semibold cw-btn-primary flex items-center gap-1"
                      >
                        {savingName ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Check className="w-3 h-3" />
                        )}
                        <span>Lưu</span>
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center justify-center gap-1.5">
                    <h4 className="text-base font-bold cw-text-main break-words">
                      {conversation.name}
                    </h4>
                    {isCurrentAdmin && (
                      <button
                        type="button"
                        onClick={() => setIsEditingName(true)}
                        aria-label="Đổi tên nhóm"
                        title="Đổi tên nhóm"
                        className="p-1 rounded-lg cw-text-secondary hover:cw-text-primary hover:bg-blue-500/10 transition"
                      >
                        <Edit2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                )}

                <p className="text-xs cw-text-secondary">
                  {conversation.members?.length || 0} thành viên
                </p>

                {isCurrentAdmin && !isEditingName && !selectedAvatarFile && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setIsEditingName(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cw-surface cw-text-main border cw-border hover:bg-blue-500/10 transition"
                    >
                      <Edit2 className="w-3.5 h-3.5 cw-text-primary" />
                      <span>Đổi tên nhóm</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => avatarInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-medium cw-surface cw-text-main border cw-border hover:bg-blue-500/10 transition"
                    >
                      <Camera className="w-3.5 h-3.5 cw-text-primary" />
                      <span>Đổi ảnh đại diện</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full space-y-1">
                <h4 className="text-base font-bold cw-text-main break-words">
                  {otherUser?.displayName || otherUser?.username}
                </h4>
                <p className="text-xs cw-text-secondary">@{otherUser?.username}</p>
                {otherUser?.bio && (
                  <p className="text-xs cw-text-main pt-1 italic">"{otherUser.bio}"</p>
                )}

                {/* Nút Gọi thoại & Gọi video nhanh trong thông tin 1-1 */}
                {!isBlockedByMe && !isBlockedByOther && onStartCall && (
                  <div className="flex items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => onStartCall('voice')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white transition"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      <span>Gọi thoại</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onStartCall('video')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white transition"
                    >
                      <Video className="w-3.5 h-3.5" />
                      <span>Gọi video</span>
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ========================================================== */}
          {/* 2. CÀI ĐẶT THÔNG BÁO & QUYỀN RIÊNG TƯ                      */}
          {/* ========================================================== */}
          <div className="cw-surface-secondary border cw-border rounded-2xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-2 rounded-xl cw-soft-blue cw-text-primary shrink-0">
                  {conversation.isMuted ? (
                    <BellOff className="w-4 h-4" />
                  ) : (
                    <Bell className="w-4 h-4" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-xs font-semibold cw-text-main">
                    {conversation.isMuted ? 'Đang tắt thông báo' : 'Thông báo cuộc trò chuyện'}
                  </p>
                  <p className="text-[11px] cw-text-secondary truncate">
                    {conversation.isMuted
                      ? 'Vẫn nhận tin nhắn nhưng không phát âm báo'
                      : 'Nhận đầy đủ âm báo và thông báo mới'}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleToggleMute}
                disabled={togglingMute}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition shrink-0 ${
                  conversation.isMuted
                    ? 'cw-btn-primary'
                    : 'cw-surface cw-text-main border cw-border hover:bg-blue-500/10'
                }`}
              >
                {conversation.isMuted ? 'Bật thông báo' : 'Tắt thông báo'}
              </button>
            </div>

            {/* Chặn / Bỏ chặn người dùng trong chat 1-1 */}
            {!isGroup && otherUser && onToggleBlockUser && (
              <div className="pt-2 border-t cw-border flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="p-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0">
                    {isBlockedByMe ? (
                      <Unlock className="w-4 h-4" />
                    ) : (
                      <Ban className="w-4 h-4" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs font-semibold cw-text-main">
                      {isBlockedByMe ? 'Đã chặn người dùng' : 'Chặn người dùng'}
                    </p>
                    <p className="text-[11px] cw-text-secondary truncate">
                      {isBlockedByMe
                        ? 'Bỏ chặn để gửi tin nhắn và gọi điện'
                        : 'Ngăn gửi tin nhắn và cuộc gọi mới'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onToggleBlockUser(otherUser, isBlockedByMe)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition shrink-0 ${
                    isBlockedByMe
                      ? 'cw-surface cw-text-main border cw-border hover:bg-blue-500/10'
                      : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/30 hover:bg-rose-500/20'
                  }`}
                >
                  {isBlockedByMe ? 'Bỏ chặn' : 'Chặn người dùng'}
                </button>
              </div>
            )}
          </div>

          {/* ========================================================== */}
          {/* 3. DANH SÁCH THÀNH VIÊN NHÓM (CHỈ HIỂN THỊ CHO NHÓM)       */}
          {/* ========================================================== */}
          {isGroup && (
            <div className="cw-surface-secondary border cw-border rounded-2xl overflow-hidden">
              <button
                type="button"
                onClick={() => toggleSection('members')}
                className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-blue-500/5 transition"
              >
                <span className="text-xs font-bold cw-text-main flex items-center gap-2">
                  <Users className="w-4 h-4 cw-text-primary" />
                  <span>Thành viên nhóm ({conversation.members?.length || 0})</span>
                </span>
                {expandedSections.members ? (
                  <ChevronDown className="w-4 h-4 cw-text-secondary" />
                ) : (
                  <ChevronRight className="w-4 h-4 cw-text-secondary" />
                )}
              </button>

              {expandedSections.members && (
                <div className="px-3 pb-3 space-y-2.5 border-t cw-border pt-2.5">
                  {isCurrentAdmin && (
                    <div className="flex items-center justify-between gap-2 p-2.5 rounded-xl cw-surface border cw-border">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold cw-text-main">
                          Cho phép thành viên mời người
                        </p>
                        <p className="text-[11px] cw-text-secondary">
                          Thành viên thường có thể mời bạn bè hoặc gửi lời mời nhóm
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const nextVal = conversation?.allowMemberInvite === false;
                            const res = await chatService.updateConversation(conversation._id, {
                              allowMemberInvite: nextVal,
                            });
                            if (res.success && res.conversation) {
                              onConversationUpdated?.(res.conversation);
                              showToast(
                                nextVal
                                  ? 'Đã bật quyền mời thành viên cho mọi người.'
                                  : 'Đã giới hạn chỉ quản trị viên được mời thành viên.',
                                'info'
                              );
                            }
                          } catch (err) {
                            showToast(
                              err.response?.data?.message || 'Không thể cập nhật quyền mời.',
                              'error'
                            );
                          }
                        }}
                        className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold shrink-0 cursor-pointer transition ${
                          conversation?.allowMemberInvite !== false
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-slate-500/15 cw-text-secondary'
                        }`}
                      >
                        {conversation?.allowMemberInvite !== false ? 'Đang bật' : 'Đã tắt'}
                      </button>
                    </div>
                  )}

                  {canInviteMembers && (
                    <div className="space-y-2">
                      <button
                        type="button"
                        onClick={() => setShowAddMemberBox((v) => !v)}
                        className="w-full py-2 px-3 rounded-xl cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition"
                      >
                        <UserPlus className="w-3.5 h-3.5" />
                        <span>Thêm thành viên</span>
                      </button>

                      {/* Link & Mã QR mời tham gia nhóm */}
                      <div className="p-2.5 rounded-xl cw-surface border cw-border space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold cw-text-main flex items-center gap-1.5">
                            <QrCode className="w-3.5 h-3.5 cw-text-primary" />
                            <span>Link & QR mời nhóm</span>
                          </span>
                          <button
                            type="button"
                            disabled={loadingInviteLink}
                            onClick={async () => {
                              if (!inviteCode) {
                                setLoadingInviteLink(true);
                                try {
                                  const res = await chatService.createOrGetGroupInviteLink(
                                    conversation._id
                                  );
                                  if (res.inviteCode) {
                                    setInviteCode(res.inviteCode);
                                    setShowQrPanel(true);
                                  }
                                } catch (err) {
                                  onNotify?.(
                                    err.response?.data?.message || 'Không thể tạo link mời.',
                                    'error'
                                  );
                                } finally {
                                  setLoadingInviteLink(false);
                                }
                              } else {
                                setShowQrPanel((v) => !v);
                              }
                            }}
                            className="text-[11px] font-semibold cw-text-primary hover:underline cursor-pointer"
                          >
                            {loadingInviteLink
                              ? 'Đang tạo...'
                              : !inviteCode
                                ? 'Tạo link mời'
                                : showQrPanel
                                  ? 'Thu gọn'
                                  : 'Hiển thị'}
                          </button>
                        </div>

                        {showQrPanel && inviteCode && (
                          <div className="space-y-2.5 pt-1">
                            <div className="flex items-center gap-1.5">
                              <input
                                type="text"
                                readOnly
                                value={`${window.location.origin}/join/${inviteCode}`}
                                className="flex-1 min-w-0 cw-surface-secondary border cw-border rounded-lg px-2.5 py-1.5 text-[11px] cw-text-secondary"
                              />
                              <button
                                type="button"
                                onClick={async () => {
                                  try {
                                    await navigator.clipboard.writeText(
                                      `${window.location.origin}/join/${inviteCode}`
                                    );
                                    setCopiedInviteLink(true);
                                    setTimeout(() => setCopiedInviteLink(false), 1800);
                                  } catch {
                                    onNotify?.('Không thể sao chép link.', 'error');
                                  }
                                }}
                                title="Sao chép link mời"
                                className="px-2.5 py-1.5 rounded-lg cw-soft-blue cw-text-primary text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                              >
                                <Copy className="w-3 h-3" />
                                <span>{copiedInviteLink ? 'Đã chép' : 'Copy'}</span>
                              </button>
                            </div>

                            {qrDataUrl && (
                              <div className="flex flex-col items-center gap-2 p-2.5 rounded-xl bg-white border cw-border">
                                <img
                                  src={qrDataUrl}
                                  alt={`Mã QR mời vào nhóm ${conversation.name}`}
                                  className="w-36 h-36 object-contain"
                                />
                                <a
                                  href={qrDataUrl}
                                  download={`qr-${conversation.name || 'group'}.png`}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-600 hover:underline"
                                >
                                  <Download className="w-3 h-3" />
                                  <span>Tải mã QR</span>
                                </a>
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                disabled={loadingInviteLink}
                                onClick={async () => {
                                  setLoadingInviteLink(true);
                                  try {
                                    const res = await chatService.createOrGetGroupInviteLink(
                                      conversation._id,
                                      true
                                    );
                                    if (res.inviteCode) {
                                      setInviteCode(res.inviteCode);
                                      onNotify?.('Đã làm mới link mời nhóm.', 'success');
                                    }
                                  } catch (err) {
                                    onNotify?.(
                                      err.response?.data?.message || 'Không thể làm mới link.',
                                      'error'
                                    );
                                  } finally {
                                    setLoadingInviteLink(false);
                                  }
                                }}
                                className="flex-1 py-1.5 px-2.5 rounded-lg border cw-border cw-surface-secondary hover:bg-blue-500/10 text-[11px] font-medium cw-text-main inline-flex items-center justify-center gap-1"
                              >
                                <RefreshCw className="w-3 h-3" />
                                <span>Làm mới</span>
                              </button>

                              {isCurrentAdmin && (
                                <button
                                  type="button"
                                  disabled={loadingInviteLink}
                                  onClick={async () => {
                                    setLoadingInviteLink(true);
                                    try {
                                      await chatService.revokeGroupInviteLink(conversation._id);
                                      setInviteCode('');
                                      setShowQrPanel(false);
                                      onNotify?.('Đã thu hồi link mời nhóm.', 'info');
                                    } catch (err) {
                                      onNotify?.(
                                        err.response?.data?.message || 'Không thể thu hồi link.',
                                        'error'
                                      );
                                    } finally {
                                      setLoadingInviteLink(false);
                                    }
                                  }}
                                  className="py-1.5 px-2.5 rounded-lg border border-rose-500/30 hover:bg-rose-500/10 text-rose-500 text-[11px] font-medium inline-flex items-center gap-1"
                                >
                                  <Link2 className="w-3 h-3" />
                                  <span>Thu hồi</span>
                                </button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>

                      {showAddMemberBox && (
                        <div className="p-2.5 rounded-xl cw-surface border cw-border space-y-2">
                          <div className="relative">
                            <Search className="w-3.5 h-3.5 cw-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
                            <input
                              type="text"
                              value={memberSearchQuery}
                              onChange={(e) => setMemberSearchQuery(e.target.value)}
                              placeholder="Tìm theo tên hoặc tên đăng nhập..."
                              className="w-full cw-input rounded-lg py-1.5 pl-8 pr-2.5 text-xs"
                            />
                          </div>

                          {searchingMembers ? (
                            <p className="text-[11px] cw-text-secondary text-center py-2">
                              Đang tìm kiếm...
                            </p>
                          ) : memberSearchResults.length > 0 ? (
                            <div className="max-h-36 overflow-y-auto divide-y cw-border">
                              {memberSearchResults.map((u) => (
                                <div
                                  key={u._id}
                                  className="py-1.5 px-1 flex items-center justify-between gap-2 text-xs"
                                >
                                  <div className="flex items-center gap-2 min-w-0">
                                    <Avatar src={u.avatarUrl} name={u.displayName} size="xs" />
                                    <span className="truncate font-medium cw-text-main">
                                      {u.displayName}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={addingMemberId === u._id}
                                    onClick={() => handleAddMember(u)}
                                    className="px-2.5 py-1 rounded-lg cw-btn-primary text-[11px] font-semibold shrink-0"
                                  >
                                    {addingMemberId === u._id ? '...' : 'Thêm'}
                                  </button>
                                </div>
                              ))}
                            </div>
                          ) : memberSearchQuery.trim() ? (
                            <p className="text-[11px] cw-text-secondary text-center py-1">
                              Không tìm thấy người dùng phù hợp.
                            </p>
                          ) : null}
                        </div>
                      )}
                    </div>
                  )}

                  <div className="max-h-60 overflow-y-auto divide-y cw-border">
                    {(conversation.members || []).map((m) => {
                      const mId = (m._id || m).toString();
                      const isAdmin = (conversation.admins || []).some(
                        (a) => (a._id || a).toString() === mId
                      );
                      const isSelf = mId === currentUser?._id?.toString();
                      const isOnline = onlineUserIds.has(mId);

                      return (
                        <div
                          key={mId}
                          className="py-2 px-1 flex items-center justify-between gap-2"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar
                              src={m.avatarUrl}
                              name={m.displayName || m.username}
                              size="sm"
                              isOnline={isOnline}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="text-xs font-semibold cw-text-main truncate">
                                  {m.displayName || m.username}
                                </span>
                                {isSelf && (
                                  <span className="text-[10px] cw-text-secondary">(Bạn)</span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                <span className="text-[11px] cw-text-secondary truncate">
                                  @{m.username}
                                </span>
                                {isAdmin ? (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full text-[10px] font-semibold cw-soft-blue cw-text-primary">
                                    <Shield className="w-2.5 h-2.5" />
                                    Quản trị viên
                                  </span>
                                ) : (
                                  <span className="text-[10px] cw-text-secondary">
                                    • Thành viên
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          {isCurrentAdmin && !isSelf && (
                            <button
                              type="button"
                              onClick={() => handleRemoveMember(m)}
                              title="Xóa thành viên khỏi nhóm"
                              aria-label={`Xóa ${m.displayName || m.username} khỏi nhóm`}
                              className="p-1.5 rounded-lg cw-text-secondary hover:text-rose-600 hover:bg-rose-500/10 transition shrink-0"
                            >
                              <UserMinus className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* ========================================================== */}
          {/* 4. ẢNH VÀ VIDEO ĐÃ CHIA SẺ (SHARED MEDIA GALLERY)          */}
          {/* ========================================================== */}
          <div className="cw-surface-secondary border cw-border rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('media')}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-blue-500/5 transition"
            >
              <span className="text-xs font-bold cw-text-main flex items-center gap-2">
                <ImageIcon className="w-4 h-4 cw-text-primary" />
                <span>Ảnh và video ({totalImages})</span>
              </span>
              {expandedSections.media ? (
                <ChevronDown className="w-4 h-4 cw-text-secondary" />
              ) : (
                <ChevronRight className="w-4 h-4 cw-text-secondary" />
              )}
            </button>

            {expandedSections.media && (
              <div className="p-3 border-t cw-border space-y-2.5">
                {loadingImages && sharedImages.length === 0 ? (
                  <div className="py-6 text-center cw-text-secondary">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto cw-text-primary mb-1" />
                    <span className="text-xs">Đang tải ảnh đã chia sẻ...</span>
                  </div>
                ) : sharedImages.length === 0 ? (
                  <p className="text-xs cw-text-secondary text-center py-4">
                    Chưa có hình ảnh nào được chia sẻ.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-3 gap-2">
                      {sharedImages.map((img) => (
                        <div
                          key={img._id}
                          className="relative aspect-square rounded-xl overflow-hidden border cw-border bg-black/5"
                        >
                          <SecureImage
                            att={img}
                            alt={img.name || 'Ảnh đã chia sẻ'}
                            currentUserId={currentUser?._id}
                            onOpenLightbox={onOpenLightbox}
                            containerClassName="w-full h-full"
                            className="w-full h-full object-cover cursor-zoom-in group-hover/img:scale-105 transition duration-200"
                          />
                        </div>
                      ))}
                    </div>

                    {hasMoreImages && (
                      <button
                        type="button"
                        disabled={loadingImages}
                        onClick={() => fetchSharedMedia(imagesPage + 1, true)}
                        className="w-full py-1.5 rounded-xl text-xs font-semibold cw-surface cw-text-primary border cw-border hover:bg-blue-500/10 transition"
                      >
                        {loadingImages ? 'Đang tải thêm...' : 'Xem thêm ảnh'}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* ========================================================== */}
          {/* 5. TỆP ĐÃ CHIA SẺ (SHARED FILES LIST)                      */}
          {/* ========================================================== */}
          <div className="cw-surface-secondary border cw-border rounded-2xl overflow-hidden">
            <button
              type="button"
              onClick={() => toggleSection('files')}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-blue-500/5 transition"
            >
              <span className="text-xs font-bold cw-text-main flex items-center gap-2">
                <FileText className="w-4 h-4 cw-text-primary" />
                <span>Tệp đã chia sẻ ({totalFiles})</span>
              </span>
              {expandedSections.files ? (
                <ChevronDown className="w-4 h-4 cw-text-secondary" />
              ) : (
                <ChevronRight className="w-4 h-4 cw-text-secondary" />
              )}
            </button>

            {expandedSections.files && (
              <div className="p-3 border-t cw-border space-y-2">
                {loadingFiles && sharedFiles.length === 0 ? (
                  <div className="py-6 text-center cw-text-secondary">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto cw-text-primary mb-1" />
                    <span className="text-xs">Đang tải tệp đã chia sẻ...</span>
                  </div>
                ) : sharedFiles.length === 0 ? (
                  <p className="text-xs cw-text-secondary text-center py-4">
                    Chưa có tệp tài liệu nào được chia sẻ.
                  </p>
                ) : (
                  <>
                    <div className="space-y-2">
                      {sharedFiles.map((fileItem) => {
                        const fileUrl = resolveMediaUrl(fileItem.url);
                        const downloadUrl = fileUrl.includes('?')
                          ? `${fileUrl}&download=1`
                          : `${fileUrl}?download=1`;

                        return (
                          <div
                            key={fileItem._id}
                            className="p-2.5 rounded-xl cw-surface border cw-border flex items-center justify-between gap-2.5 text-xs"
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              <div className="w-9 h-9 rounded-xl cw-soft-blue cw-text-primary flex flex-col items-center justify-center font-bold text-[9px] shrink-0">
                                <FileText className="w-3.5 h-3.5 mb-0.5" />
                                <span>{getFileExtensionBadge(fileItem.name)}</span>
                              </div>
                              <div className="min-w-0">
                                <p className="font-semibold cw-text-main truncate">
                                  {fileItem.name}
                                </p>
                                <p className="text-[10px] cw-text-secondary truncate">
                                  {formatFileSize(fileItem.size)} •{' '}
                                  {formatTimeVN(fileItem.createdAt)}{' '}
                                  {new Date(fileItem.createdAt).toLocaleDateString('vi-VN')}
                                </p>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => triggerSecureDownload(fileItem, currentUser?._id)}
                              title="Tải xuống"
                              aria-label={`Tải xuống ${fileItem.name}`}
                              className="p-2 rounded-xl cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white transition shrink-0 cursor-pointer"
                            >
                              <Download className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        );
                      })}
                    </div>

                    {hasMoreFiles && (
                      <button
                        type="button"
                        disabled={loadingFiles}
                        onClick={() => fetchSharedFiles(filesPage + 1, true)}
                        className="w-full py-1.5 rounded-xl text-xs font-semibold cw-surface cw-text-primary border cw-border hover:bg-blue-500/10 transition"
                      >
                        {loadingFiles ? 'Đang tải thêm...' : 'Xem thêm tệp'}
                      </button>
                    )}
                  </>
                )}
              </div>
            )}
          </div>

          {/* ========================================================== */}
          {/* 6. QUẢN LÝ CUỘC TRÒ CHUYỆN: XÓA & RỜI NHÓM                 */}
          {/* ========================================================== */}
          <div className="pt-2 space-y-2">
            <button
              type="button"
              onClick={handleDeleteConversationForMe}
              className="w-full py-2.5 px-4 rounded-2xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 flex items-center justify-center gap-2 transition cursor-pointer"
            >
              <Trash2 className="w-4 h-4" />
              <span>Xóa cuộc trò chuyện</span>
            </button>

            {isGroup && (
              <button
                type="button"
                onClick={handleLeaveGroup}
                className="w-full py-2.5 px-4 rounded-2xl text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/25 flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Rời khỏi nhóm</span>
              </button>
            )}
          </div>
        </div>
      </aside>
    </>
  );
}

