import { Conversation } from '../models/Conversation.js';
import { User } from '../models/User.js';
import { Message } from '../models/Message.js';
import { CallSession } from '../models/CallSession.js';
import { isValidObjectId } from '../middleware/validate.js';
import { env } from '../config/env.js';
import {
  getSystemSettings,
  evaluateUserCallEligibility,
  recordCallUsageSeconds,
  revokeSessionTurnCredentials,
} from '../services/callPolicy.service.js';

export const GROUP_VIDEO_MAX_PARTICIPANTS = 4;
export const GROUP_VOICE_MAX_PARTICIPANTS = 6;

const activeGroupCalls = new Map(); // callId -> GroupCallRuntime
const conversationActiveGroupCall = new Map(); // conversationId -> callId
const userActiveGroupCall = new Map(); // userId -> callId

let sweeperStarted = false;

function serializeParticipant(p) {
  return {
    userId: p.userId,
    username: p.username || '',
    displayName: p.displayName || p.username || 'Thành viên',
    avatarUrl: p.avatarUrl || '',
    status: p.status,
    joinedAt: p.joinedAt || null,
    isMuted: Boolean(p.isMuted),
    isVideoOff: Boolean(p.isVideoOff),
  };
}

function serializeGroupCall(call) {
  if (!call) return null;
  const participants = Array.from(call.participants.values()).map(serializeParticipant);
  const joinedCount = participants.filter((p) => p.status === 'joined').length;
  return {
    callId: call.callId,
    conversationId: call.conversationId,
    conversationName: call.conversationName,
    conversationAvatar: call.conversationAvatar || '',
    callerId: call.callerId,
    callType: call.callType,
    status: call.status,
    maxParticipants: call.maxParticipants,
    joinedCount,
    startedAt: call.startedAt,
    connectedAt: call.connectedAt || null,
    expiresAt: call.expiresAt || null,
    participants,
  };
}

async function recordGroupCallHistoryMessage(io, call, { totalDurationSec = 0, endedAtMs = Date.now() } = {}) {
  if (!call?.callId || !call?.conversationId || !call?.callerId) return null;

  const isVideo = call.callType === 'video';
  const isConnected = Boolean(call.hadTwoJoined) || totalDurationSec > 0;
  const cardStatus = isConnected ? 'completed' : 'failed';
  const durationSeconds = isConnected ? Math.max(0, Math.floor(totalDurationSec)) : 0;
  const contentText = isConnected
    ? isVideo
      ? 'Cuộc gọi video nhóm'
      : 'Cuộc gọi thoại nhóm'
    : 'Cuộc gọi không thành công';

  const endedAt = new Date(endedAtMs);
  const startedAt = call.startedAt ? new Date(call.startedAt) : endedAt;
  const connectedAt = call.connectedAt ? new Date(call.connectedAt) : null;

  const callInfo = {
    callId: call.callId,
    callerId: call.callerId,
    receiverId: null,
    callType: isVideo ? 'video' : 'audio',
    isGroupCall: true,
    callMode: 'group',
    status: cardStatus,
    startedAt,
    answeredAt: connectedAt,
    connectedAt,
    endedAt,
    durationSeconds,
  };

  try {
    // Atomic Upsert với $setOnInsert: Đảm bảo mỗi cuộc gọi nhóm chỉ tạo đúng 1 thẻ Call Card duy nhất
    const upsertResult = await Message.findOneAndUpdate(
      { 'callInfo.callId': call.callId },
      {
        $setOnInsert: {
          conversationId: call.conversationId,
          senderId: call.callerId,
          content: contentText,
          type: 'call',
          callInfo,
          readBy: [{ userId: call.callerId, readAt: endedAt }],
        },
      },
      {
        upsert: true,
        new: true,
        setDefaultsOnInsert: true,
        includeResultMetadata: true,
      }
    );

    const callMessage = upsertResult?.value || upsertResult;
    const wasInserted = upsertResult?.lastErrorObject
      ? Boolean(upsertResult.lastErrorObject.upserted)
      : true;

    if (!callMessage || !wasInserted) {
      return callMessage;
    }

    await Conversation.findByIdAndUpdate(call.conversationId, {
      lastMessageId: callMessage._id,
      lastMessageAt: callMessage.createdAt,
    });

    const populatedMessage = await Message.findById(callMessage._id)
      .populate('senderId', 'username displayName avatarUrl')
      .populate('callInfo.callerId', 'username displayName avatarUrl');

    if (io && populatedMessage) {
      const convIdStr = call.conversationId.toString();
      const memberIds = Array.from(call.participants.keys());

      // Chained .to() giúp Socket.IO tự động khử trùng lặp socket (mỗi kết nối nhận đúng 1 sự kiện)
      let msgTarget = io.to(`conversation:${convIdStr}`);
      for (const memberId of memberIds) {
        msgTarget = msgTarget.to(`user:${memberId}`);
      }
      msgTarget.emit('message:new', {
        message: populatedMessage,
        conversationId: convIdStr,
      });

      const updatedConv = await Conversation.findById(call.conversationId)
        .populate('members', 'username displayName avatarUrl lastSeen bio blockedUsers')
        .populate('admins', 'username displayName avatarUrl')
        .populate({
          path: 'lastMessageId',
          select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
          populate: { path: 'senderId', select: 'username displayName avatarUrl' },
        });

      if (updatedConv && memberIds.length > 0) {
        const convPayload = {
          ...updatedConv.toObject(),
          conversationId: convIdStr,
          lastMessageId: populatedMessage,
          lastMessageAt: callMessage.createdAt,
          updatedAt: callMessage.createdAt,
        };
        let convTarget = io.to(`user:${memberIds[0]}`);
        for (let i = 1; i < memberIds.length; i += 1) {
          convTarget = convTarget.to(`user:${memberIds[i]}`);
        }
        convTarget.emit('conversation:updated', convPayload);
      }
    }

    return populatedMessage;
  } catch (err) {
    console.warn('[GroupCall] recordGroupCallHistoryMessage warning:', err?.message);
    return null;
  }
}

