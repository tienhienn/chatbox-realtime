import React from 'react';
import StatusCard from '../components/StatusCard';
import { MessageSquare, Users, Sparkles, Layers } from 'lucide-react';

export default function Home() {
  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-indigo-950 to-slate-900 text-slate-100 flex flex-col justify-between p-6">
      <header className="max-w-6xl w-full mx-auto flex items-center justify-between py-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-500 flex items-center justify-center shadow-lg shadow-blue-500/30">
            <MessageSquare className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight text-white">ChatWeb</h1>
            <p className="text-xs text-slate-400">Đồ án CSDL Phi quan hệ (NoSQL) - Real-time Chat App</p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-medium bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
            Môi trường Local Dev
          </span>
        </div>
      </header>

      <main className="max-w-6xl w-full mx-auto flex flex-col items-center justify-center py-12 gap-8">
        <div className="text-center max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-500/10 border border-blue-500/20 text-blue-400 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" /> Giai đoạn 1: Khởi tạo kiến trúc & Kiểm tra hạ tầng
          </div>
          <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-white">
            Nền Tảng Thời Gian Thực <br />
            <span className="bg-gradient-to-r from-blue-400 via-indigo-300 to-purple-400 bg-clip-text text-transparent">
              MongoDB • Express • React • Socket.IO
            </span>
          </h2>
          <p className="text-slate-400 text-sm">
            Hệ thống cơ sở dữ liệu NoSQL cục bộ đã sẵn sàng. Giao diện dưới đây trực tiếp kiểm tra luồng kết nối API và kết nối Socket thời gian thực từ trình duyệt tới máy chủ Node.js.
          </p>
        </div>

        <StatusCard />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-3xl text-slate-300">
          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-4 flex items-start gap-3">
            <Users className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-white">Số thành viên</h3>
              <p className="text-xs text-slate-400 mt-0.5">Nhóm 2 sinh viên</p>
            </div>
          </div>

          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-4 flex items-start gap-3">
            <Layers className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-white">Database NoSQL</h3>
              <p className="text-xs text-slate-400 mt-0.5">MongoDB Community 9.0 (Local Service)</p>
            </div>
          </div>

          <div className="bg-slate-800/60 border border-slate-700/60 rounded-xl p-4 flex items-start gap-3">
            <MessageSquare className="w-5 h-5 text-purple-400 shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-white">Real-time Engine</h3>
              <p className="text-xs text-slate-400 mt-0.5">Socket.IO 4.x qua WebSocket</p>
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-6xl w-full mx-auto border-t border-slate-800/80 py-4 text-center text-xs text-slate-500">
        ChatWeb © 2026 - Đồ án Môn học Cơ sở dữ liệu phi quan hệ
      </footer>
    </div>
  );
}

