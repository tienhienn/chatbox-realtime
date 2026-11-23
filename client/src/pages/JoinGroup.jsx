import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { chatService } from '../services/chat.service';
import Avatar from '../components/Avatar';
import ThemeSwitcher from '../components/ThemeSwitcher';
import ChatWebLogo from '../components/ChatWebLogo';
import { Users, Loader2, AlertCircle, ArrowLeft, CheckCircle2 } from 'lucide-react';

export default function JoinGroup() {
  const { code } = useParams();
  const navigate = useNavigate();

  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [group, setGroup] = useState(null);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg('');
    chatService
      .getGroupInvitePreview(code)
      .then((res) => {
        if (!active) return;
        setGroup(res.group || null);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(
          err.response?.data?.message || 'Link mời tham gia nhóm không tồn tại hoặc đã bị thu hồi.'
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [code]);

  const handleJoin = async () => {
    if (joining) return;
    setJoining(true);
    setErrorMsg('');
    try {
      const res = await chatService.joinGroupByInviteCode(code);
      if (res.conversation?._id) {
        navigate('/', { state: { openConversationId: res.conversation._id } });
      } else {
        navigate('/');
      }
    } catch (err) {
      setErrorMsg(err.response?.data?.message || 'Không thể tham gia nhóm lúc này.');
      setJoining(false);
    }
  };

  return (
    <div className="min-h-screen min-h-[100dvh] w-full cw-bg-app cw-text-main flex flex-col justify-center items-center p-4 relative">
      <div className="absolute top-4 right-4 sm:top-6 sm:right-6">
        <ThemeSwitcher variant="segmented" />
      </div>

      <div className="w-full max-w-md cw-surface border cw-border rounded-3xl p-6 sm:p-8 cw-card-shadow space-y-6 text-center">
        <div className="flex justify-center">
          <ChatWebLogo size={48} />
        </div>

        {loading ? (
          <div className="py-8 flex flex-col items-center gap-3 cw-text-secondary">
            <Loader2 className="w-8 h-8 animate-spin cw-text-primary" />
            <p className="text-sm">Đang kiểm tra link mời nhóm...</p>
          </div>
        ) : errorMsg ? (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/25 text-rose-600 dark:text-rose-300 text-sm flex items-start gap-2.5 text-left">
              <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={() => navigate('/')}
              className="w-full py-2.5 px-4 rounded-xl cw-surface-secondary border cw-border text-sm font-semibold cw-text-main hover:bg-blue-500/10 transition inline-flex items-center justify-center gap-2"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Về trang chủ ChatWeb</span>
            </button>
          </div>
        ) : group ? (
          <div className="space-y-5">
            <div className="flex flex-col items-center gap-3">
              <Avatar src={group.avatarUrl} name={group.name} size="xl" />
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider cw-text-primary mb-1">
                  Lời mời tham gia nhóm
                </p>
                <h1 className="text-xl font-bold cw-text-main">{group.name}</h1>
                <p className="text-xs cw-text-secondary mt-1 inline-flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5" />
                  <span>{group.membersCount} thành viên</span>
                </p>
              </div>
            </div>

            {group.isAlreadyMember && (
              <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs flex items-center justify-center gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Bạn đã là thành viên của nhóm này.</span>
              </div>
            )}

            <div className="space-y-2.5">
              <button
                type="button"
                disabled={joining}
                onClick={handleJoin}
                className="w-full py-3 px-4 rounded-xl cw-btn-primary text-sm font-semibold shadow-md shadow-blue-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
              >
                {joining ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Đang tham gia...</span>
                  </>
                ) : (
                  <span>{group.isAlreadyMember ? 'Mở cuộc trò chuyện' : 'Tham gia nhóm ngay'}</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => navigate('/')}
                className="w-full py-2.5 px-4 rounded-xl border cw-border cw-surface-secondary text-xs font-medium cw-text-secondary hover:cw-text-main transition"
              >
                Quay lại ChatWeb
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
