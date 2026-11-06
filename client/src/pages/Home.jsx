import React from 'react';
import { Link } from 'react-router-dom';
import StatusCard from '../components/StatusCard';
import ThemeSwitcher from '../components/ThemeSwitcher';
import { MessageSquare, Users, Sparkles, Layers, ArrowLeft } from 'lucide-react';

export default function Home() {
  return (
    <div className="min-h-screen min-h-[100dvh] w-full max-w-full cw-bg-app cw-text-main flex flex-col justify-between p-4 sm:p-6">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between py-3 gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 to-blue-500 flex items-center justify-center shadow-md shadow-blue-500/20">
            <MessageSquare className="w-5 h-5 text-white" />
          </div>
          <div>
            <h1 className="text-lg font-bold tracking-tight cw-text-main">
              ChatWeb
            </h1>
            <p className="text-xs cw-text-secondary">
              Đồ án cơ sở dữ liệu phi quan hệ (NoSQL)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <ThemeSwitcher variant="segmented" />
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl cw-btn-primary text-xs font-semibold shadow-xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Quay lại cuộc trò chuyện</span>
          </Link>
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto flex flex-col items-center justify-center py-8 gap-8">
        <div className="text-center max-w-2xl space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full cw-soft-blue cw-text-primary text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            <span>Giám sát kết nối hệ thống thời gian thực</span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight cw-text-main">
            Trạng thái hoạt động của máy chủ & cơ sở dữ liệu
          </h2>
          <p className="cw-text-secondary text-sm leading-relaxed">
            Kiểm tra trực tiếp kết nối từ trình duyệt tới máy chủ Express, cơ sở dữ liệu MongoDB Atlas và luồng sự kiện thời gian thực Socket.IO.
          </p>
        </div>

        <StatusCard />

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 w-full max-w-3xl">
          <div className="cw-surface border cw-border rounded-2xl p-4 flex items-start gap-3 cw-card-shadow">
            <Users className="w-5 h-5 cw-text-primary shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold cw-text-main">Nhóm thực hiện</h3>
              <p className="text-xs cw-text-secondary mt-0.5">2 sinh viên</p>
            </div>
          </div>

          <div className="cw-surface border cw-border rounded-2xl p-4 flex items-start gap-3 cw-card-shadow">
            <Layers className="w-5 h-5 cw-text-primary shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold cw-text-main">Cơ sở dữ liệu</h3>
              <p className="text-xs cw-text-secondary mt-0.5">MongoDB Atlas (Cloud Database)</p>
            </div>
          </div>

          <div className="cw-surface border cw-border rounded-2xl p-4 flex items-start gap-3 cw-card-shadow">
            <MessageSquare className="w-5 h-5 cw-text-primary shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold cw-text-main">Truyền thông</h3>
              <p className="text-xs cw-text-secondary mt-0.5">Socket.IO 4.x qua WebSocket</p>
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto border-t cw-border py-4 text-center text-xs cw-text-secondary">
        ChatWeb © 2026 — Đồ án môn Cơ sở dữ liệu phi quan hệ
      </footer>
    </div>
  );
}
