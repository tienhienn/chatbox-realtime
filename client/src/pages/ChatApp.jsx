import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { chatService } from '../services/chat.service';
import { authService } from '../services/auth.service';
import {
  MessageSquare,
  Search,
  Plus,
  LogOut,
  User as UserIcon,
  Send,
  MoreVertical,
  Reply,
  Edit2,
  Trash2,
  X,
  Users,
  Check,
  Activity,
  Smile,
  Shield,
  Loader2,
  UserPlus,
} from 'lucide-react';

export default function ChatApp() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  // State quản lý danh sách cuộc trò chuyện & cuộc trò chuyện hiện tại
  const [conversations, setConversations] = useState([]);
  const [loadingConversations, setLoadingConversations] = useState(true);
  const [activeConversation, setActiveConversation] = useState(null);

  // State tin nhắn & phân trang
  const [messages, setMessages] = useState([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [hasMoreMessages, setHasMoreMessages] = useState(false);
  const [nextCursor, setNextCursor] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);

  // State nhập liệu & hành động tin nhắn
  const [inputText, setInputText] = useState('');
  const [replyingTo, setReplyingTo] = useState(null);
  const [editingMessage, setEditingMessage] = useState(null);
  const [sending, setSending] = useState(false);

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

  // Tự động cuộn xuống cuối khi có tin nhắn mới (trừ khi đang tải trang cũ)
  const scrollToBottom = (smooth = true) => {
    messagesEndRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto' });
  };

  // 1. Tải danh sách cuộc trò chuyện
  const fetchConversations = async () => {
    try {
      const data = await chatService.getConversations();
      if (data.success) {
        setConversations(data.conversations);
      }
    } catch (err) {
      console.error('Lỗi tải cuộc trò chuyện:', err);
    } finally {
      setLoadingConversations(false);
    }
  };

  useEffect(() => {
    fetchConversations();
  }, []);

  // 2. Tải tin nhắn khi chuyển cuộc trò chuyện
  useEffect(() => {
    if (!activeConversation) return;

    let isMounted = true;
    setLoadingMessages(true);
    setReplyingTo(null);
    setEditingMessage(null);

    chatService
      .getMessages(activeConversation._id, { limit: 30 })
      .then((data) => {
        if (isMounted && data.success) {
          setMessages(data.messages);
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
  }, [activeConversation?._id]);

  // 3. Tải tin nhắn cũ hơn (Cursor Pagination)
  const handleLoadMoreMessages = async () => {
    if (!activeConversation || !nextCursor || loadingMore) return;
    setLoadingMore(true);
    try {
      const data = await chatService.getMessages(activeConversation._id, {
        limit: 20,
        cursor: nextCursor,
      });
      if (data.success) {
        setMessages((prev) => [...data.messages, ...prev]);
        setHasMoreMessages(data.hasMore);
        setNextCursor(data.nextCursor);
      }
    } catch (err) {
      console.error('Lỗi tải thêm tin nhắn:', err);
    } finally {
      setLoadingMore(false);
    }
  };

  // 4. Tìm kiếm người dùng
  useEffect(() => {
    if (!searchQuery.trim()) {
      setSearchResults([]);
      return;
    }

    const timer = setTimeout(async () => {
      setIsSearching(true);
      try {
        const data = await authService.searchUsers(searchQuery.trim());
        if (data.success) {
          setSearchResults(data.users);
        }
      } catch (err) {
        console.error('Lỗi tìm kiếm:', err);
      } finally {
        setIsSearching(false);
      }
    }, 300);

    return () => clearTimeout(timer);
  }, [searchQuery]);

  // 5. Bắt đầu chat 1-1 với một user
  const handleStartPrivateChat = async (recipientId) => {
    try {
      const data = await chatService.createPrivateConversation(recipientId);
      if (data.success && data.conversation) {
        // Cập nhật danh sách nếu chưa có
        setConversations((prev) => {
          const exists = prev.some((c) => c._id === data.conversation._id);
          return exists ? prev : [data.conversation, ...prev];
        });
        setActiveConversation(data.conversation);
        setShowSearchModal(false);
        setSearchQuery('');
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể tạo cuộc trò chuyện');
    }
  };

  // 6. Tạo nhóm chat mới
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
        setActiveConversation(data.conversation);
        setShowNewGroupModal(false);
        setGroupName('');
        setSelectedMembers([]);
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể tạo nhóm trò chuyện');
    } finally {
      setCreatingGroup(false);
    }
  };

  // 7. Gửi tin nhắn mới hoặc lưu chỉnh sửa
  const handleSendMessage = async (e) => {
    e.preventDefault();
    if (!inputText.trim() || !activeConversation || sending) return;

    const text = inputText.trim();

    // Nếu đang chỉnh sửa tin nhắn cũ
    if (editingMessage) {
      setSending(true);
      try {
        const res = await chatService.editMessage(editingMessage._id, text);
        if (res.success) {
          setMessages((prev) =>
            prev.map((m) => (m._id === editingMessage._id ? { ...m, content: text, editedAt: new Date().toISOString() } : m))
          );
          setEditingMessage(null);
          setInputText('');
        }
      } catch (err) {
        alert(err.response?.data?.message || 'Chỉnh sửa tin nhắn thất bại');
      } finally {
        setSending(false);
      }
      return;
    }

    // Gửi tin nhắn mới với cơ chế idempotent (clientTempId)
    const clientTempId = `msg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    setSending(true);

    try {
      const res = await chatService.sendMessage(activeConversation._id, {
        content: text,
        type: 'text',
        replyTo: replyingTo?._id || null,
        clientTempId,
      });

      if (res.success && res.data) {
        setMessages((prev) => [...prev, res.data]);
        setInputText('');
        setReplyingTo(null);

        // Cập nhật lastMessage của conversation trong sidebar
        setConversations((prev) =>
          prev.map((c) =>
            c._id === activeConversation._id
              ? { ...c, lastMessageId: res.data, lastMessageAt: res.data.createdAt }
              : c
          )
        );

        setTimeout(() => scrollToBottom(true), 50);
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Gửi tin nhắn thất bại');
    } finally {
      setSending(false);
    }
  };

  // 8. Thu hồi / Xóa tin nhắn (Soft Delete)
  const handleDeleteMessage = async (messageId) => {
    if (!window.confirm('Bạn có chắc chắn muốn thu hồi tin nhắn này?')) return;
    try {
      const res = await chatService.deleteMessage(messageId);
      if (res.success) {
        setMessages((prev) =>
          prev.map((m) =>
            m._id === messageId
              ? { ...m, content: 'Tin nhắn này đã bị xóa', deletedForEveryoneAt: new Date().toISOString() }
              : m
          )
        );
      }
    } catch (err) {
      alert(err.response?.data?.message || 'Không thể xóa tin nhắn');
    }
  };

  // Helper hiển thị tên và avatar của cuộc trò chuyện
  const getConversationMeta = (conv) => {
    if (!conv) return { name: '', avatar: '', status: '' };
    if (conv.type === 'group') {
      return {
        name: conv.name,
        avatar: conv.avatarUrl || `https://api.dicebear.com/7.x/identicon/svg?seed=${encodeURIComponent(conv.name)}`,
        status: `${conv.members?.length || 0} thành viên`,
      };
    }
    // Private chat: lấy thông tin của người đối diện
    const otherUser = conv.members?.find((m) => m._id !== user._id) || conv.members?.[0];
    return {
      name: otherUser?.displayName || otherUser?.username || 'Người dùng',
      avatar: otherUser?.avatarUrl || `https://api.dicebear.com/7.x/bottts/svg?seed=${otherUser?.username || 'user'}`,
      status: otherUser?.lastSeen ? `Truy cập: ${new Date(otherUser.lastSeen).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : 'Ngoại tuyến',
    };
  };

  return (
    <div className="h-screen w-screen bg-slate-950 text-slate-100 flex overflow-hidden">
      {/* ============================================================== */}
      {/* SIDEBAR: Danh sách Conversations & Người dùng                  */}
      {/* ============================================================== */}
      <aside className="w-80 sm:w-96 bg-slate-900 border-r border-slate-800 flex flex-col shrink-0">
        {/* User Header */}
        <div className="p-4 border-b border-slate-800/80 flex items-center justify-between bg-slate-900/50 backdrop-blur">
          <div
            onClick={() => navigate('/profile')}
            className="flex items-center gap-3 cursor-pointer group p-1 -m-1 rounded-xl hover:bg-slate-800/60 transition"
          >
            <img
              src={user?.avatarUrl}
              alt={user?.displayName}
              className="w-10 h-10 rounded-full bg-slate-800 border-2 border-indigo-500/40 object-cover"
              onError={(e) => {
                e.target.src = `https://api.dicebear.com/7.x/bottts/svg?seed=${user?.username || 'user'}`;
              }}
            />
            <div className="overflow-hidden">
              <h2 className="text-sm font-semibold text-white group-hover:text-indigo-400 truncate transition">
                {user?.displayName}
              </h2>
              <p className="text-xs text-slate-400 truncate">@{user?.username}</p>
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
              title="Trạng thái hệ thống"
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
            title="Tìm kiếm toàn hệ thống"
            className="p-2 rounded-xl bg-indigo-600/20 text-indigo-400 hover:bg-indigo-600 hover:text-white transition"
          >
            <UserPlus className="w-4 h-4" />
          </button>
        </div>

        {/* Conversation List */}
        <div className="flex-1 overflow-y-auto divide-y divide-slate-800/40">
          {loadingConversations ? (
            <div className="flex flex-col items-center justify-center p-8 text-slate-500 gap-2">
              <Loader2 className="w-6 h-6 animate-spin text-indigo-500" />
              <span className="text-xs">Đang tải cuộc trò chuyện...</span>
            </div>
          ) : conversations.length === 0 ? (
            <div className="flex flex-col items-center justify-center p-8 text-center text-slate-500 space-y-3">
              <MessageSquare className="w-10 h-10 text-slate-700" />
              <p className="text-xs">Chưa có cuộc trò chuyện nào.<br />Bấm nút tìm kiếm phía trên để bắt đầu kết nối!</p>
            </div>
          ) : (
            conversations.map((conv) => {
              const meta = getConversationMeta(conv);
              const isActive = activeConversation?._id === conv._id;
              const lastMsg = conv.lastMessageId;

              return (
                <div
                  key={conv._id}
                  onClick={() => setActiveConversation(conv)}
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
      <main className="flex-1 flex flex-col bg-slate-950 min-w-0 relative">
        {activeConversation ? (
          <>
            {/* Chat Header */}
            <div className="h-16 border-b border-slate-800/80 px-6 flex items-center justify-between bg-slate-900/60 backdrop-blur z-10 shrink-0">
              <div className="flex items-center gap-3">
                <img
                  src={getConversationMeta(activeConversation).avatar}
                  alt="Avatar"
                  className="w-10 h-10 rounded-full bg-slate-800 object-cover border border-slate-700"
                />
                <div>
                  <h2 className="text-sm font-bold text-white">{getConversationMeta(activeConversation).name}</h2>
                  <p className="text-xs text-indigo-400">{getConversationMeta(activeConversation).status}</p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs text-slate-500 px-3 py-1 rounded-full bg-slate-800 border border-slate-700/60">
                  {activeConversation.type === 'group' ? 'Nhóm trò chuyện' : 'Chat 1-1'}
                </span>
              </div>
            </div>

            {/* Message List */}
            <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-4">
              {/* Nút tải thêm tin nhắn cũ hơn (Cursor Pagination) */}
              {hasMoreMessages && (
                <div className="flex justify-center pb-2">
                  <button
                    onClick={handleLoadMoreMessages}
                    disabled={loadingMore}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-medium bg-slate-800 hover:bg-slate-700 text-slate-300 border border-slate-700 transition"
                  >
                    {loadingMore ? (
                      <>
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        Đang tải thêm tin nhắn...
                      </>
                    ) : (
                      'Tải các tin nhắn cũ hơn ↑'
                    )}
                  </button>
                </div>
              )}

              {loadingMessages ? (
                <div className="flex justify-center items-center h-48">
                  <Loader2 className="w-8 h-8 animate-spin text-indigo-500" />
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

                  return (
                    <div
                      key={msg._id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'} group`}
                    >
                      {/* Tên người gửi nếu là nhóm và không phải của mình */}
                      {!isMine && activeConversation.type === 'group' && (
                        <span className="text-[11px] text-slate-400 font-medium ml-10 mb-1">
                          {msg.senderId?.displayName || msg.senderId?.username}
                        </span>
                      )}

                      <div className={`flex items-end gap-2 max-w-[85%] sm:max-w-[70%] ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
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
                          className={`relative rounded-2xl px-4 py-2.5 text-sm shadow-md ${
                            isMine
                              ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white rounded-br-none'
                              : 'bg-slate-800 text-slate-100 rounded-bl-none border border-slate-700/60'
                          } ${isDeleted ? 'opacity-60 italic' : ''}`}
                        >
                          {/* Trích dẫn tin nhắn trả lời (replyTo) */}
                          {msg.replyTo && (
                            <div className="mb-2 p-2 rounded-lg bg-black/20 text-xs border-l-2 border-indigo-400 text-slate-300">
                              <span className="font-semibold block text-indigo-200">
                                {msg.replyTo.senderId?._id === user._id ? 'Bạn' : msg.replyTo.senderId?.displayName || 'Tin nhắn'}:
                              </span>
                              <span className="truncate block opacity-80">{msg.replyTo.content}</span>
                            </div>
                          )}

                          {/* Nội dung tin nhắn */}
                          <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.content}</p>

                          {/* Metadata: Thời gian, Đã sửa */}
                          <div className={`flex items-center gap-1.5 mt-1 text-[10px] ${isMine ? 'text-indigo-200 justify-end' : 'text-slate-400'}`}>
                            {msg.editedAt && !isDeleted && <span>(đã sửa)</span>}
                            <span>
                              {new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                            </span>
                          </div>
                        </div>

                        {/* Action buttons (Reply, Edit, Delete) */}
                        {!isDeleted && (
                          <div className="opacity-0 group-hover:opacity-100 transition flex items-center gap-1 text-slate-400">
                            <button
                              onClick={() => setReplyingTo(msg)}
                              title="Trả lời"
                              className="p-1 hover:text-white hover:bg-slate-800 rounded-lg"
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
                                  title="Chỉnh sửa"
                                  className="p-1 hover:text-white hover:bg-slate-800 rounded-lg"
                                >
                                  <Edit2 className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  onClick={() => handleDeleteMessage(msg._id)}
                                  title="Thu hồi tin nhắn"
                                  className="p-1 hover:text-rose-400 hover:bg-slate-800 rounded-lg"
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
              <div ref={messagesEndRef} />
            </div>

            {/* Input Bar */}
            <div className="p-4 border-t border-slate-800/80 bg-slate-900/60 backdrop-blur">
              {/* Banner khi đang Reply */}
              {replyingTo && (
                <div className="mb-2 p-2 rounded-xl bg-slate-800 border border-slate-700 flex items-center justify-between text-xs text-slate-300">
                  <div className="flex items-center gap-2 truncate">
                    <Reply className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                    <span>
                      Đang trả lời <strong>{replyingTo.senderId?.displayName || 'Tin nhắn'}</strong>: {replyingTo.content}
                    </span>
                  </div>
                  <button onClick={() => setReplyingTo(null)} className="text-slate-400 hover:text-white">
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              {/* Banner khi đang Chỉnh sửa */}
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
                    className="text-amber-400 hover:text-white"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <form onSubmit={handleSendMessage} className="flex items-center gap-2">
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder={editingMessage ? 'Nhập nội dung mới...' : 'Nhập tin nhắn (Enter để gửi)...'}
                  className="flex-1 bg-slate-800/90 border border-slate-700 rounded-2xl py-3 px-4 text-sm text-white placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 transition"
                  disabled={sending}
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
          /* Màn hình chờ khi chưa chọn cuộc trò chuyện nào */
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-6">
            <div className="w-20 h-20 rounded-3xl bg-indigo-600/10 border border-indigo-500/20 flex items-center justify-center text-indigo-400 shadow-2xl">
              <MessageSquare className="w-10 h-10" />
            </div>
            <div className="max-w-md space-y-2">
              <h2 className="text-2xl font-bold text-white">Chào mừng đến với ChatWeb</h2>
              <p className="text-sm text-slate-400">
                Hệ thống cơ sở dữ liệu MongoDB NoSQL đã sẵn sàng. Bạn có thể tìm kiếm người dùng để bắt đầu trò chuyện hoặc tạo một nhóm mới.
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
      {/* MODAL: Tìm kiếm người dùng toàn hệ thống                       */}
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

