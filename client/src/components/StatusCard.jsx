import React, { useEffect, useState } from 'react';
import api from '../services/api';
import { socket } from '../services/socket';
import { CheckCircle2, XCircle, RefreshCw, Database, Server, Radio, ShieldCheck } from 'lucide-react';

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
        error: err.response?.data?.message || err.message || 'Không thể kết nối đến Backend',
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

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
    };
  }, []);

  return (
    <div className="w-full max-w-3xl bg-white/90 backdrop-blur-md rounded-2xl shadow-xl border border-slate-200/80 p-6 md:p-8 space-y-6">
      <div className="flex items-center justify-between border-b border-slate-100 pb-4">
        <div>
          <h2 className="text-xl font-bold text-slate-800">Trạng Thái Hệ Thống (System Health)</h2>
          <p className="text-sm text-slate-500">Giám sát kết nối Backend, MongoDB & Socket.IO theo thời gian thực</p>
        </div>
        <button
          onClick={fetchHealth}
          disabled={apiStatus.loading}
          className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 active:scale-95 rounded-lg transition"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${apiStatus.loading ? 'animate-spin text-blue-600' : ''}`} />
          Làm mới
        </button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Backend Status */}
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-600 flex items-center gap-2">
              <Server className="w-4 h-4 text-blue-500" /> Backend API
            </span>
            {apiStatus.loading ? (
              <span className="text-xs text-amber-600 font-medium animate-pulse">Đang kết nối...</span>
            ) : apiStatus.success ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" /> Hoạt động
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                <XCircle className="w-3.5 h-3.5" /> Mất kết nối
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500">
            {apiStatus.data?.uptime !== undefined
              ? `Uptime: ${Math.round(apiStatus.data.uptime)}s`
              : apiStatus.error || 'Đang kiểm tra GET /api/health'}
          </div>
        </div>

        {/* MongoDB Status */}
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-600 flex items-center gap-2">
              <Database className="w-4 h-4 text-emerald-500" /> MongoDB NoSQL
            </span>
            {apiStatus.data?.database?.status === 'connected' ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" /> Đã kết nối
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                <XCircle className="w-3.5 h-3.5" /> {apiStatus.data?.database?.status || 'Chưa sẵn sàng'}
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500">
            {apiStatus.data?.database?.dbName
              ? `DB: ${apiStatus.data.database.dbName} (Mongoose)`
              : 'Kiểm tra qua Mongoose ODM'}
          </div>
        </div>

        {/* Socket.IO Status */}
        <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold text-slate-600 flex items-center gap-2">
              <Radio className="w-4 h-4 text-violet-500" /> Socket.IO
            </span>
            {socketStatus.connected ? (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                <CheckCircle2 className="w-3.5 h-3.5" /> Realtime OK
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-600 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                <XCircle className="w-3.5 h-3.5" /> Đang thử lại
              </span>
            )}
          </div>
          <div className="text-xs text-slate-500 truncate" title={socketStatus.id || 'N/A'}>
            {socketStatus.connected ? `Socket ID: ${socketStatus.id}` : 'Đang đợi handshake...'}
          </div>
        </div>
      </div>

      {apiStatus.data && (
        <div className="bg-slate-900 text-slate-200 rounded-xl p-4 text-xs font-mono overflow-x-auto shadow-inner">
          <div className="text-slate-400 mb-2 flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" /> Payload phản hồi từ Backend (GET /api/health):
          </div>
          <pre>{JSON.stringify(apiStatus.data, null, 2)}</pre>
        </div>
      )}
    </div>
  );
}

