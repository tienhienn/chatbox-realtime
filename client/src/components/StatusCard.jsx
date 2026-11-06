import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { socket } from '../services/socket';
import {
  CheckCircle2,
  XCircle,
  RefreshCw,
  Database,
  Server,
  Radio,
  ShieldCheck,
} from 'lucide-react';

export default function StatusCard() {
  const [apiStatus, setApiStatus] = useState({
    loading: true,
    success: false,
    data: null,
    error: null,
  });

  const [socketStatus, setSocketStatus] = useState({
    connected: socket.connected,
    id: socket.id || null,
    transport: socket.io?.engine?.transport?.name || 'unknown',
  });

  const fetchHealth = async () => {
    setApiStatus((prev) => ({ ...prev, loading: true, error: null }));
    try {
      const res = await api.get('/health');
      setApiStatus({
        loading: false,
        success: true,
        data: res.data,
        error: null,
      });
    } catch (err) {
      setApiStatus({
        loading: false,
        success: false,
        data: null,
        error:
          err.response?.data?.message ||
          err.message ||
          'Không thể kết nối đến máy chủ',
      });
    }
  };

  useEffect(() => {
    fetchHealth();

    const onConnect = () => {
      setSocketStatus({
        connected: true,
        id: socket.id,
        transport: socket.io?.engine?.transport?.name || 'websocket',
      });
    };

    const onDisconnect = () => {
      setSocketStatus({
        connected: false,
        id: null,
        transport: 'disconnected',
      });
    };

    const onConnectError = (err) => {
      setSocketStatus({
        connected: false,
        id: null,
        transport: err?.message ? `Lỗi: ${err.message}` : 'Lỗi kết nối',
      });
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('connect_error', onConnectError);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('connect_error', onConnectError);
    };
  }, []);

  return (
    <div className="w-full max-w-3xl cw-surface rounded-3xl cw-card-shadow border cw-border p-6 md:p-8 space-y-6">
      <div className="flex items-center justify-between border-b cw-border pb-4 gap-3">
        <div>
          <h2 className="text-lg font-bold cw-text-main">
            Trạng thái hệ thống
          </h2>
          <p className="text-xs cw-text-secondary">
            Giám sát kết nối máy chủ API, MongoDB và Socket.IO theo thời gian thực
          </p>
        </div>
        <button
          type="button"
          onClick={fetchHealth}
          disabled={apiStatus.loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold cw-text-main cw-surface-secondary hover:bg-blue-500/10 border cw-border rounded-xl transition"
        >
          <RefreshCw
            className={`w-3.5 h-3.5 ${
              apiStatus.loading ? 'animate-spin cw-text-primary' : ''
            }`}
          />
          <span>Làm mới</span>
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Máy chủ API */}
        <div className="p-4 rounded-2xl border cw-border cw-surface-secondary flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold cw-text-main flex items-center gap-2">
              <Server className="w-4 h-4 cw-text-primary" />
              <span>Máy chủ API</span>
            </span>
            {apiStatus.loading ? (
              <span className="text-xs text-amber-500 font-medium animate-pulse">
                Đang kiểm tra...
              </span>
            ) : apiStatus.success ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Đang hoạt động</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2.5 py-0.5 rounded-full">
                <XCircle className="w-3.5 h-3.5" />
                <span>Mất kết nối</span>
              </span>
            )}
          </div>
          <div className="text-xs cw-text-secondary">
            {apiStatus.data?.uptime !== undefined
              ? `Thời gian chạy: ${Math.round(apiStatus.data.uptime)} giây`
              : apiStatus.error || 'Đang kiểm tra /api/health'}
          </div>
        </div>

        {/* Cơ sở dữ liệu MongoDB */}
        <div className="p-4 rounded-2xl border cw-border cw-surface-secondary flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold cw-text-main flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-500" />
              <span>MongoDB</span>
            </span>
            {apiStatus.data?.database?.status === 'connected' ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Đã kết nối</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 dark:text-rose-400 bg-rose-500/10 px-2.5 py-0.5 rounded-full">
                <XCircle className="w-3.5 h-3.5" />
                <span>Chưa sẵn sàng</span>
              </span>
            )}
          </div>
          <div className="text-xs cw-text-secondary">
            {apiStatus.data?.database?.dbName
              ? `CSDL: ${apiStatus.data.database.dbName}`
              : 'Kiểm tra qua Mongoose ODM'}
          </div>
        </div>

        {/* Kết nối Socket.IO */}
        <div className="p-4 rounded-2xl border cw-border cw-surface-secondary flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold cw-text-main flex items-center gap-2">
              <Radio className="w-4 h-4 cw-text-primary" />
              <span>Socket.IO</span>
            </span>
            {socketStatus.connected ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2.5 py-0.5 rounded-full">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>Đã kết nối</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2.5 py-0.5 rounded-full">
                <XCircle className="w-3.5 h-3.5" />
                <span>Chờ đăng nhập</span>
              </span>
            )}
          </div>
          <div
            className="text-xs cw-text-secondary truncate"
            title={socketStatus.connected ? 'Kết nối thời gian thực ổn định' : 'Chưa kết nối'}
          >
            {socketStatus.connected
              ? `Giao thức: ${socketStatus.transport === 'websocket' ? 'WebSocket (Real-time)' : socketStatus.transport}`
              : 'Tự động kết nối sau khi đăng nhập'}
          </div>
        </div>
      </div>

      {apiStatus.data && (
        <div className="bg-slate-900 text-slate-200 rounded-2xl p-4 text-xs font-mono overflow-x-auto">
          <div className="text-slate-400 mb-2 flex items-center gap-2 font-sans">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <span>Dữ liệu phản hồi từ máy chủ (GET /api/health):</span>
          </div>
          <pre>{JSON.stringify(apiStatus.data, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}
