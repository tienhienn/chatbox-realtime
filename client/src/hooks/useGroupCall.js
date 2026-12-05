import { useState, useEffect, useRef, useCallback } from 'react';
import { socket } from '../services/socket';
import { soundService } from '../services/sound.service';
import { getWebRTCIceServers } from '../config/env';
import { switchCameraTrack } from '../utils/webrtcMedia';

/**
 * Custom hook quản lý toàn bộ cuộc gọi thoại/video nhóm theo mô hình WebRTC Mesh:
 * - Offer Glare Prevention: peer đã tham gia trước chủ động gửi Offer tới người mới vào
 * - Mỗi cặp kết nối có RTCPeerConnection và hàng đợi ICE candidate riêng
 * - Tận dụng Cloudflare TURN hiện có & SoundService nhạc chuông cá nhân
 */
export function useGroupCall({ user, activeConversation, showToast, isInDirectCall }) {
  const [groupCallState, setGroupCallState] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [remoteStreams, setRemoteStreams] = useState({}); // { [userId]: MediaStream }
  const [peerStatuses, setPeerStatuses] = useState({}); // { [userId]: connectionState }
  const [activeGroupCallsByConv, setActiveGroupCallsByConv] = useState({}); // { [convId]: activeCallSummary }
  const [cameraFacingMode, setCameraFacingMode] = useState('user');

  const groupCallStateRef = useRef(null);
  groupCallStateRef.current = groupCallState;

  const isInDirectCallRef = useRef(isInDirectCall);
  isInDirectCallRef.current = isInDirectCall;

  const localStreamRef = useRef(null);
  const peerConnectionsRef = useRef(new Map()); // userId -> RTCPeerConnection
  const iceQueuesRef = useRef(new Map()); // userId -> RTCIceCandidateInit[]
  const iceConfigRef = useRef(null);

  const myUserId = user?._id ? String(user._id) : '';

  const closePeerConnection = useCallback((remoteUserId) => {
    const uid = String(remoteUserId);
    const pc = peerConnectionsRef.current.get(uid);
    if (pc) {
      try {
        pc.ontrack = null;
        pc.onicecandidate = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch (_) {}
      peerConnectionsRef.current.delete(uid);
    }
    iceQueuesRef.current.delete(uid);
    setRemoteStreams((prev) => {
      if (!prev[uid]) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
    setPeerStatuses((prev) => {
      if (!prev[uid]) return prev;
      const next = { ...prev };
      delete next[uid];
      return next;
    });
  }, []);

  const cleanupGroupCall = useCallback(() => {
    soundService.stopCallRingtones();
    for (const uid of Array.from(peerConnectionsRef.current.keys())) {
      closePeerConnection(uid);
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch (_) {}
      });
      localStreamRef.current = null;
    }
    iceConfigRef.current = null;
    setLocalStream(null);
    setRemoteStreams({});
    setPeerStatuses({});
    setGroupCallState(null);
  }, [closePeerConnection]);

  const acquireLocalMedia = useCallback(async (callType) => {
    const constraints =
      callType === 'video'
        ? {
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          }
        : {
            audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
            video: false,
          };

    const stream = await navigator.mediaDevices.getUserMedia(constraints);
    localStreamRef.current = stream;
    setLocalStream(stream);
    setCameraFacingMode('user');
    return stream;
  }, []);

  const ensureIceConfig = useCallback(async (callId, callType) => {
    if (iceConfigRef.current) return iceConfigRef.current;
    try {
      const cfg = await getWebRTCIceServers(callId, callType);
      iceConfigRef.current = cfg;
      return cfg;
    } catch {
      return { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };
    }
  }, []);

  const drainIceQueue = useCallback(async (remoteUserId, pc) => {
    const uid = String(remoteUserId);
    const queue = iceQueuesRef.current.get(uid);
    if (!queue || queue.length === 0 || !pc?.remoteDescription) return;
    iceQueuesRef.current.set(uid, []);
    for (const cand of queue) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(cand));
      } catch (_) {}
    }
  }, []);

  const createPeerConnectionForUser = useCallback(
    async (remoteUserId, callId, callType) => {
      const uid = String(remoteUserId);
      closePeerConnection(uid);

      const iceConfig = await ensureIceConfig(callId, callType);
      const pc = new RTCPeerConnection(iceConfig);
      peerConnectionsRef.current.set(uid, pc);
      if (!iceQueuesRef.current.has(uid)) {
        iceQueuesRef.current.set(uid, []);
      }

      const stream = localStreamRef.current;
      if (stream) {
        stream.getTracks().forEach((track) => {
          pc.addTrack(track, stream);
        });
      }

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('group-call:ice-candidate', {
            callId,
            targetUserId: uid,
            candidate: event.candidate,
          });
        }
      };

      pc.ontrack = (event) => {
        const incomingTracks =
          event.streams?.[0]?.getTracks?.()?.length > 0
            ? event.streams[0].getTracks()
            : [event.track];

        const publishStream = () => {
          setRemoteStreams((prev) => {
            const existing = prev[uid];
            const trackMap = new Map();
            if (existing) {
              existing.getTracks().forEach((t) => {
                if (t.readyState !== 'ended') trackMap.set(t.id, t);
              });
            }
            incomingTracks.forEach((t) => {
              if (t && t.readyState !== 'ended') trackMap.set(t.id, t);
            });
            if (event.track && event.track.readyState !== 'ended') {
              trackMap.set(event.track.id, event.track);
            }
            // Tạo MediaStream mới mỗi lần có track/unmute để React re-render & VideoTrackView chạy ngay
            return { ...prev, [uid]: new MediaStream(Array.from(trackMap.values())) };
          });
        };

        publishStream();

        if (event.track) {
          event.track.onunmute = () => publishStream();
          event.track.onended = () => publishStream();
        }
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        setPeerStatuses((prev) => ({ ...prev, [uid]: st }));
        if (st === 'failed' || st === 'closed') {
          // Không tự đóng ngay khi disconnected thoáng qua; chỉ dọn khi failed/closed
          if (st === 'closed') closePeerConnection(uid);
        }
      };

      return pc;
    },
    [closePeerConnection, ensureIceConfig]
  );

  // Kiểm tra cuộc gọi nhóm đang diễn ra khi mở một hội thoại nhóm (Late Join Banner)
  useEffect(() => {
    if (!activeConversation || activeConversation.type !== 'group' || !myUserId) return;
    const convId = activeConversation._id;
    socket.emit('group-call:get-active', { conversationId: convId }, (res) => {
      if (res?.success) {
        setActiveGroupCallsByConv((prev) => ({
          ...prev,
          [convId]: res.activeCall || null,
        }));
      }
    });
  }, [activeConversation?._id, activeConversation?.type, myUserId]);

  // Phát nhạc chuông / nhạc chờ theo trạng thái cuộc gọi nhóm
  useEffect(() => {
    if (!groupCallState) return;
    if (groupCallState.status === 'incoming') {
      soundService.playIncomingRingtone();
    } else if (groupCallState.status === 'calling') {
      soundService.playOutgoingRingback();
    } else {
      soundService.stopCallRingtones();
    }
  }, [groupCallState?.status, groupCallState?.callId]);

  // Đăng ký Socket.IO listeners cho cuộc gọi nhóm
  useEffect(() => {
    const handleIncoming = (payload) => {
      if (!payload?.callId) return;
      setActiveGroupCallsByConv((prev) => ({
        ...prev,
        [payload.conversationId]: payload.callState || null,
      }));
      // Nếu đang trong cuộc gọi 1-1 hoặc cuộc gọi nhóm khác -> không đè màn hình/không đổ chuông, chỉ báo nhẹ
      if (groupCallStateRef.current || isInDirectCallRef.current) {
        if (isInDirectCallRef.current) {
          showToast?.(
            `Nhóm "${payload.conversationName || 'Nhóm'}" vừa bắt đầu cuộc gọi.`,
            'info'
          );
        }
        return;
      }

      setGroupCallState({
        callId: payload.callId,
        conversationId: payload.conversationId,
        conversationName: payload.conversationName || 'Nhóm trò chuyện',
        conversationAvatar: payload.conversationAvatar || '',
        callType: payload.callType || 'voice',
        status: 'incoming',
        maxParticipants: payload.maxParticipants || 6,
        participants: payload.callState?.participants || [],
        caller: payload.caller || null,
        isMuted: false,
        isVideoOff: payload.callType !== 'video',
        connectedAt: null,
      });
    };

    const handleStateBroadcast = ({ conversationId, activeCall }) => {
      if (!conversationId) return;
      setActiveGroupCallsByConv((prev) => ({
        ...prev,
        [conversationId]: activeCall || null,
      }));
      if (groupCallStateRef.current?.callId && activeCall?.callId === groupCallStateRef.current.callId) {
        setGroupCallState((prev) =>
          prev
            ? {
                ...prev,
                participants: activeCall.participants || prev.participants,
                connectedAt: activeCall.connectedAt || prev.connectedAt,
                status:
                  prev.status === 'calling' && activeCall.status === 'connected'
                    ? 'connected'
                    : prev.status,
              }
            : null
        );
      }
    };

    // Offer Glare Prevention: peer đã có mặt trong phòng tạo Offer gửi cho người mới vào
    const handleParticipantJoined = async ({ callId, participant, callState }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId) return;

      setGroupCallState((prev) =>
        prev
          ? {
              ...prev,
              status: 'connected',
              connectedAt: callState?.connectedAt || prev.connectedAt || Date.now(),
              participants: callState?.participants || prev.participants,
            }
          : null
      );

      if (!participant?.userId || participant.userId === myUserId) return;
      if (curr.status === 'incoming') return;

      try {
        const pc = await createPeerConnectionForUser(participant.userId, callId, curr.callType);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('group-call:signal', {
          callId,
          targetUserId: participant.userId,
          signalType: 'offer',
          sdp: pc.localDescription,
        });
      } catch (err) {
        console.error('[GroupCall] createOffer error:', err);
      }
    };

    const handleSignal = async ({ callId, fromUserId, signalType, sdp }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId || !fromUserId || !sdp) return;
      const uid = String(fromUserId);

      try {
        if (signalType === 'offer') {
          const pc = await createPeerConnectionForUser(uid, callId, curr.callType);
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          await drainIceQueue(uid, pc);
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('group-call:signal', {
            callId,
            targetUserId: uid,
            signalType: 'answer',
            sdp: pc.localDescription,
          });
        } else if (signalType === 'answer') {
          const pc = peerConnectionsRef.current.get(uid);
          if (pc && pc.signalingState === 'have-local-offer') {
            await pc.setRemoteDescription(new RTCSessionDescription(sdp));
            await drainIceQueue(uid, pc);
          }
        }
      } catch (err) {
        console.error('[GroupCall] handleSignal error:', err);
      }
    };

    const handleIceCandidate = async ({ callId, fromUserId, candidate }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId || !fromUserId || !candidate) return;
      const uid = String(fromUserId);
      const pc = peerConnectionsRef.current.get(uid);
      if (pc && pc.remoteDescription) {
        try {
          await pc.addIceCandidate(new RTCIceCandidate(candidate));
        } catch (_) {}
      } else {
        const q = iceQueuesRef.current.get(uid) || [];
        q.push(candidate);
        iceQueuesRef.current.set(uid, q);
      }
    };

    const handleParticipantLeft = ({ callId, userId: leftUid, callState }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId) return;
      closePeerConnection(leftUid);
      setGroupCallState((prev) =>
        prev
          ? {
              ...prev,
              participants: callState?.participants || prev.participants,
            }
          : null
      );
    };

    const handleParticipantUpdated = ({ callId, callState }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId) return;
      setGroupCallState((prev) =>
        prev
          ? {
              ...prev,
              participants: callState?.participants || prev.participants,
            }
          : null
      );
    };

    const handleMediaToggle = ({ callId, userId: targetUid, isMuted, isVideoOff }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId) return;
      setGroupCallState((prev) =>
        prev
          ? {
              ...prev,
              participants: (prev.participants || []).map((p) =>
                p.userId === targetUid ? { ...p, isMuted, isVideoOff } : p
              ),
            }
          : null
      );
    };

    const handleRingTimeout = ({ callId, reason }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId || curr.status !== 'incoming') return;
      soundService.stopCallRingtones();
      showToast?.(reason || 'Cuộc gọi nhóm nhỡ.', 'warning');
      cleanupGroupCall();
    };

    const handleAnsweredElsewhere = ({ callId }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId || curr.status !== 'incoming') return;
      cleanupGroupCall();
    };

    const handleKicked = ({ callId, reason }) => {
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId) return;
      soundService.playCallEnd();
      showToast?.(reason || 'Bạn đã bị ngắt khỏi cuộc gọi nhóm do hết hạn mức.', 'warning');
      cleanupGroupCall();
    };

    const handleEnded = ({ callId, conversationId, reason }) => {
      if (conversationId) {
        setActiveGroupCallsByConv((prev) => ({ ...prev, [conversationId]: null }));
      }
      const curr = groupCallStateRef.current;
      if (!curr || curr.callId !== callId) return;
      soundService.playCallEnd();
      showToast?.(reason || 'Cuộc gọi nhóm đã kết thúc.', 'info');
      cleanupGroupCall();
    };

    socket.on('group-call:incoming', handleIncoming);
    socket.on('group-call:state', handleStateBroadcast);
    socket.on('group-call:participant-joined', handleParticipantJoined);
    socket.on('group-call:signal', handleSignal);
    socket.on('group-call:ice-candidate', handleIceCandidate);
    socket.on('group-call:participant-left', handleParticipantLeft);
    socket.on('group-call:participant-updated', handleParticipantUpdated);
    socket.on('group-call:media-toggle', handleMediaToggle);
    socket.on('group-call:ring-timeout', handleRingTimeout);
    socket.on('group-call:answered-elsewhere', handleAnsweredElsewhere);
    socket.on('group-call:kicked', handleKicked);
    socket.on('group-call:ended', handleEnded);

    return () => {
      socket.off('group-call:incoming', handleIncoming);
      socket.off('group-call:state', handleStateBroadcast);
      socket.off('group-call:participant-joined', handleParticipantJoined);
      socket.off('group-call:signal', handleSignal);
      socket.off('group-call:ice-candidate', handleIceCandidate);
      socket.off('group-call:participant-left', handleParticipantLeft);
      socket.off('group-call:participant-updated', handleParticipantUpdated);
      socket.off('group-call:media-toggle', handleMediaToggle);
      socket.off('group-call:ring-timeout', handleRingTimeout);
      socket.off('group-call:answered-elsewhere', handleAnsweredElsewhere);
      socket.off('group-call:kicked', handleKicked);
      socket.off('group-call:ended', handleEnded);
    };
  }, [
    myUserId,
    isInDirectCall,
    createPeerConnectionForUser,
    drainIceQueue,
    closePeerConnection,
    cleanupGroupCall,
    showToast,
  ]);

  // Cleanup khi unmount
  useEffect(() => {
    return () => {
      const curr = groupCallStateRef.current;
      if (curr?.callId && curr.status !== 'incoming') {
        socket.emit('group-call:leave', { callId: curr.callId });
      }
      cleanupGroupCall();
    };
  }, [cleanupGroupCall]);

  const startGroupCall = useCallback(
    async (conversation, callType = 'voice') => {
      if (!conversation?._id || conversation.type !== 'group') return;
      if (groupCallStateRef.current || isInDirectCall) {
        showToast?.('Bạn đang trong một cuộc gọi khác.', 'warning');
        return;
      }

      try {
        await acquireLocalMedia(callType);
      } catch {
        showToast?.('Không thể truy cập micro/camera. Vui lòng kiểm tra quyền trình duyệt.', 'error');
        return;
      }

      socket.emit(
        'group-call:start',
        { conversationId: conversation._id, callType },
        (res) => {
          if (!res?.success) {
            cleanupGroupCall();
            if (res?.code === 'GROUP_CALL_ALREADY_ACTIVE' && res.activeCall) {
              setActiveGroupCallsByConv((prev) => ({
                ...prev,
                [conversation._id]: res.activeCall,
              }));
            }
            showToast?.(res?.error || 'Không thể bắt đầu cuộc gọi nhóm.', 'warning');
            return;
          }

          const cs = res.callState;
          setGroupCallState({
            callId: cs.callId,
            conversationId: cs.conversationId,
            conversationName: cs.conversationName,
            conversationAvatar: cs.conversationAvatar || '',
            callType: cs.callType,
            status: 'calling',
            maxParticipants: cs.maxParticipants,
            participants: cs.participants || [],
            connectedAt: cs.connectedAt || null,
            isMuted: false,
            isVideoOff: cs.callType !== 'video',
          });
        }
      );
    },
    [acquireLocalMedia, cleanupGroupCall, isInDirectCall, showToast]
  );

  const joinGroupCall = useCallback(
    async (callId, callType = 'voice', meta = {}) => {
      if (!callId) return;
      if (isInDirectCall) {
        showToast?.('Vui lòng kết thúc cuộc gọi hiện tại trước khi tham gia cuộc gọi nhóm.', 'warning');
        return;
      }

      try {
        await acquireLocalMedia(callType);
      } catch {
        showToast?.('Không thể truy cập micro/camera. Vui lòng kiểm tra quyền trình duyệt.', 'error');
        return;
      }

      socket.emit('group-call:join', { callId }, (res) => {
        if (!res?.success) {
          cleanupGroupCall();
          showToast?.(res?.error || 'Không thể tham gia cuộc gọi nhóm.', 'warning');
          return;
        }
        const cs = res.callState;
        soundService.stopCallRingtones();
        setGroupCallState({
          callId: cs.callId,
          conversationId: cs.conversationId,
          conversationName: cs.conversationName || meta.conversationName || 'Nhóm trò chuyện',
          conversationAvatar: cs.conversationAvatar || meta.conversationAvatar || '',
          callType: cs.callType,
          status: cs.status === 'connected' ? 'connected' : 'calling',
          maxParticipants: cs.maxParticipants,
          participants: cs.participants || [],
          connectedAt: cs.connectedAt || Date.now(),
          isMuted: false,
          isVideoOff: cs.callType !== 'video',
        });
      });
    },
    [acquireLocalMedia, cleanupGroupCall, isInDirectCall, showToast]
  );

  const declineGroupCall = useCallback(() => {
    const curr = groupCallStateRef.current;
    if (!curr?.callId) return;
    socket.emit('group-call:decline', { callId: curr.callId });
    cleanupGroupCall();
  }, [cleanupGroupCall]);

  const leaveGroupCall = useCallback(() => {
    const curr = groupCallStateRef.current;
    if (curr?.callId) {
      socket.emit('group-call:leave', { callId: curr.callId });
    }
    soundService.playCallEnd();
    cleanupGroupCall();
  }, [cleanupGroupCall]);

  const toggleGroupAudio = useCallback(() => {
    const stream = localStreamRef.current;
    const curr = groupCallStateRef.current;
    if (!stream || !curr) return;
    const nextMuted = !curr.isMuted;
    stream.getAudioTracks().forEach((t) => {
      t.enabled = !nextMuted;
    });
    setGroupCallState((prev) => (prev ? { ...prev, isMuted: nextMuted } : null));
    socket.emit('group-call:media-toggle', {
      callId: curr.callId,
      isMuted: nextMuted,
      isVideoOff: curr.isVideoOff,
    });
  }, []);

  const toggleGroupVideo = useCallback(() => {
    const stream = localStreamRef.current;
    const curr = groupCallStateRef.current;
    if (!stream || !curr || curr.callType !== 'video') return;
    const nextVideoOff = !curr.isVideoOff;
    stream.getVideoTracks().forEach((t) => {
      t.enabled = !nextVideoOff;
    });
    setGroupCallState((prev) => (prev ? { ...prev, isVideoOff: nextVideoOff } : null));
    socket.emit('group-call:media-toggle', {
      callId: curr.callId,
      isMuted: curr.isMuted,
      isVideoOff: nextVideoOff,
    });
  }, []);

  const switchGroupCamera = useCallback(async () => {
    const stream = localStreamRef.current;
    const curr = groupCallStateRef.current;
    if (!stream || !curr || curr.callType !== 'video') return;
    const nextMode = cameraFacingMode === 'user' ? 'environment' : 'user';
    try {
      const pcs = Array.from(peerConnectionsRef.current.values());
      const firstPc = pcs[0] || null;
      const result = await switchCameraTrack({
        localStream: stream,
        peerConnection: firstPc,
        targetFacingMode: nextMode,
      });
      if (result?.newTrack && pcs.length > 1) {
        for (let i = 1; i < pcs.length; i += 1) {
          const sender = pcs[i].getSenders().find((s) => s.track?.kind === 'video');
          if (sender) await sender.replaceTrack(result.newTrack).catch(() => {});
        }
      }
      setLocalStream(new MediaStream(stream.getTracks()));
      setCameraFacingMode(nextMode);
    } catch {
      showToast?.('Không thể chuyển camera trên thiết bị này.', 'warning');
    }
  }, [cameraFacingMode, showToast]);

  return {
    groupCallState,
    localStream,
    remoteStreams,
    peerStatuses,
    activeGroupCallsByConv,
    cameraFacingMode,
    startGroupCall,
    joinGroupCall,
    declineGroupCall,
    leaveGroupCall,
    toggleGroupAudio,
    toggleGroupVideo,
    switchGroupCamera,
  };
}
