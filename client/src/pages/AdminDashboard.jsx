import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { adminService } from '../services/admin.service';
import ThemeSwitcher from '../components/ThemeSwitcher';
import Avatar from '../components/Avatar';
import {
  Shield,
  Users,
  UserCheck,
  UserX,
  PhoneCall,
  PhoneOff,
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
  X,
} from 'lucide-react';

function formatSecondsDuration(totalSec = 0) {
  const sec = Math.max(0, Math.floor(Number(totalSec) || 0));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) return `${h}g ${m}p`;
  if (m > 0) return `${m}p ${s}s`;
  return `${s}s`;
}

export default function AdminDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState('users'); // 'users' | 'calls' | 'audit'
  const [overview, setOverview] = useState(null);
  const [loadingOverview, setLoadingOverview] = useState(true);

  // Users state
  const [users, setUsers] = useState([]);
  const [usersPagination, setUsersPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [userSearch, setUserSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [permFilter, setPermFilter] = useState('');
  const [loadingUsers, setLoadingUsers] = useState(false);

  // Active calls
  const [activeCalls, setActiveCalls] = useState([]);
  const [loadingCalls, setLoadingCalls] = useState(false);

  // Audit logs
  const [auditLogs, setAuditLogs] = useState([]);
  const [auditPagination, setAuditPagination] = useState({ page: 1, totalPages: 1, total: 0 });
  const [loadingAudit, setLoadingAudit] = useState(false);

  // Feedback toast
  const [feedback, setFeedback] = useState(null);

  // Modal chỉnh sửa quyền gọi user
  const [editingUser, setEditingUser] = useState(null);
  const [policyForm, setPolicyForm] = useState({
    callPermission: 'limited',
    maxCallMinutes: 5,
    dailyCallMinutes: 15,
    voiceCallEnabled: true,
    videoCallEnabled: true,
    reason: '',
  });
  const [savingPolicy, setSavingPolicy] = useState(false);

  const showFeedback = (message, type = 'success') => {
    setFeedback({ message, type });
    setTimeout(() => setFeedback(null), 3500);
  };

  const fetchOverview = useCallback(async () => {
    setLoadingOverview(true);
    try {
      const data = await adminService.getOverview();
      if (data.success) setOverview(data.overview);
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Không thể tải tổng quan.', 'error');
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
    [userSearch, statusFilter, permFilter]
  );

  const fetchActiveCalls = useCallback(async () => {
    setLoadingCalls(true);
    try {
      const data = await adminService.getActiveCalls();
      if (data.success) setActiveCalls(data.calls);
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Không thể tải cuộc gọi đang diễn ra.', 'error');
    } finally {
      setLoadingCalls(false);
    }
  }, []);

  const fetchAuditLogs = useCallback(async (page = 1) => {
    setLoadingAudit(true);
    try {
      const data = await adminService.getAuditLogs(page, 15);
      if (data.success) {
        setAuditLogs(data.logs);
        setAuditPagination(data.pagination);
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Không thể tải nhật ký kiểm toán.', 'error');
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  useEffect(() => {
    fetchOverview();
  }, [fetchOverview]);

  useEffect(() => {
    if (activeTab === 'users') fetchUsers(1);
    else if (activeTab === 'calls') fetchActiveCalls();
    else if (activeTab === 'audit') fetchAuditLogs(1);
  }, [activeTab, fetchUsers, fetchActiveCalls, fetchAuditLogs]);

  const handleToggleGlobalSetting = async (field, nextVal) => {
    try {
      const data = await adminService.updateSystemSettings({
        [field]: nextVal,
        reason: `Admin toggled ${field} to ${nextVal}`,
      });
      if (data.success) {
        showFeedback(data.message);
        fetchOverview();
        if (activeTab === 'calls') fetchActiveCalls();
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Cập nhật cấu hình thất bại.', 'error');
    }
  };

  const handleToggleUserStatus = async (targetUser) => {
    const nextStatus = targetUser.accountStatus === 'suspended' ? 'active' : 'suspended';
    const reason =
      nextStatus === 'suspended'
        ? window.prompt(`Nhập lý do khóa tài khoản ${targetUser.username}:`, 'Vi phạm chính sách gọi điện')
        : 'Mở khóa tài khoản';
    if (nextStatus === 'suspended' && reason === null) return;

    try {
      const data = await adminService.updateUserStatus(targetUser._id, nextStatus, reason || '');
      if (data.success) {
        showFeedback(data.message);
        fetchUsers(usersPagination.page);
        fetchOverview();
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Thao tác khóa/mở khóa thất bại.', 'error');
    }
  };

  const openEditPolicy = (targetUser) => {
    setEditingUser(targetUser);
    setPolicyForm({
      callPermission: targetUser.callPermission || 'limited',
      maxCallMinutes: targetUser.maxCallMinutes ?? 5,
      dailyCallMinutes: targetUser.dailyCallMinutes ?? 15,
      voiceCallEnabled: targetUser.voiceCallEnabled !== false,
      videoCallEnabled: targetUser.videoCallEnabled !== false,
      reason: '',
    });
  };

  const handleSavePolicy = async (e) => {
    e.preventDefault();
    if (!editingUser) return;
    setSavingPolicy(true);
    try {
      const data = await adminService.updateUserCallPolicy(editingUser._id, policyForm);
      if (data.success) {
        showFeedback(data.message);
        setEditingUser(null);
        fetchUsers(usersPagination.page);
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Cập nhật quyền gọi thất bại.', 'error');
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleForceTerminateCall = async (callId) => {
    try {
      const data = await adminService.terminateCall(callId, 'Quản trị viên kết thúc cuộc gọi.');
      if (data.success) {
        showFeedback(data.message);
        fetchActiveCalls();
        fetchOverview();
      }
    } catch (err) {
      showFeedback(err.response?.data?.message || 'Không thể kết thúc cuộc gọi.', 'error');
    }
  };

  const sys = overview?.systemSettings;
  const turn = overview?.turnStatus;

  return (
    <div className="min-h-screen cw-bg-app cw-text-main pb-12">
      {/* Top Header */}
      <header className="sticky top-0 z-20 cw-surface border-b cw-border backdrop-blur-md">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/')}
              className="p-2 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 transition"
              title="Quay lại ChatWeb"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-sm">
                <Shield className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-sm sm:text-base font-bold leading-tight">
                  ChatWeb Admin Control
                </h1>
                <p className="text-[11px] cw-text-secondary">
                  Quản trị viên: {user?.displayName || user?.username}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                fetchOverview();
                if (activeTab === 'users') fetchUsers(usersPagination.page);
                if (activeTab === 'calls') fetchActiveCalls();
                if (activeTab === 'audit') fetchAuditLogs(auditPagination.page);
              }}
              className="p-2 rounded-xl border cw-border cw-surface-secondary hover:bg-blue-500/10 transition"
              title="Làm mới dữ liệu"
            >
              <RefreshCw className={`w-4 h-4 ${loadingOverview ? 'animate-spin' : ''}`} />
            </button>
            <ThemeSwitcher />
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 pt-6 space-y-6">
        {feedback && (
          <div
            className={`px-4 py-3 rounded-2xl border flex items-center gap-2.5 text-sm font-medium ${
              feedback.type === 'error'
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

        {/* KPI Cards */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          <div className="cw-surface border cw-border rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs cw-text-secondary mb-2">
              <span>Tổng / Đang hoạt động</span>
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
            <div className="text-[11px] cw-text-secondary mt-1">
              Phiên bị vô hiệu hóa tức thì
            </div>
          </div>

          <div className="cw-surface border cw-border rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs cw-text-secondary mb-2">
              <span>Cuộc gọi đang diễn ra</span>
              <PhoneCall className="w-4 h-4 text-emerald-500" />
            </div>
            <div className="text-2xl font-bold">{overview?.calls?.activeCount ?? '—'}</div>
            <div className="text-[11px] cw-text-secondary mt-1">
              Hôm nay: {overview?.calls?.todayCount ?? 0} cuộc (
              {formatSecondsDuration(overview?.calls?.todayDurationSeconds)})
            </div>
          </div>

          <div className="cw-surface border cw-border rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs cw-text-secondary mb-2">
              <span>Tổng thời gian gọi</span>
              <Clock className="w-4 h-4 text-indigo-500" />
            </div>
            <div className="text-2xl font-bold">
              {formatSecondsDuration(overview?.calls?.totalDurationSeconds)}
            </div>
            <div className="text-[11px] cw-text-secondary mt-1">
              Tổng số {overview?.calls?.totalCount ?? 0} phiên gọi
            </div>
          </div>
        </section>

        {/* System Controls & Cloudflare TURN Guard */}
        <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          <div className="cw-surface border cw-border rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-blue-500" />
                <h2 className="text-sm font-bold">Bảo vệ Cloudflare TURN & Hệ thống gọi</h2>
              </div>
              <span
                className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold ${
                  turn?.quotaExceeded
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
                Ngưỡng tự ngắt TURN cấu hình:{' '}
                <strong className="cw-text-main">{turn?.maxGb ?? 700} GB/tháng</strong> • Lưu lượng
                ghi nhận: <strong className="cw-text-main">{turn?.egressGb ?? 0} GB</strong>
              </p>
              <p className="text-[11px]">
                Lưu ý: Đây là cầu chì bảo vệ mức ứng dụng (cache 5 phút theo GraphQL Analytics),
                không phải giới hạn cứng từ phía billing Cloudflare.
              </p>
            </div>

            <div className="flex flex-wrap gap-3 pt-1">
              <button
                type="button"
                onClick={() => handleToggleGlobalSetting('callsEnabled', !sys?.callsEnabled)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold transition flex items-center gap-2 cursor-pointer ${
                  sys?.callsEnabled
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
                onClick={() => handleToggleGlobalSetting('turnEnabled', !sys?.turnEnabled)}
                className={`px-4 py-2 rounded-xl text-xs font-semibold border transition flex items-center gap-2 cursor-pointer ${
                  sys?.turnEnabled
                    ? 'cw-soft-blue cw-text-primary border-blue-500/30'
                    : 'bg-slate-500/10 cw-text-secondary cw-border'
                }`}
              >
                <Activity className="w-3.5 h-3.5" />
                <span>{sys?.turnEnabled ? 'Đang bật cấp TURN mới' : 'Đã tắt cấp TURN mới'}</span>
              </button>
            </div>
          </div>

          {/* 7-Day Call Stats */}
          <div className="cw-surface border cw-border rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <h2 className="text-sm font-bold">Thống kê cuộc gọi theo ngày (7 ngày gần nhất)</h2>
              <span className="text-[11px] cw-text-secondary">
                Giới hạn hệ thống: {sys?.systemMaxCallMinutes ?? 60}p/cuộc
              </span>
            </div>
            {overview?.calls?.dailyStats?.length ? (
              <div className="space-y-2 max-h-36 overflow-y-auto pr-1">
                {overview.calls.dailyStats.map((day) => (
                  <div
                    key={day.date}
                    className="flex items-center justify-between text-xs py-1.5 border-b cw-border last:border-none"
                  >
                    <span className="font-medium">{day.date}</span>
                    <div className="flex items-center gap-4 cw-text-secondary">
                      <span>{day.calls} cuộc</span>
                      <span className="font-semibold cw-text-main">
                        {formatSecondsDuration(day.durationSeconds)}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs cw-text-secondary py-6 text-center">
                Chưa có dữ liệu cuộc gọi trong 7 ngày gần nhất.
              </p>
            )}
          </div>
        </section>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 border-b cw-border pb-2 overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('users')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'users'
                ? 'cw-soft-blue cw-text-primary'
                : 'cw-text-secondary hover:cw-text-main'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Quản lý người dùng</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('calls')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'calls'
                ? 'cw-soft-blue cw-text-primary'
                : 'cw-text-secondary hover:cw-text-main'
            }`}
          >
            <PhoneCall className="w-4 h-4" />
            <span>Cuộc gọi đang diễn ra ({overview?.calls?.activeCount ?? 0})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('audit')}
            className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition flex items-center gap-2 shrink-0 cursor-pointer ${
              activeTab === 'audit'
                ? 'cw-soft-blue cw-text-primary'
                : 'cw-text-secondary hover:cw-text-main'
            }`}
          >
            <FileClock className="w-4 h-4" />
            <span>Nhật ký thao tác</span>
          </button>
        </div>

        {/* TAB 1: USERS */}
        {activeTab === 'users' && (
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
                <option value="allowed">Cho phép (allowed)</option>
                <option value="blocked">Cấm gọi (blocked)</option>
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
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs sm:text-sm border-collapse">
                  <thead>
                    <tr className="border-b cw-border cw-text-secondary">
                      <th className="py-2.5 px-2">Người dùng</th>
                      <th className="py-2.5 px-2">Trạng thái</th>
                      <th className="py-2.5 px-2">Quyền gọi</th>
                      <th className="py-2.5 px-2">Hạn mức</th>
                      <th className="py-2.5 px-2">Hôm nay</th>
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
                              <div className="font-semibold flex items-center gap-1.5">
                                <span className="truncate">{u.displayName}</span>
                                {u.role === 'admin' && (
                                  <span className="text-[10px] px-1.5 py-0.5 rounded bg-blue-500/15 text-blue-600 dark:text-blue-400 font-bold">
                                    ADMIN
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
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-rose-500/15 text-rose-600 dark:text-rose-400">
                              Bị khóa
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                              Hoạt động
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-2">
                          <span
                            className={`inline-block px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                              u.callPermission === 'blocked'
                                ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                                : u.callPermission === 'allowed'
                                ? 'bg-blue-500/15 text-blue-600 dark:text-blue-400'
                                : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {u.callPermission}
                          </span>
                          <div className="text-[10px] cw-text-secondary mt-0.5">
                            Thoại: {u.voiceCallEnabled ? 'Bật' : 'Tắt'} | Video:{' '}
                            {u.videoCallEnabled ? 'Bật' : 'Tắt'}
                          </div>
                        </td>
                        <td className="py-3 px-2 text-xs">
                          <div>
                            {u.callPermission === 'allowed' && u.maxCallMinutes === 0
                              ? 'Không GH cá nhân'
                              : `${u.maxCallMinutes}p/cuộc`}
                          </div>
                          <div className="text-[11px] cw-text-secondary">
                            {u.callPermission === 'allowed' && u.dailyCallMinutes === 0
                              ? 'Không GH ngày'
                              : `${u.dailyCallMinutes}p/ngày`}
                          </div>
                        </td>
                        <td className="py-3 px-2 text-xs font-medium">
                          {formatSecondsDuration(u.usedTodaySeconds)}
                        </td>
                        <td className="py-3 px-2">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditPolicy(u)}
                              className="p-2 rounded-lg border cw-border hover:bg-blue-500/10 transition cursor-pointer"
                              title="Chỉnh quyền gọi & hạn mức"
                            >
                              <Sliders className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleUserStatus(u)}
                              disabled={u._id === user?._id}
                              className={`p-2 rounded-lg border transition cursor-pointer disabled:opacity-40 ${
                                u.accountStatus === 'suspended'
                                  ? 'border-emerald-500/30 text-emerald-600 hover:bg-emerald-500/10'
                                  : 'border-rose-500/30 text-rose-600 hover:bg-rose-500/10'
                              }`}
                              title={u.accountStatus === 'suspended' ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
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

            {/* Pagination */}
            <div className="flex items-center justify-between pt-2 text-xs cw-text-secondary">
              <span>
                Trang {usersPagination.page} / {usersPagination.totalPages} (Tổng {usersPagination.total})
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

        {/* TAB 2: ACTIVE CALLS */}
        {activeTab === 'calls' && (
          <section className="cw-surface border cw-border rounded-2xl p-4 sm:p-5 space-y-3">
            {loadingCalls ? (
              <p className="text-center text-sm cw-text-secondary py-8">Đang tải cuộc gọi...</p>
            ) : activeCalls.length === 0 ? (
              <p className="text-center text-sm cw-text-secondary py-8">
                Hiện không có cuộc gọi nào đang diễn ra.
              </p>
            ) : (
              <div className="space-y-3">
                {activeCalls.map((call) => (
                  <div
                    key={call.callId}
                    className="p-3.5 rounded-xl border cw-border cw-surface-secondary flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="text-sm font-semibold flex items-center gap-2">
                        <span>
                          {call.callerId?.displayName || call.callerId?.username} →{' '}
                          {call.calleeId?.displayName || call.calleeId?.username}
                        </span>
                        <span className="text-[11px] px-2 py-0.5 rounded-full bg-blue-500/15 text-blue-600 dark:text-blue-400">
                          {call.callType === 'video' ? 'Video' : 'Thoại'} • {call.status}
                        </span>
                      </div>
                      <div className="text-xs cw-text-secondary">
                        Bắt đầu: {new Date(call.startedAt).toLocaleTimeString('vi-VN')} • Giới hạn:{' '}
                        {Math.ceil((call.maxAllowedSeconds || 300) / 60)} phút
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleForceTerminateCall(call.callId)}
                      className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold flex items-center gap-1.5 self-start sm:self-center cursor-pointer"
                    >
                      <PhoneOff className="w-3.5 h-3.5" />
                      <span>Kết thúc ngay</span>
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* TAB 3: AUDIT LOGS */}
        {activeTab === 'audit' && (
          <section className="cw-surface border cw-border rounded-2xl p-4 sm:p-5 space-y-3">
            {loadingAudit ? (
              <p className="text-center text-sm cw-text-secondary py-8">Đang tải nhật ký...</p>
            ) : auditLogs.length === 0 ? (
              <p className="text-center text-sm cw-text-secondary py-8">Chưa có thao tác quản trị nào.</p>
            ) : (
              <div className="space-y-2.5">
                {auditLogs.map((log) => (
                  <div key={log._id} className="p-3 rounded-xl border cw-border text-xs space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-blue-600 dark:text-blue-400">{log.action}</span>
                      <span className="cw-text-secondary">
                        {new Date(log.createdAt).toLocaleString('vi-VN')}
                      </span>
                    </div>
                    <div>
                      Admin: <strong>{log.adminId?.username || 'system'}</strong>
                      {log.targetUserId && (
                        <>
                          {' '}
                          → Đối tượng: <strong>{log.targetUserId.username}</strong>
                        </>
                      )}
                    </div>
                    {log.reason && <div className="cw-text-secondary">Lý do: {log.reason}</div>}
                    {(log.before || log.after) && (
                      <div className="text-[11px] cw-text-secondary bg-slate-500/5 p-2 rounded-lg overflow-x-auto">
                        Trước: {JSON.stringify(log.before)} → Sau: {JSON.stringify(log.after)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-between pt-2 text-xs cw-text-secondary">
              <span>
                Trang {auditPagination.page} / {auditPagination.totalPages}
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
      </main>

      {/* Modal Chỉnh sửa quyền gọi */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-black/50 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSavePolicy}
            className="w-full max-w-md cw-surface border cw-border rounded-2xl p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold">
                Quyền gọi: {editingUser.displayName} (@{editingUser.username})
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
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
                  onChange={(e) =>
                    setPolicyForm((p) => ({ ...p, callPermission: e.target.value }))
                  }
                  className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary"
                >
                  <option value="blocked">blocked — Cấm gọi hoàn toàn</option>
                  <option value="limited">limited — Giới hạn thời lượng</option>
                  <option value="allowed">allowed — Cho phép (0 = không GH cá nhân)</option>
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
                <label className="block text-xs font-semibold mb-1">Lý do thay đổi (Audit Log)</label>
                <input
                  type="text"
                  value={policyForm.reason}
                  onChange={(e) => setPolicyForm((p) => ({ ...p, reason: e.target.value }))}
                  placeholder="Ví dụ: Nâng hạn mức cho trưởng nhóm..."
                  className="w-full px-3 py-2 rounded-xl border cw-border cw-surface-secondary text-xs"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-4 py-2 rounded-xl border cw-border text-xs font-semibold"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={savingPolicy}
                className="px-4 py-2 rounded-xl cw-btn-primary text-xs font-semibold disabled:opacity-50"
              >
                {savingPolicy ? 'Đang lưu...' : 'Lưu chính sách'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
