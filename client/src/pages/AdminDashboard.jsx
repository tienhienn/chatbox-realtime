import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/admin.service';
import { socket } from '../services/socket';
import ThemeSwitcher from '../components/ThemeSwitcher';
import AdminRealtimeClock from '../components/AdminRealtimeClock';
import ChatWebLogo from '../components/ChatWebLogo';
import Avatar from '../components/Avatar';
import { AdminConfirmModal, TrustedTesterModal } from '../components/AdminActionModal';
import {
  formatAuditLogVN,
  formatDateTimeVN,
  formatReadableDurationVN,
  AUDIT_ACTION_OPTIONS,
} from '../utils/adminAuditFormatter';
import {
  LayoutDashboard,
  Users,
  UserCheck,
  UserX,
  PhoneCall,
  Clock,
  Activity,
  ArrowLeft,
  Search,
  Lock,
  Unlock,
  Sliders,
  RefreshCw,
  AlertTriangle,
  CheckCircle2,
  FileClock,
  Server,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  BarChart3,
  Settings,
  Menu,
  X,
  Eye,
  PanelLeftClose,
  PanelLeftOpen,
  PhoneOff,
} from 'lucide-react';

const SIDEBAR_ITEMS = [
  { id: 'overview', label: 'Tổng quan', icon: LayoutDashboard },
  { id: 'users', label: 'Quản lý người dùng', icon: Users },
  { id: 'spam', label: 'Chống spam tin nhắn', icon: AlertTriangle },
  { id: 'audit', label: 'Nhật ký thao tác', icon: FileClock },
  { id: 'activity', label: 'Thống kê hoạt động', icon: BarChart3 },
  { id: 'settings', label: 'Cài đặt hệ thống', icon: Settings },
];

const VALID_SECTIONS = new Set(SIDEBAR_ITEMS.map((i) => i.id));