async function syncParticipantsToDb(call) {
  try {
    const participantsArr = Array.from(call.participants.values()).map((p) => ({
      userId: p.userId,
      status: p.status,
      joinedAt: p.joinedAt ? new Date(p.joinedAt) : null,
      leftAt: p.leftAt ? new Date(p.leftAt) : null,
      durationSeconds: p.durationSeconds || 0,
    }));
    await CallSession.updateOne(
      { callId: call.callId },
      {
        $set: {
          status: call.status,
          connectedAt: call.connectedAt ? new Date(call.connectedAt) : null,
          expiresAt: call.expiresAt ? new Date(call.expiresAt) : null,
          participants: participantsArr,
        },
      }
    );
  } catch (err) {
    console.warn('[GroupCall] syncParticipantsToDb warning:', err?.message);
  }
}

async function endGroupCall(io, callId, { dbStatus = 'ended', reason = 'Cuộc gọi nhóm đã kết thúc.' } = {}) {
  const call = activeGroupCalls.get(callId);
  if (!call || call.isFinalized) return null;
  call.isFinalized = true;

  if (call.ringTimer) {
    clearTimeout(call.ringTimer);
    call.ringTimer = null;
  }

  activeGroupCalls.delete(callId);
  if (conversationActiveGroupCall.get(call.conversationId) === callId) {
    conversationActiveGroupCall.delete(call.conversationId);
  }

  const nowMs = Date.now();
  const usageUpdates = [];

  for (const p of call.participants.values()) {
    if (userActiveGroupCall.get(p.userId) === callId) {
      userActiveGroupCall.delete(p.userId);
    }
    if (p.status === 'joined') {
      p.leftAt = nowMs;
      const startRef = call.connectedAt ? Math.max(p.joinedAt || call.connectedAt, call.connectedAt) : null;
      const sec = startRef && nowMs > startRef ? Math.floor((nowMs - startRef) / 1000) : 0;
      p.durationSeconds = (p.durationSeconds || 0) + sec;
      p.status = 'left';
      if (sec > 0) {
        usageUpdates.push(recordCallUsageSeconds(p.userId, sec));
      }
    } else if (p.status === 'ringing') {
      p.status = 'missed';
    }
  }

  const totalDurationSec =
    call.connectedAt && nowMs > call.connectedAt
      ? Math.floor((nowMs - call.connectedAt) / 1000)
      : 0;

  call.status = dbStatus;

  if (usageUpdates.length > 0) {
    await Promise.allSettled(usageUpdates);
  }

  try {
    const doc = await CallSession.findOneAndUpdate(
      { callId },
      {
        $set: {
          status: dbStatus,
          endedAt: new Date(nowMs),
          durationSeconds: totalDurationSec,
          endReason: reason,
          participants: Array.from(call.participants.values()).map((p) => ({
            userId: p.userId,
            status: p.status,
            joinedAt: p.joinedAt ? new Date(p.joinedAt) : null,
            leftAt: p.leftAt ? new Date(p.leftAt) : null,
            durationSeconds: p.durationSeconds || 0,
          })),
        },
      },
      { new: true }
    );
    if (doc?.issuedTurnUsernames?.length > 0) {
      await revokeSessionTurnCredentials(doc.issuedTurnUsernames);
    }
  } catch (err) {
    console.warn('[GroupCall] endGroupCall DB update warning:', err?.message);
  }

  // Phát sự kiện kết thúc tới phòng gọi và toàn bộ thành viên nhóm
  const payload = {
    callId,
    conversationId: call.conversationId,
    status: dbStatus,
    reason,
    durationSeconds: totalDurationSec,
  };
  io.to(`call:${callId}`).emit('group-call:ended', payload);
  for (const p of call.participants.values()) {
    io.to(`user:${p.userId}`).emit('group-call:ended', payload);
  }
  io.to(`conversation:${call.conversationId}`).emit('group-call:state', {
    conversationId: call.conversationId,
    activeCall: null,
  });

  if (typeof io.in === 'function') {
    io.in(`call:${callId}`).socketsLeave(`call:${callId}`);
  }

  await recordGroupCallHistoryMessage(io, call, {
    totalDurationSec,
    endedAtMs: nowMs,
  });
  return call;
}

