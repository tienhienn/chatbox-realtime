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
} from 'lucide-react';

export default function ChatApp() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // State kết nối Socket
  const [socketStatus, setSocketStatus] = useState(socket.connected ? 'connected' : 'connecting');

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

  // State typing indicator
  const [typingUsers, setTypingUsers] = useState({}); // { [userId]: { displayName, timeout } }
  const typingTimeoutRef = useRef(null);

  // State tìm kiếm người dùng toàn hệ thống
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState([]);
  const [isSearching, setIsSearching] = useState(false);
  const [showSearchModal, setShowSearchModal] = useState(false);

  // State tạo nhóm mới
  const [showNewGroupModal, setShowNewGroupModal] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedMembers, setSelectedMembers] = useState([]);
  const [creatingGroup, setCreatingGroup] = useState(false);

  const messagesEndRef = useRef(null);
  const activeConversationRef = useRef(activeConversation);
  activeConversationRef.current = activeConversation;

  // Cuộn xuống tin nhắn mới nhất
  const scrollToBottom = useCallback((smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  }, []);

  // -------------------------------------------------------------
  // 1. Quản lý trạng thái kết nối Socket.IO & Đồng bộ sau Reconnect
  // -------------------------------------------------------------
  useEffect(() => {
    const handleConnect = () => {
      setSocketStatus('connected');
      // Nếu đang mở một cuộc trò chuyện, join lại room và đồng bộ tin nhắn
      const currentConv = activeConversationRef.current;
      if (currentConv) {
        socket.emit('conversation:join', { conversationId: currentConv._id });
        // Tải lại 30 tin mới nhất để chống mất tin nhắn trong lúc ngắt kết nối
        chatService.getMessages(currentConv._id, { limit: 30 }).then((res) => {
          if (res.success) {
            setMessages(res.messages);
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
  // 2. Lắng nghe các sự kiện Realtime từ Server
  // -------------------------------------------------------------
  useEffect(() => {
    // A. Tin nhắn mới được gửi đến
    const handleNewMessage = ({ conversationId, message }) => {
      const currentConv = activeConversationRef.current;

      // Nếu đang xem cuộc trò chuyện này -> cập nhật message list
      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) => {
          // Khử trùng lặp theo _id hoặc clientTempId (tránh duplicate render)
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

        setTimeout(() => scrollToBottom(true), 60);
      }

      // Luôn cập nhật conversation trong sidebar và đưa lên đầu
      setConversations((prev) => {
        const found = prev.find((c) => c._id === conversationId);
        if (!found) {
          // Nếu là hội thoại mới hoàn toàn, tải lại danh sách
          fetchConversations();
          return prev;
        }
        const updated = {
          ...found,
          lastMessageId: message,
          lastMessageAt: message.createdAt,
        };
        const rest = prev.filter((c) => c._id !== conversationId);
        return [updated, ...rest];
      });
    };

    // B. Tin nhắn được chỉnh sửa
    const handleMessageUpdated = ({ conversationId, message }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) => prev.map((m) => (m._id === message._id ? { ...message, status: 'sent' } : m)));
      }
    };

    // C. Tin nhắn bị thu hồi (Soft delete)
    const handleMessageDeleted = ({ conversationId, messageId, deletedForEveryoneAt }) => {
      const currentConv = activeConversationRef.current;
      if (currentConv && currentConv._id === conversationId) {
        setMessages((prev) =>
          prev.map((m) =>
            m._id === messageId
              ? {
                  ...m,
                  content: 'Tin nhắn này đã bị xóa',
                  deletedForEveryoneAt,
                  attachments: [],
                }
              : m
          )
        );
      }
    };

    // D. Danh sách hội thoại cập nhật
    const handleConversationUpdated = ({ conversationId, lastMessageId, lastMessageAt }) => {
      setConversations((prev) => {
        const target = prev.find((c) => c._id === conversationId);
        if (!target) return prev;
        const updated = { ...target, lastMessageId, lastMessageAt };
        const others = prev.filter((c) => c._id !== conversationId);
        return [updated, ...others];
      });
    };

    // E. Trạng thái soạn tin nhắn (Typing indicator)
    const handleTypingUpdate = ({ conversationId, userId, displayName, isTyping }) => {
      const currentConv = activeConversationRef.current;
      if (!currentConv || currentConv._id !== conversationId) return;
      if (userId === user?._id) return; // Không hiển thị chính mình đang gõ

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

    socket.on('message:new', handleNewMessage);
    socket.on('message:updated', handleMessageUpdated);
    socket.on('message:deleted', handleMessageDeleted);
    socket.on('conversation:updated', handleConversationUpdated);
    socket.on('typing:update', handleTypingUpdate);

    return () => {
      socket.off('message:new', handleNewMessage);
      socket.off('message:updated', handleMessageUpdated);
      socket.off('message:deleted', handleMessageDeleted);
      socket.off('conversation:updated', handleConversationUpdated);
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
  // 4. Gia nhập/Rời room khi thay đổi Active Conversation
  // -------------------------------------------------------------
  const selectConversation = (conv) => {
    if (activeConversation && activeConversation._id !== conv._id) {
      socket.emit('conversation:leave', { conversationId: activeConversation._id });
    }
    setActiveConversation(conv);
    setShowMobileChat(true);
    setTypingUsers({});
  };

  useEffect(() => {
    if (!activeConversation) return;

    let isMounted = true;
    setLoadingMessages(true);
    setReplyingTo(null);
    setEditingMessage(null);

    // Báo cho Socket Server biết client gia nhập room
    socket.emit('conversation:join', { conversationId: activeConversation._id }, (res) => {
      if (res?.error) {
        console.warn('Lỗi gia nhập room:', res.error);
      }
    });

    // Lấy 30 tin nhắn mới nhất từ MongoDB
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
  // 5. Tải tin nhắn cũ hơn bằng Cursor Pagination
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
  // 6. Xử lý gõ phím & Phát sự kiện Typing
  // -------------------------------------------------------------
  const handleInputChange = (e) => {
    const val = e.target.value;
    setInputText(val);

    if (!activeConversation) return;

    // Phát sự kiện bắt đầu gõ
    socket.emit('typing:start', { conversationId: activeConversation._id });

    // Debounce ngừng gõ sau 2.5 giây không bấm phím
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = setTimeout(() => {
      socket.emit('typing:stop', { conversationId: activeConversation._id });
    }, 2500);
  };

  // -------------------------------------------------------------
  // 7. Gửi tin nhắn Real-time (Socket.IO có Ack & Fallback REST)
  // -------------------------------------------------------------
  const handleSendMessage = async (e) => {
    if (e) e.preventDefault();
    if (!inputText.trim() || !activeConversation || sending) return;

    const text = inputText.trim();

    // Dừng typing indicator ngay khi bấm gửi
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    socket.emit('typing:stop', { conversationId: activeConversation._id });

    // A. Nếu đang trong chế độ Chỉnh sửa tin nhắn cũ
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
            // Fallback REST nếu socket ack thất bại
            chatService
              .editMessage(messageId, text)
              .then((res) => {
                if (res.success) finishEdit(res.data);
              })
              .catch((err) => {
                alert(err.response?.data?.message || 'Chỉnh sửa thất bại');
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
            alert(err.response?.data?.message || 'Chỉnh sửa thất bại');
            setSending(false);
          });
      }
      return;
    }

    // B. Gửi tin nhắn mới với Optimistic UI & Idempotency Key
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
      type: 'text',
      replyTo: replyingTo || null,
      createdAt: new Date().toISOString(),
      status: 'sending', // sending | sent | failed
    };

    // Hiển thị ngay lên màn hình người gửi (Optimistic)
    setMessages((prev) => [...prev, optimisticMessage]);
    setInputText('');
    setReplyingTo(null);
    setTimeout(() => scrollToBottom(true), 30);

    const payload = {
      conversationId: activeConversation._id,
      content: text,
      type: 'text',
      replyTo: replyingTo?._id || null,
      clientTempId,
    };

    // Hàm cập nhật trạng thái tin nhắn sau khi lưu DB thành công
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
    };

    // Hàm đánh dấu tin nhắn thất bại nếu gặp lỗi mạng
    const markFailed = () => {
      setMessages((prev) =>
        prev.map((m) => (m.clientTempId === clientTempId ? { ...m, status: 'failed' } : m))
      );
    };

    // Ưu tiên gửi qua Socket.IO có Acknowledgement xác nhận
    if (socket.connected) {
      socket.emit('message:send', payload, (ack) => {
        if (ack?.success && ack.data) {
          markSuccess(ack.data);
        } else {
          // Thử lại qua REST API nếu Socket từ chối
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
      // Socket chưa kết nối -> gửi qua REST API
      chatService
        .sendMessage(activeConversation._id, payload)
        .then((res) => {
          if (res.success && res.data) markSuccess(res.data);
          else markFailed();
        })
        .catch(markFailed);
    }
  };

  // Thử gửi lại tin nhắn bị lỗi
  const handleRetryMessage = (failedMsg) => {
    setMessages((prev) =>
      prev.map((m) => (m.clientTempId === failedMsg.clientTempId ? { ...m, status: 'sending' } : m))
    );

    const payload = {
      conversationId: failedMsg.conversationId,
      content: failedMsg.content,
      type: failedMsg.type || 'text',
      replyTo: failedMsg.replyTo?._id || null,
      clientTempId: failedMsg.clientTempId, // Giữ nguyên clientTempId chống tạo trùng
    };

    const onSuccess = (serverMessage) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.clientTempId === failedMsg.clientTempId ? { ...serverMessage, status: 'sent' } : m
        )
      );
    };

    const onError = () => {
      setMessages((prev) =>
        prev.map((m) => (m.clientTempId === failedMsg.clientTempId ? { ...m, status: 'failed' } : m))
      );
    };

    if (socket.connected) {
      socket.emit('message:send', payload, (ack) => {
        if (ack?.success && ack.data) onSuccess(ack.data);
        else onError();
      });
    } else {
      chatService
        .sendMessage(failedMsg.conversationId, payload)
        .then((res) => (res.success ? onSuccess(res.data) : onError()))
        .catch(onError);
    }
  };

  // -------------------------------------------------------------
  // 8. Thu hồi / Xóa tin nhắn (Soft Delete)
  // -------------------------------------------------------------
  const handleDeleteMessage = (messageId) => {
    if (!window.confirm('Bạn có chắc chắn muốn thu hồi tin nhắn này đối với mọi người?')) return;

    const onDeleted = () => {
      setMessages((prev) =>
        prev.map((m) =>
          m._id === messageId
            ? { ...m, content: 'Tin nhắn này đã bị xóa', deletedForEveryoneAt: new Date().toISOString() }
            : m
        )
      );
    };

    if (socket.connected) {
      socket.emit('message:delete', { messageId }, (ack) => {
        if (ack?.success) onDeleted();
        else {
          chatService.deleteMessage(messageId).then(onDeleted).catch((err) => {
            alert(err.response?.data?.message || 'Không thể xóa tin nhắn');
          });
        }
      });
    } else {
      chatService.deleteMessage(messageId).then(onDeleted).catch((err) => {
        alert(err.response?.data?.message || 'Không thể xóa tin nhắn');
      });
    }
  };

  // -------------------------------------------------------------
  // 9. Tìm kiếm người dùng & Bắt đầu Chat
  // -------------------------------------------------------------
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const data = await authService.searchUsers(searchQuery.trim());
        if (data.success) setSearchResults(data.users);
      } catch (err) {
        console.error('Lỗi tìm kiếm:', err);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  const handleStartPrivateChat = async (recipientId) => {
    try {
      const data = await chatService.createPrivateConversation(recipientId);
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
      alert(err.response?.data?.message || 'Không thể mở cuộc trò chuyện');
    }
  };

  const handleCreateGroup = async (e) => {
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
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể tạo nhóm');
    } finally {
      setCreatingGroup(false);
    }
  };

  // Helper metadata
  const getConversationMeta = (conv) => {
    if (!conv) return { name: '', avatar: '', status: '' };
    if (conv.type === 'group') {
      return {
        name: conv.name,
        avatar: conv.avatarUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(conv.name)}`,
        status: `${conv.members?.length || 0} thành viên`,
      };
    }
    const otherUser = conv.members?.find((m) => m._id !== user._id) || conv.members?.[0];
    return {
      name: otherUser?.displayName || otherUser?.username || 'Người dùng',
      avatar: otherUser?.avatarUrl || `https://api.dicebear.com/7.x/bottts/svg?seed=${otherUser?.username || 'user'}`,
      status: otherUser?.lastSeen
        ? `Truy cập: ${new Date(otherUser.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`
        : 'Ngoại tuyến',
    };
  };

  // Danh sách những người đang gõ trong cuộc trò chuyện hiện tại
  const typingNames = Object.values(typingUsers).map((u) => u.displayName);

  return (
    <div className="h-screen w-screen bg-slate-950 text-slate-100 flex overflow-hidden selection:bg-indigo-500 selection:text-white">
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

        {/* Search Instant Results (khi gõ ở thanh tìm kiếm) */}
        {searchQuery.trim() && searchResults.length > 0 && (
          <div className="bg-slate-800/90 border-b border-slate-700 p-2 max-h-48 overflow-y-auto divide-y divide-slate-700/50">
            <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider px-2 block mb-1">
              Kết quả tìm kiếm ({searchResults.length})
            </span>
            {searchResults.map((u) => (
              <div
                key={u._id}
                onClick={() => handleStartPrivateChat(u._id)}
                className="py-1.5 px-2 flex items-center justify-between hover:bg-slate-700/60 rounded-lg cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <img src={u.avatarUrl} alt="" className="w-7 h-7 rounded-full bg-slate-900" />
                  <div className="text-xs">
                    <p className="font-semibold text-white">{u.displayName}</p>
                    <p className="text-[10px] text-slate-400">@{u.username}</p>
                  </div>
                </div>
                <span className="text-[10px] text-indigo-400 font-medium">Nhắn tin</span>
              </div>
            ))}
          </div>
        )}

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/40">
          {loadingConversations ? (
            /* Loading Skeleton */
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

              return (
                <div
                  key={conv._id}
                  onClick={() => selectConversation(conv)}
                  className={`p-3.5 flex items-center gap-3 cursor-pointer transition ${
                    isActive ? 'bg-indigo-600/15 border-l-4 border-indigo-500' : 'hover:bg-slate-800/40'
                  }`}
                >
                  <img
                    src={meta.avatar}
                    alt={meta.name}
                    className="w-12 h-12 rounded-full bg-slate-800 object-cover shrink-0 border border-slate-700/60"
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-1">
                      <h3 className={`text-sm font-semibold truncate ${isActive ? 'text-indigo-300' : 'text-white'}`}>
                        {meta.name}
                      </h3>
                      {conv.lastMessageAt && (
                        <span className="text-[10px] text-slate-500 shrink-0">
                          {new Date(conv.lastMessageAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-slate-400 truncate">
                      {lastMsg ? (
                        lastMsg.deletedForEveryoneAt ? (
                          <span className="italic text-slate-500">Tin nhắn đã bị thu hồi</span>
                        ) : (
                          `${lastMsg.senderId?._id === user._id ? 'Bạn: ' : ''}${lastMsg.content}`
                        )
                      ) : (
                        <span className="text-slate-500 italic">Chưa có tin nhắn</span>
                      )}
                    </p>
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
              <div className="flex items-center gap-3">
                {/* Nút quay lại danh sách trên mobile */}
                <button
                  onClick={() => setShowMobileChat(false)}
                  className="md:hidden p-1.5 -ml-1 text-slate-400 hover:text-white rounded-lg hover:bg-slate-800"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>

                <img
                  src={getConversationMeta(activeConversation).avatar}
                  alt="Avatar"
                  className="w-10 h-10 rounded-full bg-slate-800 object-cover border border-slate-700"
                />
                <div>
                  <h2 className="text-sm font-bold text-white flex items-center gap-2">
                    {getConversationMeta(activeConversation).name}
                  </h2>
                  <p className="text-xs text-indigo-400">{getConversationMeta(activeConversation).status}</p>
                </div>
              </div>

              {/* Status & Socket Indicator */}
              <div className="flex items-center gap-2">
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
              {/* Nút tải thêm tin nhắn cũ (Cursor Pagination) */}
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
                /* Loading Skeleton cho Messages */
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
                  const isMine = msg.senderId?._id === user._id;
                  const isDeleted = !!msg.deletedForEveryoneAt;
                  const isSending = msg.status === 'sending';
                  const isFailed = msg.status === 'failed';

                  return (
                    <div
                      key={msg._id || msg.clientTempId}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} group`}
                    >
                      {/* Tên người gửi nếu là nhóm chat */}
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
                        {/* Avatar */}
                        {!isMine && (
                          <img
                            src={msg.senderId?.avatarUrl}
                            alt=""
                            className="w-8 h-8 rounded-full bg-slate-800 object-cover shrink-0 border border-slate-700"
                          />
                        )}

                        {/* Bubble */}
                        <div
                          className={`relative rounded-2xl px-4 py-2.5 text-sm shadow-md transition ${
                            isMine
                              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-br-none'
                              : 'bg-slate-800 text-slate-100 rounded-bl-none border border-slate-700/60'
                          } ${isDeleted ? 'opacity-60 italic' : ''} ${isFailed ? 'border-2 border-rose-500' : ''}`}
                        >
                          {/* Trích dẫn trả lời (replyTo) */}
                          {msg.replyTo && (
                            <div className="mb-2 p-2 rounded-lg bg-black/25 text-xs border-l-2 border-indigo-300 text-slate-200">
                              <span className="font-semibold block text-indigo-200">
                                {msg.replyTo.senderId?._id === user._id
                                  ? 'Bạn'
                                  : msg.replyTo.senderId?.displayName || 'Tin nhắn'}
                                :
                              </span>
                              <span className="truncate block opacity-80">{msg.replyTo.content}</span>
                            </div>
                          )}

                          {/* Nội dung tin nhắn */}
                          <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>

                          {/* Metadata: Thời gian, Đã sửa, Trạng thái gửi */}
                          <div
                            className={`flex items-center gap-1.5 mt-1 text-[10px] ${
                              isMine ? 'text-indigo-200 justify-end' : 'text-slate-400'
                            }`}
                          >
                            {msg.editedAt && !isDeleted && <span>(đã sửa)</span>}
                            <span>
                              {new Date(msg.createdAt).toLocaleTimeString([], {
                                hour: '2-digit',
                                minute: '2-digit',
                              })}
                            </span>

                            {/* Biểu tượng trạng thái sending/sent/failed */}
                            {isMine && !isDeleted && (
                              <span>
                                {isSending ? (
                                  <Loader2 className="w-3 h-3 animate-spin text-indigo-300" />
                                ) : isFailed ? (
                                  <AlertTriangle className="w-3 h-3 text-rose-300" title="Gửi thất bại" />
                                ) : (
                                  <CheckCheck className="w-3.5 h-3.5 text-emerald-300" />
                                )}
                              </span>
                            )}
                          </div>
                        </div>

                        {/* Thử lại nếu gửi thất bại */}
                        {isFailed && (
                          <button
                            onClick={() => handleRetryMessage(msg)}
                            title="Thử gửi lại"
                            className="p-1 text-rose-400 hover:text-white hover:bg-slate-800 rounded-lg"
                          >
                            <RotateCw className="w-4 h-4" />
                          </button>
                        )}

                        {/* Menu hành động (Reply, Sửa, Thu hồi) */}
                        {!isDeleted && !isSending && !isFailed && (
                          <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-1 text-slate-400">
                            <button
                              onClick={() => setReplyingTo(msg)}
                              title="Trả lời"
                              className="p-1 hover:text-white hover:bg-slate-800 rounded-lg transition"
                            >
                              <Reply className="w-3.5 h-3.5" />
                            </button>
                            {isMine && (
                              <>
                                <button
                                  onClick={() => {
                                    setEditingMessage(msg);
                                    setInputText(msg.content);
                                  }}
                                  title="Chỉnh sửa tin nhắn"
                                  className="p-1 hover:text-white hover:bg-slate-800 rounded-lg transition"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDeleteMessage(msg._id)}
                                  title="Thu hồi tin nhắn"
                                  className="p-1 hover:text-rose-400 hover:bg-slate-800 rounded-lg transition"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </>
                            )}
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
            <div className="p-4 border-t border-slate-800/80 bg-slate-900/60 backdrop-blur">
              {/* Banner Reply */}
              {replyingTo && (
                <div className="mb-2 p-2 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-between text-xs text-slate-300">
                  <div className="flex items-center gap-2 truncate">
                    <Reply className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span className="truncate">
                      Đang trả lời <strong>{replyingTo.senderId?.displayName || 'Tin nhắn'}</strong>: {replyingTo.content}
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

              <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                <input
                  type="text"
                  value={inputText}
                  onChange={handleInputChange}
                  onKeyDown={(e) => {
                    // Enter để gửi, Shift+Enter để xuống dòng (đối với textarea)
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      handleSendMessage();
                    }
                  }}
                  placeholder={
                    editingMessage
                      ? 'Nhập nội dung mới...'
                      : 'Nhập tin nhắn (Enter để gửi, Shift+Enter xuống dòng)...'
                  }
                  className="flex-1 bg-slate-800/90 border border-slate-700 rounded-2xl py-3 px-4 text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                  autoFocus
                />
                <button
                  type="submit"
                  disabled={!inputText.trim() || sending}
                  className="p-3 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white shadow-lg shadow-indigo-600/30 active:scale-95 transition disabled:opacity-40"
                >
                  {sending ? <Loader2 className="w-5 h-5 animate-spin" /> : <Send className="w-5 h-5" />}
                </button>
              </form>
            </div>
          </>
        ) : (
          /* Empty State khi chưa chọn cuộc trò chuyện */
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
      {/* MODAL: Tìm Kiếm Người Dùng Toàn Hệ Thống                       */}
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
                    onClick={() => handleStartPrivateChat(u._id)}
                    className="py-3 px-2 flex items-center justify-between hover:bg-slate-800/50 rounded-xl cursor-pointer transition"
                  >
                    <div className="flex items-center gap-3">
                      <img
                        src={u.avatarUrl}
                        alt=""
                        className="w-10 h-10 rounded-full bg-slate-800 border border-slate-700"
                      />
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
      {/* MODAL: Tạo Nhóm Trò Chuyện Mới                                */}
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

            <form onSubmit={handleCreateGroup} className="space-y-4">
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
                          <img src={u.avatarUrl} alt="" className="w-8 h-8 rounded-full bg-slate-800" />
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
    </div>
  );
}