export default function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialSection = VALID_SECTIONS.has(searchParams.get('section'))
    ? searchParams.get('section')
    : 'overview';
  const [activeSection, setActiveSection] = useState(initialSection);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try {
      return localStorage.getItem('chatweb_admin_sidebar_collapsed') === 'true';
    } catch (_) {
      return false;
    }
  });
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('chatweb_admin_sidebar_collapsed', String(next));
      } catch (_) {}
      return next;
    });
  };

  const selectSection = (sectionId) => {
    setActiveSection(sectionId);
    setSearchParams({ section: sectionId }, { replace: true });
    setMobileDrawerOpen(false);
  };

  useEffect(() => {
    const urlSection = searchParams.get('section');
    if (urlSection && VALID_SECTIONS.has(urlSection) && urlSection !== activeSection) {
      setActiveSection(urlSection);
    }
  }, [searchParams, activeSection]);

  // Đóng mobile drawer khi nhấn Escape và khóa cuộn nền khi drawer đang mở
  useEffect(() => {
    if (!mobileDrawerOpen) return undefined;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMobileDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileDrawerOpen]);

  // Overview state
  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(true);
  const [overviewError, setOverviewError] = useState('');

  // Users state
  const [users, setUsers] = useState([]);
  const [usersPagination, setUsersPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [userSearch, setUserSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [permFilter, setPermFilter] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Spam protection state
  const [spamData, setSpamData] = useState({ flaggedUsers: [], trustedTesters: [], spamSettings: null });
  const [loadingSpam, setLoadingSpam] = useState(false);
  const [spamForm, setSpamForm] = useState(null);
  const [savingSpamSettings, setSavingSpamSettings] = useState(false);

  // Audit logs state
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditPagination, setAuditPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [expandedLogIds, setExpandedLogIds] = useState({});
  const [auditFilters, setAuditFilters] = useState({
    action: '',
    admin: '',
    target: '',
    from: '',
    to: '',
  });

  // Activity analytics state
  const [activityRange, setActivityRange] = useState('7d');
  const [activityCustomDates, setActivityCustomDates] = useState({ from: '', to: '' });
  const [activityOverview, setActivityOverview] = useState(null);
  const [activityHasData, setActivityHasData] = useState(true);
  const [activityUsers, setActivityUsers] = useState([]);
  const [activityPagination, setActivityPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [activitySearch, setActivitySearch] = useState('');
  const [loadingActivity, setLoadingActivity] = useState(false);
  const [selectedActivityUser, setSelectedActivityUser] = useState(null);
  const [loadingActivityDetail, setLoadingActivityDetail] = useState(false);

  // System Settings state
  const [sysMaxMinutesInput, setSysMaxMinutesInput] = useState(60);
  const [savingSysSettings, setSavingSysSettings] = useState(false);

  // Feedback toast
  const [feedback, setFeedback] = useState(null);
  const showFeedback = useCallback((message, type = 'success') => {
    setFeedback({ message, type });
    setTimeout(() => setFeedback(null), 4000);
  }, []);

  // Modals state (thay thế hoàn toàn hộp thoại mặc định của trình duyệt)
  const [trustedModalUser, setTrustedModalUser] = useState(null);
  const [trustedModalLoading, setTrustedModalLoading] = useState(false);
  const [trustedModalError, setTrustedModalError] = useState('');

  const [confirmModal, setConfirmModal] = useState({
    isOpen: false,
    title: '',
    description: '',
    confirmLabel: 'Xác nhận',
    tone: 'primary',
    requireReason: false,
    defaultReason: '',
    onConfirm: null,
  });
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [confirmError, setConfirmError] = useState('');

  // Modal chỉnh quyền gọi
  const [editingCallUser, setEditingCallUser] = useState(null);
  const [policyForm, setPolicyForm] = useState({
    callPermission: 'limited',
    maxCallMinutes: 5,
    dailyCallMinutes: 15,
    voiceCallEnabled: true,
    videoCallEnabled: true,
    reason: '',
  });
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [policyError, setPolicyError] = useState('');

  // Fetchers
  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    setOverviewError('');
    try {
      const data = await adminService.getOverview();
      if (data.success) {
        setOverview(data.overview);
        if (data.overview?.systemSettings?.systemMaxCallMinutes) {
          setSysMaxMinutesInput(data.overview.systemSettings.systemMaxCallMinutes);
        }
      }
    } catch (err) {
      setOverviewError(err.response?.data?.message || 'Không thể tải dữ liệu tổng quan.');
    } finally {
      setLoadingOverview(false);
    }
  }, []);

  const fetchUsers = useCallback(
    async (page = 1) => {
      setLoadingUsers(true);
      try {
        const data = await adminService.getUsers({
          search: userSearch,
          status: statusFilter,
          callPermission: permFilter,
          page,
          limit: 12,
        });
        if (data.success) {
          setUsers(data.users);
          setUsersPagination(data.pagination);
        }
      } catch (err) {
        showFeedback(err.response?.data?.message || 'Không thể tải danh sách người dùng.', 'error');
      } finally {
        setLoadingUsers(false);
      }
    },
    [userSearch, statusFilter, permFilter, showFeedback]
  );

  const fetchSpamOverview = useCallback(async () => {
    setLoadingSpam(true);
    try {
      const data = await adminService.getSpamOverview();
      if (data.success) {
        setSpamData({
          flaggedUsers: data.flaggedUsers || [],
          trustedTesters: data.trustedTesters || [],
          spamSettings: data.spamSettings || null,
        });
        if (data.spamSettings) setSpamForm(data.spamSettings);
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Không thể tải dữ liệu chống spam.', 'error');
    } finally {
      setLoadingSpam(false);
    }
  }, [showFeedback]);

  const fetchAuditLogs = useCallback(
    async (page = 1) => {
      setLoadingAudit(true);
      try {
        const data = await adminService.getAuditLogs({
          page,
          limit: 15,
          ...auditFilters,
        });
        if (data.success) {
          setAuditLogs(data.logs);
          setAuditPagination(data.pagination);
        }
      } catch (err) {
        showFeedback(err.response?.data?.message || 'Không thể tải nhật ký thao tác.', 'error');
      } finally {
        setLoadingAudit(false);
      }
    },
    [auditFilters, showFeedback]
  );

  const fetchActivityAnalytics = useCallback(
    async (page = 1) => {
      setLoadingActivity(true);
      try {
        const params = {
          range: activityRange,
          from: activityCustomDates.from,
          to: activityCustomDates.to,
        };
        const [ovRes, usersRes] = await Promise.all([
          adminService.getActivityOverview(params),
          adminService.getActivityUsers({ ...params, search: activitySearch, page, limit: 12 }),
        ]);
        if (ovRes.success) {
          setActivityOverview(ovRes.overview);
          setActivityHasData(ovRes.hasData);
        }
        if (usersRes.success) {
          setActivityUsers(usersRes.users);
          setActivityPagination(usersRes.pagination);
        }
      } catch (err) {
        showFeedback(err.response?.data?.message || 'Không thể tải thống kê hoạt động.', 'error');
      } finally {
        setLoadingActivity(false);
      }
    },
    [activityRange, activityCustomDates, activitySearch, showFeedback]
  );

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    if (activeSection === 'users') fetchUsers(1);
    else if (activeSection === 'spam') fetchSpamOverview();
    else if (activeSection === 'audit') fetchAuditLogs(1);
    else if (activeSection === 'activity') fetchActivityAnalytics(1);
    else if (activeSection === 'settings') {
      fetchOverview();
      fetchSpamOverview();
    }
  }, [
    activeSection,
    fetchUsers,
    fetchSpamOverview,
    fetchAuditLogs,
    fetchActivityAnalytics,
    fetchOverview,
  ]);

  // Tự động cập nhật số liệu lượt truy cập & thời gian hoạt động theo thời gian thực qua Socket.IO (không cần F5)
  const realtimeRefreshTimerRef = useRef(null);
  useEffect(() => {
    const handleActivityUpdated = () => {
      if (realtimeRefreshTimerRef.current) return;
      realtimeRefreshTimerRef.current = setTimeout(() => {
        realtimeRefreshTimerRef.current = null;
        if (activeSection === 'overview') {
          fetchOverview();
        } else if (activeSection === 'activity') {
          fetchActivityAnalytics(activityPagination.page || 1);
        }
      }, 1500);
    };

    socket.on('admin:activity-updated', handleActivityUpdated);
    return () => {
      socket.off('admin:activity-updated', handleActivityUpdated);
      if (realtimeRefreshTimerRef.current) {
        clearTimeout(realtimeRefreshTimerRef.current);
        realtimeRefreshTimerRef.current = null;
      }
    };
  }, [activeSection, activityPagination.page, fetchOverview, fetchActivityAnalytics]);

  const refreshCurrentSection = () => {
    fetchOverview();
    if (activeSection === 'users') fetchUsers(usersPagination.page);
    else if (activeSection === 'spam') fetchSpamOverview();
    else if (activeSection === 'audit') fetchAuditLogs(auditPagination.page);
    else if (activeSection === 'activity') fetchActivityAnalytics(activityPagination.page);
    else if (activeSection === 'settings') fetchSpamOverview();
  };

  // Modal Triggers (Sử dụng modal giao diện ChatWeb)
  const openConfirmModal = (config) => {
    setConfirmError('');
    setConfirmModal({ isOpen: true, ...config });
  };

  const handleConfirmAction = async (reason) => {
    if (!confirmModal.onConfirm) return;
    setConfirmLoading(true);
    setConfirmError('');
    try {
      await confirmModal.onConfirm(reason);
      setConfirmModal((prev) => ({ ...prev, isOpen: false }));
    } catch (err) {
      setConfirmError(err.response?.data?.message || err.message || 'Thao tác thất bại.');
    } finally {
      setConfirmLoading(false);
    }
  };

  const promptToggleUserStatus = (targetUser) => {
    const isSuspending = targetUser.accountStatus !== 'suspended';
    openConfirmModal({
      title: isSuspending ? 'Khóa tài khoản người dùng' : 'Mở khóa tài khoản người dùng',
      description: isSuspending
        ? `Bạn có chắc chắn muốn khóa tài khoản @${targetUser.username}? Phiên đăng nhập và cuộc gọi hiện tại của người dùng sẽ bị ngắt ngay lập tức.`
        : `Bạn muốn mở khóa lại tài khoản @${targetUser.username} để tiếp tục sử dụng ChatWeb?`,
      confirmLabel: isSuspending ? 'Khóa tài khoản' : 'Mở khóa',
      tone: isSuspending ? 'danger' : 'primary',
      requireReason: isSuspending,
      reasonLabel: 'Lý do khóa tài khoản',
      defaultReason: isSuspending ? 'Vi phạm quy định sử dụng hệ thống' : '',
      onConfirm: async (reason) => {
        const data = await adminService.updateUserStatus(
          targetUser._id,
          isSuspending ? 'suspended' : 'active',
          reason
        );
        showFeedback(data.message);
        fetchUsers(usersPagination.page);
        fetchOverview();
      },
    });
  };

  const handleOpenTrustedTesterModal = (targetUser) => {
    if (targetUser.messagingPermission === 'trusted_tester') {
      openConfirmModal({
        title: 'Thu hồi quyền nhắn tin liên tục',
        description: `Bạn muốn thu hồi quyền trusted_tester của @${targetUser.username}? Tài khoản sẽ trở về giới hạn chống spam thông thường.`,
        confirmLabel: 'Thu hồi quyền',
        tone: 'warning',
        requireReason: true,
        reasonLabel: 'Lý do thu hồi (tùy chọn)',
        defaultReason: 'Hoàn tất kiểm thử',
        onConfirm: async (reason) => {
          const data = await adminService.updateUserMessagingPermission(targetUser._id, {
            messagingPermission: 'normal',
            reason,
          });
          showFeedback(data.message);
          if (activeSection === 'users') fetchUsers(usersPagination.page);
          if (activeSection === 'spam') fetchSpamOverview();
        },
      });
    } else {
      setTrustedModalError('');
      setTrustedModalUser(targetUser);
    }
  };

  const handleConfirmGrantTrustedTester = async ({ durationHours, reason }) => {
    if (!trustedModalUser) return;
    setTrustedModalLoading(true);
    setTrustedModalError('');
    try {
      const data = await adminService.updateUserMessagingPermission(trustedModalUser._id, {
        messagingPermission: 'trusted_tester',
        durationHours,
        resetViolations: true,
        reason: reason || 'Admin cấp quyền kiểm thử tốc độ cao',
      });
      setTrustedModalUser(null);
      showFeedback(data.message);
      if (activeSection === 'users') fetchUsers(usersPagination.page);
      if (activeSection === 'spam') fetchSpamOverview();
    } catch (err) {
      setTrustedModalError(err.response?.data?.message || 'Không thể cấp quyền kiểm thử.');
    } finally {
      setTrustedModalLoading(false);
    }
  };

  const promptResetSpamUser = (targetUser) => {
    openConfirmModal({
      title: 'Mở khóa và đặt lại vi phạm spam',
      description: `Xóa toàn bộ bộ đếm vi phạm spam (${targetUser.spamViolationCount || 0} lần) và mở lại quyền nhắn tin cho @${targetUser.username}?`,
      confirmLabel: 'Đặt lại & Mở khóa',
      tone: 'primary',
      requireReason: true,
      defaultReason: 'Admin đặt lại trạng thái vi phạm spam',
      onConfirm: async (reason) => {
        const data = await adminService.resetUserSpamViolations(targetUser._id, reason);
        showFeedback(data.message);
        fetchSpamOverview();
        fetchOverview();
      },
    });
  };

  const promptToggleGlobalSetting = (field, nextVal) => {
    const isCalls = field === 'callsEnabled';
    openConfirmModal({
      title: isCalls
        ? nextVal
          ? 'Bật lại chức năng gọi toàn hệ thống'
          : 'Tạm dừng chức năng gọi toàn hệ thống'
        : nextVal
          ? 'Bật cấp Cloudflare TURN mới'
          : 'Tắt cấp Cloudflare TURN mới',
      description: isCalls
        ? nextVal
          ? 'Cho phép người dùng thực hiện cuộc gọi thoại và video trở lại?'
          : 'Tạm dừng toàn bộ cuộc gọi mới và kết thúc các cuộc gọi đang chạy để bảo vệ hệ thống?'
        : nextVal
          ? 'Bật cấp TURN Relay mới cho các cuộc gọi hợp lệ khác mạng?'
          : 'Ngừng cấp TURN Relay mới toàn hệ thống (các cuộc gọi chỉ dùng STUN P2P)?',
      confirmLabel: 'Xác nhận thay đổi',
      tone: nextVal ? 'primary' : 'warning',
      requireReason: false,
      onConfirm: async () => {
        const data = await adminService.updateSystemSettings({
          [field]: nextVal,
          reason: `Admin cập nhật ${field} = ${nextVal}`,
        });
        showFeedback(data.message);
        fetchOverview();
        if (activeSection === 'calls') fetchActiveCalls();
      },
    });
  };

  const openEditCallPolicy = (targetUser) => {
    setPolicyError('');
    setEditingCallUser(targetUser);
    setPolicyForm({
      callPermission: targetUser.callPermission || 'limited',
      maxCallMinutes: targetUser.maxCallMinutes ?? 5,
      dailyCallMinutes: targetUser.dailyCallMinutes ?? 15,
      voiceCallEnabled: targetUser.voiceCallEnabled !== false,
      videoCallEnabled: targetUser.videoCallEnabled !== false,
      reason: '',
    });
  };

  const handleSaveCallPolicy = async (e) => {
    e.preventDefault();
    if (!editingCallUser) return;
    setSavingPolicy(true);
    setPolicyError('');
    try {
      const data = await adminService.updateUserCallPolicy(editingCallUser._id, policyForm);
      if (data.success) {
        showFeedback(data.message);
        setEditingCallUser(null);
        fetchUsers(usersPagination.page);
      }
    } catch (err) {
      setPolicyError(err.response?.data?.message || 'Cập nhật quyền gọi thất bại.');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleSaveSpamSettings = async (e) => {
    e.preventDefault();
    if (!spamForm) return;
    setSavingSpamSettings(true);
    try {
      const data = await adminService.updateSpamSettings(spamForm);
      if (data.success) {
        showFeedback(data.message);
        fetchSpamOverview();
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Không thể lưu cấu hình chống spam.', 'error');
    } finally {
      setSavingSpamSettings(false);
    }
  };

  const handleSaveSystemMaxMinutes = async (e) => {
    e.preventDefault();
    setSavingSysSettings(true);
    try {
      const data = await adminService.updateSystemSettings({
        systemMaxCallMinutes: Number(sysMaxMinutesInput),
        reason: 'Cập nhật giới hạn an toàn thời lượng cuộc gọi toàn hệ thống',
      });
      if (data.success) {
        showFeedback(data.message);
        fetchOverview();
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Cập nhật thất bại.', 'error');
    } finally {
      setSavingSysSettings(false);
    }
  };

  const handleOpenActivityDetail = async (targetUserId) => {
    setLoadingActivityDetail(true);
    setSelectedActivityUser({ loading: true });
    try {
      const data = await adminService.getUserActivityDetail(targetUserId);
      if (data.success) {
        setSelectedActivityUser(data);
      }
    } catch (err) {
      setSelectedActivityUser(null);
      showFeedback(err.response?.data?.message || 'Không thể tải chi tiết hoạt động.', 'error');
    } finally {
      setLoadingActivityDetail(false);
    }
  };

  const sys = overview?.systemSettings;
  const turn = overview?.turnStatus;

  const renderSidebarContent = (isMobile = false) => {
    const isCollapsedDesktop = sidebarCollapsed && !isMobile;

    return (
      <div className="flex flex-col h-full overflow-hidden">
        {/* A. Header cố định phía trên */}
        <div
          className={`border-b cw-border shrink-0 ${
            isCollapsedDesktop
              ? 'py-3 px-2 flex flex-col items-center justify-center gap-2'
              : 'min-h-16 py-2.5 px-3.5 flex items-center justify-between gap-2'
          }`}
        >
          <div
            className={`flex items-center min-w-0 ${
              isCollapsedDesktop ? 'justify-center' : 'gap-2.5 flex-1'
            }`}
          >
            <ChatWebLogo size={isCollapsedDesktop ? 32 : 36} className="shrink-0 drop-shadow-xs" />
            {!isCollapsedDesktop && (
              <div className="min-w-0 flex-1 leading-tight">
                <div className="text-sm font-extrabold cw-text-main tracking-tight">
                  ChatWeb
                </div>
                <div className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                  Admin Control
                </div>
                <div className="text-[11px] cw-text-secondary truncate mt-0.5">
                  @{user?.username}
                </div>
              </div>
            )}
          </div>
          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(false)}
              className="p-1.5 rounded-lg hover:bg-slate-500/10 cw-text-secondary cursor-pointer shrink-0"
              aria-label="Đóng menu"
              title="Đóng menu"
            >
              <X className="w-5 h-5" />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleSidebarCollapsed}
              data-testid="admin-sidebar-toggle"
              aria-label={isCollapsedDesktop ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              title={isCollapsedDesktop ? 'Mở rộng thanh bên' : 'Thu gọn thanh bên'}
              className="p-1.5 rounded-lg border border-transparent hover:border-slate-500/20 hover:bg-slate-500/10 cw-text-secondary hover:cw-text-main cursor-pointer shrink-0 transition"
            >
              {isCollapsedDesktop ? (
                <PanelLeftOpen className="w-4 h-4" />
              ) : (
                <PanelLeftClose className="w-4 h-4" />
              )}
            </button>
          )}
        </div>

        {/* B. Navigation cuộn độc lập khi vượt chiều cao */}
        <nav className="flex-1 min-h-0 p-2.5 space-y-1 overflow-y-auto overflow-x-hidden">
          {SIDEBAR_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => selectSection(item.id)}
                title={isCollapsedDesktop ? item.label : undefined}
                aria-label={item.label}
                className={`w-full flex items-center ${
                  isCollapsedDesktop ? 'justify-center px-2' : 'gap-3 px-3'
                } py-2.5 rounded-xl text-xs sm:text-sm font-medium transition cursor-pointer ${
                  isActive
                    ? 'bg-blue-600 text-white shadow-sm shadow-blue-600/20'
                    : 'cw-text-secondary hover:cw-text-main hover:bg-blue-500/10'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                {!isCollapsedDesktop && <span className="truncate">{item.label}</span>}
              </button>
            );
          })}
        </nav>

        <div className="p-2.5 border-t cw-border shrink-0">
          <button
            type="button"
            onClick={() => navigate('/')}
            title={isCollapsedDesktop ? 'Quay lại ChatWeb' : undefined}
            aria-label="Quay lại ChatWeb"
            className={`w-full flex items-center ${
              isCollapsedDesktop ? 'justify-center px-2' : 'gap-3 px-3'
            } py-2.5 rounded-xl text-xs font-semibold cw-text-secondary hover:cw-text-main hover:bg-slate-500/10 transition cursor-pointer`}
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            {!isCollapsedDesktop && <span>Quay lại ChatWeb</span>}
          </button>
        </div>
      </div>
    );
  };

  const currentSectionTitle =
    SIDEBAR_ITEMS.find((i) => i.id === activeSection)?.label || 'Tổng quan';

  return (
    <div className="h-screen h-[100dvh] w-full overflow-hidden cw-bg-app cw-text-main flex">
      {/* Desktop Fixed Left Sidebar */}
      <aside
        className={`hidden md:flex flex-col cw-surface border-r cw-border h-full shrink-0 transition-all duration-200 ${sidebarCollapsed ? 'w-[72px]' : 'w-[260px]'
          }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer Sidebar */}
      {mobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[85vw] cw-surface border-r cw-border h-full flex flex-col">
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Area (cuộn độc lập bên phải) */}
      <div className="flex-1 min-w-0 h-full flex flex-col overflow-hidden">
        <header className="cw-surface border-b cw-border h-16 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              className="md:hidden p-2 rounded-xl border cw-border cw-surface-secondary shrink-0"
              aria-label="Mở menu quản trị"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-sm sm:text-lg font-bold truncate">{currentSectionTitle}</h1>
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <AdminRealtimeClock />
            <button
              type="button"
              onClick={refreshCurrentSection}
              className="p-2 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 transition cursor-pointer"
              title="Làm mới dữ liệu"
            >
              <RefreshCw
                className={`w-4 h-4 ${loadingOverview || loadingUsers || loadingActivity ? 'animate-spin' : ''
                  }`}
              />
            </button>
            <ThemeSwitcher />
          </div>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden">
          <main className="p-4 sm:p-6 max-w-7xl w-full mx-auto space-y-6">
            {feedback && (
              <div
                className={`px-4 py-3 rounded-2xl border flex items-center gap-2.5 text-sm font-medium ${feedback.type === 'error'
                    ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
                    : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
                  }`}
              >
                {feedback.type === 'error' ? (
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                ) : (
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            {overviewError && activeSection === 'overview' && (
              <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-sm">
                {overviewError}
              </div>
            )}

            {/* SECTION 1: TỔNG QUAN */}
            {activeSection === 'overview' && (
              <div className="space-y-6">
                <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                  <div className="cw-surface border cw-border rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs cw-text-secondary mb-2">
                      <span>Tổng / Hoạt động</span>
                      <Users className="w-4 h-4 text-blue-500" />
                    </div>
                    <div className="text-2xl font-bold">
                      {overview?.users?.total ?? '—'}
                      <span className="text-sm font-normal cw-text-secondary ml-1.5">
                        ({overview?.users?.online ?? 0} online)
                      </span>
                    </div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1">
                      {overview?.users?.active ?? 0} tài khoản hoạt động
                    </div>
                  </div>

                  <div className="cw-surface border cw-border rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs cw-text-secondary mb-2">
                      <span>Tài khoản bị khóa</span>
                      <UserX className="w-4 h-4 text-rose-500" />
                    </div>
                    <div className="text-2xl font-bold text-rose-600 dark:text-rose-400">
                      {overview?.users?.suspended ?? '—'}
                    </div>
                    <div className="text-[11px] cw-text-secondary mt-1">Vô hiệu hóa phiên tức thì</div>
                  </div>

                  <div className="cw-surface border cw-border rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs cw-text-secondary mb-2">
                      <span>Cuộc gọi hôm nay</span>
                      <PhoneCall className="w-4 h-4 text-emerald-500" />
                    </div>
                    <div className="text-2xl font-bold">{overview?.calls?.todayCount ?? '—'}</div>
                    <div className="text-[11px] cw-text-secondary mt-1">
                      Thời lượng hôm nay:{' '}
                      {formatReadableDurationVN(overview?.calls?.todayDurationSeconds)}
                    </div>
                  </div>

                  <div className="cw-surface border cw-border rounded-2xl p-4">
                    <div className="flex items-center justify-between text-xs cw-text-secondary mb-2">
                      <span>Tổng thời gian gọi</span>
                      <Clock className="w-4 h-4 text-indigo-500" />
                    </div>
                    <div className="text-xl sm:text-2xl font-bold">
                      {formatReadableDurationVN(overview?.calls?.totalDurationSeconds)}
                    </div>
                    <div className="text-[11px] cw-text-secondary mt-1">
                      Tổng {overview?.calls?.totalCount ?? 0} phiên gọi
                    </div>
                  </div>
                </section>

                <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className="cw-surface border cw-border rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Server className="w-4 h-4 text-blue-500" />
                        <h2 className="text-sm font-bold">Bảo vệ Cloudflare TURN & Hệ thống gọi</h2>
                      </div>
                      <span
                        className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${turn?.quotaExceeded
                            ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            : turn?.hasCloudflareConfig
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                          }`}
                      >
                        {turn?.quotaExceeded
                          ? 'Đã chạm ngưỡng ngắt'
                          : turn?.hasCloudflareConfig
                            ? 'Cloudflare TURN Sẵn sàng'
                            : 'Chế độ STUN mặc định'}
                      </span>
                    </div>

                    <div className="text-xs cw-text-secondary space-y-1">
                      <p>
                        Ngưỡng tự ngắt TURN:{' '}
                        <strong className="cw-text-main">{turn?.maxGb ?? 700} GB/tháng</strong> • Đã
                        dùng: <strong className="cw-text-main">{turn?.egressGb ?? 0} GB</strong>
                      </p>
                      <p>
                        Email OTP (Brevo) hôm nay:{' '}
                        <strong className="cw-text-main">
                          {overview?.otpStats?.todaySent ?? 0}/{overview?.otpStats?.dailyLimit ?? 30}
                        </strong>{' '}
                        • Bị chặn:{' '}
                        <strong className="cw-text-main">{overview?.otpStats?.todayBlocked ?? 0}</strong>{' '}
                        (Tổng gửi: {overview?.otpStats?.totalSent ?? 0})
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-3">
                      <button
                        type="button"
                        onClick={() => promptToggleGlobalSetting('callsEnabled', !sys?.callsEnabled)}
                        className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 cursor-pointer ${sys?.callsEnabled
                            ? 'bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 border border-rose-500/30'
                            : 'bg-emerald-600 text-white hover:bg-emerald-700'
                          }`}
                      >
                        {sys?.callsEnabled ? (
                          <>
                            <PhoneOff className="w-3.5 h-3.5" />
                            <span>Tạm dừng gọi toàn hệ thống</span>
                          </>
                        ) : (
                          <>
                            <PhoneCall className="w-3.5 h-3.5" />
                            <span>Bật lại gọi toàn hệ thống</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => promptToggleGlobalSetting('turnEnabled', !sys?.turnEnabled)}
                        className={`px-4 py-2 rounded-xl text-xs font-semibold border transition flex items-center gap-2 cursor-pointer ${sys?.turnEnabled
                            ? 'cw-soft-blue cw-text-primary border-blue-500/30'
                            : 'bg-slate-500/10 cw-text-secondary cw-border'
                          }`}
                      >
                        <Activity className="w-3.5 h-3.5" />
                        <span>{sys?.turnEnabled ? 'Đang bật cấp TURN mới' : 'Đã tắt cấp TURN mới'}</span>
                      </button>
                    </div>
                  </div>

                  <div className="cw-surface border cw-border rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-3">
                      <h2 className="text-sm font-bold">Thống kê cuộc gọi 7 ngày gần nhất</h2>
                      <span className="text-[11px] cw-text-secondary">
                        Giới hạn: {sys?.systemMaxCallMinutes ?? 60} phút/cuộc
                      </span>
                    </div>
                    {overview?.calls?.dailyStats?.length ? (
                      <div className="space-y-2 max-h-40 overflow-y-auto pr-1">
                        {overview.calls.dailyStats.map((day) => (
                          <div
                            key={day.date}
                            className="flex items-center justify-between text-xs py-1.5 border-b cw-border last:border-none"
                          >
                            <span className="font-medium">{day.date}</span>
                            <div className="flex items-center gap-4 cw-text-secondary">
                              <span>{day.calls} cuộc</span>
                              <span className="font-semibold cw-text-main">
                                {formatReadableDurationVN(day.durationSeconds)}
                              </span>
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs cw-text-secondary py-6 text-center">
                        Chưa có cuộc gọi nào trong 7 ngày gần nhất.
                      </p>
                    )}
                  </div>
                </section>
              </div>
            )}

            {/* SECTION 2: QUẢN LÝ NGƯỜI DÙNG */}
            {activeSection === 'users' && (
              <section className="cw-surface border cw-border rounded-2xl p-4 sm:p-5 space-y-4">
                <div className="flex flex-col sm:flex-row gap-3">
                  <div className="relative flex-1">
                    <Search className="w-4 h-4 cw-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={userSearch}
                      onChange={(e) => setUserSearch(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && fetchUsers(1)}
                      placeholder="Tìm theo username, tên hiển thị hoặc email..."
                      className="w-full pl-9 pr-3 py-2 rounded-xl border cw-border cw-surface-secondary text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                    />
                  </div>
                  <select
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-xs sm:text-sm"
                  >
                    <option value="">Tất cả trạng thái</option>
                    <option value="active">Đang hoạt động</option>
                    <option value="suspended">Đang bị khóa</option>
                  </select>
                  <select
                    value={permFilter}
                    onChange={(e) => setPermFilter(e.target.value)}
                    className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-xs sm:text-sm"
                  >
                    <option value="">Tất cả quyền gọi</option>
                    <option value="limited">Giới hạn (mặc định)</option>
                    <option value="allowed">Cho phép</option>
                    <option value="blocked">Cấm gọi</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => fetchUsers(1)}
                    className="px-4 py-2 rounded-xl cw-btn-primary text-xs sm:text-sm font-semibold cursor-pointer"
                  >
                    Lọc
                  </button>
                </div>

                {loadingUsers ? (
                  <p className="text-center text-sm cw-text-secondary py-8">Đang tải danh sách...</p>
                ) : users.length === 0 ? (
                  <p className="text-center text-sm cw-text-secondary py-8">
                    Không tìm thấy tài khoản nào phù hợp.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs sm:text-sm border-collapse">
                      <thead>
                        <tr className="border-b cw-border cw-text-secondary">
                          <th className="py-2.5 px-2">Người dùng</th>
                          <th className="py-2.5 px-2">Trạng thái</th>
                          <th className="py-2.5 px-2">Quyền gọi</th>
                          <th className="py-2.5 px-2">Hạn mức gọi</th>
                          <th className="py-2.5 px-2">Gọi hôm nay</th>
                          <th className="py-2.5 px-2 text-right">Thao tác</th>
                        </tr>
                      </thead>
                      <tbody>
                        {users.map((u) => (
                          <tr key={u._id} className="border-b cw-border last:border-none">
                            <td className="py-3 px-2">
                              <div className="flex items-center gap-2.5">
                                <Avatar src={u.avatarUrl} name={u.displayName || u.username} size="sm" />
                                <div className="min-w-0">
                                  <div className="font-semibold flex items-center gap-1.5 flex-wrap">
                                    <span className="truncate">{u.displayName}</span>
                                    {u.role === 'admin' && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold">
                                        ADMIN
                                      </span>
                                    )}
                                    {u.messagingPermission === 'trusted_tester' && (
                                      <span className="text-[10px] px-1.5 py-0.5 rounded bg-purple-500/15 text-purple-600 dark:text-purple-400 font-bold">
                                        TESTER
                                      </span>
                                    )}
                                  </div>
                                  <div className="text-[11px] cw-text-secondary truncate">
                                    @{u.username} • {u.email}
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="py-3 px-2">
                              {u.accountStatus === 'suspended' ? (
                                <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                                  Bị khóa
                                </span>
                              ) : (
                                <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                                  Hoạt động
                                </span>
                              )}
                            </td>
                            <td className="py-3 px-2">
                              <span
                                className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${u.callPermission === 'blocked'
                                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                    : u.callPermission === 'allowed'
                                      ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                      : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  }`}
                              >
                                {u.callPermission === 'blocked'
                                  ? 'Cấm gọi'
                                  : u.callPermission === 'allowed'
                                    ? 'Cho phép'
                                    : 'Giới hạn'}
                              </span>
                            </td>
                            <td className="py-3 px-2 text-xs">
                              <div>
                                {u.callPermission === 'allowed' && u.maxCallMinutes === 0
                                  ? 'Không GH cá nhân'
                                  : `${u.maxCallMinutes} phút/cuộc`}
                              </div>
                              <div className="text-[11px] cw-text-secondary">
                                {u.callPermission === 'allowed' && u.dailyCallMinutes === 0
                                  ? 'Không GH ngày'
                                  : `${u.dailyCallMinutes} phút/ngày`}
                              </div>
                            </td>
                            <td className="py-3 px-2 text-xs font-medium">
                              {formatReadableDurationVN(u.usedTodaySeconds)}
                            </td>
                            <td className="py-3 px-2">
                              <div className="flex items-center justify-end gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleOpenTrustedTesterModal(u)}
                                  className={`p-2 rounded-lg border transition cursor-pointer ${u.messagingPermission === 'trusted_tester'
                                      ? 'border-purple-500/40 bg-purple-500/10 text-purple-600 dark:text-purple-400'
                                      : 'cw-border hover:bg-purple-500/10'
                                    }`}
                                  title={
                                    u.messagingPermission === 'trusted_tester'
                                      ? 'Thu hồi quyền nhắn tin liên tục'
                                      : 'Cấp quyền nhắn tin liên tục (trusted_tester)'
                                  }
                                >
                                  <UserCheck className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => openEditCallPolicy(u)}
                                  className="p-2 rounded-lg border cw-border hover:bg-blue-500/10 transition cursor-pointer"
                                  title="Chỉnh quyền gọi & hạn mức"
                                >
                                  <Sliders className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => promptToggleUserStatus(u)}
                                  disabled={u._id === user?._id}
                                  className={`p-2 rounded-lg border transition cursor-pointer disabled:opacity-40 ${u.accountStatus === 'suspended'
                                      ? 'border-emerald-500/30 text-emerald-600 hover:bg-emerald-500/10'
                                      : 'border-rose-500/30 text-rose-600 hover:bg-rose-500/10'
                                    }`}
                                  title={
                                    u.accountStatus === 'suspended' ? 'Mở khóa tài khoản' : 'Khóa tài khoản'
                                  }
                                >
                                  {u.accountStatus === 'suspended' ? (
                                    <Unlock className="w-3.5 h-3.5" />
                                  ) : (
                                    <Lock className="w-3.5 h-3.5" />
                                  )}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 text-xs cw-text-secondary">
                  <span>
                    Trang {usersPagination.page} / {usersPagination.totalPages} (Tổng{' '}
                    {usersPagination.total})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={usersPagination.page <= 1}
                      onClick={() => fetchUsers(usersPagination.page - 1)}
                      className="p-1.5 rounded-lg border cw-border disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={usersPagination.page >= usersPagination.totalPages}
                      onClick={() => fetchUsers(usersPagination.page + 1)}
                      className="p-1.5 rounded-lg border cw-border disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 4: CHỐNG SPAM TIN NHẮN */}
            {activeSection === 'spam' && (
              <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <div className="cw-surface border cw-border rounded-2xl p-4 sm:p-5 space-y-3">
                  <h2 className="text-sm font-bold">
                    Tài khoản cảnh báo / vi phạm ({spamData.flaggedUsers.length})
                  </h2>
                  {loadingSpam ? (
                    <p className="text-xs cw-text-secondary py-6 text-center">Đang tải...</p>
                  ) : spamData.flaggedUsers.length === 0 ? (
                    <p className="text-xs cw-text-secondary py-6 text-center">
                      Chưa có tài khoản nào vi phạm spam.
                    </p>
                  ) : (
                    <div className="space-y-2.5 max-h-[460px] overflow-y-auto pr-1">
                      {spamData.flaggedUsers.map((u) => (
                        <div
                          key={u._id}
                          className="p-3 rounded-xl border cw-border cw-surface-secondary text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="space-y-0.5 min-w-0">
                            <div className="font-semibold truncate">
                              {u.displayName} (@{u.username})
                            </div>
                            <div className="cw-text-secondary">
                              Vi phạm: <strong>{u.spamViolationCount || 0} lần</strong>
                              {u.lastSpamViolationAt &&
                                ` • Gần nhất: ${formatDateTimeVN(u.lastSpamViolationAt)}`}
                            </div>
                            <div className="text-[11px]">
                              Trạng thái:{' '}
                              <strong
                                className={
                                  u.accountStatus === 'suspended'
                                    ? 'text-rose-500'
                                    : u.messagingPermission === 'restricted'
                                      ? 'text-amber-500'
                                      : 'cw-text-main'
                                }
                              >
                                {u.accountStatus === 'suspended'
                                  ? u.autoSuspendedUntil
                                    ? `Tạm khóa đến ${formatDateTimeVN(u.autoSuspendedUntil)}`
                                    : 'Khóa chờ Admin mở'
                                  : u.messagingPermission === 'restricted'
                                    ? `Hạn chế nhắn tin (${formatDateTimeVN(u.messageRestrictedUntil)})`
                                    : 'Cảnh báo / Cooldown'}
                              </strong>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => promptResetSpamUser(u)}
                            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-semibold shrink-0 cursor-pointer"
                          >
                            Mở khóa & Đặt lại
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="cw-surface border cw-border rounded-2xl p-4 sm:p-5 space-y-3">
                  <h2 className="text-sm font-bold">
                    Tài khoản nhắn tin liên tục ({spamData.trustedTesters.length})
                  </h2>
                  <p className="text-[11px] cw-text-secondary">
                    Được phép nhắn tin liên tục để kiểm thử, nhưng vẫn chịu giới hạn DoS máy chủ. Có thể
                    cấp thêm từ mục Quản lý người dùng.
                  </p>
                  {spamData.trustedTesters.length === 0 ? (
                    <p className="text-xs cw-text-secondary py-6 text-center">
                      Chưa có tài khoản trusted_tester nào.
                    </p>
                  ) : (
                    <div className="space-y-2.5">
                      {spamData.trustedTesters.map((u) => (
                        <div
                          key={u._id}
                          className="p-3 rounded-xl border cw-border cw-surface-secondary text-xs flex items-center justify-between gap-2"
                        >
                          <div>
                            <div className="font-semibold">
                              {u.displayName} (@{u.username})
                            </div>
                            <div className="text-[11px] cw-text-secondary">
                              Thời hạn:{' '}
                              {u.trustedTesterExpiresAt
                                ? formatDateTimeVN(u.trustedTesterExpiresAt)
                                : 'Không giới hạn'}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleOpenTrustedTesterModal(u)}
                            className="px-3 py-1.5 rounded-lg border border-rose-500/30 text-rose-600 hover:bg-rose-500/10 text-[11px] font-semibold cursor-pointer"
                          >
                            Thu hồi
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </section>
            )}

            {/* SECTION 5: NHẬT KÝ THAO TÁC TIẾNG VIỆT */}
            {activeSection === 'audit' && (
              <section className="cw-surface border cw-border rounded-2xl p-4 sm:p-5 space-y-4">
                {/* Bộ lọc Nhật ký */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5 text-xs">
                  <select
                    value={auditFilters.action}
                    onChange={(e) => setAuditFilters((f) => ({ ...f, action: e.target.value }))}
                    className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                  >
                    {AUDIT_ACTION_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={auditFilters.admin}
                    onChange={(e) => setAuditFilters((f) => ({ ...f, admin: e.target.value }))}
                    placeholder="Lọc theo quản trị viên..."
                    className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                  />
                  <input
                    type="text"
                    value={auditFilters.target}
                    onChange={(e) => setAuditFilters((f) => ({ ...f, target: e.target.value }))}
                    placeholder="Lọc theo tài khoản bị tác động..."
                    className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                  />
                  <input
                    type="date"
                    value={auditFilters.from}
                    onChange={(e) => setAuditFilters((f) => ({ ...f, from: e.target.value }))}
                    className="px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                  />
                  <div className="flex gap-2">
                    <input
                      type="date"
                      value={auditFilters.to}
                      onChange={(e) => setAuditFilters((f) => ({ ...f, to: e.target.value }))}
                      className="flex-1 min-w-0 px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                    />
                    <button
                      type="button"
                      onClick={() => fetchAuditLogs(1)}
                      className="px-3 py-2 rounded-xl cw-btn-primary font-semibold cursor-pointer"
                    >
                      Lọc
                    </button>
                  </div>
                </div>

                {loadingAudit ? (
                  <p className="text-center text-sm cw-text-secondary py-8">Đang tải nhật ký...</p>
                ) : auditLogs.length === 0 ? (
                  <p className="text-center text-sm cw-text-secondary py-8">
                    Chưa có thao tác quản trị nào khớp bộ lọc.
                  </p>
                ) : (
                  <div className="space-y-2.5">
                    {auditLogs.map((log) => {
                      const vn = formatAuditLogVN(log);
                      const isExpanded = Boolean(expandedLogIds[log._id]);
                      const badgeColor =
                        vn.tone === 'rose'
                          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                          : vn.tone === 'emerald'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : vn.tone === 'amber'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                              : vn.tone === 'purple'
                                ? 'bg-purple-500/15 text-purple-600 dark:text-purple-400'
                                : 'bg-blue-500/15 text-blue-600 dark:text-blue-400';

                      return (
                        <div key={log._id} className="p-3.5 rounded-xl border cw-border space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${badgeColor}`}>
                                {vn.title}
                              </span>
                              <span className="text-[11px] cw-text-secondary">
                                {formatDateTimeVN(log.createdAt)}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedLogIds((prev) => ({
                                  ...prev,
                                  [log._id]: !prev[log._id],
                                }))
                              }
                              className="text-xs text-blue-600 dark:text-blue-400 flex items-center gap-1 cursor-pointer"
                            >
                              <span>{isExpanded ? 'Thu gọn' : 'Chi tiết'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>

                          <p className="text-xs sm:text-sm cw-text-main">{vn.sentence}</p>

                          {isExpanded && (
                            <div className="pt-2 border-t cw-border grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                              {vn.details.map((d, i) => (
                                <div key={i} className="cw-text-secondary">
                                  <span>{d.label}:</span>{' '}
                                  <strong className="cw-text-main">{d.value}</strong>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex items-center justify-between pt-2 text-xs cw-text-secondary">
                  <span>
                    Trang {auditPagination.page} / {auditPagination.totalPages} (Tổng{' '}
                    {auditPagination.total})
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={auditPagination.page <= 1}
                      onClick={() => fetchAuditLogs(auditPagination.page - 1)}
                      className="p-1.5 rounded-lg border cw-border disabled:opacity-40"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      disabled={auditPagination.page >= auditPagination.totalPages}
                      onClick={() => fetchAuditLogs(auditPagination.page + 1)}
                      className="p-1.5 rounded-lg border cw-border disabled:opacity-40"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </section>
            )}

            {/* SECTION 6: THỐNG KÊ HOẠT ĐỘNG NGƯỜI DÙNG */}
            {activeSection === 'activity' && (
              <div className="space-y-6">
                {/* Bộ lọc thời gian */}
                <div className="cw-surface border cw-border rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    {[
                      { id: 'today', label: 'Hôm nay' },
                      { id: '7d', label: '7 ngày' },
                      { id: '30d', label: '30 ngày' },
                      { id: 'custom', label: 'Tùy chọn' },
                    ].map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        onClick={() => setActivityRange(r.id)}
                        className={`px-3.5 py-1.5 rounded-xl text-xs font-semibold transition cursor-pointer ${activityRange === r.id
                            ? 'bg-blue-600 text-white'
                            : 'border cw-border cw-surface-secondary cw-text-main'
                          }`}
                      >
                        {r.label}
                      </button>
                    ))}

                    {activityRange === 'custom' && (
                      <div className="flex items-center gap-2 text-xs">
                        <input
                          type="date"
                          value={activityCustomDates.from}
                          onChange={(e) =>
                            setActivityCustomDates((d) => ({ ...d, from: e.target.value }))
                          }
                          className="px-2.5 py-1.5 rounded-xl border cw-border cw-surface-secondary"
                        />
                        <span>→</span>
                        <input
                          type="date"
                          value={activityCustomDates.to}
                          onChange={(e) =>
                            setActivityCustomDates((d) => ({ ...d, to: e.target.value }))
                          }
                          className="px-2.5 py-1.5 rounded-xl border cw-border cw-surface-secondary"
                        />
                        <button
                          type="button"
                          onClick={() => fetchActivityAnalytics(1)}
                          className="px-3 py-1.5 rounded-xl cw-btn-primary font-semibold cursor-pointer"
                        >
                          Áp dụng
                        </button>
                      </div>
                    )}
                  </div>

                  <div className="text-[11px] cw-text-secondary">
                    Múi giờ: Asia/Ho_Chi_Minh • Active time là ước tính từ tương tác thực tế
                  </div>
                </div>

                {!activityHasData ? (
                  <div className="cw-surface border cw-border rounded-2xl p-10 text-center space-y-2">
                    <BarChart3 className="w-8 h-8 cw-text-secondary mx-auto opacity-60" />
                    <p className="text-sm font-semibold cw-text-main">
                      Chưa có dữ liệu trước khi bật thống kê hoạt động.
                    </p>
                    <p className="text-xs cw-text-secondary">
                      Hệ thống sẽ tự động ghi nhận lượt truy cập, thời gian online và thời gian hoạt động
                      khi người dùng truy cập từ thời điểm này.
                    </p>
                  </div>
                ) : (
                  <>
                    {/* KPI Thống kê hoạt động */}
                    <section className="grid grid-cols-2 lg:grid-cols-5 gap-3">
                      <div className="cw-surface border cw-border rounded-2xl p-4">
                        <div className="text-xs cw-text-secondary mb-1">Lượt truy cập hôm nay</div>
                        <div className="text-2xl font-bold">{activityOverview?.todayVisits ?? 0}</div>
                      </div>
                      <div className="cw-surface border cw-border rounded-2xl p-4">
                        <div className="text-xs cw-text-secondary mb-1">Đang online</div>
                        <div className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                          {activityOverview?.onlineUsersCount ?? 0}
                        </div>
                      </div>
                      <div className="cw-surface border cw-border rounded-2xl p-4">
                        <div className="text-xs cw-text-secondary mb-1">Tổng thời gian online</div>
                        <div className="text-lg font-bold">
                          {formatReadableDurationVN(activityOverview?.totalOnlineSeconds)}
                        </div>
                      </div>
                      <div className="cw-surface border cw-border rounded-2xl p-4">
                        <div className="text-xs cw-text-secondary mb-1">Tổng thời gian hoạt động</div>
                        <div className="text-lg font-bold text-blue-600 dark:text-blue-400">
                          {formatReadableDurationVN(activityOverview?.totalActiveSeconds)}
                        </div>
                      </div>
                      <div className="cw-surface border cw-border rounded-2xl p-4">
                        <div className="text-xs cw-text-secondary mb-1">Hoạt động trong 7 ngày</div>
                        <div className="text-2xl font-bold">{activityOverview?.activeUsers7d ?? 0}</div>
                      </div>
                    </section>

                    {/* Biểu đồ cột theo ngày */}
                    {activityOverview?.dailyChart?.length > 0 && (
                      <section className="cw-surface border cw-border rounded-2xl p-5 space-y-3">
                        <div className="flex items-center justify-between">
                          <h2 className="text-sm font-bold">Biểu đồ thời gian hoạt động theo ngày</h2>
                          <div className="flex items-center gap-4 text-[11px] cw-text-secondary">
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-blue-500 inline-block" />
                              Hoạt động thực tế
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="w-2.5 h-2.5 rounded-xs bg-slate-400/50 inline-block" />
                              Online
                            </span>
                          </div>
                        </div>
                        <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                          {(() => {
                            const maxSec = Math.max(
                              1,
                              ...activityOverview.dailyChart.map((d) =>
                                Math.max(d.onlineSeconds || 0, d.activeSeconds || 0)
                              )
                            );
                            return activityOverview.dailyChart.map((d) => (
                              <div key={d.date} className="text-xs space-y-1">
                                <div className="flex justify-between cw-text-secondary">
                                  <span className="font-medium cw-text-main">{d.date}</span>
                                  <span>
                                    {d.visits} lượt • Active:{' '}
                                    {formatReadableDurationVN(d.activeSeconds)} / Online:{' '}
                                    {formatReadableDurationVN(d.onlineSeconds)}
                                  </span>
                                </div>
                                <div className="h-2 rounded-full bg-slate-500/15 overflow-hidden flex">
                                  <div
                                    className="h-full bg-blue-600 rounded-full"
                                    style={{
                                      width: `${Math.min(100, ((d.activeSeconds || 0) / maxSec) * 100)}%`,
                                    }}
                                  />
                                </div>
                              </div>
                            ));
                          })()}
                        </div>
                      </section>
                    )}
                  </>
                )}

                {/* Danh sách hoạt động từng người dùng */}
                <section className="cw-surface border cw-border rounded-2xl p-4 sm:p-5 space-y-4">
                  <div className="flex flex-col sm:flex-row gap-3">
                    <div className="relative flex-1">
                      <Search className="w-4 h-4 cw-text-secondary absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={activitySearch}
                        onChange={(e) => setActivitySearch(e.target.value)}
                        onKeyDown={(e) => e.key === 'Enter' && fetchActivityAnalytics(1)}
                        placeholder="Tìm kiếm tài khoản..."
                        className="w-full pl-9 pr-3 py-2 rounded-xl border cw-border cw-surface-secondary text-sm"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => fetchActivityAnalytics(1)}
                      className="px-4 py-2 rounded-xl cw-btn-primary text-xs font-semibold cursor-pointer"
                    >
                      Tìm kiếm
                    </button>
                  </div>

                  {loadingActivity ? (
                    <p className="text-center text-sm cw-text-secondary py-8">Đang tải thống kê...</p>
                  ) : activityUsers.length === 0 ? (
                    <p className="text-center text-sm cw-text-secondary py-8">
                      Không tìm thấy người dùng phù hợp.
                    </p>
                  ) : (
                    <>
                      {/* Mobile User Cards (< md) - không tràn ngang trên iPhone */}
                      <div className="md:hidden space-y-3" data-testid="activity-mobile-cards">
                        {activityUsers.map((u) => (
                          <div
                            key={u._id}
                            className="p-3.5 rounded-2xl border cw-border cw-surface-secondary space-y-3"
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex items-center gap-2.5 min-w-0">
                                <Avatar
                                  src={u.avatarUrl}
                                  name={u.displayName || u.username}
                                  size="sm"
                                  isOnline={u.isOnline}
                                />
                                <div className="min-w-0">
                                  <div className="font-semibold text-sm cw-text-main truncate">
                                    {u.displayName}
                                  </div>
                                  <div className="text-xs cw-text-secondary truncate">
                                    @{u.username}
                                  </div>
                                </div>
                              </div>
                              <span
                                className={`shrink-0 px-2.5 py-0.5 rounded-full text-[11px] font-semibold ${u.isOnline
                                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                    : 'bg-slate-500/15 cw-text-secondary'
                                  }`}
                              >
                                {u.isOnline ? 'Đang online' : 'Ngoại tuyến'}
                              </span>
                            </div>

                            <div className="grid grid-cols-2 gap-2.5 text-xs">
                              <div className="p-2.5 rounded-xl cw-surface border cw-border">
                                <div className="text-[11px] cw-text-secondary">Lượt truy cập</div>
                                <div className="font-bold cw-text-main mt-0.5">
                                  {u.visitCount} lượt
                                </div>
                              </div>
                              <div className="p-2.5 rounded-xl cw-surface border cw-border">
                                <div className="text-[11px] cw-text-secondary">Thời gian online</div>
                                <div className="font-semibold cw-text-main mt-0.5">
                                  {formatReadableDurationVN(u.onlineSeconds)}
                                </div>
                              </div>
                              <div className="p-2.5 rounded-xl cw-surface border cw-border">
                                <div className="text-[11px] cw-text-secondary">Hoạt động thực tế</div>
                                <div className="font-bold text-blue-600 dark:text-blue-400 mt-0.5">
                                  {formatReadableDurationVN(u.activeSeconds)}
                                </div>
                              </div>
                              <div className="p-2.5 rounded-xl cw-surface border cw-border">
                                <div className="text-[11px] cw-text-secondary">Hoạt động gần nhất</div>
                                <div className="font-medium cw-text-main mt-0.5 truncate">
                                  {formatDateTimeVN(u.lastSeen)}
                                </div>
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleOpenActivityDetail(u._id)}
                              className="w-full py-2 px-3 rounded-xl border cw-border cw-surface hover:bg-blue-500/10 text-xs font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>Xem chi tiết</span>
                            </button>
                          </div>
                        ))}
                      </div>

                      {/* Desktop Table (>= md) */}
                      <div className="hidden md:block overflow-x-auto">
                        <table className="w-full text-left text-xs sm:text-sm border-collapse">
                          <thead>
                            <tr className="border-b cw-border cw-text-secondary">
                              <th className="py-2.5 px-2">Tài khoản</th>
                              <th className="py-2.5 px-2">Trạng thái</th>
                              <th className="py-2.5 px-2">Lượt truy cập</th>
                              <th className="py-2.5 px-2">Thời gian online</th>
                              <th className="py-2.5 px-2">Hoạt động thực tế</th>
                              <th className="py-2.5 px-2">Hoạt động gần nhất</th>
                              <th className="py-2.5 px-2 text-right">Chi tiết</th>
                            </tr>
                          </thead>
                          <tbody>
                            {activityUsers.map((u) => (
                              <tr key={u._id} className="border-b cw-border last:border-none">
                                <td className="py-3 px-2">
                                  <div className="flex items-center gap-2.5">
                                    <Avatar
                                      src={u.avatarUrl}
                                      name={u.displayName || u.username}
                                      size="sm"
                                      isOnline={u.isOnline}
                                    />
                                    <div>
                                      <div className="font-semibold">{u.displayName}</div>
                                      <div className="text-[11px] cw-text-secondary">@{u.username}</div>
                                    </div>
                                  </div>
                                </td>
                                <td className="py-3 px-2">
                                  {u.isOnline ? (
                                    <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                                      Đang online
                                    </span>
                                  ) : (
                                    <span className="text-xs cw-text-secondary">Ngoại tuyến</span>
                                  )}
                                </td>
                                <td className="py-3 px-2 font-semibold">{u.visitCount} lượt</td>
                                <td className="py-3 px-2">{formatReadableDurationVN(u.onlineSeconds)}</td>
                                <td className="py-3 px-2 font-semibold text-blue-600 dark:text-blue-400">
                                  {formatReadableDurationVN(u.activeSeconds)}
                                </td>
                                <td className="py-3 px-2 text-xs cw-text-secondary">
                                  {formatDateTimeVN(u.lastSeen)}
                                </td>
                                <td className="py-3 px-2 text-right">
                                  <button
                                    type="button"
                                    onClick={() => handleOpenActivityDetail(u._id)}
                                    className="px-3 py-1.5 rounded-lg border cw-border hover:bg-blue-500/10 text-xs font-medium inline-flex items-center gap-1 cursor-pointer"
                                  >
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>Chi tiết</span>
                                  </button>
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between pt-2 text-xs cw-text-secondary">
                    <span>
                      Trang {activityPagination.page} / {activityPagination.totalPages}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={activityPagination.page <= 1}
                        onClick={() => fetchActivityAnalytics(activityPagination.page - 1)}
                        className="p-1.5 rounded-lg border cw-border disabled:opacity-40"
                      >
                        <ChevronLeft className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        disabled={activityPagination.page >= activityPagination.totalPages}
                        onClick={() => fetchActivityAnalytics(activityPagination.page + 1)}
                        className="p-1.5 rounded-lg border cw-border disabled:opacity-40"
                      >
                        <ChevronRight className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </section>
              </div>
            )}

            {/* SECTION 7: CÀI ĐẶT HỆ THỐNG */}
            {activeSection === 'settings' && (
              <div className="space-y-6">
                <form
                  onSubmit={handleSaveSystemMaxMinutes}
                  className="cw-surface border cw-border rounded-2xl p-5 space-y-4"
                >
                  <h2 className="text-sm font-bold">Cấu hình giới hạn cuộc gọi & Cloudflare TURN</h2>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                    <div>
                      <label className="block cw-text-secondary mb-1">
                        Giới hạn an toàn tối đa mỗi cuộc toàn hệ thống (phút)
                      </label>
                      <input
                        type="number"
                        min="1"
                        max="1440"
                        value={sysMaxMinutesInput}
                        onChange={(e) => setSysMaxMinutesInput(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-sm"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="submit"
                        disabled={savingSysSettings}
                        className="px-5 py-2 rounded-xl cw-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                      >
                        {savingSysSettings ? 'Đang lưu...' : 'Lưu giới hạn cuộc gọi'}
                      </button>
                    </div>
                  </div>
                  <p className="text-[11px] cw-text-secondary">
                    Ngưỡng tự ngắt Cloudflare TURN đang cấu hình qua biến môi trường Render:{' '}
                    <strong>{turn?.maxGb ?? 700} GB/tháng</strong> (ngưỡng bảo vệ phía ứng dụng, không phải hard spending cap trên Cloudflare).
                  </p>
                </form>

                {spamForm && (
                  <form
                    onSubmit={handleSaveSpamSettings}
                    className="cw-surface border cw-border rounded-2xl p-5 space-y-4"
                  >
                    <div className="flex items-center justify-between">
                      <h2 className="text-sm font-bold">Cấu hình ngưỡng chống spam tin nhắn</h2>
                      <button
                        type="submit"
                        disabled={savingSpamSettings}
                        className="px-4 py-2 rounded-xl cw-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer"
                      >
                        {savingSpamSettings ? 'Đang lưu...' : 'Lưu ngưỡng spam'}
                      </button>
                    </div>
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 text-xs">
                      <div>
                        <label className="block cw-text-secondary mb-1">Số tin tối đa</label>
                        <input
                          type="number"
                          min="3"
                          max="200"
                          value={spamForm.spamMaxMessages}
                          onChange={(e) =>
                            setSpamForm((p) => ({ ...p, spamMaxMessages: Number(e.target.value) }))
                          }
                          className="w-full px-2.5 py-2 rounded-xl border cw-border cw-surface-secondary"
                        />
                      </div>
                      <div>
                        <label className="block cw-text-secondary mb-1">Cửa sổ trượt (giây)</label>
                        <input
                          type="number"
                          min="3"
                          max="120"
                          value={spamForm.spamWindowSeconds}
                          onChange={(e) =>
                            setSpamForm((p) => ({ ...p, spamWindowSeconds: Number(e.target.value) }))
                          }
                          className="w-full px-2.5 py-2 rounded-xl border cw-border cw-surface-secondary"
                        />
                      </div>
                      <div>
                        <label className="block cw-text-secondary mb-1">Cooldown lần 1 (giây)</label>
                        <input
                          type="number"
                          min="5"
                          max="300"
                          value={spamForm.spamCooldownSeconds}
                          onChange={(e) =>
                            setSpamForm((p) => ({
                              ...p,
                              spamCooldownSeconds: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-2 rounded-xl border cw-border cw-surface-secondary"
                        />
                      </div>
                      <div>
                        <label className="block cw-text-secondary mb-1">Khóa nhắn tin (phút)</label>
                        <input
                          type="number"
                          min="1"
                          max="120"
                          value={spamForm.spamTempRestrictMinutes}
                          onChange={(e) =>
                            setSpamForm((p) => ({
                              ...p,
                              spamTempRestrictMinutes: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-2 rounded-xl border cw-border cw-surface-secondary"
                        />
                      </div>
                      <div>
                        <label className="block cw-text-secondary mb-1">DoS Tester (tin/10s)</label>
                        <input
                          type="number"
                          min="20"
                          max="1000"
                          value={spamForm.trustedTesterMaxBurstPer10s}
                          onChange={(e) =>
                            setSpamForm((p) => ({
                              ...p,
                              trustedTesterMaxBurstPer10s: Number(e.target.value),
                            }))
                          }
                          className="w-full px-2.5 py-2 rounded-xl border cw-border cw-surface-secondary"
                        />
                      </div>
                    </div>
                  </form>
                )}
              </div>
            )}
          </main>
        </div>
      </div>

      {/* Modal cấp quyền nhắn tin liên tục (Trusted Tester) */}
      <TrustedTesterModal
        isOpen={Boolean(trustedModalUser)}
        targetUser={trustedModalUser}
        submitting={trustedModalLoading}
        error={trustedModalError}
        onConfirm={handleConfirmGrantTrustedTester}
        onClose={() => setTrustedModalUser(null)}
      />

      {/* Modal xác nhận chung */}
      <AdminConfirmModal
        isOpen={confirmModal.isOpen}
        title={confirmModal.title}
        description={confirmModal.description}
        confirmLabel={confirmModal.confirmLabel}
        tone={confirmModal.tone}
        requireReason={confirmModal.requireReason}
        reasonLabel={confirmModal.reasonLabel}
        defaultReason={confirmModal.defaultReason}
        submitting={confirmLoading}
        error={confirmError}
        onConfirm={handleConfirmAction}
        onClose={() => setConfirmModal((prev) => ({ ...prev, isOpen: false }))}
      />

      {/* Modal chỉnh sửa quyền gọi */}
      {editingCallUser && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveCallPolicy}
            className="w-full max-w-md cw-surface border cw-border rounded-2xl p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                Quyền gọi: {editingCallUser.displayName} (@{editingCallUser.username})
              </h3>
              <button
                type="button"
                onClick={() => setEditingCallUser(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/10"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-sm">
              <div>
                <label className="block text-xs font-semibold mb-1">Chế độ quyền gọi</label>
                <select
                  value={policyForm.callPermission}
                  onChange={(e) => setPolicyForm((p) => ({ ...p, callPermission: e.target.value }))}
                  className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                >
                  <option value="blocked">Cấm gọi hoàn toàn</option>
                  <option value="limited">Giới hạn thời lượng</option>
                  <option value="allowed">Cho phép (0 = không giới hạn cá nhân)</option>
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold mb-1">Tối đa mỗi cuộc (phút)</label>
                  <input
                    type="number"
                    min="0"
                    max="1440"
                    value={policyForm.maxCallMinutes}
                    onChange={(e) =>
                      setPolicyForm((p) => ({ ...p, maxCallMinutes: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold mb-1">Hạn mức ngày (phút)</label>
                  <input
                    type="number"
                    min="0"
                    max="1440"
                    value={policyForm.dailyCallMinutes}
                    onChange={(e) =>
                      setPolicyForm((p) => ({ ...p, dailyCallMinutes: Number(e.target.value) }))
                    }
                    className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                  />
                </div>
              </div>

              <div className="flex items-center gap-6 pt-1">
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policyForm.voiceCallEnabled}
                    onChange={(e) =>
                      setPolicyForm((p) => ({ ...p, voiceCallEnabled: e.target.checked }))
                    }
                  />
                  <span>Cho phép gọi thoại</span>
                </label>
                <label className="flex items-center gap-2 text-xs font-medium cursor-pointer">
                  <input
                    type="checkbox"
                    checked={policyForm.videoCallEnabled}
                    onChange={(e) =>
                      setPolicyForm((p) => ({ ...p, videoCallEnabled: e.target.checked }))
                    }
                  />
                  <span>Cho phép gọi video</span>
                </label>
              </div>

              <div>
                <label className="block text-xs font-semibold mb-1">Lý do thay đổi</label>
                <input
                  type="text"
                  value={policyForm.reason}
                  onChange={(e) => setPolicyForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Nhập lý do..."
                  className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-xs"
                />
              </div>

              {policyError && (
                <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs">
                  {policyError}
                </div>
              )}
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingCallUser(null)}
                className="px-4 py-2 rounded-xl border cw-border text-xs font-semibold cursor-pointer"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingPolicy}
                className="px-4 py-2 rounded-xl cw-btn-primary text-xs font-semibold disabled:opacity-50 cursor-pointer"
              >
                {savingPolicy ? 'Đang lưu...' : 'Lưu chính sách'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal Chi tiết hoạt động người dùng */}
      {selectedActivityUser && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl cw-surface border cw-border rounded-2xl p-5 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">Chi tiết hoạt động người dùng</h3>
              <button
                type="button"
                onClick={() => setSelectedActivityUser(null)}
                className="p-1.5 rounded-lg hover:bg-slate-500/10 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {loadingActivityDetail || selectedActivityUser.loading ? (
              <p className="text-center text-sm cw-text-secondary py-8">Đang tải chi tiết...</p>
            ) : (
              <>
                <div className="flex items-center gap-3 p-3 rounded-xl border cw-border cw-surface-secondary">
                  <Avatar
                    src={selectedActivityUser.user?.avatarUrl}
                    name={selectedActivityUser.user?.displayName}
                    size="md"
                    isOnline={selectedActivityUser.user?.isOnline}
                  />
                  <div>
                    <div className="text-sm font-bold">{selectedActivityUser.user?.displayName}</div>
                    <div className="text-xs cw-text-secondary">
                      @{selectedActivityUser.user?.username} • Truy cập gần nhất:{' '}
                      {formatDateTimeVN(selectedActivityUser.summary?.lastVisitAt)}
                    </div>
                  </div>
                </div>

                {!selectedActivityUser.hasData ? (
                  <p className="text-xs cw-text-secondary text-center py-6">
                    Chưa có dữ liệu trước khi bật thống kê hoạt động.
                  </p>
                ) : (
                  <>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                      {[
                        { label: 'Hôm nay', data: selectedActivityUser.summary?.today },
                        { label: '7 ngày qua', data: selectedActivityUser.summary?.last7d },
                        { label: '30 ngày qua', data: selectedActivityUser.summary?.last30d },
                      ].map((box) => (
                        <div key={box.label} className="p-3 rounded-xl border cw-border space-y-1">
                          <div className="font-bold text-blue-600 dark:text-blue-400">{box.label}</div>
                          <div>Lượt truy cập: <strong>{box.data?.visitCount ?? 0}</strong></div>
                          <div>Online: <strong>{formatReadableDurationVN(box.data?.onlineSeconds)}</strong></div>
                          <div>Hoạt động: <strong>{formatReadableDurationVN(box.data?.activeSeconds)}</strong></div>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-3 gap-3 text-xs p-3 rounded-xl border cw-border cw-surface-secondary">
                      <div>
                        <span className="cw-text-secondary block">Tổng phiên truy cập</span>
                        <strong>{selectedActivityUser.summary?.totalSessions ?? 0} phiên</strong>
                      </div>
                      <div>
                        <span className="cw-text-secondary block">Tin nhắn đã gửi</span>
                        <strong>{selectedActivityUser.summary?.messageCount ?? 0} tin</strong>
                      </div>
                      <div>
                        <span className="cw-text-secondary block">Cuộc gọi / Tổng giờ</span>
                        <strong>
                          {selectedActivityUser.summary?.callCount ?? 0} cuộc (
                          {formatReadableDurationVN(selectedActivityUser.summary?.callDurationSeconds)})
                        </strong>
                      </div>
                    </div>

                    {selectedActivityUser.dailyChart?.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-xs font-bold">Hoạt động theo ngày (30 ngày gần nhất)</div>
                        <div className="max-h-40 overflow-y-auto space-y-1 pr-1 text-xs">
                          {selectedActivityUser.dailyChart.map((d) => (
                            <div
                              key={d.date}
                              className="flex justify-between py-1 border-b cw-border last:border-none"
                            >
                              <span>{d.date}</span>
                              <span className="cw-text-secondary">
                                {d.visits} lượt • Active: {formatReadableDurationVN(d.activeSeconds)} /
                                Online: {formatReadableDurationVN(d.onlineSeconds)}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