async function removeParticipantFromGroupCall(
  io,
  call,
  targetUserId,
  { reason = '', kicked = false, kickedCode = '' } = {}
) {
  if (!call || call.isFinalized) return;
  const uidStr = String(targetUserId);
  const participant = call.participants.get(uidStr);
  if (!participant || participant.status !== 'joined') return;

  const nowMs = Date.now();
  participant.status = 'left';
  participant.leftAt = nowMs;

  if (userActiveGroupCall.get(uidStr) === call.callId) {
    userActiveGroupCall.delete(uidStr);
  }

  const startRef = call.connectedAt
    ? Math.max(participant.joinedAt || call.connectedAt, call.connectedAt)
    : null;
  const sec = startRef && nowMs > startRef ? Math.floor((nowMs - startRef) / 1000) : 0;
  participant.durationSeconds = (participant.durationSeconds || 0) + sec;
  if (sec > 0) {
    await recordCallUsageSeconds(uidStr, sec).catch(() => {});
  }

  if (typeof io.in === 'function') {
    io.in(`user:${uidStr}`).socketsLeave(`call:${call.callId}`);
  }

  if (kicked) {
    io.to(`user:${uidStr}`).emit('group-call:kicked', {
      callId: call.callId,
      conversationId: call.conversationId,
      code: kickedCode || 'DAILY_QUOTA_EXCEEDED',
      reason: reason || 'Bạn đã chạm giới hạn thời gian gọi trong ngày.',
    });
  }

  io.to(`call:${call.callId}`).emit('group-call:participant-left', {
    callId: call.callId,
    conversationId: call.conversationId,
    userId: uidStr,
    reason,
    callState: serializeGroupCall(call),
  });

  const joinedParticipants = Array.from(call.participants.values()).filter(
    (p) => p.status === 'joined'
  );

  // Kết thúc hoàn toàn nếu không còn ai, hoặc sau khi đã có >= 2 người kết nối mà tụt xuống < 2,
  // hoặc người gọi rời đi khi chưa có ai khác bắt máy
  if (
    joinedParticipants.length === 0 ||
    (call.hadTwoJoined && joinedParticipants.length < 2) ||
    (!call.hadTwoJoined && uidStr === call.callerId)
  ) {
    await endGroupCall(io, call.callId, {
      dbStatus: call.hadTwoJoined ? 'ended' : 'cancelled',
      reason: call.hadTwoJoined
        ? 'Cuộc gọi nhóm đã kết thúc do không đủ thành viên tiếp tục.'
        : 'Người gọi đã hủy cuộc gọi nhóm.',
    });
    return;
  }

  await syncParticipantsToDb(call);
  io.to(`conversation:${call.conversationId}`).emit('group-call:state', {
    conversationId: call.conversationId,
    activeCall: serializeGroupCall(call),
  });
}

