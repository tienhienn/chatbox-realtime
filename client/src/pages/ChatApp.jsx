import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { chatService } from '../services/chat.service';
import { authService } from '../services/auth.service';
import { friendService } from '../services/friend.service';
import { socket, connectSocket } from '../services/socket';
import Avatar from '../components/Avatar';
import ThemeSwitcher from '../components/ThemeSwitcher';
import ChatWebLogo from '../components/ChatWebLogo';
import ConfirmDialog from '../components/ConfirmDialog';
import SecureImage from '../components/SecureImage';
import SecureAudioPlayer, { stopAllVoiceMessages } from '../components/SecureAudioPlayer';
import VoiceRecorderBar from '../components/VoiceRecorderBar';
import {
  triggerSecureDownload,
  invalidateSecureMedia,
  clearSecureMediaCache,
  primeSecureMediaCache,
} from '../services/mediaService';
import { compressImageForChat } from '../utils/imageCompress';
import GroupDetailsSidebar from '../components/GroupDetailsSidebar';
import FriendsModal from '../components/FriendsModal';
import ReactionDetailsModal from '../components/ReactionDetailsModal';
import WallpaperPickerModal from '../components/WallpaperPickerModal';
import QrScannerModal from '../components/QrScannerModal';
import { resolveWallpaperConfig, getWallpaperThemeTokens } from '../utils/wallpapers';
import CallOverlay, { getWebRTCIceServers } from '../components/CallOverlay';
import GroupCallOverlay from '../components/GroupCallOverlay';
import { useGroupCall } from '../hooks/useGroupCall';
import {
  detectInAppBrowser,
  findVideoSender,
  mergeRemoteTrackIntoStream,
  switchCameraTrack,
} from '../utils/webrtcMedia';
import CallMessageCard from '../components/CallMessageCard';
import GameMessageCard from '../components/GameMessageCard';
import GameCenterModal from '../components/GameCenterModal';
import { useChatGame } from '../hooks/useChatGame';
import { soundService } from '../services/sound.service';
import { reconcileConversation } from '../utils/conversationUtils';
import {
  resolveMediaUrl,
  isImageAttachment,
  formatFileSize,
  formatTimeVN,
  formatSidebarTimeVN,
  formatDateSeparatorVN,
  formatLastSeenVN,
  formatConversationPresence,
  formatCallDurationVN,
  isSameCalendarDay,
} from '../utils/formatters';
import {
  MessageSquare,
  Search,
  LogOut,
  User as UserIcon,
  Send,
  Reply,
  Edit2,
  Trash2,
  X,
  Users,
  Check,
  CheckCheck,
  Smile,
  Shield,
  Loader2,
  UserPlus,
  WifiOff,
  RotateCw,
  AlertTriangle,
  ArrowLeft,
  Paperclip,
  Image as ImageIcon,
  Info,
  UserMinus,
  Download,
  ZoomIn,
  ZoomOut,
  FileText,
  MoreVertical,
  CornerDownRight,
  CheckCircle2,
  AlertCircle,
  BellOff,
  Ban,
  Phone,
  PhoneOff,
  Video,
  UserCheck,
  Clock,
  Volume2,
  VolumeX,
  Mic,
  QrCode,
  Gamepad2,
  Grid3x3,
  Sparkles,
} from 'lucide-react';

const COMMON_EMOJIS = [
  '😀', '😂', '🤣', '😊', '😍', '🥰', '😘', '😜', '😎', '🤔',
  '🤫', '😴', '🥳', '🤩', '😭', '😡', '👍', '👎', '👏', '🙌',
  '❤️', '🔥', '✨', '🎉', '🚀', '💯', '🍕', '☕', '🐱', '🐶',
];

const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '😡'];

function getFileExtensionBadge(filename = '') {
  const idx = filename.lastIndexOf('.');
  if (idx === -1) return 'FILE';
  return filename.slice(idx + 1).toUpperCase().slice(0, 5) || 'FILE';
}

/**
 * Khử trùng lặp danh sách tin nhắn theo _id, callInfo.callId (cho tin nhắn cuộc gọi),
 * và clientTempId (chỉ khi clientTempId là chuỗi hợp lệ khác rỗng), đồng thời sắp xếp tăng dần theo createdAt.
 */
function deduplicateAndSortMessages(messageList = []) {
  const seenIds = new Set();
  const seenCallIds = new Set();
  const seenTempIds = new Set();
  const result = [];

  for (const msg of messageList) {
    if (!msg) continue;
    const idStr = msg._id ? String(msg._id) : '';
    const callIdStr =
      msg.type === 'call' && msg.callInfo?.callId ? String(msg.callInfo.callId) : '';
    const tempIdStr =
      typeof msg.clientTempId === 'string' && msg.clientTempId.trim().length > 0
        ? msg.clientTempId.trim()
        : '';

    if (idStr && seenIds.has(idStr)) continue;
    if (callIdStr && seenCallIds.has(callIdStr)) continue;
    if (tempIdStr && seenTempIds.has(tempIdStr)) continue;

    if (idStr) seenIds.add(idStr);
    if (callIdStr) seenCallIds.add(callIdStr);
    if (tempIdStr) seenTempIds.add(tempIdStr);

    result.push(msg);
  }

  return result.sort((a, b) => {
    const timeA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
    const timeB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
    return timeA - timeB;
  });
}

