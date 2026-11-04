import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { chatService } from '../services/chat.service';
import { authService } from '../services/auth.service';
import { socket } from '../services/socket';
import {
  MessageSquare,
  Search,
  Plus,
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
  Activity,
  Smile,
  Shield,
  Loader2,
  UserPlus,
  Wifi,
  WifiOff,
  RotateCw,
  AlertTriangle,
  ArrowLeft,
  ChevronDown,
  Paperclip,
  Image as ImageIcon,
  Info,
  UserMinus,
  Download,
  Eye,
  FileText,
  File as FileIcon,
  Heart,
  MoreVertical,
  CornerDownRight,
} from 'lucide-react';

const COMMON_EMOJIS = [
  '😀', '😂', '🤣', '😊', '😍', '🥰', '😘', '😜', '😎', '🤔',
  '🤫', '😴', '🥳', '🤩', '😭', '😡', '👍', '👎', '👏', '🙌',
  '❤️', '🔥', '✨', '🎉', '🚀', '💯', '🍕', '☕', '🐱', '🐶',
];

const QUICK_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '😡'];

export default function ChatApp() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // State kết nối Socket & Trạng thái Online
  const [socketStatus, setSocketStatus] = useState(socket.connected ? 'connected' : 'connecting');
  const [onlineUserIds, setOnlineUserIds] = useState(new Set());

  // State danh sách hội thoại
  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [activeConversation, setActiveConversation] = useState(null);

  // Mobile navigation state
  const [showMobileChat, setShowMobileChat] = useState(false);

  // State tin nhắn & phân trang
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // State soạn thảo & hành động
  const [inputText, setInputText] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [sending, setSending] = useState(false);

  // State đính kèm hình ảnh & Tệp tài liệu
  const [selectedImageFile, setSelectedImageFile] = useState(null);
  const [imagePreviewUrl, setImagePreviewUrl] = useState(null);
  const [selectedDocFile, setSelectedDocFile] = useState(null);
  const [uploadingAttachment, setUploadingAttachment] = useState(false);

  // Popover & Modals
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [lightboxImage, setLightboxImage] = useState(null);
  const [reactionPopoverMsgId, setReactionPopoverMsgId] = useState(null);
  const [activeMenuMsgId, setActiveMenuMsgId] = useState(null);

  // State tìm kiếm tin nhắn trong hội thoại hiện tại (Feature 5)
  const [showSearchMessagesModal, setShowSearchMessagesModal] = useState(false);
  const [messageSearchQuery, setMessageSearchQuery] = useState('');
  const [messageSearchResults, setMessageSearchResults] = useState([]);
  const [isSearchingMessages, setIsSearchingMessages] = useState(false);

  const fileInputRef = useRef(null);
  const docInputRef = useRef(null);

  // State typing indicator
  const [typingUsers, setTypingUsers] = useState({});
  const typingTimeoutRef = useRef(null);

  // State tìm kiếm người dùng toàn hệ thống & Tạo hội thoại
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);

  // State tạo nhóm mới
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  // State quản lý thành viên nhóm
  const [showGroupModal, setShowGroupModal] = useState(false);
  const [groupSearchQuery, setGroupSearchQuery] = useState('');
  const [groupSearchResults, setGroupSearchResults] = useState([]);
  const [isAddingMember, setIsAddingMember] = useState(false);

  // Toast Notifications
  const [toasts, setToasts] = useState([]);

  const messagesEndRef = useRef(null);
  const activeConversationRef = useRef(activeConversation);
  activeConversationRef.current = activeConversation;

  const showToast = (message, type = 'info') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev, { id, message, type }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3500);
  };

  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // Cuộn mượt đến một tin nhắn cụ thể (dành cho Reply trích dẫn & Tìm kiếm)
  const scrollToMessage = (messageId) => {
    if (!messageId) return;
    const targetElement = document.getElementById(`msg-${messageId}`);
    if (targetElement) {
      targetElement.scrollIntoView({ behavior: 'smooth', block: 'center' });
      targetElement.classList.add('ring-2', 'ring-indigo-400', 'bg-indigo-950/40');
      setTimeout(() => {
        targetElement.classList.remove('ring-2', 'ring-indigo-400', 'bg-indigo-950/40');
      }, 2000);
    } else {
      showToast('Tin nhắn gốc nằm ngoài phạm vi hiển thị hiện tại.', 'info');
    }
  };

  // -------------------------------------------------------------
  // 1. Quản lý trạng thái kết nối Socket.IO & Đồng bộ sau Reconnect
  // -------------------------------------------------------------
  useEffect(() => {
    const handleConnect = () => {
      setSocketStatus('connected');
      const currentConv = activeConversationRef.current;
      if (currentConv) {
        socket.emit('conversation:join', { conversationId: currentConv._id });
        chatService.getMessages(currentConv._id, { limit: 30 }).then((res) => {
          if (res.success) {
            setMessages(res.messages.map((m) => ({ ...m, status: 'sent' })));
            setHasMoreMessages(res.hasMore);
            setNextCursor(res.nextCursor);
          }
        });
      }
    };

    const handleDisconnect = () => {
      setSocketStatus('disconnected');
    };

    const handleConnectError = () => {
      setSocketStatus('disconnected');
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('connect_error', handleConnectError);

    if (socket.connected) {
      setSocketStatus('connected');
    }

    return () => {
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('connect_error', handleConnectError);
    };
  }, []);

  // -------------------------------------------------------------
  // 2. Lắng nghe các sự kiện Realtime Socket
  // -------------------------------------------------------------
  useEffect(() => {
    const handleUsersOnline = (userIds) => {
      setOnlineUserIds(new Set(userIds));
    };

    const handleUserStatus = ({ userId, isOnline, lastSeen }) => {
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        if (isOnline) {
          next.add(userId);
        } else {
          next.delete(userId);
        }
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

    // Tin nhắn mới đến
    const handleNewMessage = ({ conversationId, message }) => {
      const currentConv = activeConversationRef.current;

      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) => {
          const isExist = prev.some(
            (m) =>
              (m._id && m._id === message._id) ||
              (message.clientTempId && m.clientTempId === message.clientTempId)
          );
          if (isExist) {
            return prev.map((m) =>
              m.clientTempId === message.clientTempId || m._id === message._id
                ? { ...message, status: 'sent' }
                : m
            );
          }
          return [...prev, { ...message, status: 'sent' }];
        });

        if (message.senderId?._id !== user?._id && message.senderId !== user?._id) {
          socket.emit('message:read', { conversationId });
          chatService.markAsRead(conversationId).catch(() => {});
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
        const isMyMsg = (message.senderId?._id || message.senderId) === user?._id;

        const updated = {
          ...found,
          lastMessageId: message,
          lastMessageAt: message.createdAt,
          unreadCount:
            isCurrentActive || isMyMsg
              ? 0
              : (found.unreadCount || 0) + 1,
        };

        const rest = prev.filter((c) => c._id !== conversationId);
        return [updated, ...rest];
      });
    };

    // Đọc tin nhắn (Read Receipt)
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
    };

    // Bày tỏ cảm xúc (Reaction Realtime)
    const handleMessageReaction = ({ messageId, reactions }) => {
      setMessages((prev) =>
        prev.map((m) => (m._id === messageId ? { ...m, reactions } : m))
      );
    };

    // Thu hồi tin nhắn cho mọi người (Recall)
    const handleMessageRecalled = ({ messageId, deletedForEveryoneAt }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv) {
        setMessages((prev) =>
          prev.map((m) =>
            m._id === messageId
              ? {
                  ...m,
                  content: 'Tin nhắn đã được thu hồi',
                  deletedForEveryoneAt,
                  attachments: [],
                }
              : m
          )
        );
      }
    };

    // Xóa tin nhắn chỉ ở phía tôi (Delete for me)
    const handleMessageDeletedForMe = ({ messageId }) => {
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
    };

    // Tin nhắn được chỉnh sửa
    const handleMessageUpdated = ({ conversationId, message }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) =>
          prev.map((m) => (m._id === message._id ? { ...message, status: 'sent' } : m))
        );
      }
    };

    // Hội thoại mới
    const handleConversationNew = (newConv) => {
      setConversations((prev) => {
        const exists = prev.some((c) => c._id === newConv._id);
        if (exists) return prev;
        return [newConv, ...prev];
      });
      showToast(`Bạn có cuộc trò chuyện mới: ${newConv.name || 'Tin nhắn mới'}`, 'success');
    };

    const handleConversationUpdated = (updatedConv) => {
      setConversations((prev) =>
        prev.map((c) => (c._id === updatedConv.conversationId || c._id === updatedConv._id ? { ...c, ...updatedConv } : c))
      );
      if (activeConversationRef.current?._id === updatedConv._id) {
        setActiveConversation((prev) => ({ ...prev, ...updatedConv }));
      }
    };

    const handleGroupMemberAdded = ({ conversationId, conversation }) => {
      setConversations((prev) =>
        prev.map((c) => (c._id === conversationId ? conversation : c))
      );
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation(conversation);
        showToast('Một hoặc nhiều thành viên mới đã gia nhập nhóm.', 'info');
      }
    };

    const handleGroupMemberRemoved = ({ conversationId, conversation }) => {
      setConversations((prev) =>
        prev.map((c) => (c._id === conversationId ? conversation : c))
      );
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation(conversation);
      }
    };

    const handleGroupRemovedYou = ({ conversationId }) => {
      setConversations((prev) => prev.filter((c) => c._id !== conversationId));
      if (activeConversationRef.current?._id === conversationId) {
        setActiveConversation(null);
        setShowMobileChat(false);
      }
      showToast('Bạn đã rời hoặc bị xóa khỏi nhóm chat này.', 'warning');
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
    socket.on('group:member-added', handleGroupMemberAdded);
    socket.on('group:member-removed', handleGroupMemberRemoved);
    socket.on('group:removed-you', handleGroupRemovedYou);
    socket.on('user:profile-updated', handleProfileUpdated);
    socket.on('typing:update', handleTypingUpdate);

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
      socket.off('group:member-added', handleGroupMemberAdded);
      socket.off('group:member-removed', handleGroupMemberRemoved);
      socket.off('group:removed-you', handleGroupRemovedYou);
      socket.off('user:profile-updated', handleProfileUpdated);
      socket.off('typing:update', handleTypingUpdate);
    };
  }, [user?._id, scrollToBottom]);

  // -------------------------------------------------------------
  // 3. Tải danh sách cuộc trò chuyện
  // -------------------------------------------------------------
  const fetchConversations = async () => {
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
  };

  useEffect(() => {
    fetchConversations();
  }, []);

  // -------------------------------------------------------------
  // 4. Chọn hội thoại & Đánh dấu đã đọc
  // -------------------------------------------------------------
  const selectConversation = (conv) => {
    if (activeConversation && activeConversation._id !== conv._id) {
      socket.emit('conversation:leave', { conversationId: activeConversation._id });
    }
    setActiveConversation(conv);
    setShowMobileChat(true);
    setTypingUsers({});
    setShowEmojiPicker(false);
    setSelectedImageFile(null);
    setImagePreviewUrl(null);
    setSelectedDocFile(null);
    setShowSearchMessagesModal(false);

    setConversations((prev) =>
      prev.map((c) => (c._id === conv._id ? { ...c, unreadCount: 0 } : c))
    );
    socket.emit('message:read', { conversationId: conv._id });
    chatService.markAsRead(conv._id).catch(() => {});
  };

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
          setMessages(data.messages.map((m) => ({ ...m, status: 'sent' })));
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
  // 5. Cursor Pagination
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
        setMessages((prev) => [...data.messages.map((m) => ({ ...m, status: 'sent' })), ...prev]);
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
  // 6. Typing & Input Change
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
  // 7. Chọn Tệp Ảnh & Tệp Tài Liệu
  // -------------------------------------------------------------
  const handleImageSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const allowed = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
    if (!allowed.includes(file.type)) {
      showToast('Chỉ chấp nhận file ảnh JPEG, PNG, WEBP hoặc GIF.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Kích thước ảnh tối đa là 5MB.', 'error');
      return;
    }

    clearSelectedDoc();
    setSelectedImageFile(file);
    setImagePreviewUrl(URL.createObjectURL(file));
  };

  const clearSelectedImage = () => {
    if (imagePreviewUrl) URL.revokeObjectURL(imagePreviewUrl);
    setSelectedImageFile(null);
    setImagePreviewUrl(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleDocSelect = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const blocked = ['.exe', '.bat', '.cmd', '.sh', '.php', '.js', '.vbs', '.msi'];
    const ext = file.name.slice(file.name.lastIndexOf('.')).toLowerCase();
    if (blocked.includes(ext)) {
      showToast(`Định dạng tệp ${ext} bị chặn vì lý do an toàn.`, 'error');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      showToast('Kích thước tệp đính kèm tối đa là 25MB.', 'error');
      return;
    }

    clearSelectedImage();
    setSelectedDocFile(file);
  };

  const clearSelectedDoc = () => {
    setSelectedDocFile(null);
    if (docInputRef.current) docInputRef.current.value = '';
  };

  const handleAddEmoji = (emoji) => {
    setInputText((prev) => prev + emoji);
  };

  // -------------------------------------------------------------
  // 8. Gửi Tin Nhắn (Text, Image, File & Reply)
  // -------------------------------------------------------------
  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    if ((!inputText.trim() && !selectedImageFile && !selectedDocFile) || !activeConversation || sending) return;

    const text = inputText.trim();

    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    socket.emit('typing:stop', { conversationId: activeConversation._id });

    // A. Chế độ Chỉnh sửa tin nhắn cũ
    if (editingMessage) {
      setSending(true);
      const messageId = editingMessage._id;

      const finishEdit = (updatedMsg) => {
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
      };

      if (socket.connected) {
        socket.emit('message:edit', { messageId, content: text }, (ack) => {
          if (ack?.success) {
            finishEdit(ack.data);
          } else {
            chatService
              .editMessage(messageId, text)
              .then((res) => {
                if (res.success) finishEdit(res.data);
              })
              .catch((err) => {
                showToast(err.response?.data?.message || 'Chỉnh sửa thất bại', 'error');
                setSending(false);
              });
          }
        });
      } else {
        chatService
          .editMessage(messageId, text)
          .then((res) => {
            if (res.success) finishEdit(res.data);
          })
          .catch((err) => {
            showToast(err.response?.data?.message || 'Chỉnh sửa thất bại', 'error');
            setSending(false);
          });
      }
      return;
    }

    // B. Gửi tin nhắn mới (Text, Ảnh hoặc Tài liệu)
    setSending(true);
    let messageType = 'text';
    let attachments = [];

    // Tải ảnh lên
    if (selectedImageFile) {
      setUploadingAttachment(true);
      try {
        const uploadRes = await chatService.uploadImage(selectedImageFile);
        if (uploadRes.success && uploadRes.data) {
          messageType = 'image';
          attachments = [
            {
              url: uploadRes.data.url,
              name: uploadRes.data.name,
              size: uploadRes.data.size,
              mimeType: uploadRes.data.mimeType,
            },
          ];
        }
      } catch (uploadErr) {
        setSending(false);
        setUploadingAttachment(false);
        showToast(uploadErr.response?.data?.message || 'Không thể tải ảnh lên máy chủ', 'error');
        return;
      }
      setUploadingAttachment(false);
    }
    // Tải tệp tài liệu lên
    else if (selectedDocFile) {
      setUploadingAttachment(true);
      try {
        const uploadRes = await chatService.uploadFile(selectedDocFile);
        if (uploadRes.success && uploadRes.data) {
          messageType = 'file';
          attachments = [
            {
              url: uploadRes.data.url,
              name: uploadRes.data.name,
              size: uploadRes.data.size,
              mimeType: uploadRes.data.mimeType,
            },
          ];
        }
      } catch (uploadErr) {
        setSending(false);
        setUploadingAttachment(false);
        showToast(uploadErr.response?.data?.message || 'Không thể tải tệp lên máy chủ', 'error');
        return;
      }
      setUploadingAttachment(false);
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
      setConversations((prev) =>
        prev.map((c) =>
          c._id === activeConversation._id
            ? { ...c, lastMessageId: serverMessage, lastMessageAt: serverMessage.createdAt }
            : c
        )
      );
      setSending(false);
    };

    const markFailed = () => {
      setMessages((prev) =>
        prev.map((m) => (m.clientTempId === clientTempId ? { ...m, status: 'failed' } : m))
      );
      setSending(false);
    };

    if (socket.connected) {
      socket.emit('message:send', payload, (ack) => {
        if (ack?.success && ack.data) {
          markSuccess(ack.data);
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

  // -------------------------------------------------------------
  // 9. Thao tác Reaction (Thả / Đổi / Hủy cảm xúc)
  // -------------------------------------------------------------
  const handleToggleReaction = async (messageId, emoji) => {
    const msg = messages.find((m) => m._id === messageId);
    if (!msg) return;

    const existingUserReaction = msg.reactions?.find(
      (r) => (r.userId?._id || r.userId).toString() === user._id.toString()
    );

    const isSameEmoji = existingUserReaction?.emoji === emoji;
    setReactionPopoverMsgId(null);

    // Nếu bấm lại vào reaction cũ -> Hủy reaction
    if (isSameEmoji) {
      if (socket.connected) {
        socket.emit('message:reaction', { messageId, emoji: null });
      } else {
        chatService.removeReaction(messageId).catch(() => {});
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
      // Thêm hoặc đổi reaction
      if (socket.connected) {
        socket.emit('message:reaction', { messageId, emoji });
      } else {
        chatService.addOrUpdateReaction(messageId, emoji).catch(() => {});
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
  // 10. Thu hồi cho mọi người (Recall) vs Xóa chỉ ở phía tôi (Delete for me)
  // -------------------------------------------------------------
  const handleRecallMessage = async (messageId) => {
    setActiveMenuMsgId(null);
    if (!window.confirm('Bạn có chắc chắn muốn thu hồi tin nhắn này đối với mọi người?')) return;

    const onRecalled = () => {
      setMessages((prev) =>
        prev.map((m) =>
          m._id === messageId
            ? { ...m, content: 'Tin nhắn đã được thu hồi', deletedForEveryoneAt: new Date().toISOString(), attachments: [] }
            : m
        )
      );
      showToast('Đã thu hồi tin nhắn đối với mọi người.', 'info');
    };

    if (socket.connected) {
      socket.emit('message:recall', { messageId }, (ack) => {
        if (ack?.success) onRecalled();
        else {
          chatService.recallMessage(messageId).then(onRecalled).catch((err) => {
            showToast(err.response?.data?.message || 'Không thể thu hồi tin nhắn', 'error');
          });
        }
      });
    } else {
      chatService.recallMessage(messageId).then(onRecalled).catch((err) => {
        showToast(err.response?.data?.message || 'Không thể thu hồi tin nhắn', 'error');
      });
    }
  };

  const handleDeleteForMe = async (messageId) => {
    setActiveMenuMsgId(null);
    if (!window.confirm('Xóa tin nhắn này ở phía bạn? Những thành viên khác vẫn nhìn thấy tin nhắn.')) return;

    const onDeletedForMe = () => {
      setMessages((prev) => prev.filter((m) => m._id !== messageId));
      showToast('Đã xóa tin nhắn ở phía bạn.', 'info');
    };

    if (socket.connected) {
      socket.emit('message:delete-me', { messageId }, (ack) => {
        if (ack?.success) onDeletedForMe();
        else {
          chatService.deleteMessageForMe(messageId).then(onDeletedForMe).catch((err) => {
            showToast(err.response?.data?.message || 'Không thể xóa tin nhắn', 'error');
          });
        }
      });
    } else {
      chatService.deleteMessageForMe(messageId).then(onDeletedForMe).catch((err) => {
        showToast(err.response?.data?.message || 'Không thể xóa tin nhắn', 'error');
      });
    }
  };

  // -------------------------------------------------------------
  // 11. Tìm kiếm tin nhắn trong cuộc trò chuyện (Feature 5)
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
    }, 300);

    return () => clearTimeout(timer);
  }, [messageSearchQuery, activeConversation]);

  // -------------------------------------------------------------
  // 12. Helper metadata & Render
  // -------------------------------------------------------------
  const getConversationMeta = (conv) => {
    if (!conv) return { name: '', avatar: '', status: '', isOnline: false };
    if (conv.type === 'group') {
      const members = conv.members || [];
      const onlineCount = members.filter((m) =>
        onlineUserIds.has((m._id || m).toString())
      ).length;

      return {
        name: conv.name,
        avatar:
          conv.avatarUrl ||
          `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(conv.name)}`,
        status: `${members.length} thành viên • ${onlineCount} trực tuyến`,
        isOnline: onlineCount > 0,
      };
    }

    const otherUser = conv.members?.find((m) => (m._id || m).toString() !== user._id.toString()) || conv.members?.[0];
    const isOnline = otherUser ? onlineUserIds.has(otherUser._id.toString()) : false;

    let statusText = 'Ngoại tuyến';
    if (isOnline) {
      statusText = 'Đang hoạt động';
    } else if (otherUser?.lastSeen) {
      const lastSeenDate = new Date(otherUser.lastSeen);
      statusText = `Hoạt động ${lastSeenDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} ${lastSeenDate.toLocaleDateString([], { day: '2-digit', month: '2-digit' })}`;
    }

    return {
      name: otherUser?.displayName || otherUser?.username || 'Người dùng',
      avatar:
        otherUser?.avatarUrl ||
        `https://api.dicebear.com/7.x/bottts/svg?seed=${otherUser?.username || 'user'}`,
      status: statusText,
      isOnline,
      otherUser,
    };
  };

  const isCurrentAdmin =
    activeConversation?.type === 'group' &&
    (activeConversation.admins || []).some(
      (a) => (a._id || a).toString() === user._id.toString()
    );

  const typingNames = Object.values(typingUsers).map((u) => u.displayName);

  return (
    <div className="h-screen w-screen bg-slate-950 text-slate-100 flex overflow-hidden selection:bg-indigo-500 selection:text-white">
      {/* Toast Notifications */}
      <div className="fixed top-4 right-4 z-50 flex flex-col gap-2 max-w-sm pointer-events-none">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto px-4 py-3 rounded-2xl text-xs font-medium shadow-2xl backdrop-blur-md border animate-in fade-in slide-in-from-top-2 duration-200 ${
              t.type === 'error'
                ? 'bg-rose-950/80 text-rose-200 border-rose-800/80 shadow-rose-950/50'
                : t.type === 'success'
                ? 'bg-emerald-950/80 text-emerald-200 border-emerald-800/80 shadow-emerald-950/50'
                : 'bg-indigo-950/80 text-indigo-200 border-indigo-800/80 shadow-indigo-950/50'
            }`}
          >
            {t.message}
          </div>
        ))}
      </div>

      {/* ============================================================== */}
      {/* SIDEBAR: Danh sách Conversations & Người dùng                  */}
      {/* ============================================================== */}
      <aside
        className={`w-full md:w-80 lg:w-96 bg-slate-900 border-r border-slate-800 flex flex-col shrink-0 transition-all duration-200 ${
          showMobileChat ? 'hidden md:flex' : 'flex'
        }`}
      >
        {/* User Header */}
        <div className="p-4 border-b border-slate-800/80 flex items-center justify-between bg-slate-900/60 backdrop-blur">
          <div
            onClick={() => navigate('/profile')}
            className="flex items-center gap-3 cursor-pointer group p-1 -m-1 rounded-xl hover:bg-slate-800/60 transition"
          >
            <div className="relative">
              <img
                src={user?.avatarUrl}
                alt={user?.displayName}
                className="w-10 h-10 rounded-full bg-slate-800 border-2 border-indigo-500/40 object-cover"
                onError={(e) => {
                  e.target.src = `https://api.dicebear.com/7.x/bottts/svg?seed=${user?.username || 'user'}`;
                }}
              />
              <span
                className={`w-3 h-3 rounded-full absolute bottom-0 right-0 border-2 border-slate-900 ${
                  socketStatus === 'connected' ? 'bg-emerald-500' : 'bg-rose-500 animate-pulse'
                }`}
                title={socketStatus === 'connected' ? 'Realtime Online' : 'Đang kết nối lại'}
              />
            </div>
            <div className="overflow-hidden">
              <h2 className="text-sm font-semibold text-white group-hover:text-indigo-400 truncate transition">
                {user?.displayName}
              </h2>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                <span className="truncate">@{user?.username}</span>
                <span>•</span>
                <span
                  className={
                    socketStatus === 'connected'
                      ? 'text-emerald-400'
                      : socketStatus === 'connecting'
                      ? 'text-amber-400'
                      : 'text-rose-400'
                  }
                >
                  {socketStatus === 'connected' ? 'Online' : 'Reconnecting...'}
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              onClick={() => setShowNewGroupModal(true)}
              title="Tạo nhóm mới"
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition"
            >
              <Users className="w-5 h-5" />
            </button>
            <button
              onClick={() => navigate('/profile')}
              title="Hồ sơ cá nhân"
              className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition"
            >
              <UserIcon className="w-5 h-5" />
            </button>
            <button
              onClick={() => navigate('/status')}
              title="Kiểm tra hệ thống"
              className="p-2 text-slate-400 hover:text-emerald-400 hover:bg-slate-800 rounded-xl transition"
            >
              <Activity className="w-5 h-5" />
            </button>
            <button
              onClick={logout}
              title="Đăng xuất"
              className="p-2 text-slate-400 hover:text-rose-400 hover:bg-slate-800 rounded-xl transition"
            >
              <LogOut className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Search Bar & New Chat Button */}
        <div className="p-3 border-b border-slate-800/80 flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Tìm bạn bè hoặc đoạn chat..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full bg-slate-800/70 border border-slate-700/60 rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500 transition"
            />
          </div>
          <button
            onClick={() => setShowSearchModal(true)}
            title="Tìm kiếm bạn bè toàn hệ thống"
            className="p-2 rounded-xl bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600 hover:text-white transition"
          >
            <UserPlus className="w-4 h-4" />
          </button>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/40">
          {loadingConversations ? (
            <div className="p-4 space-y-4">
              {[1, 2, 3, 4].map((i) => (
                <div key={i} className="flex items-center gap-3 animate-pulse">
                  <div className="w-12 h-12 rounded-full bg-slate-800" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 bg-slate-800 rounded w-1/2" />
                    <div className="h-3 bg-slate-800/60 rounded w-3/4" />
                  </div>
                </div>
              ))}
            </div>
          ) : conversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-3">
              <MessageSquare className="w-10 h-10 text-slate-700" />
              <p className="text-xs">
                Chưa có cuộc trò chuyện nào.<br />
                Nhấp nút tìm kiếm để bắt đầu kết nối bạn bè!
              </p>
            </div>
          ) : (
            conversations.map((conv) => {
              const meta = getConversationMeta(conv);
              const isActive = activeConversation?._id === conv._id;
              const lastMsg = conv.lastMessageId;
              const unread = conv.unreadCount || 0;

              return (
                <div
                  key={conv._id}
                  onClick={() => selectConversation(conv)}
                  className={`p-3.5 flex items-center gap-3 cursor-pointer transition ${
                    isActive ? 'bg-indigo-600/15 border-l-4 border-indigo-500' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <div className="relative shrink-0">
                    <img
                      src={meta.avatar}
                      alt={meta.name}
                      className="w-12 h-12 rounded-full bg-slate-800 object-cover border border-slate-700/60"
                    />
                    {meta.isOnline && (
                      <span className="w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-slate-900 absolute bottom-0 right-0" />
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <h3
                        className={`text-sm font-semibold truncate ${
                          isActive ? 'text-indigo-300' : unread > 0 ? 'text-white font-bold' : 'text-slate-200'
                        }`}
                      >
                        {meta.name}
                      </h3>
                      {conv.lastMessageAt && (
                        <span className={`text-[10px] shrink-0 ${unread > 0 ? 'text-indigo-400 font-semibold' : 'text-slate-500'}`}>
                          {new Date(conv.lastMessageAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    <div className="flex items-center justify-between gap-2">
                      <p className={`text-xs truncate ${unread > 0 ? 'text-slate-100 font-medium' : 'text-slate-400'}`}>
                        {lastMsg ? (
                          lastMsg.deletedForEveryoneAt ? (
                            <span className="italic text-slate-500">Tin nhắn đã được thu hồi</span>
                          ) : (
                            <>
                              {(lastMsg.senderId?._id || lastMsg.senderId) === user._id ? 'Bạn: ' : ''}
                              {lastMsg.type === 'image'
                                ? '📷 [Hình ảnh]'
                                : lastMsg.type === 'file'
                                ? '📎 [Tệp đính kèm]'
                                : lastMsg.content}
                            </>
                          )
                        ) : (
                          <span className="text-slate-500 italic">Chưa có tin nhắn</span>
                        )}
                      </p>
                      {unread > 0 && (
                        <span className="shrink-0 px-2 py-0.5 text-[10px] font-bold rounded-full bg-indigo-600 text-white shadow-sm shadow-indigo-600/50">
                          {unread > 99 ? '99+' : unread}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* ============================================================== */}
      {/* CHAT MAIN AREA: Header, Message List, Input Bar                */}
      {/* ============================================================== */}
      <main
        className={`flex-1 flex-col bg-slate-950 min-w-0 relative ${
          showMobileChat ? 'flex' : 'hidden md:flex'
        }`}
      >
        {activeConversation ? (
          <>
            {/* Chat Header */}
            <div className="h-16 border-b border-slate-800/80 px-4 sm:px-6 flex items-center justify-between bg-slate-900/60 backdrop-blur z-10 shrink-0">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  onClick={() => setShowMobileChat(false)}
                  className="md:hidden p-1.5 -ml-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <div className="relative shrink-0">
                  <img
                    src={getConversationMeta(activeConversation).avatar}
                    alt="Avatar"
                    className="w-10 h-10 rounded-full bg-slate-800 object-cover border border-slate-700"
                  />
                  {getConversationMeta(activeConversation).isOnline && (
                    <span className="w-3 h-3 rounded-full bg-emerald-500 border-2 border-slate-900 absolute bottom-0 right-0" />
                  )}
                </div>
                <div className="min-w-0">
                  <h2 className="text-sm font-bold text-white flex items-center gap-2 truncate">
                    {getConversationMeta(activeConversation).name}
                    {activeConversation.type === 'group' && (
                      <span className="px-1.5 py-0.5 text-[10px] rounded bg-indigo-500/20 text-indigo-300 font-normal">
                        Nhóm
                      </span>
                    )}
                  </h2>
                  <p
                    className={`text-xs truncate flex items-center gap-1.5 ${
                      getConversationMeta(activeConversation).isOnline ? 'text-emerald-400' : 'text-slate-400'
                    }`}
                  >
                    {getConversationMeta(activeConversation).isOnline && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block animate-pulse" />
                    )}
                    {getConversationMeta(activeConversation).status}
                  </p>
                </div>
              </div>

              {/* Action Buttons: Search in chat, Group info, Status */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setShowSearchMessagesModal(true)}
                  title="Tìm kiếm tin nhắn trong cuộc trò chuyện"
                  className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white transition"
                >
                  <Search className="w-4 h-4 text-indigo-400" />
                </button>

                {activeConversation.type === 'group' && (
                  <button
                    onClick={() => setShowGroupModal(true)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white text-xs font-medium border border-slate-700/80 transition"
                  >
                    <Info className="w-3.5 h-3.5 text-indigo-400" />
                    <span>Thành viên ({activeConversation.members?.length || 0})</span>
                  </button>
                )}

                <span
                  className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium border ${
                    socketStatus === 'connected'
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                      : 'bg-rose-500/10 text-rose-400 border-rose-500/20'
                  }`}
                >
                  {socketStatus === 'connected' ? (
                    <>
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                      Realtime OK
                    </>
                  ) : (
                    <>
                      <WifiOff className="w-3.5 h-3.5 animate-bounce" />
                      Mất kết nối
                    </>
                  )}
                </span>
              </div>
            </div>

            {/* Message List */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {hasMoreMessages && (
                <div className="flex justify-center pb-2">
                  <button
                    onClick={handleLoadMoreMessages}
                    disabled={loadingMore}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Đang tải tin cũ hơn...
                      </>
                    ) : (
                      'Tải các tin nhắn cũ hơn ↑'
                    )}
                  </button>
                </div>
              )}

              {loadingMessages ? (
                <div className="space-y-4 py-6">
                  {[1, 2, 3, 4].map((i) => (
                    <div
                      key={i}
                      className={`flex gap-3 animate-pulse ${i % 2 === 0 ? 'justify-end' : 'justify-start'}`}
                    >
                      {i % 2 !== 0 && <div className="w-8 h-8 rounded-full bg-slate-800" />}
                      <div className={`h-12 rounded-2xl bg-slate-800 ${i % 2 === 0 ? 'w-48' : 'w-64'}`} />
                    </div>
                  ))}
                </div>
              ) : messages.length === 0 ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-500 space-y-2">
                  <Smile className="w-12 h-12 text-slate-700" />
                  <p className="text-sm">Hãy gửi lời chào đầu tiên để bắt đầu cuộc trò chuyện!</p>
                </div>
              ) : (
                messages.map((msg) => {
                  const isMine = (msg.senderId?._id || msg.senderId) === user._id;
                  const isRecalled = !!msg.deletedForEveryoneAt;
                  const isSending = msg.status === 'sending';
                  const isFailed = msg.status === 'failed';

                  const isReadByOthers =
                    msg.readBy &&
                    msg.readBy.some((r) => (r.userId?._id || r.userId).toString() !== user._id.toString());

                  // Phân nhóm reactions theo emoji: { '❤️': [user1, user2], '👍': [user3] }
                  const groupedReactions = {};
                  (msg.reactions || []).forEach((r) => {
                    if (!groupedReactions[r.emoji]) groupedReactions[r.emoji] = [];
                    groupedReactions[r.emoji].push(r.userId);
                  });

                  const myReaction = (msg.reactions || []).find(
                    (r) => (r.userId?._id || r.userId).toString() === user._id.toString()
                  )?.emoji;

                  return (
                    <div
                      key={msg._id || msg.clientTempId}
                      id={`msg-${msg._id}`}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} group transition-colors duration-300 rounded-2xl p-1`}
                    >
                      {!isMine && activeConversation.type === 'group' && (
                        <span className="text-[11px] text-slate-400 font-medium ml-10 mb-1">
                          {msg.senderId?.displayName || msg.senderId?.username}
                        </span>
                      )}

                      <div
                        className={`flex items-end gap-2 max-w-[85%] sm:max-w-[70%] ${
                          isMine ? 'flex-row-reverse' : 'flex-row'
                        }`}
                      >
                        {!isMine && (
                          <img
                            src={msg.senderId?.avatarUrl}
                            alt=""
                            className="w-8 h-8 rounded-full bg-slate-800 object-cover shrink-0 border border-slate-700"
                          />
                        )}

                        <div className="relative">
                          {/* Bubble Container */}
                          <div
                            className={`rounded-2xl px-4 py-2.5 text-sm shadow-md transition ${
                              isMine
                                ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-br-none'
                                : 'bg-slate-800 text-slate-100 rounded-bl-none border border-slate-700/60'
                            } ${isRecalled ? 'opacity-65 italic' : ''} ${isFailed ? 'border-2 border-rose-500' : ''}`}
                          >
                            {/* Trích dẫn trả lời (Click để cuộn đến tin nhắn gốc) */}
                            {msg.replyTo && (
                              <div
                                onClick={() => scrollToMessage(msg.replyTo._id || msg.replyTo)}
                                className="mb-2 p-2 rounded-lg bg-black/25 text-xs border-l-2 border-indigo-300 text-slate-200 cursor-pointer hover:bg-black/35 transition"
                                title="Bấm để cuộn đến tin nhắn gốc"
                              >
                                <span className="font-semibold flex items-center gap-1 text-indigo-200">
                                  <CornerDownRight className="w-3 h-3" />
                                  {(msg.replyTo.senderId?._id || msg.replyTo.senderId) === user._id
                                    ? 'Bạn'
                                    : msg.replyTo.senderId?.displayName || 'Tin nhắn'}
                                  :
                                </span>
                                <span className="truncate block opacity-85 mt-0.5">
                                  {msg.replyTo.deletedForEveryoneAt
                                    ? 'Tin nhắn đã được thu hồi'
                                    : msg.replyTo.type === 'image'
                                    ? '📷 [Hình ảnh]'
                                    : msg.replyTo.type === 'file'
                                    ? '📎 [Tệp tài liệu]'
                                    : msg.replyTo.content}
                                </span>
                              </div>
                            )}

                            {/* Ảnh đính kèm */}
                            {msg.type === 'image' && msg.attachments?.length > 0 && !isRecalled && (
                              <div className="mb-2 space-y-2">
                                {msg.attachments.map((att, idx) => (
                                  <div key={idx} className="relative group/img overflow-hidden rounded-xl border border-white/10">
                                    <img
                                      src={att.url}
                                      alt={att.name || 'Image attachment'}
                                      className="max-h-72 w-auto object-cover rounded-xl cursor-pointer hover:scale-[1.02] transition duration-200"
                                      onClick={() => setLightboxImage(att.url)}
                                    />
                                    <div
                                      onClick={() => setLightboxImage(att.url)}
                                      className="absolute inset-0 bg-black/30 opacity-0 group-hover/img:opacity-100 transition flex items-center justify-center cursor-pointer"
                                    >
                                      <Eye className="w-6 h-6 text-white drop-shadow-md" />
                                    </div>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Tệp tài liệu đính kèm (Feature 4) */}
                            {msg.type === 'file' && msg.attachments?.length > 0 && !isRecalled && (
                              <div className="mb-2 space-y-1.5">
                                {msg.attachments.map((att, idx) => (
                                  <div
                                    key={idx}
                                    className="p-2.5 rounded-xl bg-slate-900/60 border border-slate-700/80 flex items-center justify-between gap-3 text-xs"
                                  >
                                    <div className="flex items-center gap-2.5 min-w-0">
                                      <div className="p-2 rounded-lg bg-indigo-600/20 text-indigo-400 shrink-0">
                                        <FileText className="w-5 h-5" />
                                      </div>
                                      <div className="min-w-0">
                                        <p className="font-semibold text-white truncate">{att.name}</p>
                                        <p className="text-[10px] text-slate-400">
                                          {(att.size / 1024).toFixed(1)} KB
                                        </p>
                                      </div>
                                    </div>
                                    <a
                                      href={att.url}
                                      download={att.name}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-indigo-300 hover:text-white transition shrink-0"
                                      title="Tải tệp về máy"
                                    >
                                      <Download className="w-4 h-4" />
                                    </a>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Nội dung văn bản */}
                            {msg.content && (
                              <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>
                            )}

                            {/* Metadata */}
                            <div
                              className={`flex items-center gap-1.5 mt-1 text-[10px] ${
                                isMine ? 'text-indigo-200 justify-end' : 'text-slate-400'
                              }`}
                            >
                              {msg.editedAt && !isRecalled && <span>(đã sửa)</span>}
                              <span>
                                {new Date(msg.createdAt).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                              </span>

                              {isMine && !isRecalled && (
                                <span title={isReadByOthers ? 'Đã xem' : 'Đã gửi'}>
                                  {isSending ? (
                                    <Loader2 className="w-3 h-3 animate-spin text-indigo-300" />
                                  ) : isFailed ? (
                                    <AlertTriangle className="w-3 h-3 text-rose-300" title="Gửi thất bại" />
                                  ) : isReadByOthers ? (
                                    <CheckCheck className="w-3.5 h-3.5 text-sky-300" />
                                  ) : (
                                    <Check className="w-3.5 h-3.5 text-indigo-300" />
                                  )}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Hiển thị danh sách Reactions dưới chân Bubble (Feature 2) */}
                          {Object.keys(groupedReactions).length > 0 && !isRecalled && (
                            <div
                              className={`flex flex-wrap items-center gap-1 mt-1 ${
                                isMine ? 'justify-end' : 'justify-start'
                              }`}
                            >
                              {Object.entries(groupedReactions).map(([emoji, userList]) => {
                                const isMyReact = emoji === myReaction;
                                return (
                                  <button
                                    key={emoji}
                                    type="button"
                                    onClick={() => handleToggleReaction(msg._id, emoji)}
                                    className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs border transition ${
                                      isMyReact
                                        ? 'bg-indigo-600/30 border-indigo-500 text-white shadow-sm'
                                        : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-700'
                                    }`}
                                    title={`${userList.length} người đã bày tỏ ${emoji}`}
                                  >
                                    <span>{emoji}</span>
                                    <span className="text-[10px] font-semibold">{userList.length}</span>
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {/* Reaction Picker Popover */}
                          {reactionPopoverMsgId === msg._id && !isRecalled && (
                            <div className="absolute -top-12 left-0 z-30 bg-slate-900 border border-slate-700 rounded-full px-2 py-1 shadow-2xl flex items-center gap-1.5 animate-in fade-in zoom-in-95">
                              {QUICK_REACTIONS.map((emoji) => (
                                <button
                                  key={emoji}
                                  type="button"
                                  onClick={() => handleToggleReaction(msg._id, emoji)}
                                  className="text-lg hover:scale-130 active:scale-95 transition transform p-1"
                                >
                                  {emoji}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => setReactionPopoverMsgId(null)}
                                className="text-slate-400 hover:text-white p-1 ml-1"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            </div>
                          )}

                          {/* Action Dropdown Menu (Recall / Delete for me / Edit / Reply) */}
                          {activeMenuMsgId === msg._id && (
                            <div className="absolute top-0 right-full mr-2 z-30 bg-slate-900 border border-slate-700 rounded-xl p-1.5 shadow-2xl w-44 space-y-1 text-xs text-slate-200">
                              <button
                                onClick={() => {
                                  setReplyingTo(msg);
                                  setActiveMenuMsgId(null);
                                }}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 flex items-center gap-2"
                              >
                                <Reply className="w-3.5 h-3.5 text-indigo-400" /> Trả lời
                              </button>
                              {isMine && !isRecalled && (
                                <button
                                  onClick={() => {
                                    setEditingMessage(msg);
                                    setInputText(msg.content);
                                    setActiveMenuMsgId(null);
                                  }}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-slate-800 flex items-center gap-2"
                                >
                                  <Edit2 className="w-3.5 h-3.5 text-amber-400" /> Chỉnh sửa
                                </button>
                              )}
                              {isMine && !isRecalled && (
                                <button
                                  onClick={() => handleRecallMessage(msg._id)}
                                  className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-950/40 text-rose-300 flex items-center gap-2"
                                >
                                  <RotateCw className="w-3.5 h-3.5 text-rose-400" /> Thu hồi mọi người
                                </button>
                              )}
                              <button
                                onClick={() => handleDeleteForMe(msg._id)}
                                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-rose-950/40 text-rose-300 flex items-center gap-2"
                              >
                                <Trash2 className="w-3.5 h-3.5 text-rose-400" /> Xóa chỉ ở phía tôi
                              </button>
                            </div>
                          )}
                        </div>

                        {/* Thử lại tin nhắn lỗi */}
                        {isFailed && (
                          <button
                            onClick={() => handleRetryMessage(msg)}
                            title="Thử gửi lại"
                            className="p-1 text-rose-400 hover:text-white hover:bg-slate-800 rounded-lg"
                          >
                            <RotateCw className="w-4 h-4" />
                          </button>
                        )}

                        {/* Hover Quick Action Buttons */}
                        {!isRecalled && !isSending && !isFailed && (
                          <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-0.5 text-slate-400">
                            {/* Nút Reaction */}
                            <button
                              type="button"
                              onClick={() =>
                                setReactionPopoverMsgId((prev) => (prev === msg._id ? null : msg._id))
                              }
                              title="Bày tỏ cảm xúc"
                              className="p-1.5 hover:text-white hover:bg-slate-800 rounded-lg transition"
                            >
                              <Smile className="w-3.5 h-3.5 text-amber-400" />
                            </button>
                            {/* Nút Reply */}
                            <button
                              type="button"
                              onClick={() => setReplyingTo(msg)}
                              title="Trả lời"
                              className="p-1.5 hover:text-white hover:bg-slate-800 rounded-lg transition"
                            >
                              <Reply className="w-3.5 h-3.5 text-indigo-400" />
                            </button>
                            {/* Menu mở rộng */}
                            <button
                              type="button"
                              onClick={() =>
                                setActiveMenuMsgId((prev) => (prev === msg._id ? null : msg._id))
                              }
                              title="Thêm thao tác"
                              className="p-1.5 hover:text-white hover:bg-slate-800 rounded-lg transition"
                            >
                              <MoreVertical className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Typing Indicator Display */}
              {typingNames.length > 0 && (
                <div className="flex items-center gap-2 text-xs text-indigo-400 italic py-1 animate-pulse">
                  <div className="flex gap-1 items-center">
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce" />
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce [animation-delay:0.2s]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-indigo-400 animate-bounce [animation-delay:0.4s]" />
                  </div>
                  <span>
                    {typingNames.length === 1
                      ? `${typingNames[0]} đang soạn tin nhắn...`
                      : `${typingNames.join(', ')} đang soạn tin nhắn...`}
                  </span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <div className="p-4 border-t border-slate-800/80 bg-slate-900/60 backdrop-blur relative">
              {/* Emoji Picker Popover */}
              {showEmojiPicker && (
                <div className="absolute bottom-20 left-4 bg-slate-900 border border-slate-700 rounded-2xl p-3 shadow-2xl z-30 w-72 max-h-56 overflow-y-auto">
                  <div className="flex items-center justify-between pb-2 border-b border-slate-800 mb-2">
                    <span className="text-xs font-semibold text-slate-300">Biểu cảm & Emojis</span>
                    <button
                      onClick={() => setShowEmojiPicker(false)}
                      className="text-slate-400 hover:text-white"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-6 gap-2 text-xl">
                    {COMMON_EMOJIS.map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => handleAddEmoji(emoji)}
                        className="p-1 hover:bg-slate-800 rounded-lg transition transform active:scale-125"
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Preview ảnh đính kèm */}
              {imagePreviewUrl && (
                <div className="mb-2 p-2.5 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <img
                      src={imagePreviewUrl}
                      alt="Preview"
                      className="w-14 h-14 rounded-xl object-cover border border-slate-600"
                    />
                    <div>
                      <p className="font-semibold text-white truncate max-w-xs">{selectedImageFile?.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {((selectedImageFile?.size || 0) / 1024).toFixed(1)} KB • Sẵn sàng gửi
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={clearSelectedImage}
                    className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded-xl"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Preview tệp tài liệu đính kèm (Feature 4) */}
              {selectedDocFile && (
                <div className="mb-2 p-2.5 rounded-2xl bg-slate-800 border border-slate-700 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-3">
                    <div className="p-3 rounded-xl bg-indigo-600/20 text-indigo-400">
                      <FileText className="w-6 h-6" />
                    </div>
                    <div>
                      <p className="font-semibold text-white truncate max-w-xs">{selectedDocFile.name}</p>
                      <p className="text-[11px] text-slate-400">
                        {((selectedDocFile.size || 0) / 1024).toFixed(1)} KB • Tệp đính kèm
                      </p>
                    </div>
                  </div>
                  <button
                    onClick={clearSelectedDoc}
                    className="p-1.5 text-slate-400 hover:text-white hover:bg-slate-700 rounded-xl"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Banner Reply (Feature 1) */}
              {replyingTo && (
                <div className="mb-2 p-2 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-between text-xs text-slate-300">
                  <div className="flex items-center gap-2 truncate">
                    <Reply className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate">
                      Đang trả lời <strong>{replyingTo.senderId?.displayName || 'Tin nhắn'}</strong>:{' '}
                      {replyingTo.type === 'image'
                        ? '📷 [Hình ảnh]'
                        : replyingTo.type === 'file'
                        ? '📎 [Tệp tài liệu]'
                        : replyingTo.content}
                    </span>
                  </div>
                  <button onClick={() => setReplyingTo(null)} className="text-slate-400 hover:text-white p-1">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Banner Edit */}
              {editingMessage && (
                <div className="mb-2 p-2 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-between text-xs text-amber-300">
                  <div className="flex items-center gap-2 truncate">
                    <Edit2 className="w-3.5 h-3.5 shrink-0" />
                    <span>Đang chỉnh sửa tin nhắn</span>
                  </div>
                  <button
                    onClick={() => {
                      setEditingMessage(null);
                      setInputText('');
                    }}
                    className="text-amber-400 hover:text-white p-1"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Input Form */}
              <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                {/* Ẩn file input ảnh */}
                <input
                  type="file"
                  ref={fileInputRef}
                  onChange={handleImageSelect}
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                />

                {/* Ẩn file input tài liệu */}
                <input
                  type="file"
                  ref={docInputRef}
                  onChange={handleDocSelect}
                  className="hidden"
                />

                {/* Nút gửi ảnh */}
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Gửi hình ảnh"
                  className="p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <ImageIcon className="w-5 h-5" />
                </button>

                {/* Nút gửi tài liệu đính kèm (Feature 4) */}
                <button
                  type="button"
                  onClick={() => docInputRef.current?.click()}
                  title="Đính kèm tệp tài liệu (PDF, Word, TXT, ZIP...)"
                  className="p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <Paperclip className="w-5 h-5" />
                </button>

                {/* Nút chọn emoji */}
                <button
                  type="button"
                  onClick={() => setShowEmojiPicker((prev) => !prev)}
                  title="Chèn biểu cảm emoji"
                  className="p-3 rounded-2xl bg-slate-800 hover:bg-slate-700 text-slate-400 hover:text-white transition"
                >
                  <Smile className="w-5 h-5" />
                </button>

                <input
                  type="text"
                  value={inputText}
                  onChange={handleInputChange}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={
                    editingMessage
                      ? 'Nhập nội dung mới...'
                      : selectedImageFile || selectedDocFile
                      ? 'Nhập lời nhắn hoặc chú thích...'
                      : 'Nhập tin nhắn (Enter để gửi)...'
                  }
                  className="flex-1 bg-slate-800/90 border border-slate-700 rounded-2xl py-3 px-4 text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                  autoFocus
                />

                <button
                  type="submit"
                  disabled={(!inputText.trim() && !selectedImageFile && !selectedDocFile) || sending}
                  className="p-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 active:scale-95 transition disabled:opacity-40"
                >
                  {sending || uploadingAttachment ? (
                    <Loader2 className="w-5 h-5 animate-spin" />
                  ) : (
                    <Send className="w-5 h-5" />
                  )}
                </button>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
            <div className="w-20 h-20 rounded-3xl bg-indigo-600/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shadow-2xl">
              <MessageSquare className="w-10 h-10" />
            </div>
            <div className="max-w-md space-y-2">
              <h2 className="text-2xl font-bold text-white">ChatWeb Real-time</h2>
              <p className="text-sm text-slate-400">
                Hệ thống nhắn tin thời gian thực với Socket.IO và cơ sở dữ liệu MongoDB đã kết nối.
                Hãy chọn một cuộc trò chuyện từ thanh bên hoặc tạo mới để bắt đầu nhắn tin!
              </p>
            </div>
            <div className="flex gap-3">
              <button
                onClick={() => setShowSearchModal(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-medium shadow-lg shadow-indigo-600/30 transition"
              >
                <UserPlus className="w-4 h-4" /> Kết nối bạn bè
              </button>
              <button
                onClick={() => setShowNewGroupModal(true)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-medium border border-slate-700 transition"
              >
                <Users className="w-4 h-4" /> Tạo nhóm chat
              </button>
            </div>
          </div>
        )}
      </main>

      {/* ============================================================== */}
      {/* DRAWER: Tìm Kiếm Tin Nhắn Trong Cuộc Trò Chuyện (Feature 5)    */}
      {/* ============================================================== */}
      {showSearchMessagesModal && activeConversation && (
        <div className="fixed inset-y-0 right-0 z-50 w-full sm:w-96 bg-slate-900 border-l border-slate-800 shadow-2xl flex flex-col">
          <div className="p-4 border-b border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-bold text-white flex items-center gap-2">
              <Search className="w-4 h-4 text-indigo-400" />
              Tìm kiếm tin nhắn
            </h3>
            <button
              onClick={() => {
                setShowSearchMessagesModal(false);
                setMessageSearchQuery('');
                setMessageSearchResults([]);
              }}
              className="text-slate-400 hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <div className="p-3 border-b border-slate-800">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={messageSearchQuery}
                onChange={(e) => setMessageSearchQuery(e.target.value)}
                placeholder="Nhập từ khóa cần tìm..."
                className="w-full bg-slate-800 border border-slate-700 rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                autoFocus
              />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-slate-800/60 p-2">
            {isSearchingMessages ? (
              <div className="py-8 text-center text-slate-500">
                <Loader2 className="w-6 h-6 animate-spin mx-auto text-indigo-500 mb-2" />
                <span className="text-xs">Đang tìm kiếm tin nhắn...</span>
              </div>
            ) : !messageSearchQuery.trim() ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Gõ từ khóa để bắt đầu tìm kiếm trong cuộc trò chuyện này.
              </div>
            ) : messageSearchResults.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-500">
                Không tìm thấy tin nhắn nào chứa "{messageSearchQuery}".
              </div>
            ) : (
              messageSearchResults.map((m) => (
                <div
                  key={m._id}
                  onClick={() => {
                    scrollToMessage(m._id);
                    setShowSearchMessagesModal(false);
                  }}
                  className="p-2.5 rounded-xl hover:bg-slate-800/80 cursor-pointer transition space-y-1"
                >
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-indigo-300">
                      {m.senderId?.displayName || m.senderId?.username}
                    </span>
                    <span className="text-slate-500">
                      {new Date(m.createdAt).toLocaleDateString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        day: '2-digit',
                        month: '2-digit',
                      })}
                    </span>
                  </div>
                  <p className="text-xs text-slate-200 line-clamp-2 leading-relaxed">
                    {m.content}
                  </p>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: Chi Tiết & Quản Lý Nhóm Chat                            */}
      {/* ============================================================== */}
      {showGroupModal && activeConversation && activeConversation.type === 'group' && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-5">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <div className="flex items-center gap-3">
                <img
                  src={activeConversation.avatarUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${activeConversation.name}`}
                  alt=""
                  className="w-12 h-12 rounded-full border border-slate-700 object-cover"
                />
                <div>
                  <h3 className="text-base font-bold text-white">{activeConversation.name}</h3>
                  <p className="text-xs text-indigo-400">{activeConversation.members?.length || 0} thành viên</p>
                </div>
              </div>
              <button onClick={() => setShowGroupModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Thêm thành viên mới */}
            {isCurrentAdmin && (
              <div className="p-3 bg-slate-800/60 rounded-2xl border border-slate-700/60 space-y-2">
                <label className="text-xs font-semibold text-slate-300 block">Thêm thành viên vào nhóm</label>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={groupSearchQuery}
                    onChange={(e) => setGroupSearchQuery(e.target.value)}
                    placeholder="Tìm tên hoặc username để thêm..."
                    className="w-full bg-slate-900 border border-slate-700 rounded-xl py-2 pl-8 pr-3 text-xs text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                  />
                </div>
                {groupSearchResults.length > 0 && (
                  <div className="max-h-36 overflow-y-auto divide-y divide-slate-800 bg-slate-900 rounded-xl border border-slate-700 p-1">
                    {groupSearchResults.map((u) => (
                      <div
                        key={u._id}
                        className="p-2 flex items-center justify-between hover:bg-slate-800/80 rounded-lg text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <img src={u.avatarUrl} alt="" className="w-6 h-6 rounded-full" />
                          <span>{u.displayName} (@{u.username})</span>
                        </div>
                        <button
                          onClick={async () => {
                            try {
                              setIsAddingMember(true);
                              const res = await chatService.addMembers(activeConversation._id, [u._id]);
                              if (res.success) {
                                setActiveConversation(res.conversation);
                                setGroupSearchQuery('');
                                setGroupSearchResults([]);
                                showToast('Đã thêm thành viên vào nhóm!', 'success');
                              }
                            } catch (err) {
                              showToast(err.response?.data?.message || 'Không thể thêm thành viên', 'error');
                            } finally {
                              setIsAddingMember(false);
                            }
                          }}
                          disabled={isAddingMember}
                          className="px-2.5 py-1 rounded bg-indigo-600 hover:bg-indigo-500 text-white font-medium text-[11px]"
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
              <h4 className="text-xs font-semibold text-slate-400 uppercase tracking-wider">
                Danh sách thành viên
              </h4>
              <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/80 rounded-2xl bg-slate-800/30 border border-slate-800 p-2">
                {(activeConversation.members || []).map((m) => {
                  const mId = (m._id || m).toString();
                  const isAdmin = (activeConversation.admins || []).some(
                    (a) => (a._id || a).toString() === mId
                  );
                  const isSelf = mId === user._id.toString();
                  const isOnline = onlineUserIds.has(mId);

                  return (
                    <div key={mId} className="py-2.5 px-2 flex items-center justify-between">
                      <div className="flex items-center gap-2.5">
                        <div className="relative">
                          <img
                            src={m.avatarUrl || `https://api.dicebear.com/7.x/bottts/svg?seed=${m.username || 'user'}`}
                            alt=""
                            className="w-9 h-9 rounded-full bg-slate-800 object-cover border border-slate-700"
                          />
                          {isOnline && (
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 border border-slate-900 absolute bottom-0 right-0" />
                          )}
                        </div>
                        <div>
                          <div className="flex items-center gap-2">
                            <span className="text-sm font-semibold text-white">
                              {m.displayName || m.username}
                            </span>
                            {isSelf && <span className="text-[10px] text-slate-400">(Bạn)</span>}
                            {isAdmin && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-300 border border-amber-500/30">
                                <Shield className="w-2.5 h-2.5" /> Quản trị viên
                              </span>
                            )}
                          </div>
                          <span className="text-[11px] text-slate-400">@{m.username}</span>
                        </div>
                      </div>

                      {isCurrentAdmin && !isSelf && (
                        <button
                          onClick={async () => {
                            if (!window.confirm('Xóa thành viên này khỏi nhóm?')) return;
                            try {
                              const res = await chatService.removeMember(activeConversation._id, mId);
                              if (res.success) {
                                setActiveConversation(res.conversation);
                                showToast('Đã xóa thành viên khỏi nhóm.', 'info');
                              }
                            } catch (err) {
                              showToast(err.response?.data?.message || 'Không thể xóa thành viên', 'error');
                            }
                          }}
                          title="Xóa thành viên khỏi nhóm"
                          className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Rời nhóm */}
            <div className="pt-3 border-t border-slate-800 flex justify-between items-center">
              <button
                type="button"
                onClick={async () => {
                  if (!window.confirm('Bạn có chắc chắn muốn rời nhóm?')) return;
                  try {
                    const res = await chatService.removeMember(activeConversation._id, user._id);
                    if (res.success) {
                      setConversations((prev) => prev.filter((c) => c._id !== activeConversation._id));
                      setActiveConversation(null);
                      setShowMobileChat(false);
                      setShowGroupModal(false);
                      showToast('Bạn đã rời nhóm thành công.', 'info');
                    }
                  } catch (err) {
                    showToast(err.response?.data?.message || 'Không thể rời nhóm', 'error');
                  }
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-rose-400 hover:text-white hover:bg-rose-950/60 rounded-xl border border-rose-800/40 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Rời khỏi nhóm
              </button>
              <button
                type="button"
                onClick={() => setShowGroupModal(false)}
                className="px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 rounded-xl transition"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: Tìm Kiếm Bạn Bè                                        */}
      {/* ============================================================== */}
      {showSearchModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Search className="w-4 h-4 text-indigo-400" /> Tìm Kiếm Người Dùng
              </h3>
              <button onClick={() => setShowSearchModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nhập tên đăng nhập, email hoặc tên hiển thị..."
                className="w-full bg-slate-800 border border-slate-700 rounded-xl py-2.5 pl-9 pr-3 text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                autoFocus
              />
            </div>

            <div className="max-h-60 overflow-y-auto divide-y divide-slate-800/60">
              {isSearching ? (
                <div className="py-6 text-center text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin mx-auto text-indigo-500 mb-2" />
                  <span className="text-xs">Đang tìm kiếm...</span>
                </div>
              ) : searchResults.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  {searchQuery.trim() ? 'Không tìm thấy người dùng nào' : 'Gõ tên để bắt đầu tìm kiếm'}
                </div>
              ) : (
                searchResults.map((u) => (
                  <div
                    key={u._id}
                    onClick={async () => {
                      try {
                        const data = await chatService.createPrivateConversation(u._id);
                        if (data.success && data.conversation) {
                          setConversations((prev) => {
                            const exists = prev.some((c) => c._id === data.conversation._id);
                            return exists ? prev : [data.conversation, ...prev];
                          });
                          selectConversation(data.conversation);
                          setShowSearchModal(false);
                          setSearchQuery('');
                        }
                      } catch (err) {
                        showToast(err.response?.data?.message || 'Không thể mở cuộc trò chuyện', 'error');
                      }
                    }}
                    className="py-3 px-2 flex items-center justify-between hover:bg-slate-800/50 rounded-xl cursor-pointer transition"
                  >
                    <div className="flex items-center gap-3">
                      <div className="relative">
                        <img
                          src={u.avatarUrl}
                          alt=""
                          className="w-10 h-10 rounded-full bg-slate-800 border border-slate-700 object-cover"
                        />
                        {onlineUserIds.has(u._id.toString()) && (
                          <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 absolute bottom-0 right-0 border border-slate-900" />
                        )}
                      </div>
                      <div>
                        <h4 className="text-sm font-semibold text-white">{u.displayName}</h4>
                        <p className="text-xs text-slate-400">@{u.username}</p>
                      </div>
                    </div>
                    <button className="px-3 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-medium transition">
                      Nhắn tin
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* MODAL: Tạo Nhóm Mới                                           */}
      {/* ============================================================== */}
      {showNewGroupModal && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-slate-900 border border-slate-800 rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-400" /> Tạo Nhóm Chat Mới
              </h3>
              <button onClick={() => setShowNewGroupModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!groupName.trim() || selectedMembers.length === 0) return;
                setCreatingGroup(true);
                try {
                  const data = await chatService.createGroupConversation(
                    groupName.trim(),
                    selectedMembers.map((m) => m._id)
                  );
                  if (data.success && data.conversation) {
                    setConversations((prev) => [data.conversation, ...prev]);
                    selectConversation(data.conversation);
                    setShowNewGroupModal(false);
                    setGroupName('');
                    setSelectedMembers([]);
                    showToast(`Đã tạo nhóm "${data.conversation.name}" thành công!`, 'success');
                  }
                } catch (err) {
                  showToast(err.response?.data?.message || 'Không thể tạo nhóm', 'error');
                } finally {
                  setCreatingGroup(false);
                }
              }}
              className="space-y-4"
            >
              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  Tên nhóm chat
                </label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="Ví dụ: Đồ án NoSQL K20..."
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-2.5 px-3 text-sm text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  required
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1.5">
                  Thêm thành viên (Đã chọn: {selectedMembers.length})
                </label>
                <input
                  type="text"
                  placeholder="Tìm bạn bè để thêm vào nhóm..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-800 border border-slate-700 rounded-xl py-2 px-3 text-xs text-white placeholder-slate-400 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />

                <div className="mt-2 max-h-40 overflow-y-auto divide-y divide-slate-800/60">
                  {searchResults.map((u) => {
                    const isSelected = selectedMembers.some((m) => m._id === u._id);
                    return (
                      <div
                        key={u._id}
                        onClick={() => {
                          if (isSelected) {
                            setSelectedMembers(selectedMembers.filter((m) => m._id !== u._id));
                          } else {
                            setSelectedMembers([...selectedMembers, u]);
                          }
                        }}
                        className="py-2 px-2 flex items-center justify-between hover:bg-slate-800/50 rounded-lg cursor-pointer transition"
                      >
                        <div className="flex items-center gap-2">
                          <img src={u.avatarUrl} alt="" className="w-8 h-8 rounded-full bg-slate-800 object-cover" />
                          <div className="text-xs">
                            <span className="font-semibold text-white block">{u.displayName}</span>
                            <span className="text-slate-400">@{u.username}</span>
                          </div>
                        </div>
                        <div
                          className={`w-5 h-5 rounded flex items-center justify-center border ${
                            isSelected ? 'bg-indigo-600 border-indigo-600 text-white' : 'border-slate-700'
                          }`}
                        >
                          {isSelected && <Check className="w-3.5 h-3.5" />}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowNewGroupModal(false)}
                  className="px-4 py-2 text-xs font-semibold text-slate-300 hover:bg-slate-800 rounded-xl transition"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={!groupName.trim() || selectedMembers.length === 0 || creatingGroup}
                  className="px-5 py-2 text-xs font-semibold bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl shadow-md transition disabled:opacity-40"
                >
                  {creatingGroup ? 'Đang tạo...' : 'Tạo Nhóm'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* LIGHTBOX: Xem Ảnh Full Size                                    */}
      {/* ============================================================== */}
      {lightboxImage && (
        <div
          onClick={() => setLightboxImage(null)}
          className="fixed inset-0 bg-black/90 backdrop-blur-md z-50 flex items-center justify-center p-4 cursor-zoom-out"
        >
          <div className="relative max-w-4xl max-h-[90vh] flex flex-col items-center" onClick={(e) => e.stopPropagation()}>
            <img
              src={lightboxImage}
              alt="Full size view"
              className="max-w-full max-h-[85vh] object-contain rounded-2xl shadow-2xl"
            />
            <div className="mt-3 flex items-center gap-3">
              <a
                href={lightboxImage}
                target="_blank"
                rel="noreferrer"
                download
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-white border border-slate-700 transition"
              >
                <Download className="w-4 h-4" /> Tải về máy
              </a>
              <button
                onClick={() => setLightboxImage(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-medium text-slate-300 hover:text-white transition"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