function ensureGroupCallSweeper(io) {
  if (sweeperStarted) return;
  sweeperStarted = true;

  const timer = setInterval(async () => {
    const nowMs = Date.now();
    for (const call of Array.from(activeGroupCalls.values())) {
      if (call.isFinalized) continue;

      // 1. Kiểm tra giới hạn tổng thời lượng cuộc gọi (mặc định 5 phút từ lúc >= 2 người kết nối)
      if (call.expiresAt && nowMs >= call.expiresAt) {
        await endGroupCall(io, call.callId, {
          dbStatus: 'timeout_limit',
          reason: 'Cuộc gọi nhóm đã kết thúc do chạm giới hạn thời lượng tối đa.',
        });
        continue;
      }

      // 2. Kiểm tra hạn mức gọi trong ngày (15 phút/ngày) của từng thành viên
      for (const p of Array.from(call.participants.values())) {
        if (p.status === 'joined' && p.personalExpiresAt && nowMs >= p.personalExpiresAt) {
          await removeParticipantFromGroupCall(io, call, p.userId, {
            kicked: true,
            kickedCode: 'DAILY_QUOTA_EXCEEDED',
            reason: 'Bạn đã sử dụng hết hạn mức thời gian gọi trong ngày.',
          });
          if (call.isFinalized) break;
        }
      }
    }
  }, 3000);

  if (typeof timer.unref === 'function') {
    timer.unref();
  }
}

export function getActiveGroupCallForUser(userId) {
  const callId = userActiveGroupCall.get(String(userId));
  return callId ? activeGroupCalls.get(callId) || null : null;
}

export async function handleUserDisconnectFromGroupCall(io, userId) {
  const uidStr = String(userId);
  const callId = userActiveGroupCall.get(uidStr);
  if (!callId) return;
  const call = activeGroupCalls.get(callId);
  if (!call || call.isFinalized) return;
  await removeParticipantFromGroupCall(io, call, uidStr, {
    reason: 'Thành viên mất kết nối.',
  });
}

