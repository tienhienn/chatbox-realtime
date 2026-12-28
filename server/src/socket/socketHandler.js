import { verifyToken } from '../utils/token.js';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Conversation } from '../models/Conversation.js';
import { Message, normalizeAttachments } from '../models/Message.js';
import { CallSession } from '../models/CallSession.js';
import { areFriends } from '../models/Friendship.js';
import { isValidObjectId } from '../middleware/validate.js';
import { checkBlockBetweenUsers } from '../controllers/user.controller.js';
import {
  getSystemSettings,
  evaluatePairCallEligibility,
  recordCallUsageSeconds,
  revokeSessionTurnCredentials,
} from '../services/callPolicy.service.js';
import {
  checkAndRecordMessageSend,
  resolveAutoLockExpiration,
} from '../services/antiSpam.service.js';
import {
  registerGroupCallHandlers,
  handleUserDisconnectFromGroupCall,
  getActiveGroupCallForUser,
} from './groupCallHandler.js';
import {
  registerGameHandlers,
  handleUserDisconnectFromGame,
} from './gameHandler.js';

const ALLOWED_REACTIONS = ['❤️', '👍', '😂', '😮', '😢', '😡'];
const CALL_RING_TIMEOUT_MS = env.getCallRingTimeoutMs();

/**
 * Quản lý trạng thái trực tuyến đa tab (multi-tab online tracking)
 * Map<userId, Set<socketId>>
 */
const onlineUsers = new Map();

/**
 * Quản lý bộ đệm ngắt kết nối (Disconnect grace period / debounce timer)
 * Chống flapping và race condition khi refresh trang, chuyển mạng hoặc tái kết nối
 * Map<userId, NodeJS.Timeout>
 */
const disconnectTimers = new Map();
const DISCONNECT_GRACE_PERIOD_MS = 3500;

/**
 * Quản lý phiên gọi WebRTC 1-1 đang hoạt động (in-memory signaling state)
 * activeCalls: Map<callId, CallSession>
 * userActiveCall: Map<userId, callId>
 */
const activeCalls = new Map();
const userActiveCall = new Map();

function cleanupCallSession(callId) {
  const session = activeCalls.get(callId);
  if (!session) return null;
  if (session.timeoutTimer) {
    clearTimeout(session.timeoutTimer);
    session.timeoutTimer = null;
  }
  activeCalls.delete(callId);
  if (userActiveCall.get(session.callerId) === callId) {
    userActiveCall.delete(session.callerId);
  }
  if (userActiveCall.get(session.calleeId) === callId) {
    userActiveCall.delete(session.calleeId);
  }
  return session;
}

export function getOnlineUsersCount() {
  return onlineUsers.size;
}

export function isUserOnline(userId) {
  if (!userId) return false;
  const set = onlineUsers.get(String(userId));
  return Boolean(set && set.size > 0);
}

/**
 * Cập nhật CallSession trong MongoDB, cộng dồn thời lượng vào hạn mức ngày của 2 bên
 * và thu hồi TURN credentials riêng của phiên gọi này.
 */
async function finalizeCallPersistence({
  session,
  dbStatus = 'ended',
  endedAtMs = Date.now(),
  reason = '',
  terminatedBy = null,
}) {
  if (!session || !session.callId) return null;

  const connectionStartMs = session.connectedAt || session.answeredAt || null;
  let durationSeconds = 0;
  if (
    connectionStartMs &&
    endedAtMs >= connectionStartMs &&
    ['ended', 'timeout_limit', 'terminated_by_admin'].includes(dbStatus)
  ) {
    durationSeconds = Math.max(0, Math.floor((endedAtMs - connectionStartMs) / 1000));
  }

  try {
    const updatedDoc = await CallSession.findOneAndUpdate(
      {
        callId: session.callId,
        status: { $in: ['ringing', 'connected'] },
      },
      {
        $set: {
          status: dbStatus,
          endedAt: new Date(endedAtMs),
          durationSeconds,
          endReason: reason || '',
          terminatedBy: terminatedBy || null,
        },
      },
      { new: true }
    );

    if (updatedDoc) {
      if (durationSeconds > 0) {
        await Promise.all([
          recordCallUsageSeconds(updatedDoc.callerId, durationSeconds),
          recordCallUsageSeconds(updatedDoc.calleeId, durationSeconds),
        ]);
      }
      await revokeSessionTurnCredentials(updatedDoc);
    }

    return updatedDoc;
  } catch (err) {
    console.error('[CallSession Persistence Error]', err?.message);
    return null;
  }
}

/**
 * Kết thúc cưỡng bức một cuộc gọi đang diễn ra (hết giờ, admin ngắt, hoặc khóa tài khoản)
 */
export async function terminateCallSessionUnified({
  io,
  callId,
  dbStatus = 'terminated_by_admin',
  reason = 'Cuộc gọi đã bị kết thúc bởi hệ thống.',
  code = 'CALL_TERMINATED',
  terminatedBy = null,
}) {
  const endedAtMs = Date.now();
  let session = cleanupCallSession(callId);

  if (!session) {
    const dbDoc = await CallSession.findOne({ callId });
    if (!dbDoc || !['ringing', 'connected'].includes(dbDoc.status)) {
      return null;
    }
    session = {
      callId: dbDoc.callId,
      conversationId: dbDoc.conversationId.toString(),
      callerId: dbDoc.callerId.toString(),
      calleeId: dbDoc.calleeId.toString(),
      callType: dbDoc.callType,
      status: dbDoc.status,
      createdAt: dbDoc.startedAt ? dbDoc.startedAt.getTime() : endedAtMs,
      answeredAt: dbDoc.answeredAt ? dbDoc.answeredAt.getTime() : null,
      connectedAt: dbDoc.connectedAt ? dbDoc.connectedAt.getTime() : null,
    };
  }

  const wasConnected =
    session.status === 'connected' || Boolean(session.answeredAt) || Boolean(session.connectedAt);

  if (io) {
    io.to(`user:${session.callerId}`)
      .to(`user:${session.calleeId}`)
      .emit('call:ended', {
        callId: session.callId,
        conversationId: session.conversationId,
        endedBy: terminatedBy ? String(terminatedBy) : null,
        reason,
        code,
      });
  }

  const historyStatus = wasConnected ? 'completed' : 'cancelled';
  await finalizeCallPersistence({
    session,
    dbStatus,
    endedAtMs,
    reason,
    terminatedBy,
  });
  await recordCallHistoryMessage({
    session,
    status: historyStatus,
    endedAtMs,
    io,
  });

  return session;
}

/**
 * Ngắt kết nối toàn bộ phiên của tài khoản bị khóa và kết thúc cuộc gọi đang chạy (nếu có)
 */
export async function forceDisconnectUser(io, targetUserId, reason = 'Tài khoản đã bị khóa.') {
  if (!io || !targetUserId) return;
  const uidStr = targetUserId.toString();

  // 1. Kết thúc mọi cuộc gọi đang diễn ra của tài khoản này
  const activeCallDocs = await CallSession.find({
    status: { $in: ['ringing', 'connected'] },
    $or: [{ callerId: uidStr }, { calleeId: uidStr }],
  }).select('callId');

  const inMemoryCallId = userActiveCall.get(uidStr);
  const callIds = new Set(activeCallDocs.map((d) => d.callId));
  if (inMemoryCallId) callIds.add(inMemoryCallId);

  for (const cId of callIds) {
    await terminateCallSessionUnified({
      io,
      callId: cId,
      dbStatus: 'terminated_by_admin',
      reason: 'Cuộc gọi đã kết thúc do tài khoản bị khóa.',
      code: 'ACCOUNT_SUSPENDED',
    });
  }

  // 2. Phát thông báo khóa tài khoản và ngắt toàn bộ socket của user
  io.to(`user:${uidStr}`).emit('account:suspended', {
    message: reason,
  });

  setTimeout(() => {
    try {
      io.in(`user:${uidStr}`).disconnectSockets(true);
    } catch (_) {}
  }, 150);
}

const finalizedCalls = new Set();
const TERMINAL_CALL_STATES = new Set(['completed', 'rejected', 'missed', 'cancelled', 'failed']);

/**
 * Ghi lại lịch sử cuộc gọi vào MongoDB chính xác một lần (Server-authoritative, Atomic & Immutable)
 */