export default function ChatApp() {
  const { user, syncUser, logout } = useAuth();
  const { isDark } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [showWallpaperModal, setShowWallpaperModal] = useState(false);
  const [friendSuggestions, setFriendSuggestions] = useState([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [sendingSuggestionId, setSendingSuggestionId] = useState(null);

  // Trạng thái kết nối Socket & danh sách người dùng đang hoạt động
  const [socketStatus, setSocketStatus] = useState(socket.connected ? 'connected' : 'connecting');
  const [onlineUserIds, setOnlineUserIds] = useState(new Set());

  // Danh sách cuộc trò chuyện & bộ lọc thanh bên
  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [activeConversation, setActiveConversation] = useState(null);
  const [sidebarFilter, setSidebarFilter] = useState('all'); // 'all' | 'unread' | 'group'
  const [sidebarSearch, setSidebarSearch] = useState('');

  const activeWallpaperTheme = useMemo(
    () =>
      getWallpaperThemeTokens(
        resolveWallpaperConfig(user, activeConversation?._id),
        isDark
      ),
    [user, activeConversation?._id, isDark]
  );

  // Điều hướng trên màn hình di động
  const [showMobileChat, setShowMobileChat] = useState(false);

  // Danh sách tin nhắn & phân trang con trỏ
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // Khung soạn thảo & hành động trên tin nhắn
  const [inputText, setInputText] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [sending, setSending] = useState(false);

  // Đính kèm hình ảnh & tệp tài liệu
  const [selectedImageFile, setSelectedImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const [selectedDocFile, setSelectedDocFile] = useState(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isRecordingVoice, setIsRecordingVoice] = useState(false);

  // Popover, Lightbox & Hộp thoại xác nhận
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [lightboxMedia, setLightboxMedia] = useState(null); // { url, name }
  const [lightboxZoom, setLightboxZoom] = useState(1);
  const [reactionPopoverMsgId, setReactionPopoverMsgId] = useState(null);
  const [reactionDetailModal, setReactionDetailModal] = useState({
    messageId: null,
    initialEmoji: 'all',
  });
  const [activeMenuMsgId, setActiveMenuMsgId] = useState(null);
  const [brokenImages, setBrokenImages] = useState({});
  const [confirmDialog, setConfirmDialog] = useState({
    open: false,
    title: '',
    description: '',
    confirmText: 'Xác nhận',
    cancelText: 'Hủy',
    variant: 'danger',
    onConfirm: null,
    onCancel: null,
  });

  // Tìm kiếm tin nhắn trong cuộc trò chuyện
  const [showSearchMessagesModal, setShowSearchMessagesModal] = useState(false);
  const [messageSearchQuery, setMessageSearchQuery] = useState('');
  const [messageSearchResults, setMessageSearchResults] = useState([]);
  const [isSearchingMessages, setIsSearchingMessages] = useState(false);

  const fileInputRef = useRef(null);
  const docInputRef = useRef(null);
  const composerInputRef = useRef(null);

  // Chỉ báo đang nhập
  const [typingUsers, setTypingUsers] = useState({});
  const typingTimeoutRef = useRef(null);

  // Tìm kiếm người dùng toàn hệ thống
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [showSearchModal, setShowSearchModal] = useState(false);
  const searchInputRef = useRef(null);
  const searchModalRef = useRef(null);
  const lastFocusedElementRef = useRef(null);
  const searchAbortControllerRef = useRef(null);
  const searchSessionIdRef = useRef(0);
  const searchDebounceTimerRef = useRef(null);

  // Quản lý bạn bè & Tin nhắn chờ (Message Requests)
  const [showFriendsModal, setShowFriendsModal] = useState(false);
  const [showQrScannerModal, setShowQrScannerModal] = useState(false);
  const [showGameMenu, setShowGameMenu] = useState(false);
  const [incomingFriendRequestsCount, setIncomingFriendRequestsCount] = useState(0);
  const [messageRequests, setMessageRequests] = useState([]);
  const [loadingMessageRequests, setLoadingMessageRequests] = useState(false);
  const [processingFriendUserId, setProcessingFriendUserId] = useState(null);
  const [activeFriendshipStatus, setActiveFriendshipStatus] = useState(null); // 'none' | 'friends' | 'incoming_pending' | 'outgoing_pending' | 'blocked' | null
  const [isProcessingFriendAction, setIsProcessingFriendAction] = useState(false);

  // Tạo nhóm mới
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [creatingGroup, setCreatingGroup] = useState(false);
  const [newGroupSearchQuery, setNewGroupSearchQuery] = useState('');
  const [newGroupSearchResults, setNewGroupSearchResults] = useState([]);
  const [isSearchingNewGroup, setIsSearchingNewGroup] = useState(false);
  const groupRequestIdRef = useRef(null);
  const newGroupModalRef = useRef(null);
  const [groupInvitations, setGroupInvitations] = useState([]);
  const [processingGroupInviteId, setProcessingGroupInviteId] = useState(null);

  const handleOpenSearchModal = useCallback(() => {
    lastFocusedElementRef.current = document.activeElement;
    if (searchAbortControllerRef.current) {
      searchAbortControllerRef.current.abort();
      searchAbortControllerRef.current = null;
    }
    if (searchDebounceTimerRef.current) {
      clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }
    searchSessionIdRef.current = Date.now();
    setSearchQuery('');
    setSearchResults([]);
    setSearchError(null);
    setIsSearching(false);
    setProcessingFriendUserId(null);
    setShowSearchModal(true);
    setTimeout(() => {
      searchInputRef.current?.focus();
    }, 50);
  }, []);

  const handleCloseSearchModal = useCallback(() => {
    if (searchAbortControllerRef.current) {
      searchAbortControllerRef.current.abort();
      searchAbortControllerRef.current = null;
    }
    if (searchDebounceTimerRef.current) {
      clearTimeout(searchDebounceTimerRef.current);
      searchDebounceTimerRef.current = null;
    }
    searchSessionIdRef.current = 0;
    setSearchQuery('');
    setSearchResults([]);
    setSearchError(null);
    setIsSearching(false);
    setProcessingFriendUserId(null);
    setShowSearchModal(false);

    if (lastFocusedElementRef.current && typeof lastFocusedElementRef.current.focus === 'function') {
      try {
        lastFocusedElementRef.current.focus();
      } catch (_) { }
    }
  }, []);

  const handleOpenNewGroupModal = () => {
    lastFocusedElementRef.current = document.activeElement;
    groupRequestIdRef.current = `grp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
    setNewGroupSearchQuery('');
    setNewGroupSearchResults([]);
    setShowNewGroupModal(true);
  };

  const forceCloseNewGroupModal = useCallback(() => {
    setShowNewGroupModal(false);
    groupRequestIdRef.current = null;
    setNewGroupSearchQuery('');
    setNewGroupSearchResults([]);
    if (lastFocusedElementRef.current && typeof lastFocusedElementRef.current.focus === 'function') {
      try {
        lastFocusedElementRef.current.focus();
      } catch (_) {}
    }
  }, []);

  const handleCloseNewGroupModal = useCallback(() => {
    if (creatingGroup) return;
    const hasUnsavedDraft = Boolean(groupName.trim() || selectedMembers.length > 0);
    if (hasUnsavedDraft) {
      setConfirmDialog({
        open: true,
        title: 'Hủy tạo nhóm mới?',
        description: 'Bạn đã nhập thông tin nhóm. Đóng hộp thoại sẽ xóa các thay đổi chưa lưu.',
        confirmText: 'Bỏ thay đổi',
        cancelText: 'Tiếp tục nhập',
        variant: 'danger',
        onConfirm: () => {
          setConfirmDialog((prev) => ({ ...prev, open: false }));
          setGroupName('');
          setSelectedMembers([]);
          forceCloseNewGroupModal();
        },
      });
      return;
    }
    forceCloseNewGroupModal();
  }, [creatingGroup, groupName, selectedMembers.length, forceCloseNewGroupModal]);

  // Quản lý thành viên & Bảng chi tiết cuộc trò chuyện (Right Sidebar)
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [showDetailsSidebar, setShowDetailsSidebar] = useState(false);
  const [sidebarRefreshTrigger, setSidebarRefreshTrigger] = useState(0);
  const [groupSearchQuery, setGroupSearchQuery] = useState('');
  const [groupSearchResults, setGroupSearchResults] = useState([]);
  const [isAddingMember, setIsAddingMember] = useState(false);

  // Cuộc gọi thoại WebRTC 1-1
  const [callState, setCallState] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStream, setRemoteStream] = useState(null);

  const pcRef = useRef(null);
  const localStreamRef = useRef(null);
  const remoteStreamRef = useRef(null);
  const currentCallIdRef = useRef(null);
  const callStateRef = useRef(null);
  callStateRef.current = callState;
  const iceCandidateQueueRef = useRef([]);
  const pendingLocalIceCandidatesRef = useRef([]);
  const isSwitchingCameraRef = useRef(false);
  const cameraFacingModeRef = useRef('user');
  const iceServersConfigRef = useRef(null);
  const isEndingCallRef = useRef(false);
  const callConnectedEmittedRef = useRef(false);

  // Quản lý âm thanh thông báo và nhạc chuông
  const [isSoundEnabled, setIsSoundEnabled] = useState(() => soundService.isSoundEnabled());

  useEffect(() => {
    const unsubscribe = soundService.subscribe((enabled) => {
      setIsSoundEnabled(enabled);
    });
    return () => {
      unsubscribe();
      soundService.stopAll();
    };
  }, []);

  // Quản lý phát/dừng nhạc chuông và âm báo theo trạng thái cuộc gọi
  useEffect(() => {
    if (!callState) {
      soundService.stopCallRingtones();
      return;
    }

    if (callState.status === 'ringing') {
      if (callState.direction === 'incoming') {
        soundService.playIncomingRingtone();
      } else if (callState.direction === 'outgoing') {
        soundService.playOutgoingRingback();
      }
    } else if (callState.status === 'connecting' || callState.status === 'connected') {
      // Dừng ngay lập tức toàn bộ nhạc chuông khi cuộc gọi chuyển sang kết nối hoặc đã kết nối (không lọt vào micro)
      soundService.stopCallRingtones();
    }
  }, [callState?.status, callState?.direction]);

  // Thông báo nổi (Toasts)
  const [toasts, setToasts] = useState([]);

  const messagesEndRef = useRef(null);
  const activeConversationRef = useRef(activeConversation);
  activeConversationRef.current = activeConversation;

  const showToast = useCallback((message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  }, []);

  const {
    groupCallState,
    localStream: groupLocalStream,
    remoteStreams: groupRemoteStreams,
    peerStatuses: groupPeerStatuses,
    activeGroupCallsByConv,
    cameraFacingMode: groupCameraFacingMode,
    startGroupCall,
    joinGroupCall,
    declineGroupCall,
    leaveGroupCall,
    toggleGroupAudio,
    toggleGroupVideo,
    switchGroupCamera,
  } = useGroupCall({
    user,
    activeConversation,
    showToast,
    isInDirectCall: callState !== null,
  });

  const {
    activeGamesByConv,
    openGame,
    isMinimized: isGameMinimized,
    gameActionError,
    setGameActionError,
    createGame,
    joinOrOpenGame,
    startGame,
    sendCaroMove,
    sendWordMove,
    surrenderGame,
    closeGameModal,
    forceDismissGame,
    minimizeGame,
    restoreGame,
  } = useChatGame({
    activeConversationId: activeConversation?._id,
    currentUserId: user?._id,
    showToast,
  });

  const groupCallStateRef = useRef(null);
  groupCallStateRef.current = groupCallState;

  const handleToggleSound = useCallback(() => {
    const nextState = soundService.toggleSound();
    setIsSoundEnabled(nextState);
    showToast(
      nextState ? 'Đã bật âm thanh thông báo.' : 'Đã tắt âm thanh thông báo.',
      'info'
    );
  }, [showToast]);

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  const messagesContainerRef = useRef(null);
  const [showMobileSearchBar, setShowMobileSearchBar] = useState(false);
  const [isMobileSearchActive, setIsMobileSearchActive] = useState(false);

  const handleMessagesScroll = useCallback(
    (e) => {
      const { scrollTop, scrollHeight, clientHeight } = e.currentTarget;
      const isAtBottom = scrollHeight - scrollTop - clientHeight < 80;
      const isNearTop = scrollTop < 50;

      if (isNearTop) {
        setShowMobileSearchBar(true);
      } else if (isAtBottom && !messageSearchQuery.trim() && !isMobileSearchActive) {
        setShowMobileSearchBar(false);
      }
    },
    [messageSearchQuery, isMobileSearchActive]
  );

  const handleDeleteConversationSuccess = useCallback((conversationId) => {
    setConversations((prev) => prev.filter((c) => c._id !== conversationId));
    if (activeConversationRef.current?._id === conversationId) {
      setActiveConversation(null);
      setShowMobileChat(false);
      setShowDetailsSidebar(false);
      setMessages([]);
    }
    clearSecureMediaCache(user?._id);
    showToast('Đã xóa cuộc trò chuyện khỏi danh sách của bạn.', 'info');
  }, [user?._id, showToast]);

  const scrollToMessage = useCallback(
    (messageId) => {
      if (!messageId) return;
      const targetElement = document.getElementById(`msg-${messageId}`);
      if (targetElement) {
        targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
        targetElement.classList.remove('cw-msg-highlight');
        void targetElement.offsetWidth;
        targetElement.classList.add('cw-msg-highlight');
        setTimeout(() => {
          targetElement.classList.remove('cw-msg-highlight');
        }, 2200);
      } else {
        showToast('Tin nhắn gốc nằm ở phần lịch sử cũ hơn. Hãy tải thêm tin nhắn cũ để xem.', 'info');
      }
    },
    [showToast]
  );

  // Đóng các menu/modal khi nhấn phím Escape
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (lightboxMedia) {
          setLightboxMedia(null);
          setLightboxZoom(1);
          return;
        }
        if (activeMenuMsgId) setActiveMenuMsgId(null);
        if (reactionPopoverMsgId) setReactionPopoverMsgId(null);
        if (showEmojiPicker) setShowEmojiPicker(false);
        if (showSearchMessagesModal) setShowSearchMessagesModal(false);
        if (showGroupModal) setShowGroupModal(false);
        if (showDetailsSidebar) setShowDetailsSidebar(false);
        if (showNewGroupModal) handleCloseNewGroupModal();
        if (showFriendsModal) setShowFriendsModal(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [
    lightboxMedia,
    activeMenuMsgId,
    reactionPopoverMsgId,
    showEmojiPicker,
    showSearchMessagesModal,
    showGroupModal,
    showDetailsSidebar,
    showNewGroupModal,
    showFriendsModal,
    handleCloseNewGroupModal,
  ]);

  // Khóa cuộn nền & Focus Trap cho Modal Tạo nhóm
  useEffect(() => {
    if (!showNewGroupModal) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleTrapTab = (e) => {
      if (e.key !== 'Tab' || !newGroupModalRef.current) return;
      const focusables = newGroupModalRef.current.querySelectorAll(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      if (focusables.length === 0) return;
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleTrapTab);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleTrapTab);
    };
  }, [showNewGroupModal]);

  // -------------------------------------------------------------
  // 1. Kết nối Socket.IO & đồng bộ lại khi kết nối phục hồi
  // -------------------------------------------------------------
  useEffect(() => {
    const handleConnect = () => {
      setSocketStatus('connected');
      socket.emit('users:get-online');
      fetchConversations();
      fetchMessageRequests();
      fetchGroupInvitations();
      fetchIncomingFriendRequestsCount();
      const currentConv = activeConversationRef.current;
      if (currentConv) {
        socket.emit('conversation:join', { conversationId: currentConv._id });
        chatService.getMessages(currentConv._id, { limit: 30 }).then((res) => {
          if (res.success) {
            setMessages(
              deduplicateAndSortMessages(res.messages.map((m) => ({ ...m, status: 'sent' })))
            );
            setHasMoreMessages(res.hasMore);
            setNextCursor(res.nextCursor);
          }
        });
      }
    };

    const handleDisconnect = (reason) => {
      setSocketStatus('disconnected');
      console.warn(`[Socket.IO ChatApp] Ngắt kết nối: ${reason}`);
      if (callStateRef.current) {
        cleanupCallSessionState();
        showToast('Cuộc gọi kết thúc do mất kết nối mạng.', 'warning');
      }
    };
    const handleConnectError = (err) => {
      setSocketStatus('disconnected');
      console.warn(`[Socket.IO ChatApp] Lỗi kết nối: ${err?.message || 'Không thể kết nối'}`);
    };

    const handleAccountSuspended = ({ message }) => {
      cleanupCallSessionState();
      showToast(message || 'Tài khoản của bạn đã bị khóa bởi quản trị viên.', 'error');
      setTimeout(() => {
        logout();
      }, 800);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);
    socket.on('account:suspended', handleAccountSuspended);

    if (socket.connected) {
      setSocketStatus('connected');
      socket.emit('users:get-online');
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
      socket.off('account:suspended', handleAccountSuspended);
    };
  }, []);

  // Tải cấu hình ICE/TURN servers từ backend phục vụ WebRTC P2P/Relay
  useEffect(() => {
    if (!user?._id) return;
    chatService
      .getIceServers()
      .then((data) => {
        if (data?.iceServers && Array.isArray(data.iceServers) && data.iceServers.length > 0) {
          iceServersConfigRef.current = data.iceServers;
        }
      })
      .catch((err) => {
        console.warn('[WebRTC] Không thể lấy cấu hình ICE từ máy chủ, dùng STUN fallback:', err?.message);
      });
  }, [user?._id]);

  // -------------------------------------------------------------
  // 2. Tải danh sách cuộc trò chuyện, tin nhắn chờ & lời mời kết bạn
  // -------------------------------------------------------------
  const fetchConversations = useCallback(async () => {
    try {
      const data = await chatService.getConversations();
      if (data.success) {
        setConversations(data.conversations);
      }
    } catch (err) {
      console.error('Lỗi nạp cuộc trò chuyện:', err);
    } finally {
      setLoadingConversations(false);
    }
  }, []);

  const fetchMessageRequests = useCallback(async () => {
    try {
      setLoadingMessageRequests(true);
      const data = await chatService.getMessageRequests();
      if (data.success) {
        setMessageRequests(data.requests || []);
      }
    } catch (err) {
      console.error('Lỗi nạp danh sách tin nhắn chờ:', err);
    } finally {
      setLoadingMessageRequests(false);
    }
  }, []);

  const fetchIncomingFriendRequestsCount = useCallback(async () => {
    try {
      const data = await friendService.getIncomingRequests();
      if (data.success) {
        setIncomingFriendRequestsCount(data.requests?.length || 0);
      }
    } catch (err) {
      console.error('Lỗi nạp số lượng lời mời kết bạn:', err);
    }
  }, []);

  const fetchGroupInvitations = useCallback(async () => {
    try {
      const data = await chatService.getGroupInvitations();
      if (data.success) {
        setGroupInvitations(data.invitations || []);
      }
    } catch (err) {
      console.error('Lỗi nạp danh sách lời mời nhóm:', err);
    }
  }, []);

  useEffect(() => {
    fetchConversations();
    fetchMessageRequests();
    fetchGroupInvitations();
    fetchIncomingFriendRequestsCount();
  }, [fetchConversations, fetchMessageRequests, fetchGroupInvitations, fetchIncomingFriendRequestsCount]);

  // -------------------------------------------------------------
  // 3. Lắng nghe các sự kiện thời gian thực qua Socket.IO
  // -------------------------------------------------------------
  useEffect(() => {
    const handleUsersOnline = (userIds) => {
      setOnlineUserIds((prev) => {
        const next = new Set(userIds);
        if (user?._id) next.add(user._id.toString());
        return next;
      });
    };

    const handleUserStatus = ({ userId, isOnline, lastSeen }) => {
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        if (isOnline) next.add(userId);
        else next.delete(userId);
        return next;
      });

      if (lastSeen) {
        setConversations((prev) =>
          prev.map((c) => ({
            ...c,
            members: c.members?.map((m) =>
              (m._id || m).toString() === userId.toString() ? { ...m, lastSeen } : m
            ),
          }))
        );
      }
    };

    const handleNewMessage = ({ conversationId, message }) => {
      const currentConv = activeConversationRef.current;

      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) => {
          const msgTempId =
            typeof message.clientTempId === 'string' && message.clientTempId.trim().length > 0
              ? message.clientTempId.trim()
              : null;
          const msgId = message._id ? String(message._id) : null;
          const msgCallId =
            message.type === 'call' && message.callInfo?.callId
              ? String(message.callInfo.callId)
              : null;

          const isExist = prev.some((m) => {
            if (msgId && m._id && String(m._id) === msgId) return true;
            if (
              msgTempId &&
              typeof m.clientTempId === 'string' &&
              m.clientTempId.trim() === msgTempId
            ) {
              return true;
            }
            if (
              msgCallId &&
              m.type === 'call' &&
              m.callInfo?.callId &&
              String(m.callInfo.callId) === msgCallId
            ) {
              return true;
            }
            return false;
          });

          if (isExist) {
            return deduplicateAndSortMessages(
              prev.map((m) => {
                const matchById = msgId && m._id && String(m._id) === msgId;
                const matchByTempId =
                  msgTempId &&
                  typeof m.clientTempId === 'string' &&
                  m.clientTempId.trim() === msgTempId;
                const matchByCallId =
                  msgCallId &&
                  m.type === 'call' &&
                  m.callInfo?.callId &&
                  String(m.callInfo.callId) === msgCallId;

                if (matchById || matchByTempId || matchByCallId) {
                  // Với bản ghi lịch sử cuộc gọi đã ở trạng thái cuối, bảo toàn trạng thái bất biến
                  if (m.type === 'call' && m.callInfo?.status) {
                    return m;
                  }
                  return { ...message, status: 'sent' };
                }
                return m;
              })
            );
          }
          return deduplicateAndSortMessages([...prev, { ...message, status: 'sent' }]);
        });

        const senderIdStr = String(message.senderId?._id || message.senderId || '');
        const currentUserIdStr = String(user?._id || '');
        if (senderIdStr && currentUserIdStr && senderIdStr !== currentUserIdStr) {
          socket.emit('message:read', { conversationId });
          chatService.markAsRead(conversationId).catch(() => { });
        }

        if (message.attachments && message.attachments.length > 0) {
          setSidebarRefreshTrigger((v) => v + 1);
        }

        setTimeout(() => scrollToBottom(true), 60);
      }

      setConversations((prev) => {
        const found = prev.find((c) => c._id === conversationId);
        if (!found) {
          fetchConversations();
          return prev;
        }

        const isCurrentActive = currentConv && currentConv._id === conversationId;
        const senderIdStr = String(message.senderId?._id || message.senderId || '');
        const currentUserIdStr = String(user?._id || '');
        const isMyMsg = Boolean(senderIdStr && currentUserIdStr && senderIdStr === currentUserIdStr);

        const updated = {
          ...found,
          lastMessageId: message,
          lastMessageAt: message.createdAt || new Date().toISOString(),
          unreadCount: isCurrentActive || isMyMsg ? 0 : (found.unreadCount || 0) + 1,
        };

        const rest = prev.filter((c) => c._id !== conversationId);
        return [updated, ...rest];
      });

      // Phát âm báo tin nhắn mới nếu không phải tin do mình gửi, không phải tin nhắn cuộc gọi và không đang trong cuộc gọi
      const senderIdStr = String(message.senderId?._id || message.senderId || '');
      const currentUserIdStr = String(user?._id || '');
      const isMyMsg = Boolean(senderIdStr && currentUserIdStr && senderIdStr === currentUserIdStr);
      const isCallMsg = message.type === 'call';
      const isInCall = Boolean(callStateRef.current);

      if (!isMyMsg && !isCallMsg && !isInCall) {
        soundService.playMessageNotification(message._id || message.clientTempId);
      }
    };

    const handleMessageRead = ({ conversationId, userId, readAt }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) =>
          prev.map((msg) => {
            const isReadAlready = msg.readBy?.some(
              (r) => (r.userId?._id || r.userId).toString() === userId.toString()
            );
            if (!isReadAlready) {
              return {
                ...msg,
                readBy: [...(msg.readBy || []), { userId, readAt }],
              };
            }
            return msg;
          })
        );
      }
      if (userId.toString() === user?._id?.toString()) {
        setConversations((prev) =>
          prev.map((c) => (c._id === conversationId ? { ...c, unreadCount: 0 } : c))
        );
      }
    };

    const handleMessageReaction = ({ messageId, reactions }) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, reactions } : m))
      );
    };

    const handleMessageRecalled = ({ messageId, deletedForEveryoneAt }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv) {
        setMessages((prev) => {
          const recalled = prev.find((m) => m._id === messageId);
          if (recalled?.attachments?.length) {
            recalled.attachments.forEach((att) => {
              invalidateSecureMedia(att.url);
            });
          }
          return prev.map((m) =>
            m._id === messageId
              ? {
                ...m,
                content: 'Tin nhắn đã được thu hồi',
                deletedForEveryoneAt,
                attachments: [],
              }
              : m
          );
        });
      }
      setConversations((prev) =>
        prev.map((c) =>
          c.lastMessageId && (c.lastMessageId._id || c.lastMessageId) === messageId
            ? {
              ...c,
              lastMessageId: {
                ...c.lastMessageId,
                content: 'Tin nhắn đã được thu hồi',
                deletedForEveryoneAt,
                attachments: [],
              },
            }
            : c
        )
      );
    };

    const handleMessageDeletedForMe = ({ messageId }) => {
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
    };

    const handleMessageUpdated = ({ conversationId, message }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) =>
          prev.map((m) => (m._id === message._id ? { ...message, status: 'sent' } : m))
        );
      }
    };

    const handleConversationNew = (newConv) => {
      setConversations((prev) => {
        const exists = prev.some((c) => c._id === newConv._id);
        if (exists) return prev;
        return [newConv, ...prev];
      });
      showToast(`Bạn có cuộc trò chuyện mới: ${newConv.name || 'Tin nhắn mới'}`, 'success');
    };

    const handleConversationUpdated = (updatedConv) => {
      const convId = updatedConv.conversationId || updatedConv._id;
      setConversations((prev) => {
        const found = prev.find((c) => c._id === convId);
        if (!found) {
          fetchConversations();
          return prev;
        }
        const reconciled = reconcileConversation(found, updatedConv);
        const rest = prev.filter((c) => c._id !== convId);
        if (updatedConv.lastMessageAt || updatedConv.lastMessageId) {
          return [reconciled, ...rest];
        }
        return prev.map((c) => (c._id === convId ? reconciled : c));
      });
      if (
        activeConversationRef.current?._id === updatedConv._id ||
        activeConversationRef.current?._id === updatedConv.conversationId
      ) {
        setActiveConversation((prev) => reconcileConversation(prev, updatedConv));
      }
    };

    const handleGroupMemberAdded = ({ conversationId, conversation }) => {
      setConversations((prev) =>
        prev.map((c) =>
          c._id === conversationId ? reconcileConversation(c, conversation) : c
        )
      );
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation((prev) => reconcileConversation(prev, conversation));
        showToast('Thành viên mới đã được thêm vào nhóm.', 'info');
      }
    };

    const handleGroupMemberRemoved = ({ conversationId, conversation }) => {
      setConversations((prev) =>
        prev.map((c) =>
          c._id === conversationId ? reconcileConversation(c, conversation) : c
        )
      );
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation((prev) => reconcileConversation(prev, conversation));
      }
    };

    const handleGroupRemovedYou = ({ conversationId }) => {
      setConversations((prev) => prev.filter((c) => c._id !== conversationId));
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation(null);
        setShowMobileChat(false);
      }
      clearSecureMediaCache(user?._id);
      showToast('Bạn đã rời hoặc không còn là thành viên của nhóm này.', 'warning');
    };

    const handleProfileUpdated = (updatedProfile) => {
      const { userId, displayName, avatarUrl, bio } = updatedProfile;
      setConversations((prev) =>
        prev.map((conv) => ({
          ...conv,
          members: conv.members?.map((m) =>
            (m._id || m).toString() === userId.toString()
              ? { ...m, displayName, avatarUrl, bio }
              : m
          ),
        }))
      );
      if (activeConversationRef.current) {
        setActiveConversation((prev) => ({
          ...prev,
          members: prev.members?.map((m) =>
            (m._id || m).toString() === userId.toString()
              ? { ...m, displayName, avatarUrl, bio }
              : m
          ),
        }));
      }
      setMessages((prev) =>
        prev.map((msg) =>
          (msg.senderId?._id || msg.senderId)?.toString() === userId.toString()
            ? {
              ...msg,
              senderId: {
                ...msg.senderId,
                displayName,
                avatarUrl,
              },
            }
            : msg
        )
      );
    };

    const handleTypingUpdate = ({ conversationId, userId, displayName, isTyping }) => {
      const currentConv = activeConversationRef.current;
      if (!currentConv || currentConv._id !== conversationId) return;
      if (userId === user?._id) return;

      setTypingUsers((prev) => {
        const copy = { ...prev };
        if (isTyping) {
          if (copy[userId]?.timeout) clearTimeout(copy[userId].timeout);
          const timeout = setTimeout(() => {
            setTypingUsers((current) => {
              const updated = { ...current };
              delete updated[userId];
              return updated;
            });
          }, 3500);
          copy[userId] = { displayName, timeout };
        } else {
          if (copy[userId]?.timeout) clearTimeout(copy[userId].timeout);
          delete copy[userId];
        }
        return copy;
      });
    };

    const handleConversationMuteUpdated = ({ conversationId, isMuted }) => {
      setConversations((prev) =>
        prev.map((c) => (c._id === conversationId ? { ...c, isMuted } : c))
      );
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation((prev) => ({ ...prev, isMuted }));
      }
    };

    const handleUserBlockUpdated = ({ targetUserId, isBlocked, blockedByMe }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv.type === 'private') {
        const otherMember = currentConv.members?.find(
          (m) => (m._id || m).toString() === targetUserId.toString()
        );
        if (otherMember) {
          setActiveConversation((prev) => ({
            ...prev,
            blockStatus: {
              isBlocked,
              isBlockedByMe: blockedByMe,
              isBlockedByOther: !blockedByMe && isBlocked,
              reason: isBlocked ? (blockedByMe ? 'BLOCKED_BY_ME' : 'BLOCKED_BY_OTHER') : null,
            },
          }));
        }
      }
      setConversations((prev) =>
        prev.map((c) => {
          if (c.type !== 'private') return c;
          const other = c.members?.find(
            (m) => (m._id || m).toString() === targetUserId.toString()
          );
          if (!other) return c;
          return {
            ...c,
            blockStatus: {
              isBlocked,
              isBlockedByMe: blockedByMe,
              isBlockedByOther: !blockedByMe && isBlocked,
              reason: isBlocked ? (blockedByMe ? 'BLOCKED_BY_ME' : 'BLOCKED_BY_OTHER') : null,
            },
          };
        })
      );
    };

    socket.on('users:online', handleUsersOnline);
    socket.on('user:status', handleUserStatus);
    socket.on('message:new', handleNewMessage);
    socket.on('message:read', handleMessageRead);
    socket.on('message:reaction', handleMessageReaction);
    socket.on('message:recalled', handleMessageRecalled);
    socket.on('message:deleted', handleMessageRecalled);
    socket.on('message:deleted-for-me', handleMessageDeletedForMe);
    socket.on('message:updated', handleMessageUpdated);
    socket.on('conversation:new', handleConversationNew);
    socket.on('conversation:updated', handleConversationUpdated);
    socket.on('conversation:mute-updated', handleConversationMuteUpdated);
    socket.on('user:block-updated', handleUserBlockUpdated);
    socket.on('group:member-added', handleGroupMemberAdded);
    socket.on('group:member-removed', handleGroupMemberRemoved);
    socket.on('group:removed-you', handleGroupRemovedYou);
    socket.on('user:profile-updated', handleProfileUpdated);
    socket.on('typing:update', handleTypingUpdate);

    const handleFriendRequestReceived = (payload) => {
      fetchIncomingFriendRequestsCount();
      const req = payload?.request || payload;
      const requesterId = req?.requesterId?._id || req?.requesterId;
      const requesterIdStr = requesterId ? requesterId.toString() : null;

      if (requesterIdStr) {
        setSearchResults((prev) =>
          prev.map((u) => (u._id === requesterIdStr ? { ...u, friendshipStatus: 'incoming_pending' } : u))
        );
      }

      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv.type === 'private') {
        const otherMember = currentConv.members?.find(
          (m) => (m._id || m).toString() !== user?._id?.toString()
        );
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (requesterIdStr && otherIdStr && requesterIdStr === otherIdStr) {
          setActiveFriendshipStatus('incoming_pending');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'incoming_pending' } : prev
          );
        }
      }

      const name = req?.requesterId?.displayName || req?.requesterId?.username || 'Ai đó';
      showToast(`${name} đã gửi cho bạn lời mời kết bạn!`, 'info');
    };

    const handleFriendRequestSent = (payload) => {
      const req = payload?.request || payload;
      const recipientId = req?.recipientId?._id || req?.recipientId;
      const recipientIdStr = recipientId ? recipientId.toString() : null;

      if (recipientIdStr) {
        setSearchResults((prev) =>
          prev.map((u) => (u._id === recipientIdStr ? { ...u, friendshipStatus: 'outgoing_pending' } : u))
        );
      }

      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv.type === 'private') {
        const otherMember = currentConv.members?.find(
          (m) => (m._id || m).toString() !== user?._id?.toString()
        );
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (recipientIdStr && otherIdStr && recipientIdStr === otherIdStr) {
          setActiveFriendshipStatus('outgoing_pending');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'outgoing_pending' } : prev
          );
        }
      }
    };

    const handleFriendRequestAccepted = (payload) => {
      fetchIncomingFriendRequestsCount();
      fetchConversations();
      const friendObj = payload?.friend || payload?.friendUser;
      const friendId = friendObj?._id || payload?.friendId;
      const friendIdStr = friendId ? friendId.toString() : null;

      if (friendIdStr) {
        const acceptedAt = payload?.messageRequest?.acceptedAt || new Date().toISOString();
        const isPrivateMatch = (c) =>
          c?.type === 'private' &&
          (c._id === payload?.conversationId ||
            (c.members || []).some((m) => (m._id || m).toString() === friendIdStr));

        // Cập nhật trạng thái người dùng trong kết quả tìm kiếm sang Bạn bè ngay lập tức
        setSearchResults((prev) =>
          prev.map((u) => (u._id === friendIdStr ? { ...u, friendshipStatus: 'friends' } : u))
        );

        // Chuyển hội thoại từ Tin nhắn chờ (nếu có) sang danh sách Bạn bè/Chính và mở khóa messageRequest
        let movedFromRequests = null;
        setMessageRequests((prev) => {
          const remaining = [];
          for (const reqConv of prev) {
            if (isPrivateMatch(reqConv)) {
              movedFromRequests = {
                ...reqConv,
                isFriend: true,
                friendshipStatus: 'friends',
                messageRequest: {
                  ...(reqConv.messageRequest || {}),
                  ...(payload?.messageRequest || {}),
                  status: 'accepted',
                  acceptedAt,
                },
              };
            } else {
              remaining.push(reqConv);
            }
          }
          return remaining;
        });

        setConversations((prev) => {
          let found = false;
          const updated = prev.map((c) => {
            if (isPrivateMatch(c)) {
              found = true;
              return {
                ...c,
                isFriend: true,
                friendshipStatus: 'friends',
                messageRequest: {
                  ...(c.messageRequest || {}),
                  ...(payload?.messageRequest || {}),
                  status: 'accepted',
                  acceptedAt,
                },
              };
            }
            return c;
          });
          if (!found && movedFromRequests) {
            return [movedFromRequests, ...updated];
          }
          return updated;
        });

        // Cập nhật conversation đang mở và thanh banner kết bạn
        setActiveConversation((prev) => {
          if (!prev || !isPrivateMatch(prev)) return prev;
          return {
            ...prev,
            isFriend: true,
            friendshipStatus: 'friends',
            messageRequest: {
              ...(prev.messageRequest || {}),
              ...(payload?.messageRequest || {}),
              status: 'accepted',
              acceptedAt,
            },
          };
        });

        const currentConv = activeConversationRef.current;
        if (currentConv && isPrivateMatch(currentConv)) {
          setActiveFriendshipStatus('friends');
        }
      }

      fetchConversations();
      fetchMessageRequests();

      const name = friendObj?.displayName || friendObj?.username || 'Người dùng';
      showToast(`${name} đã đồng ý kết bạn!`, 'success');
    };

    const handleFriendRequestRejected = (payload) => {
      fetchIncomingFriendRequestsCount();
      const otherId = payload?.rejectedBy || payload?.requesterId;
      const otherIdStr = otherId ? otherId.toString() : null;

      if (otherIdStr) {
        setSearchResults((prev) =>
          prev.map((u) => (u._id === otherIdStr ? { ...u, friendshipStatus: 'none' } : u))
        );
      }

      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv.type === 'private') {
        const otherMember = currentConv.members?.find(
          (m) => (m._id || m).toString() !== user?._id?.toString()
        );
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (otherIdStr && otherIdStr === otherIdStr) {
          setActiveFriendshipStatus('none');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'none' } : prev
          );
        }
      }
    };

    const handleFriendRequestCancelled = (payload) => {
      fetchIncomingFriendRequestsCount();
      const otherId = payload?.cancelledBy || payload?.recipientId;
      const otherIdStr = otherId ? otherId.toString() : null;

      if (otherIdStr) {
        setSearchResults((prev) =>
          prev.map((u) => (u._id === otherIdStr ? { ...u, friendshipStatus: 'none' } : u))
        );
      }

      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv.type === 'private') {
        const otherMember = currentConv.members?.find(
          (m) => (m._id || m).toString() !== user?._id?.toString()
        );
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (otherIdStr && otherIdStr === otherIdStr) {
          setActiveFriendshipStatus('none');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'none' } : prev
          );
        }
      }
    };

    const handleFriendRemoved = (payload) => {
      fetchConversations();
      const removedId = payload?.removedUserId;
      const removedIdStr = removedId ? removedId.toString() : null;

      if (removedIdStr) {
        setSearchResults((prev) =>
          prev.map((u) => (u._id === removedIdStr ? { ...u, friendshipStatus: 'none' } : u))
        );
      }

      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv.type === 'private') {
        const otherMember = currentConv.members?.find(
          (m) => (m._id || m).toString() !== user?._id?.toString()
        );
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (removedIdStr && otherIdStr && removedIdStr === otherIdStr) {
          setActiveFriendshipStatus('none');
          setActiveConversation((prev) =>
            prev ? { ...prev, isFriend: false, friendshipStatus: 'none' } : prev
          );
        }
      }
    };

    const handleMessageRequestReceived = ({ message }) => {
      fetchMessageRequests();
      const senderName = message?.senderId?.displayName || message?.senderId?.username || 'Người lạ';
      showToast(`Bạn có tin nhắn chờ mới từ ${senderName}.`, 'info');
    };

    const handleMessageRequestAccepted = ({ conversation }) => {
      fetchMessageRequests();
      fetchConversations();
      if (activeConversationRef.current?._id === conversation?._id) {
        setActiveConversation((prev) => ({
          ...prev,
          messageRequest: conversation.messageRequest,
        }));
      }
    };

    const handleMessageRequestRejected = ({ conversationId }) => {
      fetchMessageRequests();
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation((prev) => ({
          ...prev,
          messageRequest: { ...(prev?.messageRequest || {}), status: 'rejected' },
        }));
      }
    };

    const handleGroupInvitationReceived = ({ invitation }) => {
      if (!invitation?._id) return;
      setGroupInvitations((prev) => {
        const exists = prev.some((i) => i._id === invitation._id);
        return exists ? prev : [invitation, ...prev];
      });
      const inviterName =
        invitation.inviter?.displayName || invitation.inviter?.username || 'Ai đó';
      const groupName = invitation.group?.name || 'nhóm mới';
      showToast(`${inviterName} đã mời bạn tham gia nhóm "${groupName}".`, 'info');
    };

    const handleGroupInvitationUpdated = ({ invitationId, status }) => {
      if (invitationId) {
        setGroupInvitations((prev) => prev.filter((i) => i._id !== invitationId));
      }
      if (status === 'accepted') {
        fetchConversations();
      }
    };

    socket.on('friend:request-received', handleFriendRequestReceived);
    socket.on('friend:request-sent', handleFriendRequestSent);
    socket.on('friend:request-accepted', handleFriendRequestAccepted);
    socket.on('friend:request-rejected', handleFriendRequestRejected);
    socket.on('friend:request-cancelled', handleFriendRequestCancelled);
    socket.on('friend:removed', handleFriendRemoved);
    socket.on('message:request-received', handleMessageRequestReceived);
    socket.on('message:request-accepted', handleMessageRequestAccepted);
    socket.on('message:request-rejected', handleMessageRequestRejected);
    socket.on('group:invitation-received', handleGroupInvitationReceived);
    socket.on('group:invitation-updated', handleGroupInvitationUpdated);

    return () => {
      socket.off('users:online', handleUsersOnline);
      socket.off('user:status', handleUserStatus);
      socket.off('message:new', handleNewMessage);
      socket.off('message:read', handleMessageRead);
      socket.off('message:reaction', handleMessageReaction);
      socket.off('message:recalled', handleMessageRecalled);
      socket.off('message:deleted', handleMessageRecalled);
      socket.off('message:deleted-for-me', handleMessageDeletedForMe);
      socket.off('message:updated', handleMessageUpdated);
      socket.off('conversation:new', handleConversationNew);
      socket.off('conversation:updated', handleConversationUpdated);
      socket.off('conversation:mute-updated', handleConversationMuteUpdated);
      socket.off('user:block-updated', handleUserBlockUpdated);
      socket.off('group:member-added', handleGroupMemberAdded);
      socket.off('group:member-removed', handleGroupMemberRemoved);
      socket.off('group:removed-you', handleGroupRemovedYou);
      socket.off('user:profile-updated', handleProfileUpdated);
      socket.off('typing:update', handleTypingUpdate);
      socket.off('friend:request-received', handleFriendRequestReceived);
      socket.off('friend:request-sent', handleFriendRequestSent);
      socket.off('friend:request-accepted', handleFriendRequestAccepted);
      socket.off('friend:request-rejected', handleFriendRequestRejected);
      socket.off('friend:request-cancelled', handleFriendRequestCancelled);
      socket.off('friend:removed', handleFriendRemoved);
      socket.off('message:request-received', handleMessageRequestReceived);
      socket.off('message:request-accepted', handleMessageRequestAccepted);
      socket.off('message:request-rejected', handleMessageRequestRejected);
      socket.off('group:invitation-received', handleGroupInvitationReceived);
      socket.off('group:invitation-updated', handleGroupInvitationUpdated);
    };
  }, [user?._id, scrollToBottom, fetchConversations, fetchMessageRequests, fetchIncomingFriendRequestsCount, showToast]);

  // -------------------------------------------------------------
  // 4. Tìm kiếm người dùng (Modal kết nối bạn bè / Tạo nhóm)
  // -------------------------------------------------------------
  useEffect(() => {
    soundService.syncFromUser(user);
  }, [user?.chatSettings?.incomingRingtone]);

  useEffect(() => {
    const targetConvId = location.state?.openConversationId;
    if (!targetConvId || conversations.length === 0) return;
    const found = conversations.find((c) => c._id === targetConvId);
    if (found) {
      selectConversation(found);
      navigate('/', { replace: true, state: {} });
    }
  }, [location.state?.openConversationId, conversations]);

  useEffect(() => {
    if (!showSearchModal) return;
    let active = true;
    setLoadingSuggestions(true);
    authService
      .getFriendSuggestions()
      .then((res) => {
        if (active && res?.success) {
          setFriendSuggestions(res.suggestions || []);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoadingSuggestions(false);
      });
    return () => {
      active = false;
    };
  }, [showSearchModal]);

  useEffect(() => {
    if (!showSearchModal) return;

    if (!searchQuery.trim()) {
      setSearchResults([]);
      setSearchError(null);
      setIsSearching(false);
      return;
    }

    const currentSession = searchSessionIdRef.current;

    if (searchDebounceTimerRef.current) {
      clearTimeout(searchDebounceTimerRef.current);
    }

    searchDebounceTimerRef.current = setTimeout(async () => {
      if (searchAbortControllerRef.current) {
        searchAbortControllerRef.current.abort();
      }
      const controller = new AbortController();
      searchAbortControllerRef.current = controller;

      setIsSearching(true);
      setSearchError(null);

      try {
        const res = await authService.searchUsers(searchQuery.trim(), { signal: controller.signal });
        if (searchSessionIdRef.current === currentSession) {
          if (res?.success) {
            setSearchResults(res.users || []);
          } else {
            setSearchResults([]);
          }
        }
      } catch (err) {
        if (err.name === 'CanceledError' || err.name === 'AbortError' || err.code === 'ERR_CANCELED') {
          return;
        }
        if (searchSessionIdRef.current === currentSession) {
          console.error('Lỗi tìm kiếm người dùng:', err);
          setSearchError('Không thể tìm kiếm người dùng vào lúc này.');
          setSearchResults([]);
        }
      } finally {
        if (searchSessionIdRef.current === currentSession) {
          setIsSearching(false);
        }
      }
    }, 280);

    return () => {
      if (searchDebounceTimerRef.current) {
        clearTimeout(searchDebounceTimerRef.current);
      }
    };
  }, [searchQuery, showSearchModal]);

  // Tìm kiếm bạn bè độc lập cho Modal Tạo nhóm mới
  useEffect(() => {
    if (!showNewGroupModal) return;

    if (!newGroupSearchQuery.trim()) {
      setNewGroupSearchResults([]);
      setIsSearchingNewGroup(false);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingNewGroup(true);
      try {
        const res = await authService.searchUsers(newGroupSearchQuery.trim());
        if (res.success) {
          setNewGroupSearchResults(res.users || []);
        }
      } catch (err) {
        console.error('Lỗi tìm kiếm bạn bè cho nhóm mới:', err);
      } finally {
        setIsSearchingNewGroup(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [newGroupSearchQuery, showNewGroupModal]);

  useEffect(() => {
    if (!groupSearchQuery.trim() || !activeConversation) {
      setGroupSearchResults([]);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const res = await authService.searchUsers(groupSearchQuery.trim());
        if (res.success) {
          const existingIds = new Set(
            (activeConversation.members || []).map((m) => (m._id || m).toString())
          );
          setGroupSearchResults((res.users || []).filter((u) => !existingIds.has(u._id.toString())));
        }
      } catch (err) {
        console.error('Lỗi tìm kiếm thành viên nhóm:', err);
      }
    }, 280);
    return () => clearTimeout(timer);
  }, [groupSearchQuery, activeConversation]);

  // -------------------------------------------------------------
  // 5. Chọn hội thoại & đánh dấu đã đọc
  // -------------------------------------------------------------
  const selectConversation = (conv) => {
    if (activeConversation && activeConversation._id !== conv._id) {
      socket.emit('conversation:leave', { conversationId: activeConversation._id });
    }
    setActiveConversation(conv);
    if (conv.type === 'private') {
      setActiveFriendshipStatus(conv.friendshipStatus || (conv.isFriend ? 'friends' : 'none'));
    } else {
      setActiveFriendshipStatus(null);
    }
    setShowMobileChat(true);
    setTypingUsers({});
    setShowEmojiPicker(false);
    clearSelectedImage();
    clearSelectedDoc();
    setShowSearchMessagesModal(false);
    setActiveMenuMsgId(null);
    setReactionPopoverMsgId(null);

    setConversations((prev) =>
      prev.map((c) => (c._id === conv._id ? { ...c, unreadCount: 0 } : c))
    );
    socket.emit('message:read', { conversationId: conv._id });
    chatService.markAsRead(conv._id).catch(() => { });
  };

  const handleLeaveGroupSuccess = (conversationId) => {
    setConversations((prev) => prev.filter((c) => c._id !== conversationId));
    if (activeConversation?._id === conversationId) {
      setActiveConversation(null);
      setShowMobileChat(false);
      setShowDetailsSidebar(false);
    }
    showToast('Bạn đã rời khỏi nhóm trò chuyện.', 'info');
  };

  const handleConversationUpdatedFromSidebar = (updatedConv) => {
    const convId = updatedConv._id || updatedConv.conversationId;
    setActiveConversation((prev) => reconcileConversation(prev, updatedConv));
    setConversations((prev) =>
      prev.map((c) =>
        c._id === convId
          ? reconcileConversation(c, updatedConv)
          : c
      )
    );
  };

  const handleToggleBlockUser = async (targetUserParam, isCurrentlyBlocked) => {
    const target =
      targetUserParam ||
      (activeConversation?.members || []).find(
        (m) => (m._id || m).toString() !== user?._id?.toString()
      );
    if (!target) return;
    const targetId = (target._id || target).toString();
    const isBlocked =
      typeof isCurrentlyBlocked === 'boolean'
        ? isCurrentlyBlocked
        : Boolean(activeConversation?.blockStatus?.isBlockedByMe);

    if (isBlocked) {
      try {
        const res = await authService.unblockUser(targetId);
        if (res.success) {
          showToast(`Đã bỏ chặn ${target.displayName || 'người dùng'}.`, 'success');
          setActiveConversation((prev) =>
            prev
              ? {
                ...prev,
                blockStatus: {
                  isBlocked: false,
                  isBlockedByMe: false,
                  isBlockedByOther: false,
                  reason: null,
                },
              }
              : null
          );
          setConversations((prev) =>
            prev.map((c) =>
              c._id === activeConversation?._id
                ? {
                  ...c,
                  blockStatus: {
                    isBlocked: false,
                    isBlockedByMe: false,
                    isBlockedByOther: false,
                    reason: null,
                  },
                }
                : c
            )
          );
        }
      } catch (err) {
        showToast(err.response?.data?.message || 'Không thể bỏ chặn người dùng.', 'error');
      }
    } else {
      setConfirmDialog({
        open: true,
        title: `Chặn ${target.displayName || 'người dùng'}?`,
        description:
          'Bạn và người này sẽ không thể gửi tin nhắn cho nhau cho đến khi được bỏ chặn.',
        confirmText: 'Chặn người dùng',
        variant: 'danger',
        onConfirm: async () => {
          setConfirmDialog((prev) => ({ ...prev, open: false }));
          try {
            const res = await authService.blockUser(targetId);
            if (res.success) {
              showToast(`Đã chặn ${target.displayName || 'người dùng'}.`, 'info');
              setActiveConversation((prev) =>
                prev
                  ? {
                    ...prev,
                    blockStatus: {
                      isBlocked: true,
                      isBlockedByMe: true,
                      isBlockedByOther: false,
                      reason: 'BLOCKED_BY_ME',
                    },
                  }
                  : null
              );
              setConversations((prev) =>
                prev.map((c) =>
                  c._id === activeConversation?._id
                    ? {
                      ...c,
                      blockStatus: {
                        isBlocked: true,
                        isBlockedByMe: true,
                        isBlockedByOther: false,
                        reason: 'BLOCKED_BY_ME',
                      },
                    }
                    : c
                )
              );
            }
          } catch (err) {
            showToast(err.response?.data?.message || 'Không thể chặn người dùng.', 'error');
          }
        },
      });
    }
  };

  // -------------------------------------------------------------
  // Xử lý Tin nhắn chờ & Yêu cầu kết bạn
  // -------------------------------------------------------------
  const handleAcceptMessageRequest = async (convId) => {
    const targetId = convId || activeConversation?._id;
    if (!targetId) return;
    try {
      const res = await chatService.acceptMessageRequest(targetId);
      if (res.success && res.conversation) {
        showToast('Đã chấp nhận yêu cầu tin nhắn.', 'success');
        setActiveConversation(res.conversation);
        setMessageRequests((prev) => prev.filter((r) => r._id !== targetId));
        setConversations((prev) => {
          const exists = prev.some((c) => c._id === targetId);
          return exists
            ? prev.map((c) => (c._id === targetId ? res.conversation : c))
            : [res.conversation, ...prev];
        });
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể chấp nhận yêu cầu tin nhắn.', 'error');
    }
  };

  const handleRejectMessageRequest = async (convId) => {
    const targetId = convId || activeConversation?._id;
    if (!targetId) return;
    try {
      const res = await chatService.rejectMessageRequest(targetId);
      if (res.success) {
        showToast('Đã từ chối yêu cầu tin nhắn.', 'info');
        setMessageRequests((prev) => prev.filter((r) => r._id !== targetId));
        if (activeConversation?._id === targetId) {
          setActiveConversation(null);
          setShowMobileChat(false);
        }
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể từ chối yêu cầu tin nhắn.', 'error');
    }
  };

  const handleSendFriendRequest = async (targetUserId) => {
    setProcessingFriendUserId(targetUserId);
    try {
      const res = await friendService.sendFriendRequest(targetUserId);
      if (res.success) {
        showToast(res.message || 'Đã gửi lời mời kết bạn.', 'success');
        const nextStatus = res.autoAccepted ? 'friends' : 'outgoing_pending';
        setSearchResults((prev) =>
          prev.map((u) =>
            u._id === targetUserId
              ? { ...u, friendshipStatus: nextStatus }
              : u
          )
        );

        const currentConv = activeConversationRef.current;
        const otherMember = currentConv?.type === 'private'
          ? currentConv?.members?.find((m) => (m._id || m).toString() !== user?._id?.toString())
          : null;
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (otherIdStr && targetUserId.toString() === otherIdStr) {
          setActiveFriendshipStatus(nextStatus);
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: nextStatus, isFriend: nextStatus === 'friends' } : prev
          );
        }

        if (res.autoAccepted) {
          fetchConversations();
        }
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể gửi lời mời kết bạn.', 'error');
    } finally {
      setProcessingFriendUserId(null);
    }
  };

  const handleAcceptFriendRequest = async (targetUserId) => {
    setProcessingFriendUserId(targetUserId);
    try {
      const res = await friendService.acceptFriendRequest(targetUserId);
      if (res.success) {
        showToast('Đã chấp nhận lời mời kết bạn.', 'success');
        setSearchResults((prev) =>
          prev.map((u) =>
            u._id === targetUserId ? { ...u, friendshipStatus: 'friends' } : u
          )
        );

        const currentConv = activeConversationRef.current;
        const otherMember = currentConv?.type === 'private'
          ? currentConv?.members?.find((m) => (m._id || m).toString() !== user?._id?.toString())
          : null;
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (otherIdStr && targetUserId.toString() === otherIdStr) {
          setActiveFriendshipStatus('friends');
          setActiveConversation((prev) =>
            prev
              ? {
                  ...prev,
                  friendshipStatus: 'friends',
                  isFriend: true,
                  messageRequest: {
                    ...(prev.messageRequest || {}),
                    status: 'accepted',
                    acceptedAt: new Date().toISOString(),
                  },
                }
              : prev
          );
        }

        fetchIncomingFriendRequestsCount();
        fetchMessageRequests();
        fetchConversations();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể chấp nhận lời mời kết bạn.', 'error');
    } finally {
      setProcessingFriendUserId(null);
    }
  };

  const handleRejectFriendRequest = async (targetUserId) => {
    setProcessingFriendUserId(targetUserId);
    try {
      const res = await friendService.rejectFriendRequest(targetUserId);
      if (res.success) {
        showToast('Đã từ chối lời mời kết bạn.', 'info');
        setSearchResults((prev) =>
          prev.map((u) =>
            u._id === targetUserId ? { ...u, friendshipStatus: 'none' } : u
          )
        );

        const currentConv = activeConversationRef.current;
        const otherMember = currentConv?.type === 'private'
          ? currentConv?.members?.find((m) => (m._id || m).toString() !== user?._id?.toString())
          : null;
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (otherIdStr && targetUserId.toString() === otherIdStr) {
          setActiveFriendshipStatus('none');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'none' } : prev
          );
        }

        fetchIncomingFriendRequestsCount();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể từ chối lời mời kết bạn.', 'error');
    } finally {
      setProcessingFriendUserId(null);
    }
  };

  const handleCancelFriendRequest = async (targetUserId) => {
    setProcessingFriendUserId(targetUserId);
    try {
      const res = await friendService.cancelFriendRequest(targetUserId);
      if (res.success) {
        showToast('Đã hủy lời mời kết bạn.', 'info');
        setSearchResults((prev) =>
          prev.map((u) =>
            u._id === targetUserId ? { ...u, friendshipStatus: 'none' } : u
          )
        );

        const currentConv = activeConversationRef.current;
        const otherMember = currentConv?.type === 'private'
          ? currentConv?.members?.find((m) => (m._id || m).toString() !== user?._id?.toString())
          : null;
        const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
        if (otherIdStr && targetUserId.toString() === otherIdStr) {
          setActiveFriendshipStatus('none');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'none' } : prev
          );
        }
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể hủy lời mời kết bạn.', 'error');
    } finally {
      setProcessingFriendUserId(null);
    }
  };

  const handleStartPrivateChat = async (targetUserId) => {
    try {
      const data = await chatService.createPrivateConversation(targetUserId);
      if (data.success && data.conversation) {
        setConversations((prev) => {
          const exists = prev.some((c) => c._id === data.conversation._id);
          return exists ? prev : [data.conversation, ...prev];
        });
        selectConversation(data.conversation);
        handleCloseSearchModal();
      }
    } catch (err) {
      showToast(
        err.response?.data?.message || 'Không thể bắt đầu cuộc trò chuyện.',
        'error'
      );
    }
  };

  // -------------------------------------------------------------
  // WebRTC 1-1 Audio Call Handlers & Lifecycle
  // -------------------------------------------------------------
  const cleanupCallSessionState = useCallback(() => {
    if (localStreamRef.current) {
      try {
        localStreamRef.current.getTracks().forEach((track) => track.stop());
      } catch (_) { }
      localStreamRef.current = null;
    }
    setLocalStream(null);

    remoteStreamRef.current = null;
    setRemoteStream(null);

    if (pcRef.current) {
      try {
        pcRef.current.onicecandidate = null;
        pcRef.current.ontrack = null;
        pcRef.current.onconnectionstatechange = null;
        pcRef.current.oniceconnectionstatechange = null;
        pcRef.current.close();
      } catch (_) { }
      pcRef.current = null;
    }

    iceCandidateQueueRef.current = [];
    pendingLocalIceCandidatesRef.current = [];
    isSwitchingCameraRef.current = false;
    cameraFacingModeRef.current = 'user';
    setCameraFacingMode('user');
    currentCallIdRef.current = null;
    isEndingCallRef.current = false;
    callConnectedEmittedRef.current = false;
    soundService.stopCallRingtones();
    setCallState(null);
  }, []);

  const drainIceCandidateQueue = useCallback(async (pc) => {
    if (!pc || !pc.remoteDescription) return;
    while (iceCandidateQueueRef.current.length > 0) {
      const candidate = iceCandidateQueueRef.current.shift();
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.warn('[WebRTC] Error adding queued ICE candidate:', err);
      }
    }
  }, []);

  const handleEndCall = useCallback(
    (reason = 'Cuộc gọi đã kết thúc.', isFailure = false) => {
      if (isEndingCallRef.current) return;
      isEndingCallRef.current = true;
      soundService.playCallEnd();
      const callId = currentCallIdRef.current || callStateRef.current?.callId;
      if (callId) {
        socket.emit('call:end', { callId, reason, failed: Boolean(isFailure) });
      }
      cleanupCallSessionState();
    },
    [cleanupCallSessionState]
  );

  // Ghi nhận trạng thái chẩn đoán an toàn của kết nối WebRTC (không in SDP, IP hay secrets)
  const logSafeWebRTCDiagnostics = useCallback(async (pc, eventName) => {
    try {
      if (!pc) return;
      const stats = await pc.getStats();
      let selectedPair = null;
      let localCandidate = null;
      let remoteCandidate = null;

      stats.forEach((report) => {
        if (report.type === 'transport' && report.selectedCandidatePairId) {
          selectedPair = stats.get(report.selectedCandidatePairId);
        } else if (report.type === 'candidate-pair' && (report.selected || report.state === 'succeeded')) {
          selectedPair = report;
        }
      });

      if (selectedPair) {
        localCandidate = stats.get(selectedPair.localCandidateId);
        remoteCandidate = stats.get(selectedPair.remoteCandidateId);
      }

      const localType = localCandidate?.candidateType || 'unknown'; // host | srflx | prflx | relay
      const remoteType = remoteCandidate?.candidateType || 'unknown';
      const protocol = selectedPair?.protocol || localCandidate?.protocol || 'udp';

      console.info(
        `[WebRTC Diagnostics] [${eventName}] Connection: ${pc.connectionState}, ICE: ${pc.iceConnectionState}, Pair: [${localType} <-> ${remoteType}] via ${protocol}`
      );
    } catch (_) {}
  }, []);

  const createPeerConnection = useCallback(
    (callId) => {
      if (pcRef.current) {
        try {
          pcRef.current.close();
        } catch (_) { }
        pcRef.current = null;
      }

      const configuredIceServers =
        iceServersConfigRef.current && iceServersConfigRef.current.length > 0
          ? iceServersConfigRef.current
          : getWebRTCIceServers();

      const pc = new RTCPeerConnection({
        iceServers: configuredIceServers,
      });

      pc.onicecandidate = (event) => {
        if (!event.candidate) return;
        const activeId = currentCallIdRef.current || callId;
        if (activeId) {
          socket.emit('call:ice-candidate', {
            callId: activeId,
            candidate: event.candidate,
          });
        } else {
          // Lưu lại candidate phát sinh sớm trong lúc chờ server ack callId
          pendingLocalIceCandidatesRef.current.push(event.candidate);
        }
      };

      pc.ontrack = (event) => {
        const mergedStream = mergeRemoteTrackIntoStream(remoteStreamRef.current, event);
        remoteStreamRef.current = mergedStream;
        setRemoteStream(mergedStream);

        if (event.track) {
          event.track.onunmute = () => {
            if (!remoteStreamRef.current) return;
            const refreshed = mergeRemoteTrackIntoStream(remoteStreamRef.current, event);
            remoteStreamRef.current = refreshed;
            setRemoteStream(refreshed);
          };
        }
      };

      pc.onconnectionstatechange = () => {
        const state = pc.connectionState;
        logSafeWebRTCDiagnostics(pc, `connectionState:${state}`);
        if (state === 'connected') {
          const activeId = currentCallIdRef.current || callId;
          if (activeId && !callConnectedEmittedRef.current) {
            callConnectedEmittedRef.current = true;
            socket.emit('call:connected', { callId: activeId });
          }
          setCallState((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'connected',
                  connectedAt: prev.connectedAt || Date.now(),
                  iceConnectionState: 'connected',
                }
              : null
          );
        } else if (state === 'failed') {
          showToast('Kết nối cuộc gọi thất bại do lỗi mạng.', 'error');
          handleEndCall('Kết nối WebRTC thất bại.', true);
        }
      };

      pc.oniceconnectionstatechange = () => {
        const iceState = pc.iceConnectionState;
        logSafeWebRTCDiagnostics(pc, `iceConnectionState:${iceState}`);
        if (iceState === 'connected' || iceState === 'completed') {
          const activeId = currentCallIdRef.current || callId;
          if (activeId && !callConnectedEmittedRef.current) {
            callConnectedEmittedRef.current = true;
            socket.emit('call:connected', { callId: activeId });
          }
          setCallState((prev) =>
            prev
              ? {
                  ...prev,
                  status: 'connected',
                  connectedAt: prev.connectedAt || Date.now(),
                  iceConnectionState: iceState,
                }
              : null
          );
        } else if (iceState === 'disconnected' || iceState === 'checking') {
          setCallState((prev) =>
            prev ? { ...prev, iceConnectionState: iceState } : null
          );
        } else if (iceState === 'failed') {
          showToast('Không thể kết nối ICE tới đối phương.', 'error');
          handleEndCall('Kết nối ICE thất bại.', true);
        }
      };

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current);
        });
      }

      pcRef.current = pc;
      return pc;
    },
    [handleEndCall, logSafeWebRTCDiagnostics, showToast]
  );

  // Gắn sự kiện lắng nghe khi thiết bị phần cứng (camera/micro) bị ngắt đột ngột
  const attachTrackEndedListeners = useCallback((stream) => {
    if (!stream) return;
    stream.getVideoTracks().forEach((track) => {
      track.onended = () => {
        // Bỏ qua nếu đang trong quá trình chuyển đổi camera trước/sau hoặc track đã được thay thế
        if (isSwitchingCameraRef.current) return;
        const activeTracks = localStreamRef.current?.getVideoTracks?.() || [];
        if (!activeTracks.some((t) => t.id === track.id)) return;

        setCallState((prev) => (prev ? { ...prev, isVideoOff: true } : null));
        const activeId = currentCallIdRef.current || callStateRef.current?.callId;
        if (activeId) {
          socket.emit('call:media-toggle', { callId: activeId, isVideoOff: true });
        }
      };
    });
    stream.getAudioTracks().forEach((track) => {
      track.onended = () => {
        const activeAudio = localStreamRef.current?.getAudioTracks?.() || [];
        if (!activeAudio.some((t) => t.id === track.id)) return;

        setCallState((prev) => (prev ? { ...prev, isAudioMuted: true } : null));
        const activeId = currentCallIdRef.current || callStateRef.current?.callId;
        if (activeId) {
          socket.emit('call:media-toggle', { callId: activeId, isAudioMuted: true });
        }
      };
    });
  }, []);

  const handleStartCall = useCallback(
    async (requestedType = 'voice') => {
      const isVideo = requestedType === 'video';
      const validType = isVideo ? 'video' : 'voice';

      if (callStateRef.current) {
        showToast('Bạn đang trong một cuộc gọi khác.', 'warning');
        return;
      }

      if (!activeConversation || activeConversation.type !== 'private') {
        showToast(
          isVideo
            ? 'Gọi video chỉ khả dụng trong cuộc trò chuyện 1-1.'
            : 'Cuộc gọi thoại chỉ khả dụng trong cuộc trò chuyện 1-1.',
          'warning'
        );
        return;
      }

      const isBlockedActive =
        activeConversation.blockStatus?.isBlockedByMe ||
        activeConversation.blockStatus?.isBlockedByOther;
      if (isBlockedActive) {
        showToast(
          activeConversation.blockStatus?.isBlockedByMe
            ? 'Bạn đã chặn người dùng này. Bỏ chặn để gọi điện.'
            : 'Không thể gọi điện do cài đặt chặn người dùng.',
          'error'
        );
        return;
      }

      const isFriendOrAccepted = Boolean(
        activeConversation.isFriend ||
        activeConversation.messageRequest?.status === 'accepted'
      );
      if (!isFriendOrAccepted) {
        showToast('Chỉ bạn bè hoặc người đã chấp nhận tin nhắn mới có thể thực hiện cuộc gọi.', 'warning');
        return;
      }

      const otherUser = (activeConversation.members || []).find(
        (m) => (m._id || m).toString() !== user?._id?.toString()
      );
      if (!otherUser) {
        showToast('Không tìm thấy thông tin đối phương để gọi.', 'error');
        return;
      }

      const otherUserId = (otherUser._id || otherUser).toString();
      if (!onlineUserIds.has(otherUserId)) {
        showToast('Đối phương hiện đang ngoại tuyến.', 'warning');
        return;
      }

      if (!navigator?.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
        const inApp = detectInAppBrowser();
        showToast(
          inApp.isInApp
            ? inApp.guidanceMessage
            : isVideo
            ? 'Trình duyệt không hỗ trợ truy cập camera và micro.'
            : 'Trình duyệt không hỗ trợ truy cập thiết bị âm thanh.',
          'error'
        );
        return;
      }

      cameraFacingModeRef.current = 'user';
      setCameraFacingMode('user');

      let stream = null;
      let cameraFallbackOff = false;
      try {
        stream = await navigator.mediaDevices.getUserMedia(
          isVideo
            ? {
                audio: true,
                video: {
                  width: { ideal: 1280 },
                  height: { ideal: 720 },
                  facingMode: 'user',
                },
              }
            : { audio: true, video: false }
        );
      } catch (mediaErr) {
        console.error('[WebRTC] Media access error:', mediaErr);
        const errName = mediaErr?.name || '';
        const inApp = detectInAppBrowser();
        if (
          isVideo &&
          (errName === 'NotReadableError' ||
            errName === 'TrackStartError' ||
            errName === 'NotFoundError' ||
            errName === 'DevicesNotFoundError' ||
            errName === 'OverconstrainedError')
        ) {
          // Camera đang bị khóa bởi trình duyệt khác trên cùng máy hoặc không có camera -> tự động chuyển về micro + tắt camera để cuộc gọi video vẫn kết nối
          try {
            stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
            cameraFallbackOff = true;
            showToast(
              inApp.isInApp
                ? `${inApp.guidanceMessage} Tạm thời tiếp tục ở chế độ tắt camera.`
                : 'Camera đang bận hoặc không khả dụng. Tiếp tục cuộc gọi video ở chế độ tắt camera.',
              'warning'
            );
          } catch (audioErr) {
            showToast(
              inApp.isInApp
                ? inApp.guidanceMessage
                : 'Không thể truy cập camera hoặc micro. Vui lòng kiểm tra thiết bị.',
              'error'
            );
            return;
          }
        } else if (isVideo) {
          if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
            showToast(
              inApp.isInApp
                ? inApp.guidanceMessage
                : 'Không thể truy cập camera. Vui lòng cấp quyền camera và micro để gọi video.',
              'error'
            );
          } else {
            showToast(
              inApp.isInApp ? inApp.guidanceMessage : 'Không thể truy cập camera hoặc micro.',
              'error'
            );
          }
          return;
        } else {
          showToast(
            inApp.isInApp
              ? inApp.guidanceMessage
              : 'Không thể truy cập micro. Vui lòng cấp quyền micro để gọi thoại.',
            'error'
          );
          return;
        }
      }

      attachTrackEndedListeners(stream);
      localStreamRef.current = stream;
      setLocalStream(stream);

      pendingLocalIceCandidatesRef.current = [];
      const pc = createPeerConnection();

      setCallState({
        callId: null,
        conversationId: activeConversation._id,
        direction: 'outgoing',
        status: 'ringing',
        callType: validType,
        peerUser: otherUser,
        isAudioMuted: false,
        isVideoOff: !isVideo || cameraFallbackOff,
        remoteAudioMuted: false,
        remoteVideoOff: !isVideo,
        cameraFacingMode: 'user',
        iceConnectionState: 'new',
      });

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);

        socket.emit(
          'call:start',
          {
            conversationId: activeConversation._id,
            targetUserId: otherUserId,
            callType: validType,
            offer: pc.localDescription,
          },
          (ack) => {
            if (!ack?.success) {
              let errMsg = ack?.error || 'Không thể bắt đầu cuộc gọi.';
              if (ack?.code === 'DAILY_QUOTA_EXCEEDED' && ack?.resetAt) {
                const resetTime = new Date(ack.resetAt).toLocaleTimeString('vi-VN', {
                  hour: '2-digit',
                  minute: '2-digit',
                });
                errMsg = `${errMsg} (Được phép gọi lại lúc ${resetTime})`;
              }
              showToast(errMsg, 'error');
              cleanupCallSessionState();
            } else {
              currentCallIdRef.current = ack.callId;
              setCallState((prev) =>
                prev
                  ? {
                      ...prev,
                      callId: ack.callId,
                      maxAllowedSeconds: ack.maxAllowedSeconds || prev.maxAllowedSeconds || null,
                    }
                  : null
              );

              // Phát ngay toàn bộ ICE candidates được tạo ra trong lúc thương lượng ban đầu
              if (pendingLocalIceCandidatesRef.current.length > 0) {
                pendingLocalIceCandidatesRef.current.forEach((candidate) => {
                  socket.emit('call:ice-candidate', {
                    callId: ack.callId,
                    candidate,
                  });
                });
                pendingLocalIceCandidatesRef.current = [];
              }

              if (cameraFallbackOff) {
                socket.emit('call:media-toggle', { callId: ack.callId, isVideoOff: true });
              }
            }
          }
        );
      } catch (err) {
        console.error('[WebRTC] createOffer error:', err);
        showToast('Lỗi khởi tạo phiên gọi WebRTC.', 'error');
        cleanupCallSessionState();
      }
    },
    [
      activeConversation,
      user?._id,
      onlineUserIds,
      attachTrackEndedListeners,
      createPeerConnection,
      cleanupCallSessionState,
      showToast,
    ]
  );

  const handleStartVoiceCall = useCallback(() => {
    handleStartCall('voice');
  }, [handleStartCall]);

  const handleStartVideoCall = useCallback(() => {
    handleStartCall('video');
  }, [handleStartCall]);

  const handleAcceptCall = useCallback(async () => {
    const currentCall = callStateRef.current;
    if (!currentCall || currentCall.direction !== 'incoming' || !currentCall.callId) return;

    // Dừng nhạc chuông ngay khi người dùng bấm chấp nhận cuộc gọi
    soundService.stopCallRingtones();

    const isVideo = currentCall.callType === 'video';

    if (!navigator?.mediaDevices?.getUserMedia || typeof RTCPeerConnection === 'undefined') {
      const inApp = detectInAppBrowser();
      showToast(
        inApp.isInApp
          ? inApp.guidanceMessage
          : isVideo
          ? 'Trình duyệt không hỗ trợ camera và micro.'
          : 'Trình duyệt không hỗ trợ thiết bị âm thanh.',
        'error'
      );
      socket.emit('call:reject', {
        callId: currentCall.callId,
        reason: 'Trình duyệt không hỗ trợ thiết bị nghe gọi.',
      });
      cleanupCallSessionState();
      return;
    }

    cameraFacingModeRef.current = 'user';
    setCameraFacingMode('user');

    let stream = null;
    let cameraFallbackOff = false;
    try {
      stream = await navigator.mediaDevices.getUserMedia(
        isVideo
          ? {
              audio: true,
              video: {
                width: { ideal: 640, max: 1280 },
                height: { ideal: 480, max: 720 },
                frameRate: { ideal: 24, max: 30 },
                facingMode: 'user',
              },
            }
          : { audio: true, video: false }
      );
    } catch (mediaErr) {
      console.error('[WebRTC] Media error on accept:', mediaErr);
      const errName = mediaErr?.name || '';
      const inApp = detectInAppBrowser();
      if (
        isVideo &&
        (errName === 'NotReadableError' ||
          errName === 'TrackStartError' ||
          errName === 'NotFoundError' ||
          errName === 'DevicesNotFoundError' ||
          errName === 'OverconstrainedError')
      ) {
        // Camera bị trình duyệt khác chiếm dụng trên cùng máy tính hoặc không tìm thấy camera -> fallback sang âm thanh + tắt camera
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
          cameraFallbackOff = true;
          showToast(
            inApp.isInApp
              ? `${inApp.guidanceMessage} Nhận cuộc gọi ở chế độ tắt camera.`
              : 'Camera đang bận hoặc không khả dụng. Nhận cuộc gọi video ở chế độ tắt camera.',
            'warning'
          );
        } catch (audioErr) {
          showToast(
            inApp.isInApp
              ? inApp.guidanceMessage
              : 'Không thể truy cập camera hoặc micro. Không thể nhận cuộc gọi video.',
            'error'
          );
          socket.emit('call:reject', {
            callId: currentCall.callId,
            reason: 'Không thể truy cập camera hoặc micro.',
          });
          cleanupCallSessionState();
          return;
        }
      } else {
        showToast(
          inApp.isInApp
            ? inApp.guidanceMessage
            : isVideo
            ? 'Không thể truy cập camera hoặc micro. Không thể nhận cuộc gọi video.'
            : 'Không thể truy cập micro. Không thể nhận cuộc gọi.',
          'error'
        );
        socket.emit('call:reject', {
          callId: currentCall.callId,
          reason: isVideo
            ? 'Không thể truy cập camera hoặc micro.'
            : 'Không có quyền truy cập micro.',
        });
        cleanupCallSessionState();
        return;
      }
    }

    attachTrackEndedListeners(stream);
    localStreamRef.current = stream;
    setLocalStream(stream);

    const pc = createPeerConnection(currentCall.callId);

    setCallState((prev) =>
      prev
        ? {
            ...prev,
            status: prev.status === 'connected' ? 'connected' : 'connecting',
            isVideoOff: !isVideo || cameraFallbackOff,
            cameraFacingMode: 'user',
          }
        : null
    );

    try {
      if (currentCall.offer) {
        await pc.setRemoteDescription(new RTCSessionDescription(currentCall.offer));
        await drainIceCandidateQueue(pc);
      }

      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      socket.emit(
        'call:accept',
        {
          callId: currentCall.callId,
          answer: pc.localDescription,
        },
        (ack) => {
          if (!ack?.success) {
            showToast(ack?.error || 'Không thể chấp nhận cuộc gọi.', 'error');
            cleanupCallSessionState();
          } else if (cameraFallbackOff) {
            socket.emit('call:media-toggle', {
              callId: currentCall.callId,
              isVideoOff: true,
            });
          }
        }
      );
    } catch (err) {
      console.error('[WebRTC] Answer error:', err);
      showToast('Lỗi thiết lập cuộc gọi.', 'error');
      cleanupCallSessionState();
    }
  }, [
    attachTrackEndedListeners,
    createPeerConnection,
    drainIceCandidateQueue,
    cleanupCallSessionState,
    showToast,
  ]);

  const handleRejectCall = useCallback(() => {
    const currentCall = callStateRef.current;
    soundService.playCallEnd();
    if (currentCall?.callId) {
      socket.emit('call:reject', { callId: currentCall.callId });
    }
    cleanupCallSessionState();
  }, [cleanupCallSessionState]);

  const handleToggleAudio = useCallback(() => {
    if (!localStreamRef.current) return;
    const audioTracks = localStreamRef.current.getAudioTracks();
    if (audioTracks.length === 0) return;

    const nextEnabled = !audioTracks[0].enabled;
    audioTracks.forEach((track) => {
      track.enabled = nextEnabled;
    });

    const isMuted = !nextEnabled;
    setCallState((prev) => (prev ? { ...prev, isAudioMuted: isMuted } : null));

    const callId = currentCallIdRef.current || callStateRef.current?.callId;
    if (callId) {
      socket.emit('call:media-toggle', {
        callId,
        isAudioMuted: isMuted,
        isVideoOff: Boolean(callStateRef.current?.isVideoOff),
      });
    }
  }, []);

  const handleToggleVideo = useCallback(async () => {
    if (!localStreamRef.current) return;
    const videoTracks = localStreamRef.current.getVideoTracks();
    const liveVideoTracks = videoTracks.filter((t) => t.readyState !== 'ended');

    // Nếu chưa có video track hoặc track đã bị ngắt phần cứng -> xin lại camera khi người dùng bấm Bật cam
    if (liveVideoTracks.length === 0) {
      try {
        const targetFacing = cameraFacingModeRef.current || 'user';
        const camStream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: {
            facingMode: { ideal: targetFacing },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
        });
        const newVideoTrack = camStream.getVideoTracks()[0];
        if (!newVideoTrack) {
          showToast('Không thể truy cập camera.', 'warning');
          return;
        }
        newVideoTrack.enabled = true;

        const videoSender = findVideoSender(pcRef.current);
        if (videoSender) {
          await videoSender.replaceTrack(newVideoTrack);
        } else if (pcRef.current) {
          pcRef.current.addTrack(newVideoTrack, localStreamRef.current);
        }

        const updatedStream = new MediaStream([
          ...localStreamRef.current.getAudioTracks(),
          newVideoTrack,
        ]);
        localStreamRef.current = updatedStream;
        attachTrackEndedListeners(updatedStream);
        setLocalStream(updatedStream);
        setCallState((prev) => (prev ? { ...prev, isVideoOff: false } : null));

        const callId = currentCallIdRef.current || callStateRef.current?.callId;
        if (callId) {
          socket.emit('call:media-toggle', {
            callId,
            isAudioMuted: Boolean(callStateRef.current?.isAudioMuted),
            isVideoOff: false,
          });
        }
      } catch (err) {
        const inApp = detectInAppBrowser();
        showToast(
          inApp.isInApp ? inApp.guidanceMessage : 'Không thể bật lại camera.',
          'warning'
        );
      }
      return;
    }

    const currentlyOff = Boolean(callStateRef.current?.isVideoOff) || !liveVideoTracks[0].enabled;
    const nextEnabled = currentlyOff;
    liveVideoTracks.forEach((track) => {
      track.enabled = nextEnabled;
    });

    const isVideoOff = !nextEnabled;
    setCallState((prev) => (prev ? { ...prev, isVideoOff } : null));

    const callId = currentCallIdRef.current || callStateRef.current?.callId;
    if (callId) {
      socket.emit('call:media-toggle', {
        callId,
        isAudioMuted: Boolean(callStateRef.current?.isAudioMuted),
        isVideoOff,
      });
    }
  }, [attachTrackEndedListeners, showToast]);

  const [cameraFacingMode, setCameraFacingMode] = useState('user');

  const handleSwitchCamera = useCallback(async () => {
    if (!localStreamRef.current) return;

    const wasVideoOff = Boolean(callStateRef.current?.isVideoOff);
    const result = await switchCameraTrack({
      currentStream: localStreamRef.current,
      pc: pcRef.current,
      currentFacingMode: cameraFacingModeRef.current || cameraFacingMode,
      isSwitchingRef: isSwitchingCameraRef,
      onTrackEnded: attachTrackEndedListeners,
    });

    if (result.reason === 'BUSY') return;

    if (result.stream) {
      localStreamRef.current = result.stream;
      setLocalStream(result.stream);
    }

    if (result.facingMode) {
      cameraFacingModeRef.current = result.facingMode;
      setCameraFacingMode(result.facingMode);
    }

    if (result.switched) {
      setCallState((prev) =>
        prev
          ? {
              ...prev,
              isVideoOff: false,
              cameraFacingMode: result.facingMode,
            }
          : null
      );

      if (wasVideoOff) {
        const callId = currentCallIdRef.current || callStateRef.current?.callId;
        if (callId) {
          socket.emit('call:media-toggle', {
            callId,
            isAudioMuted: Boolean(callStateRef.current?.isAudioMuted),
            isVideoOff: false,
          });
        }
      }

      showToast(
        `Đã chuyển sang camera ${result.facingMode === 'user' ? 'trước' : 'sau'}.`,
        'info'
      );
    } else if (result.message) {
      if (result.recovered) {
        setCallState((prev) => (prev ? { ...prev, isVideoOff: false } : null));
      }
      showToast(result.message, 'warning');
    }
  }, [attachTrackEndedListeners, cameraFacingMode, showToast]);

  // Lắng nghe các sự kiện thời gian thực cho cuộc gọi WebRTC qua Socket.IO
  useEffect(() => {
    const handleCallIncoming = ({
      callId,
      conversationId,
      callType,
      caller,
      offer,
      maxAllowedSeconds: payloadMaxAllowedSeconds,
    }) => {
      if (callStateRef.current || groupCallStateRef.current) {
        socket.emit('call:reject', {
          callId,
          reason: 'Người dùng đang bận trong một cuộc gọi khác.',
        });
        if (groupCallStateRef.current) {
          showToast(
            `${caller?.displayName || caller?.username || 'Ai đó'} vừa gọi cho bạn khi bạn đang trong cuộc gọi nhóm.`,
            'info'
          );
        }
        return;
      }

      const incomingType = callType === 'video' ? 'video' : 'voice';
      currentCallIdRef.current = callId;
      setCallState({
        callId,
        conversationId,
        direction: 'incoming',
        status: 'ringing',
        callType: incomingType,
        peerUser: caller,
        isAudioMuted: false,
        isVideoOff: incomingType !== 'video',
        remoteAudioMuted: false,
        remoteVideoOff: incomingType !== 'video',
        iceConnectionState: 'new',
        offer: offer || null,
        maxAllowedSeconds: payloadMaxAllowedSeconds || null,
      });
    };

    const handleCallAccepted = async ({ callId, answer, maxAllowedSeconds, expiresAt }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;

      setCallState((prev) =>
        prev
          ? {
            ...prev,
            status: prev.status === 'connected' ? 'connected' : 'connecting',
            connectedAt: prev.connectedAt || Date.now(),
            maxAllowedSeconds: maxAllowedSeconds || prev.maxAllowedSeconds || null,
            expiresAt: expiresAt || prev.expiresAt || null,
          }
          : null
      );

      if (answer && pcRef.current) {
        try {
          if (!pcRef.current.currentRemoteDescription) {
            await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
            await drainIceCandidateQueue(pcRef.current);
          }
        } catch (err) {
          console.error('[WebRTC] Error setting remote description from call:accepted:', err);
        }
      }
    };

    const handleCallOffer = async ({ callId, offer }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;
      if (pcRef.current) {
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(offer));
          await drainIceCandidateQueue(pcRef.current);
          const answer = await pcRef.current.createAnswer();
          await pcRef.current.setLocalDescription(answer);
          socket.emit('call:answer', { callId, answer: pcRef.current.localDescription });
        } catch (err) {
          console.error('[WebRTC] Error handling separate call:offer:', err);
        }
      } else {
        setCallState((prev) => (prev ? { ...prev, offer } : null));
      }
    };

    const handleCallAnswer = async ({ callId, answer }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;
      if (pcRef.current && !pcRef.current.currentRemoteDescription) {
        try {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(answer));
          await drainIceCandidateQueue(pcRef.current);
        } catch (err) {
          console.error('[WebRTC] Error setting remote description from call:answer:', err);
        }
      }
    };

    const handleCallIceCandidate = async ({ callId, candidate }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId || !candidate) return;

      if (
        pcRef.current &&
        pcRef.current.remoteDescription &&
        pcRef.current.remoteDescription.type
      ) {
        try {
          await pcRef.current.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (err) {
          console.warn('[WebRTC] Failed to add ICE candidate:', err);
        }
      } else {
        iceCandidateQueueRef.current.push(candidate);
      }
    };

    const handleCallMediaToggle = ({ callId, isAudioMuted, isVideoOff }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;
      setCallState((prev) =>
        prev
          ? {
              ...prev,
              ...(typeof isAudioMuted === 'boolean' ? { remoteAudioMuted: isAudioMuted } : {}),
              ...(typeof isVideoOff === 'boolean' ? { remoteVideoOff: isVideoOff } : {}),
            }
          : null
      );
    };

    const handleCallRejected = ({ callId, reason }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;
      soundService.playCallEnd();
      showToast(reason || 'Cuộc gọi đã bị từ chối.', 'info');
      cleanupCallSessionState();
    };

    const handleCallEnded = ({ callId, reason }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;
      soundService.playCallEnd();
      showToast(reason || 'Cuộc gọi đã kết thúc.', 'info');
      cleanupCallSessionState();
    };

    const handleCallTimeout = ({ callId, reason }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;
      soundService.playCallEnd();
      showToast(reason || 'Cuộc gọi nhỡ hoặc không có phản hồi.', 'warning');
      cleanupCallSessionState();
    };

    const handleCallAnsweredElsewhere = ({ callId }) => {
      if (!currentCallIdRef.current || currentCallIdRef.current !== callId) return;
      soundService.stopCallRingtones();
      cleanupCallSessionState();
    };

    socket.on('call:incoming', handleCallIncoming);
    socket.on('call:accepted', handleCallAccepted);
    socket.on('call:offer', handleCallOffer);
    socket.on('call:answer', handleCallAnswer);
    socket.on('call:ice-candidate', handleCallIceCandidate);
    socket.on('call:media-toggle', handleCallMediaToggle);
    socket.on('call:rejected', handleCallRejected);
    socket.on('call:ended', handleCallEnded);
    socket.on('call:timeout', handleCallTimeout);
    socket.on('call:answered-elsewhere', handleCallAnsweredElsewhere);

    return () => {
      socket.off('call:incoming', handleCallIncoming);
      socket.off('call:accepted', handleCallAccepted);
      socket.off('call:offer', handleCallOffer);
      socket.off('call:answer', handleCallAnswer);
      socket.off('call:ice-candidate', handleCallIceCandidate);
      socket.off('call:media-toggle', handleCallMediaToggle);
      socket.off('call:rejected', handleCallRejected);
      socket.off('call:ended', handleCallEnded);
      socket.off('call:timeout', handleCallTimeout);
      socket.off('call:answered-elsewhere', handleCallAnsweredElsewhere);
    };
  }, [cleanupCallSessionState, drainIceCandidateQueue, showToast]);

  useEffect(() => {
    if (!activeConversation) return;

    let isMounted = true;
    setLoadingMessages(true);
    setReplyingTo(null);
    setEditingMessage(null);

    socket.emit('conversation:join', { conversationId: activeConversation._id });

    chatService
      .getMessages(activeConversation._id, { limit: 30 })
      .then((data) => {
        if (isMounted && data.success) {
          setMessages(
            deduplicateAndSortMessages(data.messages.map((m) => ({ ...m, status: 'sent' })))
          );
          setHasMoreMessages(data.hasMore);
          setNextCursor(data.nextCursor);
          setTimeout(() => scrollToBottom(false), 50);
        }
      })
      .catch((err) => {
        console.error('Lỗi nạp tin nhắn:', err);
      })
      .finally(() => {
        if (isMounted) setLoadingMessages(false);
      });

    return () => {
      isMounted = false;
    };
  }, [activeConversation?._id, scrollToBottom]);

  // -------------------------------------------------------------
  // 6. Tải thêm tin nhắn cũ (Cursor Pagination)
  // -------------------------------------------------------------
  const handleLoadMoreMessages = async () => {
    if (!activeConversation || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await chatService.getMessages(activeConversation._id, {
        limit: 20,
        cursor: nextCursor,
      });
      if (data.success) {
        setMessages((prev) =>
          deduplicateAndSortMessages([
            ...data.messages.map((m) => ({ ...m, status: 'sent' })),
            ...prev,
          ])
        );
        setHasMoreMessages(data.hasMore);
        setNextCursor(data.nextCursor);
      }
    } catch (err) {
      console.error('Lỗi phân trang tin nhắn:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  // -------------------------------------------------------------
  // 7. Nhập nội dung & phát sự kiện Đang nhập...
  // -------------------------------------------------------------
  const handleInputChange = (e) => {
    const val = e.target.value;
    setInputText(val);

    if (!activeConversation) return;

    socket.emit('typing:start', { conversationId: activeConversation._id });

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { conversationId: activeConversation._id });
    }, 2500);
  };

  // -------------------------------------------------------------
  // 8. Chọn tệp hình ảnh & tệp đính kèm từ máy tính
  // -------------------------------------------------------------
  const clearSelectedImage = () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setSelectedImageFile(null);
    setImagePreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const clearSelectedDoc = () => {
    setSelectedDocFile(null);
    if (docInputRef.current) docInputRef.current.value = '';
  };

  const validateAndSelectImageFile = useCallback(
    (file) => {
      if (!file) return false;
      const allowed = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
      const ext = file.name?.includes('.')
        ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase()
        : '';
      const allowedExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

      if (!allowed.includes(file.type) && !allowedExts.includes(ext)) {
        showToast('Chỉ hỗ trợ định dạng ảnh JPG, JPEG, PNG, WEBP hoặc GIF.', 'error');
        return false;
      }
      if (file.size <= 0) {
        showToast('Tệp hình ảnh không hợp lệ.', 'error');
        return false;
      }
      if (file.size > 5 * 1024 * 1024) {
        showToast('Dung lượng ảnh tối đa là 5MB.', 'error');
        return false;
      }

      clearSelectedDoc();
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setSelectedImageFile(file);
      setImagePreviewUrl(URL.createObjectURL(file));
      composerInputRef.current?.focus();
      return true;
    },
    [imagePreviewUrl, showToast]
  );

  // Dừng ghi âm / phát tin nhắn thoại khi chuyển cuộc trò chuyện hoặc có cuộc gọi
  useEffect(() => {
    setIsRecordingVoice(false);
    stopAllVoiceMessages();
  }, [activeConversation?._id]);

  useEffect(() => {
    if (callState || groupCallState) {
      setIsRecordingVoice(false);
      stopAllVoiceMessages();
    }
  }, [callState, groupCallState]);

  const handleSendVoiceMessage = async ({ file, durationSeconds, waveform }) => {
    if (!activeConversation || !file || sending) return false;
    setSending(true);
    setUploadingAttachment(true);
    setUploadProgress(0);
    try {
      const uploadRes = await chatService.uploadAudio(file, (pct) => setUploadProgress(pct));
      if (!uploadRes?.success || !uploadRes.data?.url) {
        throw new Error(uploadRes?.message || 'Không thể tải tin nhắn thoại lên máy chủ.');
      }

      if (typeof URL !== 'undefined') {
        try {
          primeSecureMediaCache(
            uploadRes.data.url,
            URL.createObjectURL(file),
            user?._id,
            uploadRes.data.name || file.name
          );
        } catch {
          // ignore
        }
      }

      const attachments = [
        {
          url: uploadRes.data.url,
          name: uploadRes.data.name || file.name,
          size: uploadRes.data.size || file.size,
          mimeType: uploadRes.data.mimeType || file.type,
          storage: uploadRes.data.storage || 'cloudinary',
          publicId: uploadRes.data.publicId || null,
          resourceType: uploadRes.data.resourceType || 'video',
          deliveryType: uploadRes.data.deliveryType || 'authenticated',
          durationSeconds,
          waveform,
        },
      ];

      const clientTempId = `client_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
      const optimisticMessage = {
        _id: clientTempId,
        clientTempId,
        conversationId: activeConversation._id,
        senderId: {
          _id: user._id,
          username: user.username,
          displayName: user.displayName,
          avatarUrl: user.avatarUrl,
        },
        content: '',
        type: 'audio',
        attachments,
        replyTo: replyingTo || null,
        reactions: [],
        createdAt: new Date().toISOString(),
        status: 'sending',
        readBy: [{ userId: user._id, readAt: new Date().toISOString() }],
      };

      setMessages((prev) => [...prev, optimisticMessage]);
      setConversations((prev) => {
        const found = prev.find((c) => c._id === activeConversation._id);
        if (!found) return prev;
        const updated = {
          ...found,
          lastMessageId: optimisticMessage,
          lastMessageAt: optimisticMessage.createdAt,
        };
        return [updated, ...prev.filter((c) => c._id !== activeConversation._id)];
      });
      setIsRecordingVoice(false);
      setReplyingTo(null);
      setShowEmojiPicker(false);
      setTimeout(() => scrollToBottom(true), 30);

      const payload = {
        conversationId: activeConversation._id,
        content: '',
        type: 'audio',
        attachments,
        replyTo: replyingTo?._id || null,
        clientTempId,
      };

      const markVoiceSuccess = (serverMessage) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientTempId === clientTempId ? { ...serverMessage, status: 'sent' } : m
          )
        );
        setConversations((prev) => {
          const found = prev.find((c) => c._id === activeConversation._id);
          if (!found) return prev;
          const updated = {
            ...found,
            lastMessageId: serverMessage,
            lastMessageAt: serverMessage.createdAt,
          };
          return [updated, ...prev.filter((c) => c._id !== activeConversation._id)];
        });
        setSending(false);
      };

      const markVoiceFail = (errMsg) => {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientTempId === clientTempId ? { ...m, status: 'failed' } : m
          )
        );
        showToast(errMsg || 'Gửi tin nhắn thoại thất bại.', 'error');
        setSending(false);
      };

      if (socket.connected) {
        socket.emit('message:send', payload, (ack) => {
          const savedMsg = ack?.data || ack?.message;
          if (ack?.success && savedMsg) {
            markVoiceSuccess(savedMsg);
          } else {
            markVoiceFail(ack?.error);
          }
        });
      } else {
        const res = await chatService.sendMessage(activeConversation._id, {
          content: '',
          type: 'audio',
          attachments,
          replyTo: replyingTo?._id || null,
          clientTempId,
        });
        const savedMsg = res?.data || res?.message;
        if (res?.success && savedMsg) {
          markVoiceSuccess(savedMsg);
        } else {
          markVoiceFail(res?.message);
        }
      }
      return true;
    } catch (err) {
      showToast(
        err?.response?.data?.message || err?.message || 'Không thể gửi tin nhắn thoại.',
        'error'
      );
      setSending(false);
      return false;
    } finally {
      setUploadingAttachment(false);
      setUploadProgress(0);
    }
  };

  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    validateAndSelectImageFile(file);
  };

  const handleComposerPaste = (e) => {
    const clipboardData = e.clipboardData;
    if (!clipboardData) return;

    let pastedImageFile = null;
    if (clipboardData.items && clipboardData.items.length > 0) {
      for (const item of Array.from(clipboardData.items)) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          pastedImageFile = item.getAsFile();
          break;
        }
      }
    }
    if (!pastedImageFile && clipboardData.files && clipboardData.files.length > 0) {
      const candidate = Array.from(clipboardData.files).find((f) => f.type?.startsWith('image/'));
      if (candidate) pastedImageFile = candidate;
    }

    if (!pastedImageFile) {
      // Không có ảnh trong clipboard -> cho phép dán văn bản bình thường
      return;
    }

    e.preventDefault();
    const ext = (pastedImageFile.type?.split('/')[1] || 'png').replace('jpeg', 'jpg');
    const namedFile =
      pastedImageFile.name && pastedImageFile.name !== 'image.png'
        ? pastedImageFile
        : new File([pastedImageFile], `pasted-image-${Date.now()}.${ext}`, {
            type: pastedImageFile.type || 'image/png',
          });

    validateAndSelectImageFile(namedFile);
  };

  const handleDocSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    // Nếu người dùng chọn một tệp hình ảnh từ nút Đính kèm tệp, tự động xử lý như hình ảnh để hiển thị thumbnail
    const imageMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
    const ext = file.name.includes('.') ? file.name.slice(file.name.lastIndexOf('.')).toLowerCase() : '';
    const imageExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

    if (imageMimes.includes(file.type) || imageExts.includes(ext)) {
      if (file.size > 5 * 1024 * 1024) {
        showToast('Dung lượng ảnh tối đa là 5MB.', 'error');
        return;
      }
      clearSelectedDoc();
      if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
      setSelectedImageFile(file);
      setImagePreviewUrl(URL.createObjectURL(file));
      composerInputRef.current?.focus();
      return;
    }

    const blocked = [
      '.exe', '.bat', '.cmd', '.sh', '.php', '.phtml', '.js', '.mjs',
      '.vbs', '.msi', '.dll', '.com', '.scr', '.jar', '.apk', '.ps1', '.py',
    ];
    if (blocked.includes(ext)) {
      showToast(`Định dạng tệp ${ext} không được phép tải lên vì lý do bảo mật.`, 'error');
      return;
    }

    if (file.size > 10 * 1024 * 1024) {
      showToast('Dung lượng tệp đính kèm tối đa là 10MB.', 'error');
      return;
    }

    clearSelectedImage();
    setSelectedDocFile(file);
    composerInputRef.current?.focus();
  };

  const handleAddEmoji = (emoji) => {
    setInputText((prev) => prev + emoji);
    composerInputRef.current?.focus();
  };

  // -------------------------------------------------------------
  // 9. Gửi tin nhắn (Văn bản, Hình ảnh, Tệp đính kèm, Trả lời, Chỉnh sửa)
  // -------------------------------------------------------------
  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    if ((!inputText.trim() && !selectedImageFile && !selectedDocFile) || !activeConversation || sending) {
      return;
    }

    if (activeConversation.type === 'private') {
      if (activeConversation.blockStatus?.isBlocked) {
        showToast(
          activeConversation.blockStatus.isBlockedByMe
            ? 'Bạn đã chặn người dùng này. Vui lòng bỏ chặn để gửi tin nhắn.'
            : 'Bạn đã bị người dùng này chặn. Hiện không thể gửi tin nhắn.',
          'error'
        );
        return;
      }
      if (!activeConversation.isFriend && activeConversation.messageRequest?.status === 'pending') {
        const isSender = String(activeConversation.messageRequest.requesterId) === String(user?._id);
        showToast(
          isSender
            ? 'Bạn đã gửi yêu cầu tin nhắn. Hãy chờ đối phương chấp nhận để tiếp tục trò chuyện.'
            : 'Hãy chấp nhận yêu cầu tin nhắn để trả lời.',
          'warning'
        );
        return;
      }
      if (activeConversation.messageRequest?.status === 'rejected') {
        showToast('Yêu cầu tin nhắn đã bị từ chối.', 'error');
        return;
      }
    }

    const text = inputText.trim();

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    socket.emit('typing:stop', { conversationId: activeConversation._id });

    // A. Chỉnh sửa tin nhắn
    if (editingMessage) {
      if (!text) return;
      setSending(true);
      const messageId = editingMessage._id;

      const finishEdit = () => {
        setMessages((prev) =>
          prev.map((m) =>
            m._id === messageId
              ? { ...m, content: text, editedAt: new Date().toISOString(), status: 'sent' }
              : m
          )
        );
        setEditingMessage(null);
        setInputText('');
        setSending(false);
        showToast('Đã cập nhật nội dung tin nhắn.', 'success');
      };

      if (socket.connected) {
        socket.emit('message:edit', { messageId, content: text }, (ack) => {
          if (ack?.success) {
            finishEdit();
          } else {
            chatService
              .editMessage(messageId, text)
              .then((res) => {
                if (res.success) finishEdit();
              })
              .catch((err) => {
                showToast(err.response?.data?.message || 'Chỉnh sửa tin nhắn thất bại.', 'error');
                setSending(false);
              });
          }
        });
      } else {
        chatService
          .editMessage(messageId, text)
          .then((res) => {
            if (res.success) finishEdit();
          })
          .catch((err) => {
            showToast(err.response?.data?.message || 'Chỉnh sửa tin nhắn thất bại.', 'error');
            setSending(false);
          });
      }
      return;
    }

    // B. Gửi tin nhắn mới
    setSending(true);
    let messageType = 'text';
    let attachments = [];

    if (selectedImageFile) {
      setUploadingAttachment(true);
      setUploadProgress(0);
      try {
        const fileToUpload = await compressImageForChat(selectedImageFile);
        const uploadRes = await chatService.uploadImage(fileToUpload, (pct) =>
          setUploadProgress(pct)
        );
        if (uploadRes.success && uploadRes.data) {
          if (uploadRes.data.url && typeof URL !== 'undefined') {
            try {
              primeSecureMediaCache(
                uploadRes.data.url,
                URL.createObjectURL(fileToUpload),
                user?._id,
                uploadRes.data.name
              );
            } catch {
              // ignore
            }
          }
          messageType = 'image';
          attachments = [
            {
              url: uploadRes.data.url,
              name: uploadRes.data.name,
              size: uploadRes.data.size,
              mimeType: uploadRes.data.mimeType,
              storage: uploadRes.data.storage || 'cloudinary',
              publicId: uploadRes.data.publicId || null,
              resourceType: uploadRes.data.resourceType || 'image',
              deliveryType: uploadRes.data.deliveryType || 'authenticated',
            },
          ];
        }
      } catch (uploadErr) {
        setSending(false);
        setUploadingAttachment(false);
        setUploadProgress(0);
        showToast(
          uploadErr.response?.data?.message || 'Không thể tải hình ảnh lên máy chủ.',
          'error'
        );
        return;
      }
      setUploadingAttachment(false);
      setUploadProgress(0);
    } else if (selectedDocFile) {
      setUploadingAttachment(true);
      setUploadProgress(0);
      try {
        const uploadRes = await chatService.uploadFile(selectedDocFile, (pct) =>
          setUploadProgress(pct)
        );
        if (uploadRes.success && uploadRes.data) {
          const isImg = (uploadRes.data.mimeType || '').startsWith('image/');
          messageType = isImg ? 'image' : 'file';
          attachments = [
            {
              url: uploadRes.data.url,
              name: uploadRes.data.name,
              size: uploadRes.data.size,
              mimeType: uploadRes.data.mimeType,
              storage: uploadRes.data.storage || 'cloudinary',
              publicId: uploadRes.data.publicId || null,
              resourceType: uploadRes.data.resourceType || (isImg ? 'image' : 'raw'),
              deliveryType: uploadRes.data.deliveryType || 'authenticated',
            },
          ];
        }
      } catch (uploadErr) {
        setSending(false);
        setUploadingAttachment(false);
        setUploadProgress(0);
        showToast(
          uploadErr.response?.data?.message || 'Không thể tải tệp đính kèm lên máy chủ.',
          'error'
        );
        return;
      }
      setUploadingAttachment(false);
      setUploadProgress(0);
    }

    const clientTempId = `client_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    const optimisticMessage = {
      _id: clientTempId,
      clientTempId,
      conversationId: activeConversation._id,
      senderId: {
        _id: user._id,
        username: user.username,
        displayName: user.displayName,
        avatarUrl: user.avatarUrl,
      },
      content: text,
      type: messageType,
      attachments,
      replyTo: replyingTo || null,
      reactions: [],
      createdAt: new Date().toISOString(),
      status: 'sending',
      readBy: [{ userId: user._id, readAt: new Date().toISOString() }],
    };

    setMessages((prev) => [...prev, optimisticMessage]);
    setConversations((prev) => {
      const found = prev.find((c) => c._id === activeConversation._id);
      if (!found) return prev;
      const updated = {
        ...found,
        lastMessageId: optimisticMessage,
        lastMessageAt: optimisticMessage.createdAt,
      };
      return [updated, ...prev.filter((c) => c._id !== activeConversation._id)];
    });
    setInputText('');
    clearSelectedImage();
    clearSelectedDoc();
    setReplyingTo(null);
    setShowEmojiPicker(false);
    setTimeout(() => scrollToBottom(true), 30);

    const payload = {
      conversationId: activeConversation._id,
      content: text,
      type: messageType,
      attachments,
      replyTo: replyingTo?._id || null,
      clientTempId,
    };

    const markSuccess = (serverMessage) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.clientTempId === clientTempId ? { ...serverMessage, status: 'sent' } : m
        )
      );
      setConversations((prev) => {
        const found = prev.find((c) => c._id === activeConversation._id);
        if (!found) return prev;
        const updated = {
          ...found,
          lastMessageId: serverMessage,
          lastMessageAt: serverMessage.createdAt,
        };
        return [updated, ...prev.filter((c) => c._id !== activeConversation._id)];
      });
      if (activeConversation.type === 'private' && !activeConversation.isFriend) {
        if (!activeConversation.messageRequest || activeConversation.messageRequest?.status === 'none') {
          setActiveConversation((prev) =>
            prev
              ? {
                  ...prev,
                  messageRequest: {
                    status: 'pending',
                    requesterId: user?._id,
                    recipientId: (prev.members || []).find((m) => (m._id || m).toString() !== user?._id?.toString())?._id,
                  },
                }
              : prev
          );
        }
      }
      setSending(false);
    };

    const markFailed = (err) => {
      setMessages((prev) =>
        prev.map((m) => (m.clientTempId === clientTempId ? { ...m, status: 'failed' } : m))
      );
      setSending(false);
      const errMsg = err?.response?.data?.message || err?.message || err?.error;
      const errCode = err?.response?.data?.code || err?.code;
      if (errCode === 'SPAM_COOLDOWN' || errCode === 'MESSAGE_RESTRICTED' || errCode === 'RATE_LIMIT_DOS') {
        showToast(errMsg || 'Bạn gửi tin nhắn quá nhanh. Vui lòng đợi trước khi thử lại.', 'warning');
      } else if (errMsg) {
        showToast(errMsg, 'error');
      }
    };

    const NON_RETRYABLE_CODES = new Set([
      'SPAM_COOLDOWN',
      'MESSAGE_RESTRICTED',
      'ACCOUNT_SUSPENDED',
      'RATE_LIMIT_DOS',
      'BLOCKED_BY_ME',
      'BLOCKED_BY_OTHER',
      'MESSAGE_REQUEST_PENDING',
      'MESSAGE_REQUEST_REJECTED',
    ]);

    if (socket.connected) {
      socket.emit('message:send', payload, (ack) => {
        if (ack?.success && ack.data) {
          markSuccess(ack.data);
        } else if (ack?.code && NON_RETRYABLE_CODES.has(ack.code)) {
          markFailed(ack);
        } else {
          chatService
            .sendMessage(activeConversation._id, payload)
            .then((res) => {
              if (res.success && res.data) markSuccess(res.data);
              else markFailed();
            })
            .catch(markFailed);
        }
      });
    } else {
      chatService
        .sendMessage(activeConversation._id, payload)
        .then((res) => {
          if (res.success && res.data) markSuccess(res.data);
          else markFailed();
        })
        .catch(markFailed);
    }
  };

  const handleRetryMessage = (failedMsg) => {
    if (!activeConversation) return;
    setMessages((prev) =>
      prev.map((m) =>
        m.clientTempId === failedMsg.clientTempId ? { ...m, status: 'sending' } : m
      )
    );
    const payload = {
      conversationId: activeConversation._id,
      content: failedMsg.content,
      type: failedMsg.type,
      attachments: failedMsg.attachments,
      replyTo: failedMsg.replyTo?._id || failedMsg.replyTo || null,
      clientTempId: failedMsg.clientTempId,
    };
    chatService
      .sendMessage(activeConversation._id, payload)
      .then((res) => {
        if (res.success && res.data) {
          setMessages((prev) =>
            prev.map((m) =>
              m.clientTempId === failedMsg.clientTempId ? { ...res.data, status: 'sent' } : m
            )
          );
        }
      })
      .catch(() => {
        setMessages((prev) =>
          prev.map((m) =>
            m.clientTempId === failedMsg.clientTempId ? { ...m, status: 'failed' } : m
          )
        );
      });
  };

  // -------------------------------------------------------------
  // 10. Thao tác Biểu cảm (Reactions)
  // -------------------------------------------------------------
  const handleToggleReaction = async (messageId, emoji) => {
    const msg = messages.find((m) => m._id === messageId);
    if (!msg) return;

    const existingUserReaction = msg.reactions?.find(
      (r) => (r.userId?._id || r.userId).toString() === user._id.toString()
    );

    const isSameEmoji = existingUserReaction?.emoji === emoji;
    setReactionPopoverMsgId(null);

    if (isSameEmoji) {
      if (socket.connected) {
        socket.emit('message:reaction', { messageId, emoji: null });
      } else {
        chatService.removeReaction(messageId).catch(() => { });
      }
      setMessages((prev) =>
        prev.map((m) =>
          m._id === messageId
            ? {
              ...m,
              reactions: (m.reactions || []).filter(
                (r) => (r.userId?._id || r.userId).toString() !== user._id.toString()
              ),
            }
            : m
        )
      );
    } else {
      if (socket.connected) {
        socket.emit('message:reaction', { messageId, emoji });
      } else {
        chatService.addOrUpdateReaction(messageId, emoji).catch(() => { });
      }
      setMessages((prev) =>
        prev.map((m) => {
          if (m._id !== messageId) return m;
          const filtered = (m.reactions || []).filter(
            (r) => (r.userId?._id || r.userId).toString() !== user._id.toString()
          );
          return {
            ...m,
            reactions: [...filtered, { userId: user, emoji, createdAt: new Date() }],
          };
        })
      );
    }
  };

  // -------------------------------------------------------------
  // 11. Thu hồi với mọi người (Recall) & Xóa ở phía tôi (Delete for me)
  // -------------------------------------------------------------
  const requestRecallMessage = (messageId) => {
    setActiveMenuMsgId(null);
    setConfirmDialog({
      open: true,
      title: 'Thu hồi tin nhắn với mọi người?',
      description:
        'Tin nhắn này sẽ được thu hồi đối với tất cả thành viên trong cuộc trò chuyện.',
      confirmText: 'Thu hồi với mọi người',
      variant: 'danger',
      onConfirm: () => {
        setConfirmDialog((prev) => ({ ...prev, open: false }));
        const onRecalled = () => {
          setMessages((prev) =>
            prev.map((m) =>
              m._id === messageId
                ? {
                  ...m,
                  content: 'Tin nhắn đã được thu hồi',
                  deletedForEveryoneAt: new Date().toISOString(),
                  attachments: [],
                }
                : m
            )
          );
          showToast('Đã thu hồi tin nhắn với mọi người.', 'info');
        };

        if (socket.connected) {
          socket.emit('message:recall', { messageId }, (ack) => {
            if (ack?.success) onRecalled();
            else {
              chatService
                .recallMessage(messageId)
                .then(onRecalled)
                .catch((err) => {
                  showToast(
                    err.response?.data?.message || 'Không thể thu hồi tin nhắn.',
                    'error'
                  );
                });
            }
          });
        } else {
          chatService
            .recallMessage(messageId)
            .then(onRecalled)
            .catch((err) => {
              showToast(
                err.response?.data?.message || 'Không thể thu hồi tin nhắn.',
                'error'
              );
            });
        }
      },
    });
  };

  const requestDeleteForMe = (messageId) => {
    setActiveMenuMsgId(null);
    setConfirmDialog({
      open: true,
      title: 'Xóa tin nhắn ở phía bạn?',
      description:
        'Tin nhắn sẽ chỉ bị ẩn khỏi danh sách của bạn. Các thành viên khác trong cuộc trò chuyện vẫn nhìn thấy bình thường.',
      confirmText: 'Xóa ở phía tôi',
      variant: 'danger',
      onConfirm: () => {
        setConfirmDialog((prev) => ({ ...prev, open: false }));
        const onDeletedForMe = () => {
          setMessages((prev) => prev.filter((m) => m._id !== messageId));
          showToast('Đã xóa tin nhắn ở phía bạn.', 'info');
        };

        if (socket.connected) {
          socket.emit('message:delete-me', { messageId }, (ack) => {
            if (ack?.success) onDeletedForMe();
            else {
              chatService
                .deleteMessageForMe(messageId)
                .then(onDeletedForMe)
                .catch((err) => {
                  showToast(
                    err.response?.data?.message || 'Không thể xóa tin nhắn.',
                    'error'
                  );
                });
            }
          });
        } else {
          chatService
            .deleteMessageForMe(messageId)
            .then(onDeletedForMe)
            .catch((err) => {
              showToast(
                err.response?.data?.message || 'Không thể xóa tin nhắn.',
                'error'
              );
            });
        }
      },
    });
  };

  // -------------------------------------------------------------
  // 12. Tìm kiếm tin nhắn trong cuộc trò chuyện
  // -------------------------------------------------------------
  useEffect(() => {
    if (!messageSearchQuery.trim() || !activeConversation) {
      setMessageSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearchingMessages(true);
      try {
        const res = await chatService.searchMessages(
          activeConversation._id,
          messageSearchQuery.trim()
        );
        if (res.success) {
          setMessageSearchResults(res.messages || []);
        }
      } catch (err) {
        console.error('Lỗi tìm kiếm tin nhắn:', err);
      } finally {
        setIsSearchingMessages(false);
      }
    }, 280);

    return () => clearTimeout(timer);
  }, [messageSearchQuery, activeConversation]);

  // -------------------------------------------------------------
  // 12.5. Tự động cập nhật nhãn thời gian hoạt động định kỳ (A3.6: không cần F5)
  // -------------------------------------------------------------
  const [presenceTick, setPresenceTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => {
      setPresenceTick((t) => t + 1);
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // -------------------------------------------------------------
  // 13. Thông tin hiển thị cuộc trò chuyện & Bộ lọc thanh bên
  // -------------------------------------------------------------
  const getConversationMeta = useCallback(
    (conv) => {
      if (!conv) return { name: '', avatar: '', status: '', isOnline: false, lastSeen: null };
      if (conv.type === 'group') {
        const members = conv.members || [];
        const onlineCount = members.filter((m) => {
          const mId = (m._id || m).toString();
          if (user?._id && mId === user._id.toString() && socketStatus === 'connected') {
            return true;
          }
          return onlineUserIds.has(mId);
        }).length;

        return {
          name: conv.name || 'Nhóm trò chuyện',
          avatar: conv.avatarUrl || '',
          status: `${members.length} thành viên • ${onlineCount} đang hoạt động`,
          isOnline: onlineCount > 0,
          lastSeen: null,
        };
      }

      const otherUser =
        conv.members?.find((m) => (m._id || m).toString() !== user?._id?.toString()) ||
        conv.members?.[0];
      const otherUserIdStr = otherUser?._id ? otherUser._id.toString() : '';
      const isOnline = otherUserIdStr ? onlineUserIds.has(otherUserIdStr) : false;

      const statusText = formatConversationPresence(otherUser?.lastSeen, isOnline);

      return {
        name: otherUser?.displayName || otherUser?.username || 'Người dùng',
        avatar: otherUser?.avatarUrl || '',
        status: statusText,
        isOnline,
        lastSeen: otherUser?.lastSeen || null,
        otherUser,
      };
    },
    [onlineUserIds, user?._id, socketStatus, presenceTick]
  );

  const filteredConversations = useMemo(() => {
    if (sidebarFilter === 'requests') {
      return messageRequests.filter((conv) => {
        if (!sidebarSearch.trim()) return true;
        const q = sidebarSearch.trim().toLowerCase();
        const meta = getConversationMeta(conv);
        const matchName = meta.name.toLowerCase().includes(q);
        const matchMember = (conv.members || []).some(
          (m) =>
            (m.displayName || '').toLowerCase().includes(q) ||
            (m.username || '').toLowerCase().includes(q)
        );
        return matchName || matchMember;
      });
    }

    return conversations.filter((conv) => {
      if (sidebarFilter === 'unread' && !(conv.unreadCount > 0)) return false;
      if (sidebarFilter === 'group' && conv.type !== 'group') return false;
      if (sidebarSearch.trim()) {
        const q = sidebarSearch.trim().toLowerCase();
        const meta = getConversationMeta(conv);
        const matchName = meta.name.toLowerCase().includes(q);
        const matchMember = (conv.members || []).some(
          (m) =>
            (m.displayName || '').toLowerCase().includes(q) ||
            (m.username || '').toLowerCase().includes(q)
        );
        return matchName || matchMember;
      }
      return true;
    });
  }, [conversations, messageRequests, sidebarFilter, sidebarSearch, getConversationMeta]);

  const totalUnreadCount = useMemo(
    () => conversations.reduce((acc, c) => acc + (c.unreadCount || 0), 0),
    [conversations]
  );

  const isCurrentAdmin =
    activeConversation?.type === 'group' &&
    (activeConversation.admins || []).some(
      (a) => (a._id || a).toString() === user?._id?.toString()
    );

  const typingNames = Object.values(typingUsers).map((u) => u.displayName);
  const activeMeta = getConversationMeta(activeConversation);

  const isBlockedByMe =
    activeConversation?.type === 'private' &&
    Boolean(activeConversation?.blockStatus?.isBlockedByMe);
  const isBlockedByOther =
    activeConversation?.type === 'private' &&
    Boolean(activeConversation?.blockStatus?.isBlockedByOther);
  const isBlocked = isBlockedByMe || isBlockedByOther;

  const isMessageRequestPending =
    activeConversation?.type === 'private' &&
    !activeConversation?.isFriend &&
    activeConversation?.messageRequest?.status === 'pending';
  const isRequestRecipient =
    isMessageRequestPending &&
    String(activeConversation?.messageRequest?.recipientId) === String(user?._id);
  const isRequestSender =
    isMessageRequestPending &&
    String(activeConversation?.messageRequest?.requesterId) === String(user?._id);
  const isRequestRejected =
    activeConversation?.type === 'private' &&
    activeConversation?.messageRequest?.status === 'rejected';

  const currentOtherUser = useMemo(() => {
    if (!activeConversation || activeConversation.type !== 'private') return null;
    return (
      activeConversation.members?.find((m) => (m._id || m).toString() !== user?._id?.toString()) ||
      activeConversation.members?.[0]
    );
  }, [activeConversation, user?._id]);

  const currentOtherUserId = currentOtherUser ? (currentOtherUser._id || currentOtherUser).toString() : null;

  // Đồng bộ trạng thái bạn bè cho cuộc trò chuyện 1-1 đang mở
  useEffect(() => {
    if (!activeConversation || activeConversation.type !== 'private' || !currentOtherUserId) {
      setActiveFriendshipStatus(null);
      return;
    }

    if (isBlocked) {
      setActiveFriendshipStatus('blocked');
      return;
    }

    if (activeConversation.friendshipStatus) {
      setActiveFriendshipStatus(activeConversation.friendshipStatus);
    } else if (activeConversation.isFriend) {
      setActiveFriendshipStatus('friends');
    }

    let isMounted = true;
    friendService
      .getFriendshipStatus(currentOtherUserId)
      .then((res) => {
        if (isMounted && res.success) {
          setActiveFriendshipStatus(res.status);
          setActiveConversation((prev) => {
            if (!prev || prev._id !== activeConversation._id) return prev;
            return {
              ...prev,
              friendshipStatus: res.status,
              isFriend: res.status === 'friends',
            };
          });
        }
      })
      .catch((err) => {
        console.error('Lỗi nạp trạng thái bạn bè:', err);
      });

    return () => {
      isMounted = false;
    };
  }, [activeConversation?._id, currentOtherUserId, isBlocked]);

  const showFriendshipBanner =
    activeConversation?.type === 'private' &&
    Boolean(currentOtherUserId) &&
    !isBlocked &&
    activeFriendshipStatus &&
    activeFriendshipStatus !== 'friends' &&
    activeFriendshipStatus !== 'blocked' &&
    activeFriendshipStatus !== 'self';

  const handleBannerFriendAction = async (actionType) => {
    if (!currentOtherUserId || isProcessingFriendAction) return;

    setIsProcessingFriendAction(true);
    try {
      if (actionType === 'send') {
        const res = await friendService.sendFriendRequest(currentOtherUserId);
        if (res.success) {
          showToast(res.message || 'Đã gửi lời mời kết bạn.', 'success');
          const nextStatus = res.autoAccepted ? 'friends' : 'outgoing_pending';
          setActiveFriendshipStatus(nextStatus);
          setActiveConversation((prev) =>
            prev
              ? {
                  ...prev,
                  friendshipStatus: nextStatus,
                  isFriend: nextStatus === 'friends',
                }
              : prev
          );
          setConversations((prev) =>
            prev.map((c) =>
              c._id === activeConversation._id
                ? { ...c, friendshipStatus: nextStatus, isFriend: nextStatus === 'friends' }
                : c
            )
          );
          if (res.autoAccepted) {
            fetchConversations();
          }
        }
      } else if (actionType === 'accept') {
        const res = await friendService.acceptFriendRequest(currentOtherUserId);
        if (res.success) {
          showToast('Đã chấp nhận lời mời kết bạn.', 'success');
          setActiveFriendshipStatus('friends');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'friends', isFriend: true } : prev
          );
          setConversations((prev) =>
            prev.map((c) =>
              c._id === activeConversation._id
                ? { ...c, friendshipStatus: 'friends', isFriend: true }
                : c
            )
          );
          fetchIncomingFriendRequestsCount();
          fetchConversations();
        }
      } else if (actionType === 'reject') {
        const res = await friendService.rejectFriendRequest(currentOtherUserId);
        if (res.success) {
          showToast('Đã từ chối lời mời kết bạn.', 'info');
          setActiveFriendshipStatus('none');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'none' } : prev
          );
          setConversations((prev) =>
            prev.map((c) =>
              c._id === activeConversation._id
                ? { ...c, friendshipStatus: 'none' }
                : c
            )
          );
          fetchIncomingFriendRequestsCount();
        }
      } else if (actionType === 'cancel') {
        const res = await friendService.cancelFriendRequest(currentOtherUserId);
        if (res.success) {
          showToast('Đã hủy lời mời kết bạn.', 'info');
          setActiveFriendshipStatus('none');
          setActiveConversation((prev) =>
            prev ? { ...prev, friendshipStatus: 'none' } : prev
          );
          setConversations((prev) =>
            prev.map((c) =>
              c._id === activeConversation._id
                ? { ...c, friendshipStatus: 'none' }
                : c
            )
          );
        }
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Không thể thực hiện thao tác bạn bè.', 'error');
    } finally {
      setIsProcessingFriendAction(false);
    }
  };

  return (
    <div className="h-screen h-[100dvh] w-full max-w-full cw-bg-app cw-text-main flex overflow-hidden selection:bg-blue-500 selection:text-white">
      {/* Hộp thoại xác nhận dùng chung */}
      <ConfirmDialog
        open={confirmDialog.open}
        title={confirmDialog.title}
        description={confirmDialog.description}
        confirmText={confirmDialog.confirmText}
        cancelText={confirmDialog.cancelText || 'Hủy'}
        variant={confirmDialog.variant}
        onConfirm={confirmDialog.onConfirm}
        onCancel={() => {
          if (typeof confirmDialog.onCancel === 'function') {
            confirmDialog.onCancel();
          }
          setConfirmDialog((prev) => ({ ...prev, open: false }));
        }}
      />

      {/* Thông báo nổi (Toast Notifications) */}
      <div
        className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-2xl text-xs font-medium cw-popover-shadow border flex items-center gap-2.5 transition-all duration-200 ${t.type === 'error'
                ? 'bg-rose-50 dark:bg-rose-950/90 text-rose-700 dark:text-rose-200 border-rose-200 dark:border-rose-800'
                : t.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/90 text-emerald-700 dark:text-emerald-200 border-emerald-200 dark:border-emerald-800'
                  : 'cw-surface cw-text-main cw-border'
              }`}
          >
            {t.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-blue-500 shrink-0" />
            )}
            <span>{t.message}</span>
          </div>
        ))}
      </div>

      {/* ============================================================== */}
      {/* CỘT 1: THANH ICON ĐIỀU HƯỚNG BÊN TRÁI (LEFT NAVIGATION RAIL)   */}
      {/* ============================================================== */}
      <nav
        aria-label="Thanh điều hướng chức năng"
        className="hidden md:flex md:w-16 cw-surface border-r cw-border flex-col items-center justify-between py-4 shrink-0 z-20 select-none"
      >
        {/* Nhóm trên: Avatar cá nhân & Các chức năng trò chuyện chính */}
        <div className="flex flex-col items-center gap-2.5 w-full px-2">
          <div className="mb-0.5" title="ChatWeb">
            <ChatWebLogo size={34} />
          </div>
          <button
            type="button"
            onClick={() => navigate('/profile')}
            aria-label="Mở hồ sơ cá nhân"
            title={`${user?.displayName || user?.username || 'Hồ sơ cá nhân'} (@${user?.username || ''})`}
            className="relative p-1 rounded-2xl hover:bg-blue-500/10 transition group focus:outline-none focus:ring-2 focus:ring-blue-500/40"
          >
            <Avatar
              src={user?.avatarUrl}
              name={user?.displayName || user?.username}
              size="md"
              showStatus
              statusColor={socketStatus === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'}
            />
          </button>

          <div className="w-8 h-px cw-border border-t my-0.5" />

          {/* Danh sách tin nhắn (Tất cả) */}
          <button
            type="button"
            onClick={() => {
              setSidebarFilter('all');
              setShowMobileChat(false);
            }}
            aria-label="Danh sách cuộc trò chuyện"
            title="Tin nhắn"
            className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition ${
              sidebarFilter === 'all' && !showSearchModal && !showNewGroupModal && !showFriendsModal
                ? 'cw-soft-blue cw-text-primary shadow-2xs font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            {totalUnreadCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center shadow-2xs">
                {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
              </span>
            )}
          </button>

          {/* Bạn bè */}
          <button
            type="button"
            onClick={() => setShowFriendsModal(true)}
            aria-label="Danh sách bạn bè"
            title="Bạn bè"
            className={`relative w-11 h-11 rounded-2xl flex items-center justify-center transition ${
              showFriendsModal
                ? 'cw-soft-blue cw-text-primary shadow-2xs font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <UserCheck className="w-5 h-5" />
            {incomingFriendRequestsCount > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center shadow-2xs animate-pulse">
                {incomingFriendRequestsCount > 99 ? '99+' : incomingFriendRequestsCount}
              </span>
            )}
          </button>

          {/* Kết nối / Tìm bạn bè */}
          <button
            type="button"
            onClick={handleOpenSearchModal}
            aria-label="Tìm kiếm và kết nối bạn bè"
            title="Kết nối bạn bè"
            className={`w-11 h-11 rounded-2xl flex items-center justify-center transition ${
              showSearchModal
                ? 'cw-soft-blue cw-text-primary shadow-2xs font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <UserPlus className="w-5 h-5" />
          </button>

          {/* Lọc nhanh Nhóm trò chuyện */}
          <button
            type="button"
            onClick={() => {
              setSidebarFilter((prev) => (prev === 'group' ? 'all' : 'group'));
              setShowMobileChat(false);
            }}
            aria-label="Nhóm trò chuyện"
            title="Nhóm trò chuyện"
            className={`w-11 h-11 rounded-2xl flex items-center justify-center transition ${
              sidebarFilter === 'group'
                ? 'cw-soft-blue cw-text-primary shadow-2xs font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <Users className="w-5 h-5" />
          </button>

          {/* Quét mã QR tham gia nhóm */}
          <button
            type="button"
            onClick={() => setShowQrScannerModal(true)}
            aria-label="Quét mã QR tham gia nhóm"
            title="Quét mã QR vào nhóm"
            className={`w-11 h-11 rounded-2xl flex items-center justify-center transition cursor-pointer ${
              showQrScannerModal
                ? 'cw-soft-blue cw-text-primary shadow-2xs font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <QrCode className="w-5 h-5" />
          </button>
        </div>

        {/* Nhóm dưới: Quản trị, Âm thanh, Giao diện Sáng/Tối, Hồ sơ, Trạng thái hệ thống, Đăng xuất */}
        <div className="flex flex-col items-center gap-2 w-full px-2">
          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              aria-label="Trang quản trị Admin"
              title="Trang quản trị Admin"
              className="w-11 h-11 rounded-2xl text-blue-600 dark:text-blue-400 hover:bg-blue-500/15 transition flex items-center justify-center cursor-pointer"
            >
              <Shield className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleSound}
            aria-label={isSoundEnabled ? 'Tắt âm thông báo' : 'Bật âm thông báo'}
            title={isSoundEnabled ? 'Tắt âm thông báo' : 'Bật âm thông báo'}
            className={`w-11 h-11 rounded-2xl transition flex items-center justify-center cursor-pointer ${
              isSoundEnabled
                ? 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
                : 'text-amber-500 hover:text-amber-600 hover:bg-amber-500/10'
            }`}
          >
            {isSoundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>

          <ThemeSwitcher
            placement="right-end"
            buttonClassName="w-11 h-11 rounded-2xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition flex items-center justify-center"
            iconClassName="w-5 h-5"
          />

          <button
            type="button"
            onClick={() => navigate('/profile')}
            aria-label="Hồ sơ cá nhân"
            title="Hồ sơ cá nhân"
            className="w-11 h-11 rounded-2xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition flex items-center justify-center"
          >
            <UserIcon className="w-5 h-5" />
          </button>

          <div className="w-8 h-px cw-border border-t my-0.5" />

          <button
            type="button"
            onClick={logout}
            aria-label="Đăng xuất"
            title="Đăng xuất"
            className="w-11 h-11 rounded-2xl cw-text-secondary hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition flex items-center justify-center"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </nav>

      {/* ============================================================== */}
      {/* CỘT 2: DANH SÁCH CUỘC TRÒ CHUYỆN (CONVERSATION LIST SIDEBAR)    */}
      {/* ============================================================== */}
      <aside
        className={`w-full md:w-80 lg:w-[340px] xl:w-96 cw-surface border-r cw-border flex flex-col shrink-0 transition-all duration-200 ${
          showMobileChat ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* Header người dùng: Ưu tiên tối đa không gian cho tên hiển thị + duy nhất nút Tạo nhóm mới */}
        <div className="px-4 py-3.5 border-b cw-border flex items-center justify-between gap-3">
          <ChatWebLogo size={28} className="md:hidden shrink-0" />
          <button
            type="button"
            onClick={() => navigate('/profile')}
            className="flex items-center gap-3 text-left group p-1.5 -m-1.5 rounded-2xl hover:bg-blue-500/10 transition min-w-0 flex-1"
            title={`${user?.displayName || user?.username || ''} (@${user?.username || ''}) — Nhấn để mở hồ sơ cá nhân`}
          >
            <Avatar
              src={user?.avatarUrl}
              name={user?.displayName || user?.username}
              size="md"
              showStatus
              statusColor={socketStatus === 'connected' ? 'bg-emerald-500' : 'bg-amber-500'}
            />
            <div className="min-w-0 flex-1">
              <h2 className="text-sm font-bold cw-text-main group-hover:cw-text-primary truncate transition">
                {user?.displayName || user?.username}
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] cw-text-secondary min-w-0">
                <span className="truncate">@{user?.username}</span>
                <span className="shrink-0">•</span>
                <span
                  className={`truncate font-medium ${
                    socketStatus === 'connected'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {socketStatus === 'connected' ? 'Đang hoạt động' : 'Đang kết nối lại...'}
                </span>
              </div>
            </div>
          </button>

          {/* Nút Quét mã QR & Tạo nhóm mới */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowQrScannerModal(true)}
              aria-label="Quét mã QR tham gia nhóm"
              title="Quét mã QR vào nhóm"
              className="p-2 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-primary border cw-border transition shrink-0 cursor-pointer"
            >
              <QrCode className="w-4 h-4 shrink-0" />
            </button>

            <button
              type="button"
              onClick={handleOpenNewGroupModal}
              aria-label="Tạo nhóm trò chuyện mới"
              title="Tạo nhóm mới"
              className="px-3 py-2 rounded-xl cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition shrink-0 shadow-2xs"
            >
              <Users className="w-4 h-4 shrink-0" />
              <span>Tạo nhóm</span>
            </button>
          </div>
        </div>

        {/* Thanh tìm kiếm cuộc trò chuyện */}
        <div className="p-3 pb-2 space-y-2.5 border-b cw-border">
          <div className="relative">
            <Search className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              placeholder="Tìm cuộc trò chuyện..."
              value={sidebarSearch}
              onChange={(e) => setSidebarSearch(e.target.value)}
              aria-label="Tìm cuộc trò chuyện"
              className="w-full cw-input rounded-xl py-2 pl-9 pr-8 text-xs"
            />
            {sidebarSearch && (
              <button
                type="button"
                onClick={() => setSidebarSearch('')}
                aria-label="Xóa từ khóa lọc"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 cw-text-secondary hover:cw-text-main"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {/* Bộ lọc nhanh danh sách hội thoại */}
          <div className="flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5" role="tablist" aria-label="Lọc cuộc trò chuyện">
            {[
              { id: 'all', label: 'Tất cả' },
              {
                id: 'unread',
                label: totalUnreadCount > 0 ? `Chưa đọc (${totalUnreadCount})` : 'Chưa đọc',
              },
              { id: 'group', label: 'Nhóm' },
              {
                id: 'requests',
                label:
                  messageRequests.length + groupInvitations.length > 0
                    ? `Tin nhắn chờ (${messageRequests.length + groupInvitations.length})`
                    : 'Tin nhắn chờ',
              },
            ].map((tab) => {
              const active = sidebarFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setSidebarFilter(tab.id)}
                  className={`px-3 py-1 rounded-lg text-xs font-medium whitespace-nowrap transition ${
                    active
                      ? 'cw-soft-blue cw-text-primary font-semibold'
                      : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/5'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Danh sách các cuộc trò chuyện */}
        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {loadingConversations ? (
            <div className="p-3 space-y-3">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3 p-2 animate-pulse">
                  <div className="w-12 h-12 rounded-full cw-surface-secondary" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 cw-surface-secondary rounded w-1/2" />
                    <div className="h-3 cw-surface-secondary rounded w-3/4" />
                  </div>
                </div>
              ))}
            </div>
          ) : filteredConversations.length === 0 &&
            (sidebarFilter !== 'requests' || groupInvitations.length === 0) ? (
            <div className="flex flex-col items-center justify-center py-12 px-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl cw-soft-blue cw-text-primary flex items-center justify-center">
                <MessageSquare className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-semibold cw-text-main">
                  {sidebarFilter === 'requests'
                    ? 'Không có tin nhắn chờ nào'
                    : sidebarSearch || sidebarFilter !== 'all'
                      ? 'Không tìm thấy cuộc trò chuyện phù hợp'
                      : 'Chưa có cuộc trò chuyện nào'}
                </p>
                <p className="text-xs cw-text-secondary">
                  {sidebarFilter === 'requests'
                    ? 'Tin nhắn từ người lạ hoặc lời mời tham gia nhóm sẽ xuất hiện tại đây.'
                    : sidebarSearch || sidebarFilter !== 'all'
                      ? 'Hãy thử từ khóa khác hoặc chuyển về mục Tất cả.'
                      : 'Nhấn biểu tượng Kết nối ở thanh bên trái hoặc nút bên dưới để tìm bạn bè.'}
                </p>
              </div>
              {!sidebarSearch && sidebarFilter === 'all' && (
                <button
                  type="button"
                  onClick={handleOpenSearchModal}
                  className="px-3.5 py-2 rounded-xl cw-soft-blue cw-text-primary hover:bg-blue-600 hover:text-white text-xs font-semibold flex items-center gap-1.5 transition"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Kết nối bạn bè</span>
                </button>
              )}
            </div>
          ) : (
            <>
              {sidebarFilter === 'requests' && groupInvitations.length > 0 && (
                <div className="space-y-2 pb-2 mb-2 border-b cw-border">
                  <p className="px-2 pt-1 text-[11px] font-semibold uppercase tracking-wider cw-text-secondary">
                    Lời mời nhóm ({groupInvitations.length})
                  </p>
                  {groupInvitations.map((inv) => {
                    const isBusy = processingGroupInviteId === inv._id;
                    const groupNameLabel = inv.group?.name || 'Nhóm trò chuyện';
                    const inviterName =
                      inv.inviter?.displayName || inv.inviter?.username || 'Người dùng';
                    const memberCount = inv.group?.membersCount ?? 0;

                    return (
                      <div
                        key={inv._id}
                        className="p-3 rounded-2xl border cw-border cw-surface-secondary/60 space-y-2.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <Avatar
                            src={inv.group?.avatarUrl}
                            name={groupNameLabel}
                            size="md"
                          />
                          <div className="min-w-0 flex-1">
                            <p className="text-sm font-semibold cw-text-main truncate">
                              {groupNameLabel}
                            </p>
                            <p className="text-xs cw-text-secondary truncate">
                              {inviterName} mời bạn tham gia • {memberCount} thành viên
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setProcessingGroupInviteId(inv._id);
                              try {
                                const res = await chatService.acceptGroupInvitation(inv._id);
                                setGroupInvitations((prev) =>
                                  prev.filter((item) => item._id !== inv._id)
                                );
                                if (res.conversation) {
                                  setConversations((prev) => {
                                    const exists = prev.some(
                                      (c) => c._id === res.conversation._id
                                    );
                                    if (exists) {
                                      return prev.map((c) =>
                                        c._id === res.conversation._id ? res.conversation : c
                                      );
                                    }
                                    return [res.conversation, ...prev];
                                  });
                                  setSidebarFilter('all');
                                  selectConversation(res.conversation);
                                }
                                showToast(
                                  res.message || `Đã tham gia nhóm "${groupNameLabel}".`,
                                  'success'
                                );
                              } catch (err) {
                                showToast(
                                  err.response?.data?.message ||
                                    'Không thể chấp nhận lời mời nhóm.',
                                  'error'
                                );
                              } finally {
                                setProcessingGroupInviteId(null);
                              }
                            }}
                            className="flex-1 py-1.5 px-3 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1 transition disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>Chấp nhận</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setProcessingGroupInviteId(inv._id);
                              try {
                                const res = await chatService.rejectGroupInvitation(inv._id);
                                setGroupInvitations((prev) =>
                                  prev.filter((item) => item._id !== inv._id)
                                );
                                showToast(
                                  res.message || 'Đã từ chối lời mời tham gia nhóm.',
                                  'info'
                                );
                              } catch (err) {
                                showToast(
                                  err.response?.data?.message ||
                                    'Không thể từ chối lời mời nhóm.',
                                  'error'
                                );
                              } finally {
                                setProcessingGroupInviteId(null);
                              }
                            }}
                            className="py-1.5 px-3 rounded-xl cw-surface hover:bg-rose-500/10 text-rose-500 border cw-border text-xs font-semibold transition disabled:opacity-50"
                          >
                            Từ chối
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
              {filteredConversations.map((conv) => {
              const meta = getConversationMeta(conv);
              const isActive = activeConversation?._id === conv._id;
              const rawLastMsg = conv.lastMessageId;
              const isLastMsgPopulated =
                rawLastMsg &&
                typeof rawLastMsg === 'object' &&
                (rawLastMsg.content !== undefined ||
                  rawLastMsg.type !== undefined ||
                  rawLastMsg.deletedForEveryoneAt !== undefined);
              const lastMsg = isLastMsgPopulated ? rawLastMsg : null;
              const unread = conv.unreadCount || 0;

              return (
                <button
                  key={conv._id}
                  type="button"
                  onClick={() => selectConversation(conv)}
                  className={`w-full text-left p-3 rounded-2xl flex items-center gap-3 transition relative ${isActive
                      ? 'cw-soft-blue border border-blue-500/20 shadow-2xs'
                      : 'hover:bg-blue-500/5 border border-transparent'
                    }`}
                >
                  {isActive && (
                    <span className="w-1 h-8 rounded-full bg-blue-500 absolute left-1 top-1/2 -translate-y-1/2" />
                  )}

                  <Avatar
                    src={meta.avatar}
                    name={meta.name}
                    size="lg"
                    isOnline={meta.isOnline}
                    lastSeen={meta.lastSeen}
                  />

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2 mb-1">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <h3
                          className={`text-sm truncate ${isActive
                              ? 'font-bold cw-text-primary'
                              : unread > 0
                                ? 'font-bold cw-text-main'
                                : 'font-semibold cw-text-main'
                            }`}
                        >
                          {meta.name}
                        </h3>
                        {conv.messageRequest?.status === 'pending' && (
                          <span className="px-1.5 py-0.2 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 text-[10px] font-semibold shrink-0">
                            Chờ duyệt
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {conv.isMuted && (
                          <BellOff className="w-3.5 h-3.5 text-slate-400" title="Đã tắt thông báo" />
                        )}
                        {conv.lastMessageAt && (
                          <span
                            className={`text-[11px] ${unread > 0
                                ? 'cw-text-primary font-semibold'
                                : 'cw-text-secondary'
                              }`}
                          >
                            {formatSidebarTimeVN(conv.lastMessageAt)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <p
                        className={`text-xs truncate ${unread > 0
                            ? 'cw-text-main font-semibold'
                            : 'cw-text-secondary'
                          }`}
                      >
                        {lastMsg ? (
                          lastMsg.deletedForEveryoneAt ? (
                            <span className="italic cw-text-secondary">
                              Tin nhắn đã được thu hồi
                            </span>
                          ) : (
                            <>
                              {(lastMsg.senderId?._id || lastMsg.senderId) === user?._id
                                ? 'Bạn: '
                                : ''}
                              {lastMsg.type === 'image' ||
                                isImageAttachment(lastMsg.attachments?.[0], lastMsg.type)
                                ? '📷 Hình ảnh'
                                : lastMsg.type === 'audio'
                                  ? '🎤 Tin nhắn thoại'
                                  : lastMsg.type === 'file'
                                    ? `📎 ${lastMsg.attachments?.[0]?.name || 'Tệp đính kèm'}`
                                  : lastMsg.type === 'call'
                                    ? `${lastMsg.callInfo?.callType === 'video' ? '📹' : '📞'} ${
                                        lastMsg.content ||
                                        (lastMsg.callInfo?.callType === 'video'
                                          ? 'Cuộc gọi video'
                                          : 'Cuộc gọi thoại')
                                      }`
                                    : lastMsg.type === 'game'
                                      ? lastMsg.content || '🎮 Mini-game'
                                      : lastMsg.content}
                            </>
                          )
                        ) : (
                          <span className="italic cw-text-secondary">
                            Chưa có tin nhắn
                          </span>
                        )}
                      </p>

                      {unread > 0 && (
                        <span
                          className="shrink-0 min-w-5 h-5 px-1.5 text-[11px] font-bold rounded-full bg-blue-500 text-white flex items-center justify-center shadow-xs"
                          aria-label={`${unread} tin nhắn chưa đọc`}
                        >
                          {unread > 99 ? '99+' : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>
              );
            })}
            </>
          )}
        </div>

        {/* Thanh điều hướng chức năng thu gọn dưới đáy dành riêng cho màn hình Mobile */}
        <div
          aria-label="Thanh điều hướng di động"
          className="md:hidden border-t cw-border px-3 py-2 flex items-center justify-around cw-surface shrink-0"
        >
          <button
            type="button"
            onClick={() => setSidebarFilter('all')}
            aria-label="Danh sách tin nhắn"
            title="Tin nhắn"
            className={`relative p-2.5 rounded-xl transition flex items-center justify-center ${
              sidebarFilter === 'all' && !showSearchModal
                ? 'cw-soft-blue cw-text-primary font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <MessageSquare className="w-5 h-5" />
            {totalUnreadCount > 0 && (
              <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-blue-500 text-white text-[10px] font-bold flex items-center justify-center">
                {totalUnreadCount > 99 ? '99+' : totalUnreadCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowFriendsModal(true)}
            aria-label="Bạn bè"
            title="Bạn bè"
            className={`relative p-2.5 rounded-xl transition flex items-center justify-center ${
              showFriendsModal
                ? 'cw-soft-blue cw-text-primary font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <UserCheck className="w-5 h-5" />
            {incomingFriendRequestsCount > 0 && (
              <span className="absolute top-1 right-1 min-w-4 h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-bold flex items-center justify-center animate-pulse">
                {incomingFriendRequestsCount > 99 ? '99+' : incomingFriendRequestsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={handleOpenSearchModal}
            aria-label="Kết nối bạn bè"
            title="Kết nối bạn bè"
            className={`p-2.5 rounded-xl transition flex items-center justify-center ${
              showSearchModal
                ? 'cw-soft-blue cw-text-primary font-semibold'
                : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
            }`}
          >
            <UserPlus className="w-5 h-5" />
          </button>

          {user?.role === 'admin' && (
            <button
              type="button"
              onClick={() => navigate('/admin')}
              aria-label="Trang quản trị Admin"
              title="Trang quản trị Admin"
              className="p-2.5 rounded-xl text-blue-600 dark:text-blue-400 hover:bg-blue-500/15 transition flex items-center justify-center cursor-pointer"
            >
              <Shield className="w-5 h-5" />
            </button>
          )}

          <button
            type="button"
            onClick={handleToggleSound}
            aria-label={isSoundEnabled ? 'Tắt âm thông báo' : 'Bật âm thông báo'}
            title={isSoundEnabled ? 'Tắt âm thông báo' : 'Bật âm thông báo'}
            className={`p-2.5 rounded-xl transition flex items-center justify-center cursor-pointer ${
              isSoundEnabled
                ? 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
                : 'text-amber-500 hover:text-amber-600 hover:bg-amber-500/10'
            }`}
          >
            {isSoundEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>

          <ThemeSwitcher
            placement="top-center"
            buttonClassName="p-2.5 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition flex items-center justify-center"
            iconClassName="w-5 h-5"
          />

          <button
            type="button"
            onClick={() => navigate('/profile')}
            aria-label="Hồ sơ cá nhân"
            title="Hồ sơ cá nhân"
            className="p-2.5 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition flex items-center justify-center"
          >
            <UserIcon className="w-5 h-5" />
          </button>


          <button
            type="button"
            onClick={logout}
            aria-label="Đăng xuất"
            title="Đăng xuất"
            className="p-2.5 rounded-xl cw-text-secondary hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-500/10 transition flex items-center justify-center"
          >
            <LogOut className="w-5 h-5" />
          </button>
        </div>
      </aside>

      {/* ============================================================== */}
      {/* CỘT 3: KHUNG TRÒ CHUYỆN CHÍNH (MAIN CHAT PANEL)                 */}
      {/* ============================================================== */}
      <main
        className={`flex-1 flex-col cw-bg-app min-w-0 relative ${showMobileChat ? 'flex' : 'hidden md:flex'
          }`}
      >
        {activeConversation ? (
          <>
            {/* Thanh tiêu đề cuộc trò chuyện */}
            <header className={`h-16 border-b cw-border px-4 sm:px-6 flex items-center justify-between z-10 shrink-0 gap-3 transition-colors ${activeWallpaperTheme.headerClass}`}>
              <div className="flex items-center gap-3 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => setShowMobileChat(false)}
                  aria-label="Quay lại danh sách cuộc trò chuyện"
                  title="Quay lại cuộc trò chuyện"
                  className="md:hidden p-2 -ml-1.5 cw-text-secondary hover:cw-text-main rounded-xl hover:bg-blue-500/10 transition shrink-0"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <div
                  className="flex items-center gap-3 min-w-0 cursor-pointer flex-1"
                  onClick={() => setShowDetailsSidebar((prev) => !prev)}
                  title={`${activeMeta.name} — Bấm để xem thông tin cuộc trò chuyện`}
                >
                  <Avatar
                    src={activeMeta.avatar}
                    name={activeMeta.name}
                    size="md"
                    isOnline={activeMeta.isOnline}
                    lastSeen={activeMeta.lastSeen}
                  />

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <h2 className="text-sm sm:text-base font-bold cw-text-main truncate">
                        {activeMeta.name}
                      </h2>
                      {activeConversation.type === 'group' && (
                        <span className="px-2 py-0.5 text-[11px] rounded-full cw-soft-blue cw-text-primary font-semibold shrink-0">
                          Nhóm
                        </span>
                      )}
                      {activeConversation.isMuted && (
                        <span title="Đã tắt thông báo" className="cw-text-secondary shrink-0">
                          <BellOff className="w-3.5 h-3.5 text-slate-400" />
                        </span>
                      )}
                    </div>
                    <p
                      className={`text-xs truncate flex items-center gap-1.5 ${activeMeta.isOnline
                          ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                          : 'cw-text-secondary'
                        }`}
                    >
                      {activeMeta.isOnline && (
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block shrink-0" />
                      )}
                      <span className="truncate whitespace-nowrap">{activeMeta.status}</span>
                    </p>
                  </div>
                </div>
              </div>

              {/* Các nút công cụ gọn nhẹ trên thanh tiêu đề */}
              <div className="flex items-center gap-1.5 shrink-0">
                {activeConversation.type === 'private' && (
                  <>
                    <button
                      type="button"
                      onClick={handleStartVoiceCall}
                      disabled={
                        callState !== null ||
                        isBlocked ||
                        !(activeConversation.isFriend || activeConversation.messageRequest?.status === 'accepted')
                      }
                      aria-label="Gọi thoại"
                      title={
                        isBlocked
                          ? 'Không thể gọi thoại do cài đặt chặn'
                          : !(activeConversation.isFriend || activeConversation.messageRequest?.status === 'accepted')
                            ? 'Chỉ bạn bè hoặc người đã chấp nhận tin nhắn mới có thể gọi'
                            : callState !== null
                              ? 'Đang có cuộc gọi'
                              : 'Gọi thoại (WebRTC)'
                      }
                      className="inline-flex items-center gap-1.5 p-2 sm:p-2.5 lg:px-3 lg:py-2 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-main border cw-border text-xs font-medium transition shrink-0 disabled:opacity-40"
                    >
                      <Phone className="w-4 h-4 cw-text-primary shrink-0" />
                      <span className="hidden xl:inline">Gọi thoại</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleStartVideoCall}
                      disabled={
                        callState !== null ||
                        isBlocked ||
                        !(activeConversation.isFriend || activeConversation.messageRequest?.status === 'accepted')
                      }
                      aria-label="Gọi video"
                      title={
                        isBlocked
                          ? 'Không thể gọi video do cài đặt chặn'
                          : !(activeConversation.isFriend || activeConversation.messageRequest?.status === 'accepted')
                            ? 'Chỉ bạn bè hoặc người đã chấp nhận tin nhắn mới có thể gọi'
                            : callState !== null
                              ? 'Đang có cuộc gọi'
                              : 'Gọi video (WebRTC)'
                      }
                      className="inline-flex items-center gap-1.5 p-2 sm:p-2.5 lg:px-3 lg:py-2 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-main border cw-border text-xs font-medium transition shrink-0 disabled:opacity-40"
                    >
                      <Video className="w-4 h-4 cw-text-primary shrink-0" />
                      <span className="hidden xl:inline">Gọi video</span>
                    </button>
                  </>
                )}

                {activeConversation.type === 'group' && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const ongoing = activeGroupCallsByConv[activeConversation._id];
                        if (ongoing?.callId) {
                          joinGroupCall(ongoing.callId, ongoing.callType || 'voice', {
                            conversationName: activeConversation.name,
                            conversationAvatar: activeConversation.avatarUrl,
                          });
                        } else {
                          startGroupCall(activeConversation, 'voice');
                        }
                      }}
                      disabled={callState !== null || groupCallState !== null}
                      aria-label="Gọi thoại nhóm"
                      title={
                        activeGroupCallsByConv[activeConversation._id]
                          ? 'Tham gia cuộc gọi nhóm đang diễn ra'
                          : 'Gọi thoại nhóm (tối đa 6 người)'
                      }
                      className="inline-flex items-center gap-1.5 p-2 sm:p-2.5 lg:px-3 lg:py-2 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-main border cw-border text-xs font-medium transition shrink-0 disabled:opacity-40"
                    >
                      <Phone className="w-4 h-4 cw-text-primary shrink-0" />
                      <span className="hidden xl:inline">Gọi thoại</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const ongoing = activeGroupCallsByConv[activeConversation._id];
                        if (ongoing?.callId) {
                          joinGroupCall(ongoing.callId, ongoing.callType || 'video', {
                            conversationName: activeConversation.name,
                            conversationAvatar: activeConversation.avatarUrl,
                          });
                        } else {
                          startGroupCall(activeConversation, 'video');
                        }
                      }}
                      disabled={callState !== null || groupCallState !== null}
                      aria-label="Gọi video nhóm"
                      title={
                        activeGroupCallsByConv[activeConversation._id]
                          ? 'Tham gia cuộc gọi nhóm đang diễn ra'
                          : 'Gọi video nhóm (tối đa 4 người)'
                      }
                      className="inline-flex items-center gap-1.5 p-2 sm:p-2.5 lg:px-3 lg:py-2 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-main border cw-border text-xs font-medium transition shrink-0 disabled:opacity-40"
                    >
                      <Video className="w-4 h-4 cw-text-primary shrink-0" />
                      <span className="hidden xl:inline">Gọi video</span>
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => setShowWallpaperModal(true)}
                  aria-label="Đổi hình nền trò chuyện"
                  title="Đổi hình nền cuộc trò chuyện"
                  className="inline-flex items-center justify-center p-2.5 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-main border cw-border text-xs font-medium transition shrink-0"
                >
                  <ImageIcon className="w-4 h-4 cw-text-primary shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowSearchMessagesModal(true)}
                  aria-label="Tìm kiếm tin nhắn"
                  title="Tìm kiếm tin nhắn trong cuộc trò chuyện"
                  className="hidden sm:inline-flex items-center justify-center p-2.5 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-main border cw-border text-xs font-medium transition shrink-0"
                >
                  <Search className="w-4 h-4 cw-text-primary shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => setShowDetailsSidebar((prev) => !prev)}
                  aria-label={
                    activeConversation.type === 'group'
                      ? 'Thông tin nhóm'
                      : 'Thông tin cuộc trò chuyện'
                  }
                  title={
                    activeConversation.type === 'group'
                      ? `Xem thông tin nhóm (${activeConversation.members?.length || 0} thành viên)`
                      : 'Xem thông tin cuộc trò chuyện'
                  }
                  className={`hidden sm:inline-flex items-center gap-1.5 p-2.5 lg:px-3 lg:py-2 rounded-xl border text-xs font-medium transition shrink-0 ${showDetailsSidebar
                      ? 'cw-soft-blue cw-text-primary border-blue-500/30 font-semibold'
                      : 'cw-surface-secondary hover:bg-blue-500/10 cw-text-main cw-border'
                    }`}
                >
                  <Info className="w-4 h-4 cw-text-primary shrink-0" />
                  <span className="hidden xl:inline">Thông tin</span>
                </button>

                {socketStatus !== 'connected' && (
                  <button
                    type="button"
                    onClick={() => connectSocket()}
                    title="Đang kết nối lại máy chủ... Bấm để thử lại ngay"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/20 shrink-0 cursor-pointer hover:bg-rose-500/20 transition-colors"
                  >
                    <WifiOff className="w-3.5 h-3.5 shrink-0" />
                    <span className="hidden lg:inline">Kết nối lại...</span>
                  </button>
                )}
              </div>
            </header>

            {/* Mobile In-Chat Search Bar (Phần A2: hiện khi cuộn lên gần đầu hoặc đang tìm kiếm) */}
            {(showMobileSearchBar || isMobileSearchActive || messageSearchQuery.trim()) && (
              <div className="sm:hidden w-full px-3 py-2 bg-slate-100/95 dark:bg-slate-900/95 backdrop-blur-md border-b cw-border shrink-0 z-10 transition-all duration-200">
                <div className="flex items-center gap-2">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 cw-text-secondary absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={messageSearchQuery}
                      onFocus={() => setIsMobileSearchActive(true)}
                      onChange={(e) => {
                        setMessageSearchQuery(e.target.value);
                        if (!isMobileSearchActive) setIsMobileSearchActive(true);
                      }}
                      placeholder="Tìm kiếm trong cuộc trò chuyện"
                      className="w-full cw-input rounded-xl py-2 pl-9 pr-8 text-xs placeholder:cw-text-secondary focus:outline-hidden"
                    />
                    {messageSearchQuery.trim() && (
                      <button
                        type="button"
                        onClick={() => setMessageSearchQuery('')}
                        aria-label="Xóa từ khóa tìm kiếm"
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-0.5 cw-text-secondary hover:cw-text-main rounded-full"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileSearchActive(false);
                      setShowMobileSearchBar(false);
                      setMessageSearchQuery('');
                    }}
                    className="px-2.5 py-1.5 text-xs font-medium cw-text-secondary hover:cw-text-main shrink-0"
                  >
                    Đóng
                  </button>
                </div>

                {/* Kết quả tìm kiếm nhanh trên mobile */}
                {(isMobileSearchActive || messageSearchQuery.trim()) && messageSearchQuery.trim().length > 0 && (
                  <div className="mt-2 max-h-60 overflow-y-auto divide-y cw-border rounded-xl cw-surface border cw-border shadow-md">
                    {isSearchingMessages ? (
                      <div className="py-4 text-center text-xs cw-text-secondary flex items-center justify-center gap-2">
                        <Loader2 className="w-4 h-4 animate-spin cw-text-primary" />
                        <span>Đang tìm kiếm...</span>
                      </div>
                    ) : messageSearchResults.length === 0 ? (
                      <div className="py-4 text-center text-xs cw-text-secondary">
                        Không tìm thấy tin nhắn nào khớp với &quot;{messageSearchQuery}&quot;
                      </div>
                    ) : (
                      messageSearchResults.map((m) => (
                        <button
                          key={m._id}
                          type="button"
                          onClick={() => {
                            scrollToMessage(m._id);
                            setIsMobileSearchActive(false);
                            setShowMobileSearchBar(false);
                          }}
                          className="w-full text-left p-2.5 hover:bg-blue-500/10 transition space-y-1"
                        >
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-semibold cw-text-primary">
                              {m.senderId?.displayName || m.senderId?.username}
                            </span>
                            <span className="cw-text-secondary text-[10px]">
                              {formatTimeVN(m.createdAt)}
                            </span>
                          </div>
                          <p className="text-xs cw-text-main line-clamp-2 leading-relaxed">
                            {m.content}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Thanh Mini-Game đang thu nhỏ để người dùng nhắn tin song song */}
            {openGame && isGameMinimized && openGame.conversationId === activeConversation._id && (
              <div className="w-full bg-indigo-500/12 border-b border-indigo-500/25 px-4 sm:px-6 py-2 flex items-center justify-between gap-3 shrink-0 z-10 backdrop-blur-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-8 h-8 rounded-full bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                    <Gamepad2 className="w-4 h-4" />
                  </span>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold cw-text-main truncate flex items-center gap-1.5">
                      <span>
                        {openGame.gameType === 'caro' ? 'Cờ Caro 15×15' : 'Nối Từ Tiếng Việt'}
                      </span>
                      {openGame.status === 'playing' && openGame.currentTurnUserId === user?._id && (
                        <span className="px-2 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold animate-pulse">
                          Đến lượt bạn!
                        </span>
                      )}
                    </p>
                    <p className="text-[11px] cw-text-secondary truncate">
                      {openGame.status === 'waiting'
                        ? `Phòng chờ (${openGame.players?.length || 1} người)`
                        : openGame.status === 'playing'
                          ? 'Ván đấu đang diễn ra — bấm Mở lại để tiếp tục'
                          : 'Ván đấu đã kết thúc'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={restoreGame}
                  className="px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold shadow-xs transition shrink-0 cursor-pointer"
                >
                  Mở lại
                </button>
              </div>
            )}

            {/* Banner tham gia muộn (Late Join Banner) cho cuộc gọi nhóm đang diễn ra */}
            {activeConversation.type === 'group' &&
              activeGroupCallsByConv[activeConversation._id] &&
              groupCallState?.callId !== activeGroupCallsByConv[activeConversation._id].callId && (
                <div className="w-full bg-emerald-500/12 border-b border-emerald-500/25 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 shrink-0 z-10 backdrop-blur-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="w-8 h-8 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      {activeGroupCallsByConv[activeConversation._id].callType === 'video' ? (
                        <Video className="w-4 h-4" />
                      ) : (
                        <Phone className="w-4 h-4" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-semibold cw-text-main truncate">
                        {activeGroupCallsByConv[activeConversation._id].callType === 'video'
                          ? 'Cuộc gọi video nhóm đang diễn ra'
                          : 'Cuộc gọi thoại nhóm đang diễn ra'}
                      </p>
                      <p className="text-[11px] cw-text-secondary">
                        {activeGroupCallsByConv[activeConversation._id].joinedCount || 1}/
                        {activeGroupCallsByConv[activeConversation._id].maxParticipants || 6} đang tham gia
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    disabled={
                      callState !== null ||
                      groupCallState !== null ||
                      (activeGroupCallsByConv[activeConversation._id].joinedCount || 0) >=
                        (activeGroupCallsByConv[activeConversation._id].maxParticipants || 6)
                    }
                    onClick={() => {
                      const ongoing = activeGroupCallsByConv[activeConversation._id];
                      joinGroupCall(ongoing.callId, ongoing.callType || 'voice', {
                        conversationName: activeConversation.name,
                        conversationAvatar: activeConversation.avatarUrl,
                      });
                    }}
                    className="px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-xs transition shrink-0 disabled:opacity-50 cursor-pointer"
                  >
                    {(activeGroupCallsByConv[activeConversation._id].joinedCount || 0) >=
                    (activeGroupCallsByConv[activeConversation._id].maxParticipants || 6)
                      ? 'Đã đầy'
                      : 'Tham gia'}
                  </button>
                </div>
              )}

            {/* Thanh thông báo kết bạn theo ngữ cảnh (Contextual Friendship Banner) */}
            {showFriendshipBanner && (
              <div className="w-full bg-blue-50/90 dark:bg-blue-950/40 border-b border-blue-200/70 dark:border-blue-900/50 px-4 sm:px-6 py-2.5 flex items-center justify-between gap-3 transition-colors shrink-0 z-10 backdrop-blur-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-full bg-blue-100 dark:bg-blue-900/60 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                    <UserPlus className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-xs sm:text-sm font-semibold cw-text-main truncate">
                      {activeFriendshipStatus === 'none' && 'Hai bạn chưa kết bạn'}
                      {activeFriendshipStatus === 'outgoing_pending' && 'Đã gửi lời mời kết bạn'}
                      {activeFriendshipStatus === 'incoming_pending' && 'Người này đã gửi lời mời kết bạn'}
                    </p>
                    <p className="text-[11px] sm:text-xs cw-text-secondary truncate">
                      {activeFriendshipStatus === 'none' && 'Kết bạn để dễ dàng liên lạc và trò chuyện.'}
                      {activeFriendshipStatus === 'outgoing_pending' && 'Đang chờ đối phương xác nhận lời mời.'}
                      {activeFriendshipStatus === 'incoming_pending' && 'Chấp nhận lời mời để trở thành bạn bè trên hệ thống.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0 ml-auto">
                  {activeFriendshipStatus === 'none' && (
                    <button
                      type="button"
                      disabled={isProcessingFriendAction}
                      onClick={() => handleBannerFriendAction('send')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs hover:shadow-sm transition disabled:opacity-50 cursor-pointer"
                    >
                      {isProcessingFriendAction ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <UserPlus className="w-3.5 h-3.5" />
                      )}
                      <span>Kết bạn</span>
                    </button>
                  )}

                  {activeFriendshipStatus === 'outgoing_pending' && (
                    <button
                      type="button"
                      disabled={isProcessingFriendAction}
                      onClick={() => handleBannerFriendAction('cancel')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl cw-surface hover:bg-rose-500/10 text-rose-500 border border-rose-200 dark:border-rose-900/50 text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                    >
                      {isProcessingFriendAction ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : null}
                      <span>Hủy lời mời</span>
                    </button>
                  )}

                  {activeFriendshipStatus === 'incoming_pending' && (
                    <>
                      <button
                        type="button"
                        disabled={isProcessingFriendAction}
                        onClick={() => handleBannerFriendAction('accept')}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition disabled:opacity-50 cursor-pointer"
                      >
                        {isProcessingFriendAction ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Check className="w-3.5 h-3.5" />
                        )}
                        <span>Chấp nhận</span>
                      </button>
                      <button
                        type="button"
                        disabled={isProcessingFriendAction}
                        onClick={() => handleBannerFriendAction('reject')}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl cw-surface hover:bg-rose-500/10 text-rose-500 border cw-border text-xs font-semibold transition disabled:opacity-50 cursor-pointer"
                      >
                        <span>Từ chối</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* Vùng danh sách tin nhắn */}
            <div
              ref={messagesContainerRef}
              onScroll={handleMessagesScroll}
              style={activeWallpaperTheme.containerStyle}
              className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-2 transition-colors duration-200"
              onClick={() => {
                if (activeMenuMsgId) setActiveMenuMsgId(null);
                if (reactionPopoverMsgId) setReactionPopoverMsgId(null);
              }}
            >
              {hasMoreMessages && (
                <div className="flex justify-center pb-3">
                  <button
                    type="button"
                    onClick={handleLoadMoreMessages}
                    disabled={loadingMore}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium cw-surface cw-text-secondary hover:cw-text-main border cw-border cw-card-shadow transition"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin cw-text-primary" />
                        <span>Đang tải tin nhắn cũ hơn...</span>
                      </>
                    ) : (
                      <span>Tải thêm tin nhắn cũ hơn</span>
                    )}
                  </button>
                </div>
              )}

              {loadingMessages ? (
                <div className="space-y-4 py-6">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className={`flex gap-3 animate-pulse ${i % 2 === 0 ? 'justify-end' : 'justify-start'
                        }`}
                    >
                      {i % 2 !== 0 && (
                        <div className="w-8 h-8 rounded-full cw-surface-secondary" />
                      )}
                      <div
                        className={`h-12 rounded-2xl cw-surface-secondary ${i % 2 === 0 ? 'w-48' : 'w-64'
                          }`}
                      />
                    </div>
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-center space-y-3 py-12">
                  <div className={`flex flex-col items-center space-y-3 ${activeWallpaperTheme.emptyCardClass}`}>
                    <div className="w-14 h-14 rounded-2xl cw-soft-blue cw-text-primary flex items-center justify-center">
                      <Smile className="w-7 h-7" />
                    </div>
                    <div className="space-y-1">
                      <p className="text-sm font-semibold cw-text-main">
                        Bắt đầu cuộc trò chuyện với {activeMeta.name}
                      </p>
                      <p className="text-xs cw-text-secondary">
                        Hãy gửi lời chào đầu tiên hoặc chia sẻ hình ảnh, tài liệu tại đây.
                      </p>
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg, idx) => {
                  const prevMsg = idx > 0 ? messages[idx - 1] : null;
                  const nextMsg = idx < messages.length - 1 ? messages[idx + 1] : null;

                  const showDateSeparator =
                    !prevMsg || !isSameCalendarDay(prevMsg.createdAt, msg.createdAt);

                  const senderIdStr = (msg.senderId?._id || msg.senderId || '').toString();
                  const prevSenderIdStr = prevMsg
                    ? (prevMsg.senderId?._id || prevMsg.senderId || '').toString()
                    : '';
                  const nextSenderIdStr = nextMsg
                    ? (nextMsg.senderId?._id || nextMsg.senderId || '').toString()
                    : '';

                  const isSameGroupAsPrev =
                    !showDateSeparator &&
                    prevSenderIdStr === senderIdStr &&
                    new Date(msg.createdAt) - new Date(prevMsg.createdAt) < 5 * 60 * 1000;

                  const isSameGroupAsNext =
                    nextMsg &&
                    isSameCalendarDay(msg.createdAt, nextMsg.createdAt) &&
                    nextSenderIdStr === senderIdStr &&
                    new Date(nextMsg.createdAt) - new Date(msg.createdAt) < 5 * 60 * 1000;

                  const isMine = senderIdStr === user?._id?.toString();
                  const isRecalled = !!msg.deletedForEveryoneAt;
                  const isSending = msg.status === 'sending';
                  const isFailed = msg.status === 'failed';

                  const isReadByOthers =
                    msg.readBy &&
                    msg.readBy.some(
                      (r) => (r.userId?._id || r.userId).toString() !== user?._id?.toString()
                    );

                  const groupedReactions = {};
                  (msg.reactions || []).forEach((r) => {
                    if (!groupedReactions[r.emoji]) groupedReactions[r.emoji] = [];
                    groupedReactions[r.emoji].push(r.userId);
                  });

                  const myReaction = (msg.reactions || []).find(
                    (r) => (r.userId?._id || r.userId).toString() === user?._id?.toString()
                  )?.emoji;

                  const msgKey =
                    msg.type === 'call' && msg.callInfo?.callId
                      ? `call-${msg.callInfo.callId}`
                      : String(msg._id || msg.clientTempId);

                  return (
                    <React.Fragment key={msgKey}>
                      {/* Nhãn phân cách ngày */}
                      {showDateSeparator && (
                        <div className="flex items-center justify-center my-4">
                          <span className={`px-3.5 py-1 rounded-full text-[11px] font-medium shadow-2xs ${activeWallpaperTheme.datePillClass}`}>
                            {formatDateSeparatorVN(msg.createdAt)}
                          </span>
                        </div>
                      )}

                      {msg.type === 'system' ? (
                        <div className="flex items-center justify-center my-2.5 px-2">
                          <span className={`px-3.5 py-1 rounded-full text-[11px] font-medium text-center shadow-2xs ${activeWallpaperTheme.datePillClass}`}>
                            {msg.content}
                          </span>
                        </div>
                      ) : (
                      <div
                        id={`msg-${msg._id}`}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'
                          } group transition-colors duration-300 px-1 ${isSameGroupAsPrev ? 'mt-0.5' : 'mt-3'
                          }`}
                      >
                        {/* Hiển thị tên người gửi ở tin đầu tiên của cụm trong nhóm chat */}
                        {!isMine &&
                          activeConversation.type === 'group' &&
                          !isSameGroupAsPrev && (
                            <span className={`text-[11px] font-medium ml-10 mb-1 ${activeWallpaperTheme.metaPillClass}`}>
                              {msg.senderId?.displayName || msg.senderId?.username}
                            </span>
                          )}

                        <div
                          className={`flex items-end gap-2 max-w-[86%] sm:max-w-[72%] ${isMine ? 'flex-row-reverse' : 'flex-row'
                            }`}
                        >
                          {/* Ảnh đại diện của người gửi (chỉ hiện ở tin cuối cùng của cụm) */}
                          {!isMine && (
                            <div className="w-8 shrink-0 flex justify-center">
                              {!isSameGroupAsNext ? (
                                <Avatar
                                  src={msg.senderId?.avatarUrl}
                                  name={msg.senderId?.displayName || msg.senderId?.username}
                                  size="sm"
                                />
                              ) : null}
                            </div>
                          )}

                          <div className="relative min-w-0 max-w-full">
                              {msg.type === 'call' ? (
                                <CallMessageCard
                                  message={msg}
                                  currentUserId={user?._id}
                                  onCallAgain={(callType) => {
                                    if (
                                      activeConversation?.type === 'group' ||
                                      msg.callInfo?.isGroupCall ||
                                      msg.callInfo?.callMode === 'group'
                                    ) {
                                      const ongoing =
                                        activeGroupCallsByConv[activeConversation?._id];
                                      if (ongoing?.callId) {
                                        joinGroupCall(ongoing.callId, ongoing.callType || callType, {
                                          conversationName: activeConversation?.name,
                                          conversationAvatar: activeConversation?.avatarUrl,
                                        });
                                      } else if (activeConversation) {
                                        startGroupCall(activeConversation, callType);
                                      }
                                      return;
                                    }
                                    if (callType === 'video') {
                                      handleStartVideoCall();
                                    } else {
                                      handleStartVoiceCall();
                                    }
                                  }}
                                  isCallActive={callState !== null || groupCallState !== null}
                                  isBlocked={
                                    activeConversation?.type === 'private' ? isBlocked : false
                                  }
                                />
                              ) : msg.type === 'game' ? (
                                <GameMessageCard
                                  message={msg}
                                  liveGame={
                                    (activeGamesByConv[activeConversation._id] || []).find(
                                      (g) => g.gameId === msg.gameInfo?.gameId
                                    ) ||
                                    (openGame?.gameId === msg.gameInfo?.gameId ? openGame : null)
                                  }
                                  currentUserId={user?._id}
                                  onJoinOrOpen={joinOrOpenGame}
                                  onPlayAgain={(gameType) =>
                                    createGame(activeConversation._id, gameType)
                                  }
                                />
                              ) : (
                                /* Bong bóng tin nhắn */
                                <div
                                  style={isMine ? activeWallpaperTheme.ownBubbleStyle : undefined}
                                  className={`rounded-2xl px-4 py-2.5 text-sm transition min-w-0 max-w-full [overflow-wrap:anywhere] [word-break:break-word] ${isMine
                                      ? `${activeWallpaperTheme.ownBubbleClass} ${!isSameGroupAsNext ? 'rounded-br-xs' : ''
                                      }`
                                      : `${activeWallpaperTheme.otherBubbleClass} ${!isSameGroupAsNext ? 'rounded-bl-xs' : ''
                                      }`
                                    } ${isRecalled ? 'opacity-75 italic' : ''} ${isFailed ? 'ring-2 ring-rose-500' : ''
                                    }`}
                                >
                                  {/* Trích dẫn tin nhắn được trả lời */}
                                  {msg.replyTo && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        scrollToMessage(msg.replyTo._id || msg.replyTo)
                                      }
                                      className={`w-full text-left mb-2 p-2.5 rounded-xl text-xs border-l-3 transition block ${isMine
                                          ? activeWallpaperTheme.replyOwnClass
                                          : activeWallpaperTheme.replyOtherClass
                                        }`}
                                      title="Nhấn để xem tin nhắn gốc"
                                    >
                                      <span className="font-semibold flex items-center gap-1">
                                        <CornerDownRight className="w-3 h-3 shrink-0" />
                                        {(msg.replyTo.senderId?._id || msg.replyTo.senderId) ===
                                          user?._id
                                          ? 'Bạn'
                                          : msg.replyTo.senderId?.displayName || 'Tin nhắn'}
                                      </span>
                                      <span className="truncate block opacity-90 mt-0.5">
                                        {msg.replyTo.deletedForEveryoneAt
                                          ? 'Tin nhắn đã được thu hồi'
                                          : msg.replyTo.type === 'image' ||
                                            isImageAttachment(
                                              msg.replyTo.attachments?.[0],
                                              msg.replyTo.type
                                            )
                                            ? '📷 Hình ảnh'
                                            : msg.replyTo.type === 'audio'
                                              ? '🎤 Tin nhắn thoại'
                                              : msg.replyTo.type === 'file'
                                                ? '📎 Tệp đính kèm'
                                                : msg.replyTo.content}
                                      </span>
                                    </button>
                                  )}

                                  {/* Danh sách đính kèm (Tự động phân biệt Hình ảnh thumbnail và Tệp tài liệu) */}
                                  {msg.attachments?.length > 0 && !isRecalled && (
                                    <div className="mb-2 space-y-2">
                                      {msg.attachments.map((att, attIdx) => {
                                        const mediaUrl = resolveMediaUrl(att.url);
                                        const downloadUrl = mediaUrl.includes('?')
                                          ? `${mediaUrl}&download=1`
                                          : `${mediaUrl}?download=1`;
                                        const isImg = isImageAttachment(att, msg.type);
                                        const isAudioAtt =
                                          msg.type === 'audio' ||
                                          (att.mimeType || '').toLowerCase().startsWith('audio/');
                                        const imgKey = `${msg._id}-${attIdx}`;

                                        if (isAudioAtt) {
                                          return (
                                            <SecureAudioPlayer
                                              key={attIdx}
                                              att={att}
                                              isMine={isMine}
                                              currentUserId={user?._id}
                                            />
                                          );
                                        }

                                        if (isImg) {
                                          return (
                                            <SecureImage
                                              key={attIdx}
                                              att={att}
                                              alt={att.name || 'Hình ảnh đính kèm'}
                                              currentUserId={user?._id}
                                              onOpenLightbox={(media) => {
                                                setLightboxMedia(media);
                                                setLightboxZoom(1);
                                              }}
                                            />
                                          );
                                        }

                                        // Thẻ tệp đính kèm không phải ảnh (PDF, DOCX, ZIP, TXT...)
                                        return (
                                          <div
                                            key={attIdx}
                                            className={`p-3 rounded-xl flex items-center justify-between gap-3 text-xs border ${isMine
                                                ? 'bg-white/15 border-white/20 text-white'
                                                : 'cw-surface-secondary cw-border cw-text-main'
                                              }`}
                                          >
                                            <div className="flex items-center gap-3 min-w-0">
                                              <div
                                                className={`w-10 h-10 rounded-xl flex flex-col items-center justify-center font-bold text-[10px] shrink-0 ${isMine
                                                    ? 'bg-white/20 text-white'
                                                    : 'cw-soft-blue cw-text-primary'
                                                  }`}
                                              >
                                                <FileText className="w-4 h-4 mb-0.5" />
                                                <span>{getFileExtensionBadge(att.name)}</span>
                                              </div>
                                              <div className="min-w-0">
                                                <p className="font-semibold truncate">
                                                  {att.name || 'Tệp đính kèm'}
                                                </p>
                                                <p
                                                  className={`text-[11px] ${isMine ? 'text-blue-100' : 'cw-text-secondary'
                                                    }`}
                                                >
                                                  {formatFileSize(att.size)}
                                                </p>
                                              </div>
                                            </div>
                                            <button
                                              type="button"
                                              onClick={() => triggerSecureDownload(att, user?._id)}
                                              aria-label={`Tải xuống ${att.name || 'tệp'}`}
                                              title="Tải xuống"
                                              className={`px-2.5 py-1.5 rounded-lg font-medium flex items-center gap-1 transition shrink-0 cursor-pointer ${isMine
                                                  ? 'bg-white/20 hover:bg-white/30 text-white'
                                                  : 'cw-soft-blue hover:bg-blue-600 hover:text-white cw-text-primary'
                                                }`}
                                            >
                                              <Download className="w-3.5 h-3.5" />
                                              <span className="hidden sm:inline">Tải xuống</span>
                                            </button>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}

                                  {/* Nội dung văn bản */}
                                  {msg.content && (
                                    <p className="whitespace-pre-wrap break-words [overflow-wrap:anywhere] [word-break:break-word] leading-relaxed select-text">
                                      {msg.content}
                                    </p>
                                  )}

                                  {/* Thời gian & trạng thái gửi/đọc */}
                                  <div
                                    className={`flex items-center gap-1.5 mt-1 text-[10px] ${isMine ? `${activeWallpaperTheme.ownMetaClass} justify-end` : activeWallpaperTheme.otherMetaClass
                                      }`}
                                  >
                                    {msg.editedAt && !isRecalled && <span>(đã chỉnh sửa)</span>}
                                    <span>{formatTimeVN(msg.createdAt)}</span>

                                    {isMine && !isRecalled && (
                                      <span
                                        className="inline-flex items-center gap-0.5"
                                        title={
                                          isSending
                                            ? 'Đang gửi...'
                                            : isFailed
                                              ? 'Gửi thất bại'
                                              : isReadByOthers
                                                ? 'Đã xem'
                                                : 'Đã gửi'
                                        }
                                      >
                                        {isSending ? (
                                          <>
                                            <Loader2 className="w-3 h-3 animate-spin" />
                                            <span>Đang gửi...</span>
                                          </>
                                        ) : isFailed ? (
                                          <span className="text-rose-200 font-semibold flex items-center gap-0.5">
                                            <AlertTriangle className="w-3 h-3" />
                                            Gửi thất bại
                                          </span>
                                        ) : isReadByOthers ? (
                                          <CheckCheck className="w-3.5 h-3.5 text-white" />
                                        ) : (
                                          <Check className="w-3.5 h-3.5 text-blue-100" />
                                        )}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              )}

                              {/* Huy hiệu biểu cảm (Reactions) dưới bong bóng */}
                                {
                                  Object.keys(groupedReactions).length > 0 && !isRecalled && msg.type !== 'call' && (
                                    <div
                                      className={`flex flex-wrap items-center gap-1 mt-1 ${isMine ? 'justify-end' : 'justify-start'
                                        }`}
                                    >
                                      {Object.entries(groupedReactions).map(([emoji, userList]) => {
                                        const isMyReact = emoji === myReaction;
                                        return (
                                          <button
                                            key={emoji}
                                            type="button"
                                            onClick={(e) => {
                                              e.stopPropagation();
                                              setReactionDetailModal({
                                                messageId: msg._id,
                                                initialEmoji: emoji,
                                              });
                                            }}
                                            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition shadow-2xs cursor-pointer ${isMyReact
                                                ? activeWallpaperTheme.reactionActiveClass
                                                : activeWallpaperTheme.reactionDefaultClass
                                              }`}
                                            title={`Xem ${userList.length} người đã bày tỏ ${emoji}`}
                                          >
                                            <span>{emoji}</span>
                                            <span className="text-[10px]">{userList.length}</span>
                                          </button>
                                        );
                                      })}
                                    </div>
                                  )
                                }

                            {/* Bảng chọn nhanh biểu cảm */}
                              {reactionPopoverMsgId === msg._id && !isRecalled && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className={`absolute -top-12 ${isMine ? 'right-0' : 'left-0'
                                    } z-30 cw-surface border cw-border rounded-full px-2.5 py-1 cw-popover-shadow flex items-center gap-1`}
                                >
                                  {QUICK_REACTIONS.map((emoji) => (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() => handleToggleReaction(msg._id, emoji)}
                                      className={`text-lg hover:scale-125 active:scale-95 transition transform p-1 rounded-full ${myReaction === emoji ? 'cw-soft-blue' : ''
                                        }`}
                                      aria-label={`Bày tỏ cảm xúc ${emoji}`}
                                    >
                                      {emoji}
                                    </button>
                                  ))}
                                </div>
                              )}

                              {/* Menu ngữ cảnh của tin nhắn */}
                              {activeMenuMsgId === msg._id && (
                                <div
                                  onClick={(e) => e.stopPropagation()}
                                  className={`absolute top-0 ${isMine ? 'right-full mr-2' : 'left-full ml-2'
                                    } z-30 cw-surface border cw-border rounded-2xl p-1.5 cw-popover-shadow w-48 space-y-0.5 text-xs cw-text-main`}
                                >
                                  {!isRecalled && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setReplyingTo(msg);
                                        setActiveMenuMsgId(null);
                                        composerInputRef.current?.focus();
                                      }}
                                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-blue-500/10 flex items-center gap-2.5 font-medium transition"
                                    >
                                      <Reply className="w-3.5 h-3.5 cw-text-primary" />
                                      <span>Trả lời</span>
                                    </button>
                                  )}

                                  {isMine && !isRecalled && msg.type === 'text' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingMessage(msg);
                                        setInputText(msg.content);
                                        setActiveMenuMsgId(null);
                                        composerInputRef.current?.focus();
                                      }}
                                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-blue-500/10 flex items-center gap-2.5 font-medium transition"
                                    >
                                      <Edit2 className="w-3.5 h-3.5 text-amber-500" />
                                      <span>Chỉnh sửa</span>
                                    </button>
                                  )}

                                  {isMine && !isRecalled && (
                                    <button
                                      type="button"
                                      onClick={() => requestRecallMessage(msg._id)}
                                      className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 font-medium transition"
                                    >
                                      <RotateCw className="w-3.5 h-3.5" />
                                      <span>Thu hồi với mọi người</span>
                                    </button>
                                  )}

                                  <button
                                    type="button"
                                    onClick={() => requestDeleteForMe(msg._id)}
                                    className="w-full text-left px-3 py-2 rounded-xl hover:bg-rose-500/10 text-rose-600 dark:text-rose-400 flex items-center gap-2.5 font-medium transition"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                    <span>Xóa ở phía tôi</span>
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Nút thử gửi lại nếu thất bại */}
                            {isFailed && (
                              <button
                                type="button"
                                onClick={() => handleRetryMessage(msg)}
                                title="Thử gửi lại"
                                aria-label="Thử gửi lại tin nhắn"
                                className="p-1.5 text-rose-500 hover:bg-rose-500/10 rounded-xl transition"
                              >
                                <RotateCw className="w-4 h-4" />
                              </button>
                            )}

                            {/* Thanh nút thao tác nhanh khi di chuột vào tin nhắn */}
                              {!isRecalled && !isSending && !isFailed && msg.type !== 'call' && (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition flex items-center gap-0.5 cw-text-secondary"
                            >
                              <button
                                type="button"
                                onClick={() => {
                                  setActiveMenuMsgId(null);
                                  setReactionPopoverMsgId((prev) =>
                                    prev === msg._id ? null : msg._id
                                  );
                                }}
                                aria-label="Bày tỏ cảm xúc"
                                title="Bày tỏ cảm xúc"
                                className="p-1.5 rounded-lg hover:cw-text-main hover:bg-blue-500/10 transition"
                              >
                                <Smile className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setReplyingTo(msg);
                                  composerInputRef.current?.focus();
                                }}
                                aria-label="Trả lời tin nhắn"
                                title="Trả lời"
                                className="p-1.5 rounded-lg hover:cw-text-main hover:bg-blue-500/10 transition"
                              >
                                <Reply className="w-4 h-4" />
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setReactionPopoverMsgId(null);
                                  setActiveMenuMsgId((prev) =>
                                    prev === msg._id ? null : msg._id
                                  );
                                }}
                                aria-label="Thêm thao tác"
                                title="Thêm thao tác"
                                className="p-1.5 rounded-lg hover:cw-text-main hover:bg-blue-500/10 transition"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                          </div>
                        </div>
                      )}
                    </React.Fragment>
                  );
                })
              )}

              {/* Chỉ báo Đang nhập... */}
              {typingNames.length > 0 && (
                <div className="flex items-center gap-2 text-xs cw-text-primary font-medium py-1.5 pl-2">
                  <div className="flex gap-1 items-center px-2.5 py-1.5 rounded-full cw-soft-blue">
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce" />
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce [animation-delay:0.2s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-bounce [animation-delay:0.4s]" />
                  </div>
                  <span>
                    {typingNames.length === 1
                      ? `${typingNames[0]} đang nhập...`
                      : `${typingNames.join(', ')} đang nhập...`}
                  </span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* ============================================================== */}
            {/* KHUNG SOẠN THẢO TIN NHẮN (MESSAGE COMPOSER)                    */}
            {/* ============================================================== */}
            <div className={`p-3 sm:p-4 border-t cw-border relative transition-colors ${activeWallpaperTheme.composerClass}`}>
              {/* Hộp chọn biểu tượng cảm xúc */}
              {showEmojiPicker && (
                <div className="absolute bottom-20 left-4 cw-surface border cw-border rounded-2xl p-3 cw-popover-shadow z-30 w-72 max-h-60 overflow-y-auto">
                  <div className="flex items-center justify-between pb-2 border-b cw-border mb-2">
                    <span className="text-xs font-semibold cw-text-main">
                      Biểu tượng cảm xúc
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowEmojiPicker(false)}
                      aria-label="Đóng bảng biểu tượng cảm xúc"
                      className="cw-text-secondary hover:cw-text-main p-1 rounded-lg"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-6 gap-1.5 text-xl">
                    {COMMON_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleAddEmoji(emoji)}
                        className="p-1.5 hover:bg-blue-500/10 rounded-xl transition transform active:scale-110"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Thanh tiến trình tải tệp lên */}
              {uploadingAttachment && (
                <div className="mb-2.5 p-3 rounded-2xl cw-soft-blue-subtle border cw-border space-y-1.5">
                  <div className="flex items-center justify-between text-xs font-medium cw-text-primary">
                    <span className="flex items-center gap-2">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Đang tải tệp lên máy chủ...
                    </span>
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

              {/* Xem trước hình ảnh đã chọn trước khi gửi */}
              {imagePreviewUrl && !uploadingAttachment && (
                <div className="mb-2.5 p-2.5 rounded-2xl cw-surface-secondary border cw-border flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={imagePreviewUrl}
                      alt="Xem trước ảnh gửi"
                      className="w-14 h-14 rounded-xl object-cover border cw-border bg-white shrink-0"
                    />
                    <div className="min-w-0">
                      <p className="font-semibold cw-text-main truncate">
                        {selectedImageFile?.name}
                      </p>
                      <p className="text-[11px] cw-text-secondary">
                        {formatFileSize(selectedImageFile?.size)} • Sẵn sàng gửi hình ảnh
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearSelectedImage}
                    aria-label="Hủy ảnh đã chọn"
                    className="p-1.5 cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 rounded-xl transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Xem trước tệp tài liệu đã chọn */}
              {selectedDocFile && !uploadingAttachment && (
                <div className="mb-2.5 p-2.5 rounded-2xl cw-surface-secondary border cw-border flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="p-2.5 rounded-xl cw-soft-blue cw-text-primary shrink-0">
                      <FileText className="w-6 h-6" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold cw-text-main truncate">
                        {selectedDocFile.name}
                      </p>
                      <p className="text-[11px] cw-text-secondary">
                        {formatFileSize(selectedDocFile.size)} • Tệp đính kèm
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={clearSelectedDoc}
                    aria-label="Hủy tệp đính kèm"
                    className="p-1.5 cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 rounded-xl transition"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Thanh xem trước tin nhắn đang trả lời */}
              {replyingTo && (
                <div className="mb-2.5 p-2.5 rounded-xl cw-soft-blue-subtle border border-blue-500/20 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <Reply className="w-4 h-4 cw-text-primary shrink-0" />
                    <div className="min-w-0">
                      <span className="font-semibold cw-text-primary block">
                        Đang trả lời {replyingTo.senderId?.displayName || 'tin nhắn'}
                      </span>
                      <span className="cw-text-secondary truncate block">
                        {replyingTo.type === 'image' ||
                          isImageAttachment(replyingTo.attachments?.[0], replyingTo.type)
                          ? '📷 Hình ảnh'
                          : replyingTo.type === 'audio'
                            ? '🎤 Tin nhắn thoại'
                            : replyingTo.type === 'file'
                              ? '📎 Tệp đính kèm'
                              : replyingTo.content}
                      </span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyingTo(null)}
                    aria-label="Hủy trả lời"
                    className="cw-text-secondary hover:cw-text-main p-1 rounded-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Thanh trạng thái đang chỉnh sửa tin nhắn */}
              {editingMessage && (
                <div className="mb-2.5 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 flex items-center justify-between gap-2 text-xs text-amber-700 dark:text-amber-300">
                  <div className="flex items-center gap-2 truncate">
                    <Edit2 className="w-4 h-4 shrink-0" />
                    <span className="font-medium">Đang chỉnh sửa tin nhắn</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingMessage(null);
                      setInputText('');
                    }}
                    aria-label="Hủy chỉnh sửa"
                    className="p-1 hover:bg-amber-500/10 rounded-lg"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Biểu mẫu nhập tin nhắn hoặc Thông báo chặn / Tin nhắn chờ */}
              {isBlocked ? (
                <div className="p-4 rounded-2xl bg-slate-100 dark:bg-slate-800/80 border cw-border text-center flex flex-col items-center justify-center gap-2">
                  <div className="flex items-center gap-2 text-rose-500 font-semibold text-xs">
                    <Ban className="w-4 h-4 shrink-0" />
                    <span>
                      {isBlockedByMe
                        ? 'Bạn đã chặn người dùng này. Bỏ chặn để tiếp tục trò chuyện.'
                        : 'Bạn đã bị người dùng này chặn. Hiện không thể gửi tin nhắn.'}
                    </span>
                  </div>
                  {isBlockedByMe && (
                    <button
                      type="button"
                      onClick={() => handleToggleBlockUser()}
                      className="px-4 py-1.5 rounded-xl text-xs font-semibold cw-surface hover:bg-blue-500/10 cw-text-primary border cw-border shadow-xs transition"
                    >
                      Bỏ chặn người dùng
                    </button>
                  )}
                </div>
              ) : isRequestRecipient ? (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-center flex flex-col items-center justify-center gap-3">
                  <div className="flex items-center gap-2 text-amber-600 dark:text-amber-400 font-semibold text-xs">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>
                      {activeMeta.name} muốn gửi tin nhắn cho bạn. Họ sẽ không biết bạn đã xem tin nhắn cho đến khi bạn chấp nhận yêu cầu.
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleAcceptMessageRequest(activeConversation._id)}
                      className="px-4 py-1.5 rounded-xl text-xs font-semibold bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition flex items-center gap-1.5"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Chấp nhận</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRejectMessageRequest(activeConversation._id)}
                      className="px-4 py-1.5 rounded-xl text-xs font-semibold cw-surface hover:bg-rose-500/10 text-rose-500 border cw-border shadow-xs transition flex items-center gap-1.5"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Từ chối</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleBlockUser()}
                      className="px-4 py-1.5 rounded-xl text-xs font-semibold cw-surface hover:bg-slate-500/10 cw-text-secondary border cw-border shadow-xs transition flex items-center gap-1.5"
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>Chặn</span>
                    </button>
                  </div>
                </div>
              ) : isRequestSender ? (
                <div className="p-4 rounded-2xl bg-blue-500/10 border border-blue-500/20 text-center flex flex-col items-center justify-center gap-2">
                  <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400 font-semibold text-xs">
                    <Clock className="w-4 h-4 shrink-0" />
                    <span>
                      Yêu cầu tin nhắn đang chờ được chấp nhận. Bạn chỉ có thể gửi thêm tin nhắn sau khi đối phương đồng ý.
                    </span>
                  </div>
                </div>
              ) : isRequestRejected ? (
                <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/20 text-center flex flex-col items-center justify-center gap-2">
                  <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold text-xs">
                    <Ban className="w-4 h-4 shrink-0" />
                    <span>Yêu cầu tin nhắn đã bị từ chối.</span>
                  </div>
                </div>
              ) : isRecordingVoice ? (
                <VoiceRecorderBar
                  onCancel={() => setIsRecordingVoice(false)}
                  onSendVoice={handleSendVoiceMessage}
                  disabled={sending}
                />
              ) : (
                <form onSubmit={handleSendMessage} className="flex items-end gap-2">
                  <input
                    type="file"
                    ref={fileInputRef}
                    onChange={handleImageSelect}
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                  />
                  <input
                    type="file"
                    ref={docInputRef}
                    onChange={handleDocSelect}
                    className="hidden"
                  />

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      aria-label="Chọn hình ảnh từ máy tính"
                      title="Gửi hình ảnh"
                      className="p-2.5 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-secondary hover:cw-text-primary border cw-border transition"
                    >
                      <ImageIcon className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => docInputRef.current?.click()}
                      aria-label="Đính kèm tệp tài liệu"
                      title="Đính kèm tệp (PDF, Word, ZIP, TXT...)"
                      className="p-2.5 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-secondary hover:cw-text-primary border cw-border transition"
                    >
                      <Paperclip className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowEmojiPicker((prev) => !prev)}
                      aria-label="Mở bảng biểu tượng cảm xúc"
                      title="Chèn biểu tượng cảm xúc"
                      className="p-2.5 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-secondary hover:cw-text-primary border cw-border transition"
                    >
                      <Smile className="w-5 h-5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setShowEmojiPicker(false);
                        setShowGameMenu(false);
                        setEditingMessage(null);
                        setIsRecordingVoice(true);
                      }}
                      disabled={sending || Boolean(selectedImageFile) || Boolean(selectedDocFile)}
                      aria-label="Ghi âm tin nhắn thoại"
                      title="Gửi tin nhắn thoại (tối đa 2 phút)"
                      className="p-2.5 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-secondary hover:cw-text-primary border cw-border transition disabled:opacity-40 cursor-pointer"
                    >
                      <Mic className="w-5 h-5" />
                    </button>

                    {/* Nút mở Mini-Game Center */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={() => {
                          setShowEmojiPicker(false);
                          setShowGameMenu((prev) => !prev);
                        }}
                        aria-label="Chơi mini-game trong khung chat"
                        title="Mini-Game (Cờ Caro & Nối Từ)"
                        className={`p-2.5 rounded-xl border transition cursor-pointer ${
                          showGameMenu
                            ? 'cw-soft-blue cw-text-primary border-blue-400/50'
                            : 'cw-surface-secondary hover:bg-blue-500/10 cw-text-secondary hover:cw-text-primary cw-border'
                        }`}
                      >
                        <Gamepad2 className="w-5 h-5" />
                      </button>

                      {showGameMenu && (
                        <div className="absolute bottom-full left-0 mb-2 w-60 rounded-2xl cw-surface border cw-border cw-popover-shadow p-2 z-30 space-y-1">
                          <div className="px-2.5 py-1 flex items-center justify-between border-b cw-border mb-1">
                            <span className="text-[11px] font-bold cw-text-main">
                              Mini-Game cùng chơi
                            </span>
                            <button
                              type="button"
                              onClick={() => setShowGameMenu(false)}
                              className="p-0.5 rounded cw-text-secondary hover:cw-text-main"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setShowGameMenu(false);
                              createGame(activeConversation._id, 'caro');
                            }}
                            className="w-full p-2.5 rounded-xl hover:bg-blue-500/10 text-left flex items-center gap-2.5 transition cursor-pointer"
                          >
                            <span className="w-8 h-8 rounded-lg bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                              <Grid3x3 className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold cw-text-main">Cờ Caro (15×15)</p>
                              <p className="text-[11px] cw-text-secondary truncate">
                                Đối kháng 2 người • 30s/lượt
                              </p>
                            </div>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setShowGameMenu(false);
                              createGame(activeConversation._id, 'word_chain');
                            }}
                            className="w-full p-2.5 rounded-xl hover:bg-blue-500/10 text-left flex items-center gap-2.5 transition cursor-pointer"
                          >
                            <span className="w-8 h-8 rounded-lg bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                              <Sparkles className="w-4 h-4" />
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-bold cw-text-main">Nối Từ Tiếng Việt</p>
                              <p className="text-[11px] cw-text-secondary truncate">
                                2–6 người chơi • 20s/lượt
                              </p>
                            </div>
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <textarea
                    ref={composerInputRef}
                    rows={1}
                    value={inputText}
                    onChange={handleInputChange}
                    onPaste={handleComposerPaste}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        handleSendMessage();
                      }
                    }}
                    placeholder={
                      editingMessage
                        ? 'Nhập nội dung chỉnh sửa...'
                        : selectedImageFile || selectedDocFile
                          ? 'Thêm chú thích cho tệp đính kèm...'
                          : 'Nhập tin nhắn...'
                    }
                    aria-label="Nội dung tin nhắn"
                    className="flex-1 cw-input rounded-2xl py-2.5 px-4 text-sm resize-none max-h-32 leading-relaxed"
                  />

                  <button
                    type="submit"
                    disabled={
                      (!inputText.trim() && !selectedImageFile && !selectedDocFile) || sending
                    }
                    aria-label="Gửi tin nhắn"
                    title="Gửi tin nhắn (Enter)"
                    className="p-3 rounded-2xl cw-btn-primary shadow-md shadow-blue-500/20 disabled:opacity-40 shrink-0"
                  >
                    {sending || uploadingAttachment ? (
                      <Loader2 className="w-5 h-5 animate-spin" />
                    ) : (
                      <Send className="w-5 h-5" />
                    )}
                  </button>
                </form>
              )}
            </div>
          </>
        ) : (
          /* Trạng thái trống khi chưa chọn cuộc trò chuyện */
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
            <div className="mb-1 drop-shadow-md">
              <ChatWebLogo size={76} />
            </div>
            <div className="max-w-md space-y-2">
              <h2 className="text-2xl font-bold cw-text-main">
                Chào mừng bạn đến với ChatWeb
              </h2>
              <p className="text-sm cw-text-secondary leading-relaxed">
                Chọn một cuộc trò chuyện ở thanh bên trái hoặc kết nối với bạn bè để bắt đầu nhắn tin, chia sẻ hình ảnh và tài liệu theo thời gian thực.
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleOpenSearchModal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl cw-btn-primary text-sm font-semibold shadow-md shadow-blue-500/20"
              >
                <UserPlus className="w-4 h-4" />
                <span>Kết nối bạn bè</span>
              </button>
              <button
                type="button"
                onClick={handleOpenNewGroupModal}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl cw-surface cw-text-main text-sm font-semibold border cw-border hover:bg-blue-500/10 transition"
              >
                <Users className="w-4 h-4 cw-text-primary" />
                <span>Tạo nhóm trò chuyện</span>
              </button>
            </div>
          </div>
        )}
      </main>

      {/* ============================================================== */}
      {/* BẢNG THÔNG TIN CHI TIẾT (GROUP DETAILS / 1-1 CHAT SIDEBAR)     */}
      {/* ============================================================== */}
      <GroupDetailsSidebar
        open={showDetailsSidebar && Boolean(activeConversation)}
        onClose={() => setShowDetailsSidebar(false)}
        conversation={activeConversation}
        currentUser={user}
        onlineUserIds={onlineUserIds}
        onConversationUpdated={handleConversationUpdatedFromSidebar}
        onLeaveGroupSuccess={handleLeaveGroupSuccess}
        onDeleteConversationSuccess={handleDeleteConversationSuccess}
        onOpenLightbox={(media) => {
          setLightboxMedia(media);
          setLightboxZoom(1);
        }}
        onToggleBlockUser={handleToggleBlockUser}
        onStartCall={(callType) => {
          if (callType === 'video') handleStartVideoCall();
          else handleStartVoiceCall();
        }}
        showToast={showToast}
        setConfirmDialog={setConfirmDialog}
        refreshTrigger={sidebarRefreshTrigger}
      />

      {/* ============================================================== */}
      {/* NGĂN TÌM KIẾM TIN NHẮN TRONG CUỘC TRÒ CHUYỆN                   */}
      {/* ============================================================== */}
      {showSearchMessagesModal && activeConversation && (
        <div
          className="fixed inset-y-0 right-0 z-50 w-full sm:w-96 cw-surface border-l cw-border cw-popover-shadow flex flex-col"
          role="dialog"
          aria-label="Tìm kiếm tin nhắn"
        >
          <div className="p-4 border-b cw-border flex items-center justify-between">
            <h3 className="text-sm font-bold cw-text-main flex items-center gap-2">
              <Search className="w-4 h-4 cw-text-primary" />
              <span>Tìm kiếm tin nhắn</span>
            </h3>
            <button
              type="button"
              onClick={() => {
                setShowSearchMessagesModal(false);
                setMessageSearchQuery('');
                setMessageSearchResults([]);
              }}
              aria-label="Đóng khung tìm kiếm"
              className="p-1.5 rounded-lg cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 transition"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-3 border-b cw-border">
            <div className="relative">
              <Search className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={messageSearchQuery}
                onChange={(e) => setMessageSearchQuery(e.target.value)}
                placeholder="Nhập từ khóa cần tìm..."
                className="w-full cw-input rounded-xl py-2 pl-9 pr-3 text-xs"
                autoFocus
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y cw-border p-2">
            {isSearchingMessages ? (
              <div className="py-10 text-center cw-text-secondary">
                <Loader2 className="w-6 h-6 animate-spin mx-auto cw-text-primary mb-2" />
                <span className="text-xs">Đang tìm kiếm tin nhắn...</span>
              </div>
            ) : !messageSearchQuery.trim() ? (
              <div className="py-10 px-4 text-center text-xs cw-text-secondary">
                Nhập từ khóa để tìm kiếm nội dung tin nhắn trong cuộc trò chuyện này.
              </div>
            ) : messageSearchResults.length === 0 ? (
              <div className="py-10 px-4 text-center text-xs cw-text-secondary">
                Không tìm thấy tin nhắn nào khớp với "{messageSearchQuery}".
              </div>
            ) : (
              messageSearchResults.map((m) => (
                <button
                  key={m._id}
                  type="button"
                  onClick={() => {
                    scrollToMessage(m._id);
                    setShowSearchMessagesModal(false);
                  }}
                  className="w-full text-left p-3 rounded-xl hover:bg-blue-500/10 transition space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold cw-text-primary">
                      {m.senderId?.displayName || m.senderId?.username}
                    </span>
                    <span className="cw-text-secondary">
                      {formatTimeVN(m.createdAt)} •{' '}
                      {new Date(m.createdAt).toLocaleDateString('vi-VN')}
                    </span>
                  </div>
                  <p className="text-xs cw-text-main line-clamp-2 leading-relaxed">
                    {m.content}
                  </p>
                </button>
              ))
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* HỘP THOẠI QUẢN LÝ THÀNH VIÊN NHÓM                              */}
      {/* ============================================================== */}
      {showGroupModal && activeConversation && activeConversation.type === 'group' && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          onClick={() => setShowGroupModal(false)}
          role="dialog"
          aria-modal="true"
          aria-label="Thông tin nhóm trò chuyện"
        >
          <div
            className="cw-surface border cw-border rounded-3xl w-full max-w-lg p-6 cw-popover-shadow space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b cw-border">
              <div className="flex items-center gap-3 min-w-0">
                <Avatar
                  src={activeConversation.avatarUrl}
                  name={activeConversation.name}
                  size="lg"
                />
                <div className="min-w-0">
                  <h3 className="text-base font-bold cw-text-main truncate">
                    {activeConversation.name}
                  </h3>
                  <p className="text-xs cw-text-primary font-medium">
                    {activeConversation.members?.length || 0} thành viên
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                aria-label="Đóng hộp thoại nhóm"
                className="p-1.5 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Thêm thành viên mới (Chỉ quản trị viên) */}
            {isCurrentAdmin && (
              <div className="p-3.5 cw-surface-secondary rounded-2xl border cw-border space-y-2.5">
                <label className="text-xs font-semibold cw-text-main block">
                  Thêm thành viên vào nhóm
                </label>
                <div className="relative">
                  <Search className="w-4 h-4 cw-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={groupSearchQuery}
                    onChange={(e) => setGroupSearchQuery(e.target.value)}
                    placeholder="Tìm theo tên hiển thị hoặc tên đăng nhập..."
                    className="w-full cw-input rounded-xl py-2 pl-9 pr-3 text-xs"
                  />
                </div>
                {groupSearchResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto divide-y cw-border cw-surface rounded-xl border p-1">
                    {groupSearchResults.map((u) => (
                      <div
                        key={u._id}
                        className="p-2 flex items-center justify-between hover:bg-blue-500/10 rounded-lg text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <Avatar src={u.avatarUrl} name={u.displayName} size="xs" />
                          <span className="truncate font-medium cw-text-main">
                            {u.displayName} (@{u.username})
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              setIsAddingMember(true);
                              const res = await chatService.addMembers(
                                activeConversation._id,
                                [u._id]
                              );
                              if (res.success) {
                                handleConversationUpdatedFromSidebar(res.conversation);
                                setGroupSearchQuery('');
                                setGroupSearchResults([]);
                                showToast('Đã thêm thành viên vào nhóm.', 'success');
                              }
                            } catch (err) {
                              showToast(
                                err.response?.data?.message || 'Không thể thêm thành viên.',
                                'error'
                              );
                            } finally {
                              setIsAddingMember(false);
                            }
                          }}
                          disabled={isAddingMember}
                          className="px-3 py-1 rounded-lg cw-btn-primary font-semibold text-[11px] shrink-0"
                        >
                          Thêm
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Danh sách thành viên */}
            <div className="space-y-2">
              <h4 className="text-xs font-semibold cw-text-secondary">
                Danh sách thành viên ({activeConversation.members?.length || 0})
              </h4>
              <div className="max-h-60 overflow-y-auto divide-y cw-border rounded-2xl cw-surface-secondary border p-2">
                {(activeConversation.members || []).map((m) => {
                  const mId = (m._id || m).toString();
                  const isAdmin = (activeConversation.admins || []).some(
                    (a) => (a._id || a).toString() === mId
                  );
                  const isSelf = mId === user?._id?.toString();
                  const isOnline = onlineUserIds.has(mId);

                  return (
                    <div
                      key={mId}
                      className="py-2.5 px-2 flex items-center justify-between gap-2"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Avatar
                          src={m.avatarUrl}
                          name={m.displayName || m.username}
                          size="sm"
                          isOnline={isOnline}
                        />
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold cw-text-main truncate">
                              {m.displayName || m.username}
                            </span>
                            {isSelf && (
                              <span className="text-[11px] cw-text-secondary">(Bạn)</span>
                            )}
                            {isAdmin && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold cw-soft-blue cw-text-primary">
                                <Shield className="w-2.5 h-2.5" />
                                Quản trị viên
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] cw-text-secondary block">
                            @{m.username}
                          </span>
                        </div>
                      </div>

                      {isCurrentAdmin && !isSelf && (
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmDialog({
                              open: true,
                              title: 'Xóa thành viên khỏi nhóm?',
                              description: `Bạn có chắc chắn muốn xóa ${m.displayName || m.username
                                } khỏi nhóm trò chuyện này?`,
                              confirmText: 'Xóa thành viên',
                              variant: 'danger',
                              onConfirm: async () => {
                                setConfirmDialog((prev) => ({ ...prev, open: false }));
                                try {
                                  const res = await chatService.removeMember(
                                    activeConversation._id,
                                    mId
                                  );
                                  if (res.success) {
                                    handleConversationUpdatedFromSidebar(res.conversation);
                                    showToast('Đã xóa thành viên khỏi nhóm.', 'info');
                                  }
                                } catch (err) {
                                  showToast(
                                    err.response?.data?.message ||
                                    'Không thể xóa thành viên.',
                                    'error'
                                  );
                                }
                              },
                            });
                          }}
                          title="Xóa thành viên khỏi nhóm"
                          aria-label={`Xóa ${m.displayName || m.username} khỏi nhóm`}
                          className="p-1.5 cw-text-secondary hover:text-rose-600 hover:bg-rose-500/10 rounded-lg transition"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Rời nhóm & Đóng */}
            <div className="pt-3 border-t cw-border flex justify-between items-center">
              <button
                type="button"
                onClick={() => {
                  setConfirmDialog({
                    open: true,
                    title: 'Rời khỏi nhóm trò chuyện?',
                    description:
                      'Bạn sẽ không còn nhận được tin nhắn mới từ nhóm này nữa.',
                    confirmText: 'Rời nhóm',
                    variant: 'danger',
                    onConfirm: async () => {
                      setConfirmDialog((prev) => ({ ...prev, open: false }));
                      try {
                        const res = await chatService.removeMember(
                          activeConversation._id,
                          user._id
                        );
                        if (res.success) {
                          setConversations((prev) =>
                            prev.filter((c) => c._id !== activeConversation._id)
                          );
                          setActiveConversation(null);
                          setShowMobileChat(false);
                          setShowGroupModal(false);
                          showToast('Bạn đã rời khỏi nhóm trò chuyện.', 'info');
                        }
                      } catch (err) {
                        showToast(
                          err.response?.data?.message || 'Không thể rời nhóm.',
                          'error'
                        );
                      }
                    },
                  });
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 rounded-xl border border-rose-500/30 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Rời khỏi nhóm</span>
              </button>

              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                className="px-4 py-2 text-xs font-semibold cw-surface-secondary cw-text-main border cw-border hover:bg-blue-500/10 rounded-xl transition"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* HỘP THOẠI TÌM KIẾM & KẾT NỐI BẠN BÈ                           */}
      {/* ============================================================== */}
      {showSearchModal && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Tìm kiếm người dùng"
        >
          <div
            ref={searchModalRef}
            tabIndex={-1}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.stopPropagation();
                return;
              }
              if (e.key === 'Tab' && searchModalRef.current) {
                const focusableElements = searchModalRef.current.querySelectorAll(
                  'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
                );
                if (focusableElements.length > 0) {
                  const firstElement = focusableElements[0];
                  const lastElement = focusableElements[focusableElements.length - 1];
                  if (e.shiftKey) {
                    if (document.activeElement === firstElement) {
                      lastElement.focus();
                      e.preventDefault();
                    }
                  } else {
                    if (document.activeElement === lastElement) {
                      firstElement.focus();
                      e.preventDefault();
                    }
                  }
                }
              }
            }}
            className="cw-surface border cw-border rounded-3xl w-full max-w-md p-6 cw-popover-shadow space-y-4 focus:outline-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b cw-border">
              <h3 className="text-base font-bold cw-text-main flex items-center gap-2">
                <Search className="w-4 h-4 cw-text-primary" />
                <span>Tìm kiếm người dùng</span>
              </h3>
              <button
                type="button"
                onClick={handleCloseSearchModal}
                aria-label="Đóng hộp thoại tìm kiếm"
                className="p-1.5 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10 cursor-pointer transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 cw-text-secondary absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nhập tên hiển thị, tên đăng nhập hoặc email..."
                className="w-full cw-input rounded-xl py-2.5 pl-9 pr-3 text-sm"
                autoFocus
              />
            </div>

            {searchError && (
              <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 text-xs">
                {searchError}
              </div>
            )}

            <div className="max-h-64 overflow-y-auto divide-y cw-border">
              {isSearching ? (
                <div className="py-8 text-center cw-text-secondary">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto cw-text-primary mb-2" />
                  <span className="text-xs">Đang tìm kiếm...</span>
                </div>
              ) : searchResults.length === 0 ? (
                !searchQuery.trim() ? (
                  <div className="py-2 space-y-2">
                    <div className="flex items-center justify-between px-1">
                      <p className="text-xs font-semibold cw-text-main">Gợi ý kết bạn</p>
                      <span className="text-[11px] cw-text-secondary">
                        Dựa trên nhóm chung & hoạt động gần đây
                      </span>
                    </div>
                    {loadingSuggestions ? (
                      <div className="py-6 text-center cw-text-secondary">
                        <Loader2 className="w-5 h-5 animate-spin mx-auto cw-text-primary mb-1.5" />
                        <span className="text-xs">Đang tải gợi ý...</span>
                      </div>
                    ) : friendSuggestions.length === 0 ? (
                      <div className="py-6 text-center text-xs cw-text-secondary">
                        Nhập từ khóa để tìm kiếm người dùng.
                      </div>
                    ) : (
                      <div className="divide-y cw-border">
                        {friendSuggestions.map((u) => {
                          const isPending = u.friendshipStatus === 'outgoing_pending';
                          const isSending = sendingSuggestionId === u._id;
                          return (
                            <div
                              key={u._id}
                              className="py-2.5 px-1 flex items-center justify-between gap-2.5"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar src={u.avatarUrl} name={u.displayName || u.username} size="sm" />
                                <div className="min-w-0">
                                  <p className="text-sm font-semibold cw-text-main truncate">
                                    {u.displayName || u.username}
                                  </p>
                                  <p className="text-[11px] cw-text-secondary truncate">
                                    @{u.username}
                                    {u.mutualGroupsCount > 0
                                      ? ` • Chung ${u.mutualGroupsCount} nhóm`
                                      : ''}
                                  </p>
                                </div>
                              </div>
                              <button
                                type="button"
                                disabled={isPending || isSending}
                                onClick={async () => {
                                  setSendingSuggestionId(u._id);
                                  try {
                                    const res = await friendService.sendFriendRequest(u._id);
                                    if (res?.autoAccepted) {
                                      setFriendSuggestions((prev) =>
                                        prev.filter((item) => item._id !== u._id)
                                      );
                                      fetchConversations();
                                    } else {
                                      setFriendSuggestions((prev) =>
                                        prev.map((item) =>
                                          item._id === u._id
                                            ? { ...item, friendshipStatus: 'outgoing_pending' }
                                            : item
                                        )
                                      );
                                    }
                                    showToast(
                                      res?.message ||
                                        `Đã gửi lời mời kết bạn tới ${u.displayName || u.username}.`,
                                      'success'
                                    );
                                  } catch (err) {
                                    showToast(
                                      err.response?.data?.message || 'Không thể gửi lời mời kết bạn.',
                                      'error'
                                    );
                                  } finally {
                                    setSendingSuggestionId(null);
                                  }
                                }}
                                className={`px-3 py-1.5 rounded-xl text-xs font-semibold flex items-center gap-1 shrink-0 transition ${
                                  isPending
                                    ? 'cw-surface-secondary cw-text-secondary border cw-border cursor-default'
                                    : 'bg-blue-600 hover:bg-blue-700 text-white shadow-xs'
                                }`}
                              >
                                {isSending ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : isPending ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <UserPlus className="w-3.5 h-3.5" />
                                )}
                                <span>{isPending ? 'Đã gửi' : 'Kết bạn'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="py-8 text-center text-xs cw-text-secondary">
                    Không tìm thấy người dùng nào phù hợp.
                  </div>
                )
              ) : (
                searchResults.map((u) => {
                  const status = u.friendshipStatus || 'none';
                  const isProcessing = processingFriendUserId === u._id;

                  return (
                    <div
                      key={u._id}
                      className="py-3 px-2 flex items-center justify-between gap-3 hover:bg-blue-500/5 rounded-2xl transition"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <Avatar
                          src={u.avatarUrl}
                          name={u.displayName || u.username}
                          size="md"
                          isOnline={onlineUserIds.has(u._id.toString())}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2">
                            <h4 className="text-sm font-semibold cw-text-main truncate">
                              {u.displayName || u.username}
                            </h4>
                            {status === 'friends' && (
                              <span className="px-1.5 py-0.5 rounded-md bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-semibold shrink-0">
                                Bạn bè
                              </span>
                            )}
                            {status === 'outgoing_pending' && (
                              <span className="px-1.5 py-0.5 rounded-md bg-amber-500/10 text-amber-600 dark:text-amber-400 text-[10px] font-semibold shrink-0">
                                Đã gửi lời mời
                              </span>
                            )}
                            {status === 'incoming_pending' && (
                              <span className="px-1.5 py-0.5 rounded-md bg-blue-500/10 text-blue-600 dark:text-blue-400 text-[10px] font-semibold shrink-0">
                                Chờ bạn đồng ý
                              </span>
                            )}
                            {status === 'blocked' && (
                              <span className="px-1.5 py-0.5 rounded-md bg-slate-500/10 cw-text-secondary text-[10px] font-semibold shrink-0">
                                Đã chặn
                              </span>
                            )}
                          </div>
                          <p className="text-xs cw-text-secondary truncate">
                            @{u.username}
                          </p>
                        </div>
                      </div>

                      {/* Nút hành động */}
                      <div className="flex items-center gap-1.5 shrink-0">
                        {status === 'none' && (
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleSendFriendRequest(u._id)}
                            className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1 transition shadow-xs disabled:opacity-50"
                          >
                            <UserPlus className="w-3.5 h-3.5" />
                            <span>Kết bạn</span>
                          </button>
                        )}

                        {status === 'outgoing_pending' && (
                          <button
                            type="button"
                            disabled={isProcessing}
                            onClick={() => handleCancelFriendRequest(u._id)}
                            className="px-2.5 py-1.5 rounded-xl cw-surface hover:bg-rose-500/10 text-rose-500 border cw-border text-xs font-semibold transition disabled:opacity-50"
                          >
                            Hủy lời mời
                          </button>
                        )}

                        {status === 'incoming_pending' && (
                          <>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => handleAcceptFriendRequest(u._id)}
                              className="px-2.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center gap-1 transition shadow-xs disabled:opacity-50"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>Chấp nhận</span>
                            </button>
                            <button
                              type="button"
                              disabled={isProcessing}
                              onClick={() => handleRejectFriendRequest(u._id)}
                              className="px-2 py-1.5 rounded-xl cw-surface hover:bg-rose-500/10 text-rose-500 border cw-border text-xs font-semibold transition disabled:opacity-50"
                            >
                              Từ chối
                            </button>
                          </>
                        )}

                        {status !== 'blocked' && (
                          <button
                            type="button"
                            onClick={() => handleStartPrivateChat(u._id)}
                            className="px-3 py-1.5 rounded-xl cw-surface-secondary hover:bg-blue-500/10 cw-text-primary border cw-border text-xs font-semibold transition"
                          >
                            Nhắn tin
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
      )}

      {/* ============================================================== */}
      {/* HỘP THOẠI TẠO NHÓM TRÒ CHUYỆN MỚI                              */}
      {/* ============================================================== */}
      {showNewGroupModal && (
        <div
          className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-group-modal-title"
        >
          <div
            ref={newGroupModalRef}
            className="cw-surface border cw-border rounded-3xl w-full max-w-md p-6 cw-popover-shadow space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b cw-border">
              <h3
                id="new-group-modal-title"
                className="text-base font-bold cw-text-main flex items-center gap-2"
              >
                <Users className="w-4 h-4 cw-text-primary" />
                <span>Tạo nhóm trò chuyện mới</span>
              </h3>
              <button
                type="button"
                onClick={handleCloseNewGroupModal}
                aria-label="Đóng hộp thoại tạo nhóm"
                className="p-1.5 rounded-xl cw-text-secondary hover:cw-text-main hover:bg-blue-500/10"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (creatingGroup) return;
                if (!groupName.trim() || selectedMembers.length === 0) return;
                setCreatingGroup(true);
                const reqId =
                  groupRequestIdRef.current ||
                  `grp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
                groupRequestIdRef.current = reqId;

                try {
                  const data = await chatService.createGroupConversation(
                    groupName.trim(),
                    selectedMembers.map((m) => m._id),
                    null,
                    reqId
                  );
                  if (data.success && data.conversation) {
                    setConversations((prev) => {
                      const exists = prev.some((c) => c._id === data.conversation._id);
                      if (exists) {
                        return prev.map((c) =>
                          c._id === data.conversation._id ? data.conversation : c
                        );
                      }
                      return [data.conversation, ...prev];
                    });
                    selectConversation(data.conversation);
                    forceCloseNewGroupModal();
                    showToast(
                      data.invitedUserIds?.length > 0 && data.message
                        ? data.message
                        : `Đã tạo nhóm "${data.conversation.name}" thành công.`,
                      'success'
                    );
                  }
                } catch (err) {
                  showToast(
                    err.response?.data?.message || 'Không thể tạo nhóm trò chuyện.',
                    'error'
                  );
                } finally {
                  setCreatingGroup(false);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold cw-text-main mb-1.5">
                  Tên nhóm trò chuyện
                </label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Ví dụ: Nhóm đồ án NoSQL..."
                  className="w-full cw-input rounded-xl py-2.5 px-3.5 text-sm"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold cw-text-main mb-1.5">
                  Chọn thành viên ({selectedMembers.length} đã chọn)
                </label>
                <input
                  type="text"
                  placeholder="Tìm bạn bè để thêm vào nhóm..."
                  value={newGroupSearchQuery}
                  onChange={(e) => setNewGroupSearchQuery(e.target.value)}
                  className="w-full cw-input rounded-xl py-2 px-3.5 text-xs"
                />

                {selectedMembers.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {selectedMembers.map((m) => (
                      <span
                        key={m._id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-medium cw-soft-blue cw-text-primary"
                      >
                        {m.displayName}
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedMembers(
                              selectedMembers.filter((item) => item._id !== m._id)
                            )
                          }
                          aria-label={`Bỏ chọn ${m.displayName}`}
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                <div className="mt-2 max-h-44 overflow-y-auto divide-y cw-border">
                  {isSearchingNewGroup ? (
                    <div className="py-4 text-center cw-text-secondary text-xs flex items-center justify-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin cw-text-primary" />
                      <span>Đang tìm kiếm...</span>
                    </div>
                  ) : newGroupSearchResults.length === 0 && newGroupSearchQuery.trim() ? (
                    <div className="py-4 text-center cw-text-secondary text-xs">
                      Không tìm thấy người dùng phù hợp.
                    </div>
                  ) : (
                    newGroupSearchResults.map((u) => {
                      const isSelected = selectedMembers.some((m) => m._id === u._id);
                      return (
                        <div
                          key={u._id}
                          onClick={() => {
                            if (isSelected) {
                              setSelectedMembers(
                                selectedMembers.filter((m) => m._id !== u._id)
                              );
                            } else {
                              setSelectedMembers([...selectedMembers, u]);
                            }
                          }}
                          className="py-2 px-2 flex items-center justify-between hover:bg-blue-500/10 rounded-xl cursor-pointer transition"
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <Avatar src={u.avatarUrl} name={u.displayName} size="sm" />
                            <div className="text-xs min-w-0">
                              <span className="font-semibold cw-text-main block truncate">
                                {u.displayName}
                              </span>
                              <span className="cw-text-secondary block truncate">
                                @{u.username}
                              </span>
                            </div>
                          </div>
                          <div
                            className={`w-5 h-5 rounded-md flex items-center justify-center border transition ${isSelected
                              ? 'bg-blue-500 border-blue-500 text-white'
                              : 'cw-border'
                              }`}
                          >
                            {isSelected && <Check className="w-3.5 h-3.5" />}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 pt-3 border-t cw-border">
                <button
                  type="button"
                  onClick={handleCloseNewGroupModal}
                  className="px-4 py-2 text-xs font-semibold cw-surface-secondary cw-text-main border cw-border rounded-xl transition"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={
                    !groupName.trim() || selectedMembers.length === 0 || creatingGroup
                  }
                  className="px-5 py-2 text-xs font-semibold cw-btn-primary rounded-xl shadow-xs disabled:opacity-40"
                >
                  {creatingGroup ? 'Đang tạo nhóm...' : 'Tạo nhóm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* LIGHTBOX XEM ẢNH KÍCH THƯỚC ĐẦY ĐỦ                             */}
      {/* ============================================================== */}
      {lightboxMedia && (
        <div
          onClick={() => {
            setLightboxMedia(null);
            setLightboxZoom(1);
          }}
          className="fixed inset-0 bg-slate-950/90 backdrop-blur-md z-50 flex flex-col items-center justify-between p-4 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-label="Xem hình ảnh phóng to"
        >
          {/* Thanh công cụ phía trên Lightbox */}
          <div
            className="w-full max-w-5xl flex items-center justify-between gap-4 text-white z-10"
            onClick={(e) => e.stopPropagation()}
          >
            <span className="text-sm font-medium truncate">
              {lightboxMedia.name || 'Hình ảnh đính kèm'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.max(0.5, z - 0.25))}
                aria-label="Thu nhỏ ảnh"
                title="Thu nhỏ"
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoom(1)}
                className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/20 text-xs font-medium text-white transition"
              >
                {Math.round(lightboxZoom * 100)}%
              </button>
              <button
                type="button"
                onClick={() => setLightboxZoom((z) => Math.min(2.5, z + 0.25))}
                aria-label="Phóng to ảnh"
                title="Phóng to"
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <a
                href={lightboxMedia.downloadUrl || lightboxMedia.url}
                download={lightboxMedia.name || 'image'}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white transition"
              >
                <Download className="w-4 h-4" />
                <span>Tải xuống</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  setLightboxMedia(null);
                  setLightboxZoom(1);
                }}
                aria-label="Đóng cửa sổ xem ảnh"
                title="Đóng (Esc)"
                className="p-2 rounded-xl bg-white/10 hover:bg-white/20 text-white transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Khung hiển thị ảnh */}
          <div
            className="flex-1 flex items-center justify-center overflow-auto w-full my-4"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={lightboxMedia.url}
              alt={lightboxMedia.name || 'Xem ảnh đầy đủ'}
              style={{ transform: `scale(${lightboxZoom})` }}
              className="max-w-full max-h-[80vh] object-contain rounded-2xl shadow-2xl transition-transform duration-150"
            />
          </div>
        </div>
      )}

      <WallpaperPickerModal
        isOpen={showWallpaperModal}
        onClose={() => setShowWallpaperModal(false)}
        conversationId={activeConversation?._id || null}
        conversationName={activeConversation ? getConversationMeta(activeConversation).name : ''}
        currentWallpaper={resolveWallpaperConfig(user, activeConversation?._id)}
        onSaved={(updatedUser) => {
          syncUser(updatedUser);
          showToast('Đã cập nhật hình nền trò chuyện.', 'success');
        }}
      />

      {/* ============================================================== */}
      {/* HỘP THOẠI QUẢN LÝ BẠN BÈ & LỜI MỜI KẾT BẠN                    */}
      {/* ============================================================== */}
      <FriendsModal
        open={showFriendsModal}
        onClose={() => setShowFriendsModal(false)}
        currentUser={user}
        onlineUserIds={onlineUserIds}
        onSelectFriend={async (friend) => {
          try {
            const data = await chatService.createPrivateConversation(friend._id);
            if (data.success && data.conversation) {
              setConversations((prev) => {
                const exists = prev.some((c) => c._id === data.conversation._id);
                return exists ? prev : [data.conversation, ...prev];
              });
              selectConversation(data.conversation);
              setShowFriendsModal(false);
            }
          } catch (err) {
            showToast(err.response?.data?.message || 'Không thể mở cuộc trò chuyện.', 'error');
          }
        }}
        showToast={showToast}
        setConfirmDialog={setConfirmDialog}
        onRequestCountChange={(count) => setIncomingFriendRequestsCount(count)}
        onFriendRemoved={(friendId) => {
          fetchConversations();
          const currentConv = activeConversationRef.current;
          if (currentConv && currentConv.type === 'private') {
            const otherMember = currentConv.members?.find(
              (m) => (m._id || m).toString() !== user?._id?.toString()
            );
            const otherIdStr = otherMember ? (otherMember._id || otherMember).toString() : null;
            if (otherIdStr && otherIdStr === friendId.toString()) {
              setActiveFriendshipStatus('none');
              setActiveConversation((prev) =>
                prev ? { ...prev, isFriend: false, friendshipStatus: 'none' } : prev
              );
            }
          }
        }}
      />

      {/* ============================================================== */}
      {/* MODAL XEM AI ĐÃ THẢ CẢM XÚC VÀO TIN NHẮN                      */}
      {/* ============================================================== */}
      <ReactionDetailsModal
        isOpen={Boolean(reactionDetailModal.messageId)}
        onClose={() => setReactionDetailModal({ messageId: null, initialEmoji: 'all' })}
        reactions={
          messages.find((m) => m._id === reactionDetailModal.messageId)?.reactions || []
        }
        initialEmoji={reactionDetailModal.initialEmoji}
        currentUserId={user?._id}
        onRemoveMyReaction={(emoji) => {
          if (reactionDetailModal.messageId) {
            handleToggleReaction(reactionDetailModal.messageId, emoji);
          }
        }}
      />

      {/* ============================================================== */}
      {/* MODAL MINI-GAME TRONG KHUNG CHAT (CỜ CARO & NỐI TỪ)            */}
      {/* ============================================================== */}
      <GameCenterModal
        game={openGame}
        isMinimized={isGameMinimized}
        currentUserId={user?._id}
        actionError={gameActionError}
        onClearError={() => setGameActionError('')}
        onMinimize={minimizeGame}
        onClose={closeGameModal}
        onForceDismiss={forceDismissGame}
        onStartGame={startGame}
        onCaroMove={sendCaroMove}
        onWordMove={sendWordMove}
        onSurrender={surrenderGame}
        onPlayAgain={(gameType) => {
          if (activeConversation?._id) {
            createGame(activeConversation._id, gameType);
          }
        }}
      />

      {/* ============================================================== */}
      {/* MODAL QUÉT MÃ QR THAM GIA NHÓM                                 */}
      {/* ============================================================== */}
      <QrScannerModal
        isOpen={showQrScannerModal}
        onClose={() => setShowQrScannerModal(false)}
        showToast={showToast}
        onJoinedGroup={(joinedConv) => {
          if (!joinedConv?._id) return;
          setConversations((prev) => {
            const exists = prev.some((c) => c._id === joinedConv._id);
            if (exists) {
              return prev.map((c) => (c._id === joinedConv._id ? { ...c, ...joinedConv } : c));
            }
            return [joinedConv, ...prev];
          });
          selectConversation(joinedConv);
        }}
      />

      {/* ============================================================== */}
      {/* GIAO DIỆN CUỘC GỌI WEBRTC 1-1 (CALL OVERLAY)                   */}
      {/* ============================================================== */}
      {callState && (
        <CallOverlay
          callState={callState}
          onAcceptCall={handleAcceptCall}
          onRejectCall={handleRejectCall}
          onEndCall={() => handleEndCall('Người dùng đã kết thúc cuộc gọi.')}
          onToggleAudio={handleToggleAudio}
          onToggleVideo={handleToggleVideo}
          onSwitchCamera={handleSwitchCamera}
          localStream={localStream}
          remoteStream={remoteStream}
          cameraFacingMode={cameraFacingMode}
        />
      )}

      {/* ============================================================== */}
      {/* GIAO DIỆN CUỘC GỌI NHÓM WEBRTC MESH (GROUP CALL OVERLAY)       */}
      {/* ============================================================== */}
      {groupCallState && (
        <GroupCallOverlay
          groupCallState={groupCallState}
          currentUser={user}
          localStream={groupLocalStream}
          remoteStreams={groupRemoteStreams}
          peerStatuses={groupPeerStatuses}
          cameraFacingMode={groupCameraFacingMode}
          onAccept={() =>
            joinGroupCall(groupCallState.callId, groupCallState.callType, {
              conversationName: groupCallState.conversationName,
              conversationAvatar: groupCallState.conversationAvatar,
            })
          }
          onDecline={declineGroupCall}
          onLeave={leaveGroupCall}
          onToggleAudio={toggleGroupAudio}
          onToggleVideo={toggleGroupVideo}
          onSwitchCamera={switchGroupCamera}
        />
      )}
    </div>
  );
}