export function registerGroupCallHandlers(io, socket, userId, { isUserInDirectCall = () => false } = {}) {
  ensureGroupCallSweeper(io);

  // 0. Kiểm tra cuộc gọi nhóm đang diễn ra (hỗ trợ Late Join Banner khi mở khung chat / F5)
  socket.on('group-call:get-active', async (payload, callback) => {
    try {
      const { conversationId } = payload || {};
      if (!conversationId || !isValidObjectId(conversationId)) {
        if (typeof callback === 'function') callback({ success: true, activeCall: null });
        return;
      }
      const conv = await Conversation.findById(conversationId).select('type members').lean();
      if (
        !conv ||
        conv.type !== 'group' ||
        !(conv.members || []).some((m) => m.toString() === userId)
      ) {
        if (typeof callback === 'function') {
          callback({ success: false, error: 'Bạn không phải thành viên của nhóm này.' });
        }
        return;
      }
      const callId = conversationActiveGroupCall.get(conversationId.toString());
      const call = callId ? activeGroupCalls.get(callId) : null;
      if (typeof callback === 'function') {
        callback({
          success: true,
          activeCall: call && !call.isFinalized ? serializeGroupCall(call) : null,
        });
      }
    } catch (err) {
      if (typeof callback === 'function') callback({ success: false, error: err.message });
    }
  });

  // 1. Khởi tạo cuộc gọi nhóm (group-call:start)
  socket.on('group-call:start', async (payload, callback) => {
    try {
      const { conversationId, callType = 'voice' } = payload || {};
      const validCallType = callType === 'video' ? 'video' : 'voice';

      if (!conversationId || !isValidObjectId(conversationId)) {
        if (typeof callback === 'function') {
          callback({ success: false, error: 'ID nhóm trò chuyện không hợp lệ.' });
        }
        return;
      }

      const convIdStr = conversationId.toString();
      const conv = await Conversation.findById(convIdStr)
        .populate('members', 'username displayName avatarUrl')
        .lean();

      if (!conv || conv.type !== 'group') {
        if (typeof callback === 'function') {
          callback({ success: false, code: 'NOT_FOUND', error: 'Không tìm thấy nhóm trò chuyện.' });
        }
        return;
      }

      const members = conv.members || [];
      const isOfficialMember = members.some((m) => (m._id || m).toString() === userId);
      if (!isOfficialMember) {
        if (typeof callback === 'function') {
          callback({
            success: false,
            code: 'FORBIDDEN',
            error: 'Chỉ thành viên chính thức của nhóm mới có thể bắt đầu cuộc gọi.',
          });
        }
        return;
      }

      // Không tạo cuộc gọi trùng lặp nếu nhóm đang có cuộc gọi diễn ra
      const existingCallId = conversationActiveGroupCall.get(convIdStr);
      if (existingCallId && activeGroupCalls.has(existingCallId)) {
        const existingCall = activeGroupCalls.get(existingCallId);
        if (typeof callback === 'function') {
          callback({
            success: false,
            code: 'GROUP_CALL_ALREADY_ACTIVE',
            error: 'Nhóm hiện đang có một cuộc gọi diễn ra. Bạn có thể bấm Tham gia.',
            activeCall: serializeGroupCall(existingCall),
          });
        }
        return;
      }

      if (userActiveGroupCall.has(userId) || isUserInDirectCall(userId)) {
        if (typeof callback === 'function') {
          callback({
            success: false,
            code: 'USER_BUSY',
            error: 'Bạn đang tham gia một cuộc gọi khác.',
          });
        }
        return;
      }

      const [freshCaller, systemSettings] = await Promise.all([
        User.findById(userId),
        getSystemSettings(),
      ]);
      const eligibility = evaluateUserCallEligibility(freshCaller, validCallType, systemSettings);
      if (!eligibility.allowed) {
        if (typeof callback === 'function') {
          callback({ success: false, code: eligibility.code, error: eligibility.reason });
        }
        return;
      }

      const maxParticipants =
        validCallType === 'video' ? GROUP_VIDEO_MAX_PARTICIPANTS : GROUP_VOICE_MAX_PARTICIPANTS;
      const callId = `gcall_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      const nowMs = Date.now();
      const ringTimeoutMs = env.getCallRingTimeoutMs();

      const participantsMap = new Map();
      for (const m of members) {
        const mId = (m._id || m).toString();
        const isCaller = mId === userId;
        participantsMap.set(mId, {
          userId: mId,
          username: m.username || '',
          displayName: m.displayName || m.username || 'Thành viên',
          avatarUrl: m.avatarUrl || '',
          status: isCaller ? 'joined' : 'ringing',
          joinedAt: isCaller ? nowMs : null,
          leftAt: null,
          durationSeconds: 0,
          isMuted: false,
          isVideoOff: validCallType !== 'video',
          personalExpiresAt: isCaller ? nowMs + eligibility.remainingDailySeconds * 1000 : null,
        });
      }

      await CallSession.create({
        callId,
        conversationId: convIdStr,
        callerId: userId,
        calleeId: null,
        callMode: 'group',
        callType: validCallType,
        maxParticipants,
        status: 'ringing',
        startedAt: new Date(nowMs),
        maxAllowedSeconds: eligibility.maxPerCallSeconds,
        participants: Array.from(participantsMap.values()).map((p) => ({
          userId: p.userId,
          status: p.status,
          joinedAt: p.joinedAt ? new Date(p.joinedAt) : null,
          leftAt: null,
          durationSeconds: 0,
        })),
      });

      const callRuntime = {
        callId,
        conversationId: convIdStr,
        conversationName: conv.name || 'Nhóm trò chuyện',
        conversationAvatar: conv.avatarUrl || '',
        callerId: userId,
        callType: validCallType,
        maxParticipants,
        status: 'ringing',
        startedAt: nowMs,
        connectedAt: null,
        expiresAt: null,
        maxAllowedSeconds: eligibility.maxPerCallSeconds,
        hadTwoJoined: false,
        isFinalized: false,
        participants: participantsMap,
        ringTimer: null,
      };

      // Bộ đếm chờ 30 giây theo thời gian máy chủ
      callRuntime.ringTimer = setTimeout(async () => {
        try {
          const liveCall = activeGroupCalls.get(callId);
          if (!liveCall || liveCall.isFinalized) return;
          liveCall.ringTimer = null;

          const missedUserIds = [];
          let joinedCount = 0;
          for (const p of liveCall.participants.values()) {
            if (p.status === 'joined') {
              joinedCount += 1;
            } else if (p.status === 'ringing') {
              p.status = 'missed';
              missedUserIds.push(p.userId);
            }
          }

          for (const mId of missedUserIds) {
            io.to(`user:${mId}`).emit('group-call:ring-timeout', {
              callId,
              conversationId: convIdStr,
              reason: 'Cuộc gọi nhóm nhỡ.',
            });
          }

          if (joinedCount < 2) {
            await endGroupCall(io, callId, {
              dbStatus: 'missed',
              reason: 'Không có thành viên nào bắt máy.',
            });
          } else {
            await syncParticipantsToDb(liveCall);
            io.to(`call:${callId}`).emit('group-call:participant-updated', {
              callId,
              callState: serializeGroupCall(liveCall),
            });
          }
        } catch (err) {
          console.error('[GroupCall ringTimer Error]', err);
        }
      }, ringTimeoutMs);

      activeGroupCalls.set(callId, callRuntime);
      conversationActiveGroupCall.set(convIdStr, callId);
      userActiveGroupCall.set(userId, callId);

      socket.join(`call:${callId}`);

      const serialized = serializeGroupCall(callRuntime);
      const callerInfo = {
        _id: socket.user._id,
        username: socket.user.username,
        displayName: socket.user.displayName,
        avatarUrl: socket.user.avatarUrl,
      };

      // Gửi cuộc gọi đến cho các thành viên còn lại (bỏ qua nếu họ đang bận trong cuộc gọi khác để không đổ chuông chồng)
      for (const m of members) {
        const mId = (m._id || m).toString();
        if (mId === userId) continue;
        if (isUserInDirectCall(mId) || userActiveGroupCall.has(mId)) {
          const busyEntry = participantsMap.get(mId);
          if (busyEntry) busyEntry.status = 'missed';
          continue;
        }
        io.to(`user:${mId}`).emit('group-call:incoming', {
          callId,
          conversationId: convIdStr,
          conversationName: conv.name || 'Nhóm trò chuyện',
          conversationAvatar: conv.avatarUrl || '',
          callType: validCallType,
          maxParticipants,
          caller: callerInfo,
          callState: serialized,
        });
      }

      io.to(`conversation:${convIdStr}`).emit('group-call:state', {
        conversationId: convIdStr,
        activeCall: serialized,
      });

      if (typeof callback === 'function') {
        callback({ success: true, callState: serialized });
      }
    } catch (err) {
      console.error('[Socket group-call:start Error]', err);
      if (typeof callback === 'function') {
        callback({ success: false, error: 'Không thể khởi tạo cuộc gọi nhóm.' });
      }
    }
  });

  // 2. Tham gia / Chấp nhận cuộc gọi nhóm (bao gồm Late Join)
  socket.on('group-call:join', async (payload, callback) => {
    try {
      const { callId } = payload || {};
      const call = activeGroupCalls.get(callId);
      if (!call || call.isFinalized) {
        if (typeof callback === 'function') {
          callback({ success: false, error: 'Cuộc gọi nhóm không tồn tại hoặc đã kết thúc.' });
        }
        return;
      }

      // Xác minh thành viên chính thức của nhóm
      const conv = await Conversation.findById(call.conversationId).select('type members').lean();
      if (
        !conv ||
        conv.type !== 'group' ||
        !(conv.members || []).some((m) => m.toString() === userId)
      ) {
        if (typeof callback === 'function') {
          callback({
            success: false,
            code: 'FORBIDDEN',
            error: 'Bạn không phải thành viên chính thức của nhóm này.',
          });
        }
        return;
      }

      const [freshUser, systemSettings] = await Promise.all([
        User.findById(userId),
        getSystemSettings(),
      ]);
      const eligibility = evaluateUserCallEligibility(freshUser, call.callType, systemSettings);
      if (!eligibility.allowed) {
        if (typeof callback === 'function') {
          callback({ success: false, code: eligibility.code, error: eligibility.reason });
        }
        return;
      }

      const existingJoined = Array.from(call.participants.values()).filter(
        (p) => p.status === 'joined' && p.userId !== userId
      );
      const currentEntry = call.participants.get(userId);
      const alreadyJoined = currentEntry?.status === 'joined';

      if (
        !alreadyJoined &&
        (isUserInDirectCall(userId) ||
          (userActiveGroupCall.has(userId) && userActiveGroupCall.get(userId) !== callId))
      ) {
        if (typeof callback === 'function') {
          callback({
            success: false,
            code: 'USER_BUSY',
            error: 'Bạn đang bận trong một cuộc gọi khác.',
          });
        }
        return;
      }

      if (!alreadyJoined && existingJoined.length >= call.maxParticipants) {
        if (typeof callback === 'function') {
          callback({
            success: false,
            code: 'GROUP_CALL_FULL',
            error: `Cuộc gọi ${call.callType === 'video' ? 'video' : 'thoại'} nhóm đã đạt giới hạn tối đa ${call.maxParticipants} người.`,
          });
        }
        return;
      }

      const nowMs = Date.now();
      const updatedEntry = {
        userId,
        username: socket.user.username || '',
        displayName: socket.user.displayName || socket.user.username || 'Thành viên',
        avatarUrl: socket.user.avatarUrl || '',
        status: 'joined',
        joinedAt: currentEntry?.joinedAt || nowMs,
        leftAt: null,
        durationSeconds: currentEntry?.durationSeconds || 0,
        isMuted: false,
        isVideoOff: call.callType !== 'video',
        personalExpiresAt: nowMs + eligibility.remainingDailySeconds * 1000,
      };
      call.participants.set(userId, updatedEntry);
      userActiveGroupCall.set(userId, callId);

      // Khi người thứ 2 tham gia thành công -> chuyển sang connected và bắt đầu tính hạn mức 5 phút/cuộc.
      // Lưu ý: KHÔNG hủy ringTimer nếu vẫn còn thành viên khác đang ở trạng thái 'ringing'
      // để mốc 30 giây vẫn tắt chuông và đánh dấu 'missed' cho riêng những người chưa bắt máy.
      if (!call.hadTwoJoined && existingJoined.length >= 1) {
        call.hadTwoJoined = true;
        call.status = 'connected';
        call.connectedAt = nowMs;
        call.expiresAt = nowMs + call.maxAllowedSeconds * 1000;
      }
      const hasStillRinging = Array.from(call.participants.values()).some(
        (p) => p.status === 'ringing'
      );
      if (!hasStillRinging && call.ringTimer) {
        clearTimeout(call.ringTimer);
        call.ringTimer = null;
      }

      socket.join(`call:${callId}`);
      socket.to(`user:${userId}`).emit('group-call:answered-elsewhere', { callId });

      await syncParticipantsToDb(call);

      const serialized = serializeGroupCall(call);

      // Thông báo cho các peer đã có mặt trong phòng -> họ sẽ chủ động tạo RTCPeerConnection và gửi Offer tới người mới (Offer Glare Prevention)
      socket.to(`call:${callId}`).emit('group-call:participant-joined', {
        callId,
        participant: serializeParticipant(updatedEntry),
        callState: serialized,
      });

      io.to(`conversation:${call.conversationId}`).emit('group-call:state', {
        conversationId: call.conversationId,
        activeCall: serialized,
      });

      if (typeof callback === 'function') {
        callback({
          success: true,
          callState: serialized,
          existingPeers: existingJoined.map(serializeParticipant),
        });
      }
    } catch (err) {
      console.error('[Socket group-call:join Error]', err);
      if (typeof callback === 'function') {
        callback({ success: false, error: 'Không thể tham gia cuộc gọi nhóm.' });
      }
    }
  });

  // 3. Từ chối cuộc gọi nhóm (chỉ từ chối cá nhân; nếu tất cả đều từ chối mới kết thúc)
  socket.on('group-call:decline', async (payload, callback) => {
    try {
      const { callId } = payload || {};
      const call = activeGroupCalls.get(callId);
      if (!call || call.isFinalized) {
        if (typeof callback === 'function') callback({ success: true });
        return;
      }

      const entry = call.participants.get(userId);
      if (entry && entry.status === 'ringing') {
        entry.status = 'declined';
        await syncParticipantsToDb(call);
        io.to(`call:${callId}`).emit('group-call:participant-updated', {
          callId,
          callState: serializeGroupCall(call),
        });
        socket.to(`user:${userId}`).emit('group-call:answered-elsewhere', { callId });

        const stillRingingOrJoinedOthers = Array.from(call.participants.values()).some(
          (p) => p.userId !== call.callerId && (p.status === 'ringing' || p.status === 'joined')
        );
        if (!call.hadTwoJoined && !stillRingingOrJoinedOthers) {
          await endGroupCall(io, callId, {
            dbStatus: 'rejected',
            reason: 'Tất cả thành viên đã từ chối cuộc gọi.',
          });
        }
      }

      if (typeof callback === 'function') callback({ success: true });
    } catch (err) {
      if (typeof callback === 'function') callback({ success: false, error: err.message });
    }
  });

  // 4. Rời cuộc gọi nhóm (Leave)
  socket.on('group-call:leave', async (payload, callback) => {
    try {
      const { callId } = payload || {};
      const call = activeGroupCalls.get(callId);
      if (call && !call.isFinalized) {
        await removeParticipantFromGroupCall(io, call, userId, {
          reason: 'Thành viên đã rời khỏi cuộc gọi.',
        });
      }
      if (typeof callback === 'function') callback({ success: true });
    } catch (err) {
      if (typeof callback === 'function') callback({ success: false, error: err.message });
    }
  });

  // 5. Chuyển tiếp SDP Offer / Answer theo cặp (Mesh Signaling)
  socket.on('group-call:signal', (payload) => {
    try {
      const { callId, targetUserId, signalType, sdp } = payload || {};
      const call = activeGroupCalls.get(callId);
      if (!call || call.isFinalized || !targetUserId || !sdp) return;

      const senderP = call.participants.get(userId);
      const targetP = call.participants.get(String(targetUserId));
      if (senderP?.status !== 'joined' || targetP?.status !== 'joined') return;

      io.to(`user:${targetUserId}`).emit('group-call:signal', {
        callId,
        fromUserId: userId,
        signalType,
        sdp,
      });
    } catch (err) {
      console.error('[Socket group-call:signal Error]', err);
    }
  });

  // 6. Chuyển tiếp ICE Candidate theo cặp (Mesh ICE)
  socket.on('group-call:ice-candidate', (payload) => {
    try {
      const { callId, targetUserId, candidate } = payload || {};
      const call = activeGroupCalls.get(callId);
      if (!call || call.isFinalized || !targetUserId || !candidate) return;

      const senderP = call.participants.get(userId);
      const targetP = call.participants.get(String(targetUserId));
      if (senderP?.status !== 'joined' || targetP?.status !== 'joined') return;

      io.to(`user:${targetUserId}`).emit('group-call:ice-candidate', {
        callId,
        fromUserId: userId,
        candidate,
      });
    } catch (err) {
      console.error('[Socket group-call:ice-candidate Error]', err);
    }
  });

  // 7. Đồng bộ trạng thái Mic / Camera trong nhóm
  socket.on('group-call:media-toggle', (payload) => {
    try {
      const { callId, isMuted, isVideoOff } = payload || {};
      const call = activeGroupCalls.get(callId);
      if (!call || call.isFinalized) return;

      const p = call.participants.get(userId);
      if (!p || p.status !== 'joined') return;
      if (typeof isMuted === 'boolean') p.isMuted = isMuted;
      if (typeof isVideoOff === 'boolean') p.isVideoOff = isVideoOff;

      socket.to(`call:${callId}`).emit('group-call:media-toggle', {
        callId,
        userId,
        isMuted: p.isMuted,
        isVideoOff: p.isVideoOff,
      });
    } catch (err) {
      console.error('[Socket group-call:media-toggle Error]', err);
    }
  });
}