async function recordCallHistoryMessage({ session, status, endedAtMs = Date.now(), io }) {
  if (!session || !session.callId) return null;
  const safeStatus = TERMINAL_CALL_STATES.has(status) ? status : 'completed';

  // Chặn mọi sự kiện đến sau khi phiên gọi đã chuyển sang trạng thái kết thúc (Terminal state)
  if (session.isFinalized || finalizedCalls.has(session.callId)) {
    return null;
  }
  session.isFinalized = true;
  session.terminalStatus = safeStatus;
  session.status = safeStatus;
  finalizedCalls.add(session.callId);

  // Giới hạn bộ nhớ cache Set
  if (finalizedCalls.size > 5000) {
    const it = finalizedCalls.values();
    for (let i = 0; i < 1000; i++) finalizedCalls.delete(it.next().value);
  }

  const startedAtMs = session.createdAt || endedAtMs;
  const connectionStartMs = session.connectedAt || session.answeredAt || null;
  const safeEndedAtMs = Math.max(
    endedAtMs,
    connectionStartMs || startedAtMs
  );

  const startedAt = new Date(startedAtMs);
  const answeredAt = session.answeredAt
    ? new Date(session.answeredAt)
    : connectionStartMs
    ? new Date(connectionStartMs)
    : null;
  const connectedAt = session.connectedAt ? new Date(session.connectedAt) : answeredAt;
  const endedAt = new Date(safeEndedAtMs);

  let durationSeconds = 0;
  if (safeStatus === 'completed' && connectionStartMs && safeEndedAtMs >= connectionStartMs) {
    durationSeconds = Math.max(0, Math.floor((safeEndedAtMs - connectionStartMs) / 1000));
  }

  const isVideo = session.callType === 'video';
  let contentText = isVideo ? 'Cuộc gọi video' : 'Cuộc gọi thoại';
  if (safeStatus === 'missed') contentText = 'Cuộc gọi nhỡ';
  else if (safeStatus === 'rejected') contentText = 'Cuộc gọi đã bị từ chối';
  else if (safeStatus === 'cancelled') contentText = 'Cuộc gọi đã hủy';
  else if (safeStatus === 'failed') contentText = 'Cuộc gọi không thành công';

  const callInfo = {
    callId: session.callId,
    callerId: session.callerId,
    receiverId: session.calleeId,
    callType: isVideo ? 'video' : 'audio',
    status: safeStatus,
    startedAt,
    answeredAt,
    connectedAt,
    endedAt,
    durationSeconds,
  };

  try {
    // Atomic Upsert với $setOnInsert: Đảm bảo chỉ ghi 1 lần duy nhất và trạng thái kết thúc là bất biến (Immutable)
    const upsertResult = await Message.findOneAndUpdate(
      { 'callInfo.callId': session.callId },
      {
        $setOnInsert: {
          conversationId: session.conversationId,
          senderId: session.callerId,
          content: contentText,
          type: 'call',
          callInfo,
          readBy: [{ userId: session.callerId, readAt: endedAt }],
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

    await Conversation.findByIdAndUpdate(session.conversationId, {
      lastMessageId: callMessage._id,
      lastMessageAt: callMessage.createdAt,
    });

    const populatedMessage = await Message.findById(callMessage._id)
      .populate('senderId', 'username displayName avatarUrl')
      .populate('callInfo.callerId', 'username displayName avatarUrl')
      .populate('callInfo.receiverId', 'username displayName avatarUrl');

    if (io && populatedMessage) {
      // Sử dụng chained .to() của Socket.IO để tự động khử trùng lặp socket (mỗi kết nối chỉ nhận đúng 1 sự kiện message:new)
      io.to(`conversation:${session.conversationId}`)
        .to(`user:${session.callerId}`)
        .to(`user:${session.calleeId}`)
        .emit('message:new', {
          message: populatedMessage,
          conversationId: session.conversationId,
        });

      const updatedConv = await Conversation.findById(session.conversationId)
        .populate('members', 'username displayName avatarUrl lastSeen bio blockedUsers')
        .populate('admins', 'username displayName avatarUrl')
        .populate({
          path: 'lastMessageId',
          select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
          populate: { path: 'senderId', select: 'username displayName avatarUrl' },
        });

      if (updatedConv) {
        const convPayload = {
          ...updatedConv.toObject(),
          conversationId: session.conversationId,
          lastMessageId: populatedMessage,
          lastMessageAt: callMessage.createdAt,
          updatedAt: callMessage.createdAt,
        };
        io.to(`user:${session.callerId}`)
          .to(`user:${session.calleeId}`)
          .emit('conversation:updated', convPayload);
      }
    }

    return populatedMessage;
  } catch (dbError) {
    console.error('[recordCallHistoryMessage Error]', dbError);
    return null;
  }
}

/**
 * Phân tích cookie string thành object key-value
 */
function parseCookies(cookieHeader) {
  if (!cookieHeader) return {};
  return Object.fromEntries(
    cookieHeader.split(';').map((c) => {
      const [k, ...v] = c.trim().split('=');
      return [k, decodeURIComponent(v.join('='))];
    })
  );
}

/**
 * Cấu hình Socket.IO Server và các sự kiện Real-time
 */
export function setupSocketIO(io) {
  // Bộ quét định kỳ (Server-clock authoritative): tự động ngắt cuộc gọi hết thời gian hoặc treo sau restart
  const callSweeperTimer = setInterval(async () => {
    try {
      const now = new Date();
      // 1. Ngắt các cuộc gọi đã kết nối nhưng vượt quá expiresAt
      const expiredCalls = await CallSession.find({
        status: 'connected',
        expiresAt: { $lte: now },
      })
        .select('callId')
        .lean();

      for (const doc of expiredCalls) {
        await terminateCallSessionUnified({
          io,
          callId: doc.callId,
          dbStatus: 'timeout_limit',
          reason: 'Cuộc gọi đã kết thúc do hết thời gian tối đa cho phép.',
          code: 'CALL_TIME_LIMIT_REACHED',
        });
      }

      // 2. Dọn các cuộc gọi ringing bị treo quá thời gian chờ 30s (ví dụ sau khi server khởi động lại)
      const staleRingingCutoff = new Date(now.getTime() - (CALL_RING_TIMEOUT_MS + 1000));
      const staleRingingCalls = await CallSession.find({
        status: 'ringing',
        startedAt: { $lte: staleRingingCutoff },
      })
        .select('callId conversationId callerId calleeId callType startedAt issuedTurnUsernames')
        .lean();

      for (const doc of staleRingingCalls) {
        const claimed = await CallSession.findOneAndUpdate(
          { callId: doc.callId, status: 'ringing' },
          {
            $set: {
              status: 'missed',
              endedAt: now,
              durationSeconds: 0,
              endReason: 'Người nhận không bắt máy.',
            },
          },
          { new: true }
        );
        if (!claimed) continue;

        const memSession = cleanupCallSession(doc.callId);
        const sessionObj = memSession || {
          callId: doc.callId,
          conversationId: doc.conversationId.toString(),
          callerId: doc.callerId.toString(),
          calleeId: doc.calleeId.toString(),
          callType: doc.callType,
          createdAt: doc.startedAt ? new Date(doc.startedAt).getTime() : now.getTime(),
        };
        finalizedCalls.add(doc.callId);
        await revokeSessionTurnCredentials(doc.issuedTurnUsernames || []);

        io.to(`user:${sessionObj.callerId}`).emit('call:timeout', {
          callId: doc.callId,
          conversationId: sessionObj.conversationId,
          reason: 'Người nhận không bắt máy.',
        });
        io.to(`user:${sessionObj.calleeId}`).emit('call:timeout', {
          callId: doc.callId,
          conversationId: sessionObj.conversationId,
          reason: 'Cuộc gọi nhỡ.',
        });
        await recordCallHistoryMessage({
          session: sessionObj,
          status: 'missed',
          endedAtMs: now.getTime(),
          io,
        });
      }
    } catch (_) {
      // Bỏ qua nếu DB chưa sẵn sàng trong lúc tắt/khởi động
    }
  }, 3000);
  if (typeof callSweeperTimer.unref === 'function') {
    callSweeperTimer.unref();
  }

  // 1. Socket Authentication Middleware
  io.use(async (socket, next) => {
    try {
      const cookieHeader = socket.handshake.headers.cookie;
      const cookies = parseCookies(cookieHeader);
      let token = cookies.token;

      // Hỗ trợ auth token từ socket.handshake.auth hoặc Authorization header (Tương thích Safari iOS khi chặn third-party cookie)
      if (!token && socket.handshake.auth?.token) {
        const raw = socket.handshake.auth.token;
        token = typeof raw === 'string' && raw.startsWith('Bearer ') ? raw.slice(7).trim() : raw;
      } else if (!token && socket.handshake.headers.authorization?.startsWith('Bearer ')) {
        token = socket.handshake.headers.authorization.split(' ')[1];
      }

      if (!token) {
        const transport = socket.conn?.transport?.name || socket.handshake.query?.transport || 'unknown';
        const origin = socket.handshake.headers.origin || 'unknown';
        console.warn(
          `[Socket.IO Auth Warning] Handshake từ chối (Socket: ${socket.id}, Transport: ${transport}, Origin: ${origin}): Không tìm thấy token xác thực trong Cookie, socket.auth hoặc Authorization Header.`
        );
        return next(new Error('Authentication error: Không tìm thấy token xác thực'));
      }

      let decoded;
      try {
        decoded = verifyToken(token);
      } catch (err) {
        console.warn(
          `[Socket.IO Auth Warning] Handshake từ chối (Socket: ${socket.id}): Token không hợp lệ hoặc đã hết hạn (${err.message})`
        );
        return next(new Error('Authentication error: Token không hợp lệ hoặc đã hết hạn'));
      }

      const user = await User.findById(decoded.id);
      if (!user) {
        console.warn(
          `[Socket.IO Auth Warning] Handshake từ chối (Socket: ${socket.id}): Người dùng với ID "${decoded.id}" không tồn tại`
        );
        return next(new Error('Authentication error: Người dùng không tồn tại'));
      }

      const currentVersion = user.tokenVersion || 0;
      const tokenVersion = typeof decoded.tokenVersion === 'number' ? decoded.tokenVersion : 0;
      if (tokenVersion !== currentVersion) {
        return next(new Error('Authentication error: Phiên đăng nhập đã bị vô hiệu hóa'));
      }

      await resolveAutoLockExpiration(user);

      if (user.accountStatus === 'suspended') {
        return next(new Error('Authentication error: Tài khoản của bạn đã bị khóa'));
      }

      // Gắn user đã được xác thực an toàn vào socket instance
      socket.user = user;
      next();
    } catch (error) {
      console.warn(`[Socket.IO Auth Error] Lỗi xử lý xác thực (Socket: ${socket.id}): ${error.message}`);
      next(new Error(`Authentication error: ${error.message}`));
    }
  });

  // 2. Socket Connection & Event Handlers
  io.on('connection', (socket) => {
    const userId = socket.user._id.toString();
    const transportName = socket.conn?.transport?.name || 'unknown';
    console.log(`[Socket.IO] User kết nối thành công: ${socket.user.username} (Socket: ${socket.id}, Transport: ${transportName})`);

    // Lắng nghe sự kiện nâng cấp giao thức (Transport Upgrade: polling -> websocket)
    socket.conn?.on('upgrade', (transport) => {
      console.log(`[Socket.IO Upgrade] User: ${socket.user.username} (Socket: ${socket.id}) đã nâng cấp lên transport: ${transport.name}`);
    });

    // Tự động gia nhập room cá nhân theo userId để nhận thông báo riêng
    socket.join(`user:${userId}`);
    if (socket.user.role === 'admin') {
      socket.join('admins');
    }

    // Hủy pending disconnect timer nếu user kết nối lại trước khi hết thời gian chờ
    const hadPendingDisconnect = disconnectTimers.has(userId);
    if (hadPendingDisconnect) {
      clearTimeout(disconnectTimers.get(userId));
      disconnectTimers.delete(userId);
    }

    // --- Quản lý Online / Offline đa tab ---
    let userSockets = onlineUsers.get(userId);
    const isFirstSocket = (!userSockets || userSockets.size === 0) && !hadPendingDisconnect;

    if (!userSockets) {
      userSockets = new Set();
      onlineUsers.set(userId, userSockets);
    }
    userSockets.add(socket.id);

    // Nếu trước đó user thực sự offline (không có socket nào và không có grace timer) -> broadcast Online
    if (isFirstSocket) {
      io.emit('user:status', {
        userId,
        isOnline: true,
      });
    }

    // Gửi danh sách tất cả các user đang online cho socket mới kết nối
    socket.emit('users:online', Array.from(onlineUsers.keys()));

    // Hỗ trợ client chủ động lấy danh sách người dùng đang online theo yêu cầu
    socket.on('users:get-online', (callback) => {
      const list = Array.from(onlineUsers.keys());
      socket.emit('users:online', list);
      if (typeof callback === 'function') {
        callback({ success: true, userIds: list });
      }
    });

    // Gửi sự kiện chào mừng
    socket.emit('server:welcome', {
      message: 'Chào mừng bạn đến với ChatWeb Real-time Socket Server',
      userId: socket.user._id,
      socketId: socket.id,
      timestamp: new Date().toISOString(),
    });

    // -------------------------------------------------------------
    // EVENT: conversation:join
    // -------------------------------------------------------------
    socket.on('conversation:join', async (payload, callback) => {
      try {
        const conversationId = payload?.conversationId;

        if (!isValidObjectId(conversationId)) {
          const err = { success: false, error: 'conversationId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Kiểm tra quyền: Chỉ thành viên của conversation mới được join room
        const conversation = await Conversation.findOne({
          _id: conversationId,
          members: socket.user._id,
        });

        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền tham gia cuộc trò chuyện này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const roomName = `conversation:${conversationId}`;
        socket.join(roomName);

        if (typeof callback === 'function') {
          callback({ success: true, conversationId });
        }
      } catch (error) {
        console.error('[Socket conversation:join Error]', error);
        if (typeof callback === 'function') {
          callback({ success: false, error: error.message });
        }
      }
    });

    // -------------------------------------------------------------
    // EVENT: conversation:leave
    // -------------------------------------------------------------
    socket.on('conversation:leave', (payload, callback) => {
      try {
        const conversationId = payload?.conversationId;
        if (conversationId) {
          socket.leave(`conversation:${conversationId}`);
        }
        if (typeof callback === 'function') {
          callback({ success: true, conversationId });
        }
      } catch (error) {
        console.error('[Socket conversation:leave Error]', error);
        if (typeof callback === 'function') {
          callback({ success: false, error: error.message });
        }
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:send (Kèm Ack xác nhận sau khi lưu MongoDB)
    // -------------------------------------------------------------
    socket.on('message:send', async (payload, callback) => {
      try {
        const { conversationId, content, type = 'text', attachments = [], replyTo = null, clientTempId } = payload || {};

        if (!isValidObjectId(conversationId)) {
          const err = { success: false, error: 'conversationId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // 1. Kiểm tra quyền thành viên (authorization)
        const conversation = await Conversation.findOne({
          _id: conversationId,
          members: socket.user._id,
        });

        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền gửi tin nhắn vào cuộc trò chuyện này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // 2. Chống lưu trùng khi client retry bằng clientTempId (Idempotency)
        // Ưu tiên kiểm tra trước để trả về tin nhắn đã gửi thành công nếu client gửi lại (retry)
        if (clientTempId && typeof clientTempId === 'string' && clientTempId.trim().length > 0) {
          const existingMessage = await Message.findOne({
            conversationId,
            senderId: socket.user._id,
            clientTempId: clientTempId.trim(),
          })
            .populate('senderId', 'username displayName avatarUrl')
            .populate({
              path: 'replyTo',
              select: 'content senderId type attachments createdAt deletedForEveryoneAt',
              populate: { path: 'senderId', select: 'username displayName avatarUrl' },
            })
            .populate('reactions.userId', 'username displayName avatarUrl');

          if (existingMessage) {
            if (typeof callback === 'function') {
              callback({ success: true, data: existingMessage, duplicate: true });
            }
            return;
          }
        }

        // 3. Kiểm tra chặn (Block rules) đối với hội thoại 1-1
        if (conversation.type === 'private') {
          const otherMemberId = conversation.members.find(
            (m) => m.toString() !== socket.user._id.toString()
          );
          if (otherMemberId) {
            const blockStatus = await checkBlockBetweenUsers(socket.user._id, otherMemberId);
            if (blockStatus.isBlockedByA) {
              const err = {
                success: false,
                code: 'BLOCKED_BY_ME',
                error: 'Bạn đã chặn người dùng này. Hãy bỏ chặn để tiếp tục nhắn tin.',
              };
              if (typeof callback === 'function') callback(err);
              return socket.emit('message:error', err);
            }
            if (blockStatus.isBlockedByB) {
              const err = {
                success: false,
                code: 'BLOCKED_BY_OTHER',
                error: 'Bạn không thể gửi tin nhắn cho người dùng này do cài đặt chặn.',
              };
              if (typeof callback === 'function') callback(err);
              return socket.emit('message:error', err);
            }

            // 1.2 Phân quyền liên lạc: Bạn bè hoặc Yêu cầu tin nhắn (Message Request)
            const isFriend = await areFriends(socket.user._id, otherMemberId);
            const reqStatus = conversation.messageRequest?.status || 'none';
            const isLegacyAccepted = reqStatus === 'none' && Boolean(conversation.lastMessageId);

            if (isFriend || reqStatus === 'accepted' || isLegacyAccepted) {
              if (reqStatus === 'none') {
                conversation.messageRequest = {
                  status: 'accepted',
                  acceptedAt: new Date(),
                };
                await conversation.save();
              }
            } else if (reqStatus === 'rejected') {
              const err = {
                success: false,
                code: 'MESSAGE_REQUEST_REJECTED',
                error: 'Yêu cầu tin nhắn đã bị từ chối.',
              };
              if (typeof callback === 'function') callback(err);
              return socket.emit('message:error', err);
            } else if (reqStatus === 'pending') {
              const isRequester =
                conversation.messageRequest.requesterId?.toString() === socket.user._id.toString();
              if (isRequester) {
                // Chống spam: người gửi chỉ được gửi 1 tin nhắn ban đầu trong lúc chờ duyệt
                const msgCount = await Message.countDocuments({
                  conversationId,
                  senderId: socket.user._id,
                  deletedForEveryoneAt: null,
                });
                if (msgCount >= 1) {
                  const err = {
                    success: false,
                    code: 'MESSAGE_REQUEST_PENDING',
                    error:
                      'Tin nhắn đang chờ đối phương chấp nhận. Bạn không thể gửi thêm tin nhắn trước khi được duyệt.',
                  };
                  if (typeof callback === 'function') callback(err);
                  return socket.emit('message:error', err);
                }
              } else {
                // Người nhận nhắn lại -> tự động chấp nhận yêu cầu tin nhắn!
                conversation.messageRequest.status = 'accepted';
                conversation.messageRequest.acceptedAt = new Date();
                await conversation.save();
              }
            } else {
              // reqStatus === 'none' -> Khởi tạo Message Request
              conversation.messageRequest = {
                status: 'pending',
                requesterId: socket.user._id,
                recipientId: otherMemberId,
                createdAt: new Date(),
              };
              await conversation.save();

              io.to(`user:${otherMemberId.toString()}`).emit('message:request-received', {
                conversationId,
                requesterId: socket.user._id,
              });
            }
          }
        }

        // 4. Validation dữ liệu tin nhắn
        if (type === 'text' && (!content || typeof content !== 'string' || content.trim().length === 0)) {
          const err = { success: false, error: 'Nội dung tin nhắn không được để trống' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if (
          (type === 'image' || type === 'file' || type === 'audio') &&
          (!Array.isArray(attachments) || attachments.length === 0)
        ) {
          const err = { success: false, error: 'Tin nhắn hình ảnh, tệp hoặc thoại cần ít nhất một đường dẫn tệp' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Kiểm tra chống spam tin nhắn nguyên tử theo userId
        const spamCheck = await checkAndRecordMessageSend({
          userId: socket.user._id,
          conversationId,
          content,
          type,
          attachments,
          clientTempId,
          io,
        });
        if (!spamCheck.allowed) {
          const err = {
            success: false,
            code: spamCheck.code,
            error: spamCheck.message,
            retryAfterSeconds: spamCheck.retryAfterSeconds ?? null,
          };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // 4. Kiểm tra ReplyTo (Nếu có)
        let validatedReplyTo = null;
        if (replyTo) {
          if (!isValidObjectId(replyTo)) {
            const err = { success: false, error: 'replyTo ID không hợp lệ' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          const originalMsg = await Message.findById(replyTo);
          if (!originalMsg) {
            const err = { success: false, error: 'Không tìm thấy tin nhắn được trả lời' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          if (originalMsg.conversationId.toString() !== conversationId.toString()) {
            const err = { success: false, error: 'Không thể trả lời tin nhắn của cuộc trò chuyện khác' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          if (originalMsg.deletedForEveryoneAt) {
            const err = { success: false, error: 'Không thể trả lời tin nhắn đã bị thu hồi' };
            if (typeof callback === 'function') callback(err);
            return socket.emit('message:error', err);
          }

          validatedReplyTo = originalMsg._id;
        }

        // 5. Lưu tin nhắn vào MongoDB (nguồn chân lý chính thức)
        const newMessage = await Message.create({
          conversationId,
          senderId: socket.user._id,
          content: content ? content.trim() : '',
          type,
          attachments: normalizeAttachments(attachments),
          replyTo: validatedReplyTo,
          clientTempId: clientTempId ? clientTempId.trim() : null,
          readBy: [{ userId: socket.user._id, readAt: new Date() }],
        });

        // 6. Cập nhật lastMessageId & lastMessageAt của Conversation
        conversation.lastMessageId = newMessage._id;
        conversation.lastMessageAt = newMessage.createdAt;
        await conversation.save();

        // 7. Populate chi tiết để gửi về client
        const populatedMessage = await Message.findById(newMessage._id)
          .populate('senderId', 'username displayName avatarUrl')
          .populate({
            path: 'replyTo',
            select: 'content senderId type attachments createdAt deletedForEveryoneAt',
            populate: { path: 'senderId', select: 'username displayName avatarUrl' },
          })
          .populate('reactions.userId', 'username displayName avatarUrl');

        // 8. Phát sự kiện real-time message:new tới room cuộc trò chuyện VÀ tới từng user socket room của thành viên (Socket.IO tự động deduplicate)
        let messageEmitter = io.to(`conversation:${conversationId}`);
        for (const memberId of conversation.members) {
          messageEmitter = messageEmitter.to(`user:${memberId.toString()}`);
        }
        messageEmitter.emit('message:new', {
          conversationId,
          message: populatedMessage,
        });

        // 9. Cập nhật danh sách hội thoại cho tất cả thành viên
        for (const memberId of conversation.members) {
          io.to(`user:${memberId.toString()}`).emit('conversation:updated', {
            conversationId,
            lastMessageId: populatedMessage,
            lastMessageAt: populatedMessage.createdAt,
            senderId: socket.userId,
          });
        }

        // 10. Xác nhận kết quả gửi thành công cho client qua acknowledgement callback
        if (typeof callback === 'function') {
          callback({ success: true, data: populatedMessage });
        }
      } catch (error) {
        console.error('[Socket message:send Error]', error);
        const err = { success: false, error: error.message || 'Lỗi gửi tin nhắn' };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:reaction (Thả/Đổi/Hủy cảm xúc thời gian thực)
    // -------------------------------------------------------------
    socket.on('message:reaction', async (payload, callback) => {
      try {
        const { messageId, emoji } = payload || {};

        if (!isValidObjectId(messageId)) {
          const err = { success: false, error: 'messageId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Kiểm tra quyền thành viên
        const conversation = await Conversation.findOne({
          _id: message.conversationId,
          members: socket.user._id,
        });
        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền tương tác với tin nhắn này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if (message.deletedForEveryoneAt) {
          const err = { success: false, error: 'Không thể thả cảm xúc vào tin nhắn đã thu hồi' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Xóa reaction cũ của người dùng này nếu có (Atomic Pull)
        await Message.updateOne(
          { _id: messageId },
          { $pull: { reactions: { userId: socket.user._id } } }
        );

        // Nếu có emoji hợp lệ thì thêm reaction mới (Atomic Push)
        if (emoji && typeof emoji === 'string' && ALLOWED_REACTIONS.includes(emoji.trim())) {
          await Message.updateOne(
            { _id: messageId },
            { $push: { reactions: { userId: socket.user._id, emoji: emoji.trim(), createdAt: new Date() } } }
          );
        }

        const updated = await Message.findById(messageId)
          .populate('reactions.userId', 'username displayName avatarUrl');

        // Phát sự kiện đồng bộ cho toàn bộ phòng
        io.to(`conversation:${message.conversationId}`).emit('message:reaction', {
          conversationId: message.conversationId,
          messageId,
          reactions: updated.reactions,
        });

        if (typeof callback === 'function') {
          callback({ success: true, reactions: updated.reactions });
        }
      } catch (error) {
        console.error('[Socket message:reaction Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:edit
    // -------------------------------------------------------------
    socket.on('message:edit', async (payload, callback) => {
      try {
        const { messageId, content } = payload || {};

        if (!isValidObjectId(messageId) || !content || typeof content !== 'string' || content.trim().length === 0) {
          const err = { success: false, error: 'Thông tin chỉnh sửa tin nhắn không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Chỉ chính chủ người gửi mới được sửa tin nhắn
        if (message.senderId.toString() !== socket.user._id.toString()) {
          const err = { success: false, error: 'Bạn chỉ có quyền sửa tin nhắn của chính mình' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if (message.deletedForEveryoneAt) {
          const err = { success: false, error: 'Không thể chỉnh sửa tin nhắn đã bị thu hồi' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        message.content = content.trim();
        message.editedAt = new Date();
        await message.save();

        const populatedMessage = await Message.findById(message._id)
          .populate('senderId', 'username displayName avatarUrl')
          .populate({
            path: 'replyTo',
            select: 'content senderId type attachments createdAt deletedForEveryoneAt',
            populate: { path: 'senderId', select: 'username displayName avatarUrl' },
          })
          .populate('reactions.userId', 'username displayName avatarUrl');

        // Phát sự kiện message:updated tới room cuộc trò chuyện
        io.to(`conversation:${message.conversationId}`).emit('message:updated', {
          conversationId: message.conversationId,
          message: populatedMessage,
        });

        if (typeof callback === 'function') {
          callback({ success: true, data: populatedMessage });
        }
      } catch (error) {
        console.error('[Socket message:edit Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:recall & message:delete (Thu hồi cho mọi người)
    // -------------------------------------------------------------
    const handleRecall = async (payload, callback) => {
      try {
        const { messageId } = payload || {};

        if (!isValidObjectId(messageId)) {
          const err = { success: false, error: 'messageId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Chỉ chính chủ người gửi mới được thu hồi tin nhắn
        if (message.senderId.toString() !== socket.user._id.toString()) {
          const err = { success: false, error: 'Bạn chỉ có quyền thu hồi tin nhắn của chính mình' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        if (message.deletedForEveryoneAt) {
          const err = { success: false, error: 'Tin nhắn này đã được thu hồi trước đó' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        message.deletedForEveryoneAt = new Date();
        message.content = 'Tin nhắn đã được thu hồi';
        if (message.attachments && message.attachments.length > 0) {
          message.recalledAttachments = message.attachments.map((a) => (a.toObject ? a.toObject() : a));
        }
        message.attachments = [];
        message.markModified('recalledAttachments');
        message.markModified('attachments');
        await message.save();

        // Phát sự kiện message:recalled và message:deleted tới room cuộc trò chuyện
        io.to(`conversation:${message.conversationId}`).emit('message:recalled', {
          conversationId: message.conversationId,
          messageId: message._id,
          deletedForEveryoneAt: message.deletedForEveryoneAt,
        });
        io.to(`conversation:${message.conversationId}`).emit('message:deleted', {
          conversationId: message.conversationId,
          messageId: message._id,
          deletedForEveryoneAt: message.deletedForEveryoneAt,
        });

        if (typeof callback === 'function') {
          callback({ success: true, messageId: message._id });
        }
      } catch (error) {
        console.error('[Socket message:recall Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    };

    socket.on('message:recall', handleRecall);
    socket.on('message:delete', handleRecall);

    // -------------------------------------------------------------
    // EVENT: message:delete-me (Xóa tin nhắn chỉ ở phía tôi)
    // -------------------------------------------------------------
    socket.on('message:delete-me', async (payload, callback) => {
      try {
        const { messageId } = payload || {};

        if (!isValidObjectId(messageId)) {
          const err = { success: false, error: 'messageId không hợp lệ' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        const message = await Message.findById(messageId);
        if (!message) {
          const err = { success: false, error: 'Không tìm thấy tin nhắn' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        // Kiểm tra quyền thành viên
        const conversation = await Conversation.findOne({
          _id: message.conversationId,
          members: socket.user._id,
        });
        if (!conversation) {
          const err = { success: false, error: 'Bạn không có quyền thực hiện thao tác này' };
          if (typeof callback === 'function') callback(err);
          return socket.emit('message:error', err);
        }

        await Message.updateOne(
          { _id: messageId },
          { $addToSet: { deletedForUsers: socket.user._id } }
        );

        // Phát tới riêng các tab của người dùng này
        io.to(`user:${socket.user._id}`).emit('message:deleted-for-me', {
          conversationId: message.conversationId,
          messageId,
        });

        if (typeof callback === 'function') {
          callback({ success: true, messageId });
        }
      } catch (error) {
        console.error('[Socket message:delete-me Error]', error);
        const err = { success: false, error: error.message };
        if (typeof callback === 'function') callback(err);
        socket.emit('message:error', err);
      }
    });

    // -------------------------------------------------------------
    // EVENT: message:read (Đánh dấu đã xem tin nhắn)
    // -------------------------------------------------------------
    socket.on('message:read', async (payload, callback) => {
      try {
        const conversationId = payload?.conversationId;
        if (!isValidObjectId(conversationId)) return;

        const conversation = await Conversation.findOne({
          _id: conversationId,
          members: socket.user._id,
        });
        if (!conversation) return;

        const now = new Date();
        await Message.updateMany(
          {
            conversationId,
            'readBy.userId': { $ne: socket.user._id },
            deletedForEveryoneAt: null,
          },
          {
            $addToSet: {
              readBy: {
                userId: socket.user._id,
                readAt: now,
              },
            },
          }
        );

        // Phát tới tất cả client trong cuộc trò chuyện (bao gồm người gửi) để cập nhật trạng thái "Đã xem"
        io.to(`conversation:${conversationId}`).emit('message:read', {
          conversationId,
          userId: socket.user._id,
          readAt: now,
        });

        if (typeof callback === 'function') {
          callback({ success: true, conversationId });
        }
      } catch (error) {
        console.error('[Socket message:read Error]', error);
      }
    });

    // -------------------------------------------------------------
    // EVENT: typing:start & typing:stop
    // -------------------------------------------------------------
    socket.on('typing:start', async (payload) => {
      try {
        const conversationId = payload?.conversationId;
        if (!isValidObjectId(conversationId)) return;

        socket.to(`conversation:${conversationId}`).emit('typing:update', {
          conversationId,
          userId: socket.user._id,
          displayName: socket.user.displayName,
          username: socket.user.username,
          isTyping: true,
        });
      } catch (error) {
        console.error('[Socket typing:start Error]', error);
      }
    });

    socket.on('typing:stop', async (payload) => {
      try {
        const conversationId = payload?.conversationId;
        if (!isValidObjectId(conversationId)) return;

        socket.to(`conversation:${conversationId}`).emit('typing:update', {
          conversationId,
          userId: socket.user._id,
          displayName: socket.user.displayName,
          username: socket.user.username,
          isTyping: false,
        });
      } catch (error) {
        console.error('[Socket typing:stop Error]', error);
      }
    });

    // =============================================================
    // WEBRTC 1-1 VOICE & VIDEO CALL SIGNALING
    // =============================================================

    // 1. Bắt đầu cuộc gọi (call:start)
    socket.on('call:start', async (payload, callback) => {
      try {
        const { conversationId, targetUserId, callType = 'voice', offer } = payload || {};
        const validCallType = callType === 'video' ? 'video' : 'voice';

        if (!isValidObjectId(conversationId) || !isValidObjectId(targetUserId)) {
          const err = {
            success: false,
            code: 'INVALID_PARAMS',
            error: 'Thông tin cuộc gọi không hợp lệ.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        const callerIdStr = socket.user._id.toString();
        const calleeIdStr = targetUserId.toString();

        if (callerIdStr === calleeIdStr) {
          const err = {
            success: false,
            code: 'SELF_CALL',
            error: 'Không thể tự gọi cho chính mình.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra cuộc trò chuyện tồn tại, thuộc loại 1-1 (private) và cả 2 đều là thành viên
        const conversation = await Conversation.findById(conversationId);
        if (!conversation || conversation.type !== 'private') {
          const err = {
            success: false,
            code: 'NOT_FOUND',
            error: 'Cuộc gọi chỉ hỗ trợ cho cuộc trò chuyện cá nhân 1-1.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        const memberIdStrs = conversation.members.map((m) => m.toString());
        if (!memberIdStrs.includes(callerIdStr) || !memberIdStrs.includes(calleeIdStr)) {
          const err = {
            success: false,
            code: 'FORBIDDEN',
            error: 'Bạn không có quyền thực hiện cuộc gọi trong cuộc trò chuyện này.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra cài đặt chặn hai chiều (Blocking rules)
        const blockStatus = await checkBlockBetweenUsers(callerIdStr, calleeIdStr);
        if (blockStatus.isBlocked) {
          const err = {
            success: false,
            code: 'BLOCKED',
            error: blockStatus.isBlockedByA
              ? 'Bạn đã chặn người dùng này. Hãy bỏ chặn để thực hiện cuộc gọi.'
              : 'Không thể thực hiện cuộc gọi do cài đặt chặn người dùng.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra phân quyền gọi điện: Bạn bè hoặc Yêu cầu tin nhắn đã được chấp nhận
        const isFriend = await areFriends(callerIdStr, calleeIdStr);
        const reqStatus = conversation.messageRequest?.status || 'none';
        const isLegacyAccepted = reqStatus === 'none' && Boolean(conversation.lastMessageId);

        if (!isFriend && reqStatus !== 'accepted' && !isLegacyAccepted) {
          const err = {
            success: false,
            code: 'CALL_NOT_ALLOWED',
            error:
              reqStatus === 'pending'
                ? 'Không thể gọi điện khi tin nhắn chờ chưa được đối phương chấp nhận.'
                : 'Bạn chỉ có thể gọi điện cho bạn bè hoặc người đã chấp nhận tin nhắn.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra người gọi đã đang ở trong cuộc gọi khác chưa (cả 1-1 lẫn nhóm)
        if (userActiveCall.has(callerIdStr) || Boolean(getActiveGroupCallForUser(callerIdStr))) {
          const err = {
            success: false,
            code: 'ALREADY_IN_CALL',
            error: 'Bạn đang trong một cuộc gọi khác.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra người nhận có đang trực tuyến không
        const calleeSockets = onlineUsers.get(calleeIdStr);
        if (!calleeSockets || calleeSockets.size === 0) {
          const err = {
            success: false,
            code: 'OFFLINE',
            error: 'Người nhận hiện không trực tuyến.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra người nhận có đang bận trong một cuộc gọi khác không (cả 1-1 lẫn nhóm)
        if (userActiveCall.has(calleeIdStr) || Boolean(getActiveGroupCallForUser(calleeIdStr))) {
          const err = {
            success: false,
            code: 'BUSY',
            error: 'Người nhận đang bận trong một cuộc gọi khác.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra phân quyền gọi, hạn mức ngày, giới hạn đồng thời & chống spam qua MongoDB
        const [freshCaller, freshCallee, systemSettings] = await Promise.all([
          User.findById(callerIdStr),
          User.findById(calleeIdStr),
          getSystemSettings(),
        ]);

        const eligibility = evaluatePairCallEligibility(
          freshCaller,
          freshCallee,
          validCallType,
          systemSettings
        );
        if (!eligibility.allowed) {
          const err = {
            success: false,
            code: eligibility.code,
            error: eligibility.reason,
            resetAt: eligibility.resetAt || null,
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Kiểm tra CallSession đang chạy trong MongoDB (chống vượt giới hạn nhiều tab/thiết bị hoặc sau restart)
        const existingDbCall = await CallSession.findOne({
          status: { $in: ['ringing', 'connected'] },
          $or: [
            { callerId: callerIdStr },
            { calleeId: callerIdStr },
            { callerId: calleeIdStr },
            { calleeId: calleeIdStr },
          ],
        }).select('callerId calleeId');

        if (existingDbCall) {
          const isCallerBusy =
            existingDbCall.callerId.toString() === callerIdStr ||
            existingDbCall.calleeId.toString() === callerIdStr;
          const err = {
            success: false,
            code: isCallerBusy ? 'ALREADY_IN_CALL' : 'BUSY',
            error: isCallerBusy
              ? 'Bạn đang trong một cuộc gọi khác.'
              : 'Người nhận đang bận trong một cuộc gọi khác.',
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        // Chống spam khởi tạo cuộc gọi (mặc định tối đa 5 lần trong 10 phút)
        const rateCount = Math.max(1, Number(systemSettings?.callInitRateLimitCount) || 5);
        const rateWindowMin = Math.max(1, Number(systemSettings?.callInitRateLimitWindowMinutes) || 10);
        const windowStart = new Date(Date.now() - rateWindowMin * 60 * 1000);
        const recentCallCount = await CallSession.countDocuments({
          callerId: callerIdStr,
          startedAt: { $gte: windowStart },
        });
        if (recentCallCount >= rateCount) {
          const err = {
            success: false,
            code: 'CALL_RATE_LIMITED',
            error: `Bạn đã khởi tạo cuộc gọi quá ${rateCount} lần trong ${rateWindowMin} phút. Vui lòng thử lại sau.`,
          };
          if (typeof callback === 'function') callback(err);
          return;
        }

        const callId = `call_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
        const isConversationMutedForCallee = (conversation.mutedBy || []).some(
          (id) => id.toString() === calleeIdStr
        );
        const maxAllowedSeconds = eligibility.maxAllowedSeconds;

        await CallSession.create({
          callId,
          conversationId,
          callerId: callerIdStr,
          calleeId: calleeIdStr,
          callType: validCallType,
          status: 'ringing',
          startedAt: new Date(),
          maxAllowedSeconds,
        });

          const timeoutTimer = setTimeout(async () => {
            try {
              const endedAtMs = Date.now();
              const timedOutDoc = await CallSession.findOneAndUpdate(
                { callId, status: 'ringing' },
                {
                  $set: {
                    status: 'missed',
                    endedAt: new Date(endedAtMs),
                    durationSeconds: 0,
                    endReason: 'Người nhận không bắt máy.',
                  },
                },
                { new: true }
              );
              if (!timedOutDoc) return;

              const timedOutSession = cleanupCallSession(callId) || {
                callId,
                conversationId: conversationId.toString(),
                callerId: callerIdStr,
                calleeId: calleeIdStr,
                callType: validCallType,
                createdAt: endedAtMs - CALL_RING_TIMEOUT_MS,
              };
              finalizedCalls.add(callId);
              await revokeSessionTurnCredentials(timedOutDoc.issuedTurnUsernames || []);

              io.to(`user:${callerIdStr}`).emit('call:timeout', {
                callId,
                conversationId: conversationId.toString(),
                reason: 'Người nhận không bắt máy.',
              });
              io.to(`user:${calleeIdStr}`).emit('call:timeout', {
                callId,
                conversationId: conversationId.toString(),
                reason: 'Cuộc gọi nhỡ.',
              });
              await recordCallHistoryMessage({
                session: timedOutSession,
                status: 'missed',
                endedAtMs,
                io,
              });
            } catch (timeoutErr) {
              console.error('[Socket call:start timeout Error]', timeoutErr);
            }
          }, CALL_RING_TIMEOUT_MS);

          const session = {
            callId,
            conversationId: conversationId.toString(),
            callerId: callerIdStr,
            calleeId: calleeIdStr,
            callerSocketId: socket.id,
            calleeSocketId: null,
            callType: validCallType,
            status: 'ringing',
            createdAt: Date.now(),
            maxAllowedSeconds,
            expiresAt: null,
            timeoutTimer,
          };

          activeCalls.set(callId, session);
          userActiveCall.set(callerIdStr, callId);
          userActiveCall.set(calleeIdStr, callId);

          // Gửi tín hiệu cuộc gọi đến cho người nhận
          io.to(`user:${calleeIdStr}`).emit('call:incoming', {
            callId,
            conversationId: conversationId.toString(),
            callType: validCallType,
            maxAllowedSeconds,
            isMutedConversation: isConversationMutedForCallee,
            caller: {
              _id: socket.user._id,
              username: socket.user.username,
              displayName: socket.user.displayName,
              avatarUrl: socket.user.avatarUrl,
            },
            offer: offer || null,
          });

          if (typeof callback === 'function') {
            callback({
              success: true,
              callId,
              conversationId: conversationId.toString(),
              callType: validCallType,
              status: 'ringing',
              maxAllowedSeconds,
            });
          }
        } catch (error) {
          console.error('[Socket call:start Error]', error);
          if (typeof callback === 'function') {
            callback({ success: false, error: 'Không thể khởi tạo cuộc gọi.' });
          }
        }
      });

    // 2. Chấp nhận cuộc gọi (call:accept)
    socket.on('call:accept', async (payload, callback) => {
      try {
        const { callId, answer } = payload || {};
        let session = activeCalls.get(callId);

        // Hỗ trợ khôi phục session từ MongoDB nếu server vừa restart
        if (!session && callId) {
          const dbDoc = await CallSession.findOne({ callId, status: 'ringing' });
          if (dbDoc) {
            session = {
              callId: dbDoc.callId,
              conversationId: dbDoc.conversationId.toString(),
              callerId: dbDoc.callerId.toString(),
              calleeId: dbDoc.calleeId.toString(),
              callerSocketId: null,
              calleeSocketId: null,
              callType: dbDoc.callType,
              status: 'ringing',
              createdAt: dbDoc.startedAt ? dbDoc.startedAt.getTime() : Date.now(),
              maxAllowedSeconds: dbDoc.maxAllowedSeconds || 300,
              expiresAt: null,
              timeoutTimer: null,
            };
            activeCalls.set(callId, session);
            userActiveCall.set(session.callerId, callId);
            userActiveCall.set(session.calleeId, callId);
          }
        }

        if (!session || session.isFinalized || finalizedCalls.has(callId)) {
          const err = { success: false, error: 'Phiên cuộc gọi không tồn tại hoặc đã kết thúc.' };
          if (typeof callback === 'function') callback(err);
          return;
        }

        if (session.calleeId !== userId) {
          const err = { success: false, error: 'Bạn không có quyền chấp nhận cuộc gọi này.' };
          if (typeof callback === 'function') callback(err);
          return;
        }

        if (session.status !== 'ringing') {
          const err = { success: false, error: 'Cuộc gọi đã được xử lý trước đó.' };
          if (typeof callback === 'function') callback(err);
          return;
        }

        if (Date.now() - session.createdAt >= CALL_RING_TIMEOUT_MS) {
          const expiredDoc = await CallSession.findOneAndUpdate(
            { callId, status: 'ringing' },
            {
              $set: {
                status: 'missed',
                endedAt: new Date(),
                durationSeconds: 0,
                endReason: 'Người nhận không bắt máy.',
              },
            },
            { new: true }
          );
          cleanupCallSession(callId);
          finalizedCalls.add(callId);
          if (expiredDoc) {
            await revokeSessionTurnCredentials(expiredDoc.issuedTurnUsernames || []);
            io.to(`user:${session.callerId}`).emit('call:timeout', {
              callId,
              conversationId: session.conversationId,
              reason: 'Người nhận không bắt máy.',
            });
            io.to(`user:${session.calleeId}`).emit('call:timeout', {
              callId,
              conversationId: session.conversationId,
              reason: 'Cuộc gọi nhỡ.',
            });
            await recordCallHistoryMessage({
              session,
              status: 'missed',
              endedAtMs: Date.now(),
              io,
            });
          }
          if (typeof callback === 'function') {
            callback({ success: false, error: 'Cuộc gọi đã hết thời gian chờ.' });
          }
          return;
        }

        // Xác thực lại quyền gọi của cả 2 bên ngay thời điểm bắt máy
        const [freshCaller, freshCallee, systemSettings] = await Promise.all([
          User.findById(session.callerId),
          User.findById(session.calleeId),
          getSystemSettings(),
        ]);

        const eligibility = evaluatePairCallEligibility(
          freshCaller,
          freshCallee,
          session.callType,
          systemSettings
        );
        if (!eligibility.allowed) {
          await terminateCallSessionUnified({
            io,
            callId,
            dbStatus: 'terminated_by_admin',
            reason: eligibility.reason,
            code: eligibility.code,
          });
          if (typeof callback === 'function') {
            callback({ success: false, code: eligibility.code, error: eligibility.reason });
          }
          return;
        }

        if (session.timeoutTimer) {
          clearTimeout(session.timeoutTimer);
          session.timeoutTimer = null;
        }

        const nowMs = Date.now();
        const maxAllowedSeconds = eligibility.maxAllowedSeconds;
        const expiresAtMs = nowMs + maxAllowedSeconds * 1000;

        const acceptedDoc = await CallSession.findOneAndUpdate(
          { callId, status: 'ringing' },
          {
            $set: {
              status: 'connected',
              answeredAt: new Date(nowMs),
              connectedAt: new Date(nowMs),
              maxAllowedSeconds,
              expiresAt: new Date(expiresAtMs),
            },
          },
          { new: true }
        );

        if (!acceptedDoc || session.isFinalized || finalizedCalls.has(callId)) {
          if (typeof callback === 'function') {
            callback({
              success: false,
              error: 'Cuộc gọi đã hết thời gian chờ hoặc đã kết thúc.',
            });
          }
          return;
        }

        session.status = 'connected';
        session.calleeSocketId = socket.id;
        session.answeredAt = nowMs;
        session.connectedAt = nowMs;
        session.maxAllowedSeconds = maxAllowedSeconds;
        session.expiresAt = expiresAtMs;

        io.to(`user:${session.callerId}`).emit('call:accepted', {
          callId,
          conversationId: session.conversationId,
          calleeId: userId,
          answer: answer || null,
          maxAllowedSeconds,
          expiresAt: expiresAtMs,
        });

        // Thông báo cho các tab khác của người nhận để ẩn popup đổ chuông
        socket.to(`user:${session.calleeId}`).emit('call:answered-elsewhere', {
          callId,
        });

        if (typeof callback === 'function') {
          callback({
            success: true,
            callId,
            status: 'connected',
            maxAllowedSeconds,
            expiresAt: expiresAtMs,
          });
        }
      } catch (error) {
        console.error('[Socket call:accept Error]', error);
        if (typeof callback === 'function') {
          callback({ success: false, error: error.message });
        }
      }
    });

    // 2b. Xác nhận kết nối WebRTC P2P đã thiết lập thành công (call:connected)
    socket.on('call:connected', (payload, callback) => {
      try {
        const { callId } = payload || {};
        const session = activeCalls.get(callId);
        if (!session || session.isFinalized) {
          if (typeof callback === 'function') callback({ success: false });
          return;
        }
        if (session.callerId !== userId && session.calleeId !== userId) {
          if (typeof callback === 'function') callback({ success: false });
          return;
        }
        if (!session.webrtcConnected) {
          session.webrtcConnected = true;
          session.connectedAt = Date.now();
          session.status = 'connected';
        }
        if (typeof callback === 'function') {
          callback({ success: true, callId, connectedAt: session.connectedAt });
        }
      } catch (error) {
        console.error('[Socket call:connected Error]', error);
      }
    });

    // 3. Từ chối cuộc gọi (call:reject)
    socket.on('call:reject', async (payload, callback) => {
      try {
        const { callId, reason } = payload || {};
        const session = activeCalls.get(callId);

        if (!session || session.isFinalized || finalizedCalls.has(callId)) {
          if (typeof callback === 'function') callback({ success: false, error: 'Phiên gọi đã kết thúc.' });
          return;
        }

        if (session.calleeId !== userId && session.callerId !== userId) {
          if (typeof callback === 'function') callback({ success: false, error: 'Không có quyền thao tác.' });
          return;
        }

        // Không cho phép từ chối cuộc gọi đã kết nối thành công
        if (session.status === 'connected' || session.webrtcConnected) {
          if (typeof callback === 'function') callback({ success: false, error: 'Cuộc gọi đã được kết nối.' });
          return;
        }

        const currentSession = cleanupCallSession(callId);

        const rejectPayload = {
          callId,
          conversationId: session.conversationId,
          rejectedBy: userId,
          reason: reason || 'Người nhận đã từ chối cuộc gọi.',
        };

        io.to(`user:${session.callerId}`)
          .to(`user:${session.calleeId}`)
          .emit('call:rejected', rejectPayload);

        const callStatus = userId === session.callerId ? 'cancelled' : 'rejected';
        await finalizeCallPersistence({
          session: currentSession || session,
          dbStatus: callStatus,
          endedAtMs: Date.now(),
          reason: rejectPayload.reason,
        });
        await recordCallHistoryMessage({
          session: currentSession || session,
          status: callStatus,
          io,
        });

        if (typeof callback === 'function') {
          callback({ success: true, callId });
        }
      } catch (error) {
        console.error('[Socket call:reject Error]', error);
        if (typeof callback === 'function') {
          callback({ success: false, error: error.message });
        }
      }
    });

    // 4. Trao đổi WebRTC SDP Offer (call:offer)
    socket.on('call:offer', (payload) => {
      try {
        const { callId, offer } = payload || {};
        const session = activeCalls.get(callId);
        if (!session || session.isFinalized || !offer) return;
        if (session.expiresAt && Date.now() > session.expiresAt) return;

        if (session.callerId !== userId && session.calleeId !== userId) return;

        const targetUserId = session.callerId === userId ? session.calleeId : session.callerId;
        io.to(`user:${targetUserId}`).emit('call:offer', {
          callId,
          offer,
          fromUserId: userId,
        });
      } catch (error) {
        console.error('[Socket call:offer Error]', error);
      }
    });

    // 5. Trao đổi WebRTC SDP Answer (call:answer)
    socket.on('call:answer', (payload) => {
      try {
        const { callId, answer } = payload || {};
        const session = activeCalls.get(callId);
        if (!session || session.isFinalized || !answer) return;
        if (session.expiresAt && Date.now() > session.expiresAt) return;

        if (session.callerId !== userId && session.calleeId !== userId) return;

        const targetUserId = session.callerId === userId ? session.calleeId : session.callerId;
        io.to(`user:${targetUserId}`).emit('call:answer', {
          callId,
          answer,
          fromUserId: userId,
        });
      } catch (error) {
        console.error('[Socket call:answer Error]', error);
      }
    });

    // 6. Trao đổi WebRTC ICE Candidate (call:ice-candidate)
    socket.on('call:ice-candidate', (payload) => {
      try {
        const { callId, candidate } = payload || {};
        const session = activeCalls.get(callId);
        if (!session || session.isFinalized || !candidate) return;
        if (session.expiresAt && Date.now() > session.expiresAt) return;

        if (session.callerId !== userId && session.calleeId !== userId) return;

        const targetUserId = session.callerId === userId ? session.calleeId : session.callerId;
        io.to(`user:${targetUserId}`).emit('call:ice-candidate', {
          callId,
          candidate,
          fromUserId: userId,
        });
      } catch (error) {
        console.error('[Socket call:ice-candidate Error]', error);
      }
    });

    // 7. Đồng bộ trạng thái bật/tắt Micro & Camera trong cuộc gọi (call:media-toggle)
    socket.on('call:media-toggle', (payload) => {
      try {
        const { callId, isAudioMuted, isVideoOff } = payload || {};
        const session = activeCalls.get(callId);
        if (!session || session.isFinalized) return;

        if (session.callerId !== userId && session.calleeId !== userId) return;

        const targetUserId = session.callerId === userId ? session.calleeId : session.callerId;
        const togglePayload = {
          callId,
          fromUserId: userId,
        };
        if (typeof isAudioMuted === 'boolean') {
          togglePayload.isAudioMuted = isAudioMuted;
        }
        if (typeof isVideoOff === 'boolean') {
          togglePayload.isVideoOff = isVideoOff;
        }
        io.to(`user:${targetUserId}`).emit('call:media-toggle', togglePayload);
      } catch (error) {
        console.error('[Socket call:media-toggle Error]', error);
      }
    });

    // 8. Kết thúc cuộc gọi (call:end)
    socket.on('call:end', async (payload, callback) => {
      try {
        const { callId, reason, failed } = payload || {};
        const targetCallId = callId || userActiveCall.get(userId);
        const session = targetCallId ? activeCalls.get(targetCallId) : null;

        if (!session || session.isFinalized || finalizedCalls.has(session.callId)) {
          if (typeof callback === 'function') callback({ success: true });
          return;
        }

        if (session.callerId !== userId && session.calleeId !== userId) {
          if (typeof callback === 'function') callback({ success: false, error: 'Không có quyền kết thúc cuộc gọi này.' });
          return;
        }

        const wasAcceptedOrConnected = session.status === 'connected' || Boolean(session.answeredAt);
        const wasWebrtcConnected = Boolean(session.webrtcConnected);
        const endedAtMs = Date.now();
        const currentSession = cleanupCallSession(session.callId);

        const endPayload = {
          callId: session.callId,
          conversationId: session.conversationId,
          endedBy: userId,
          reason: reason || 'Cuộc gọi đã kết thúc.',
        };

        io.to(`user:${session.callerId}`)
          .to(`user:${session.calleeId}`)
          .emit('call:ended', endPayload);

        let callStatus = 'completed';
        let dbStatus = 'ended';
        if (!wasAcceptedOrConnected) {
          callStatus = userId === session.callerId ? 'cancelled' : 'rejected';
          dbStatus = callStatus;
        } else if (failed === true && !wasWebrtcConnected) {
          callStatus = 'failed';
          dbStatus = 'failed';
        }

        await finalizeCallPersistence({
          session: currentSession || session,
          dbStatus,
          endedAtMs,
          reason: endPayload.reason,
        });
        await recordCallHistoryMessage({
          session: currentSession || session,
          status: callStatus,
          endedAtMs,
          io,
        });

        if (typeof callback === 'function') {
          callback({ success: true, callId: session.callId });
        }
      } catch (error) {
        console.error('[Socket call:end Error]', error);
        if (typeof callback === 'function') {
          callback({ success: false, error: error.message });
        }
      }
    });

    // -------------------------------------------------------------
    // WEBRTC MESH GROUP CALL SIGNALING
    // -------------------------------------------------------------
    registerGroupCallHandlers(io, socket, userId, {
      isUserInDirectCall: (uid) => userActiveCall.has(String(uid)),
    });

    // -------------------------------------------------------------
    // MINI-GAME TRONG KHUNG CHAT (CỜ CARO 15x15 & NỐI TỪ TIẾNG VIỆT)
    // -------------------------------------------------------------
    registerGameHandlers(io, socket, userId);

    // -------------------------------------------------------------
    // EVENT: disconnect
    // -------------------------------------------------------------
    socket.on('disconnect', async (reason) => {
      console.log(`[Socket.IO] Client ngắt kết nối: ${socket.user.username} (${reason})`);

      const userSet = onlineUsers.get(userId);
      if (userSet) {
        userSet.delete(socket.id);
      }

      if (!userSet || userSet.size === 0) {
        await handleUserDisconnectFromGroupCall(io, userId);
        handleUserDisconnectFromGame(io, userId);
      }

      // Kiểm tra nếu socket đang tham gia cuộc gọi bị mất kết nối hoặc người dùng đóng hết các tab
      const activeCallId = userActiveCall.get(userId);
      if (activeCallId) {
        const session = activeCalls.get(activeCallId);
        const isCallOwnerSocket =
          session &&
          !session.isFinalized &&
          !finalizedCalls.has(activeCallId) &&
          (session.callerSocketId === socket.id ||
            session.calleeSocketId === socket.id ||
            !userSet ||
            userSet.size === 0);

        if (session && isCallOwnerSocket) {
          const wasConnected = session.status === 'connected';
          const endedAtMs = Date.now();
          const currentSession = cleanupCallSession(activeCallId);
          const disconnectPayload = {
            callId: activeCallId,
            conversationId: session.conversationId,
            endedBy: userId,
            reason: 'Cuộc gọi đã kết thúc do người dùng ngắt kết nối.',
          };
          io.to(`user:${session.callerId}`)
            .to(`user:${session.calleeId}`)
            .emit('call:ended', disconnectPayload);

          let callStatus = 'completed';
          let dbStatus = 'ended';
          if (!wasConnected) {
            callStatus = userId === session.callerId ? 'cancelled' : 'missed';
            dbStatus = callStatus;
          }

          await finalizeCallPersistence({
            session: currentSession || session,
            dbStatus,
            endedAtMs,
            reason: disconnectPayload.reason,
          });
          await recordCallHistoryMessage({
            session: currentSession || session,
            status: callStatus,
            endedAtMs,
            io,
          });
        }
      }

      // Chỉ khi TẤT CẢ các tab của user đã đóng thì mới lên lịch đánh dấu Offline sau DISCONNECT_GRACE_PERIOD_MS
      if (!userSet || userSet.size === 0) {
        if (disconnectTimers.has(userId)) {
          clearTimeout(disconnectTimers.get(userId));
        }

        const timer = setTimeout(async () => {
          disconnectTimers.delete(userId);
          const currentSet = onlineUsers.get(userId);
          // Kiểm tra lại: nếu user không mở lại tab/socket nào trong thời gian chờ -> đánh dấu Offline
          if (!currentSet || currentSet.size === 0) {
            onlineUsers.delete(userId);
            const now = new Date();

            try {
              await User.findByIdAndUpdate(userId, { lastSeen: now });
            } catch (dbErr) {
              console.error('[Socket disconnect DB Error]', dbErr.message);
            }

            io.emit('user:status', {
              userId,
              isOnline: false,
              lastSeen: now,
            });
          }
        }, DISCONNECT_GRACE_PERIOD_MS);

        disconnectTimers.set(userId, timer);
      }
    });
      });
    }
