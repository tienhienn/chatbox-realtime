/**
 * Integration Test: Admin Dashboard RBAC, Call Policy Enforcement, Anti-Spam & TURN Revocation
 */
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';
import { setupSocketIO, terminateCallSessionUnified } from '../src/socket/socketHandler.js';
import { getVietnamDayKey } from '../src/services/callPolicy.service.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { CallSession } = await import('../src/models/CallSession.js');
const { SystemSetting } = await import('../src/models/SystemSetting.js');
const { AdminAuditLog } = await import('../src/models/AdminAuditLog.js');

let BASE_URL = '';
let SOCKET_URL = '';
let testServer;
let testIo;
let passCount = 0;
let failCount = 0;

function assert(condition, testName, extra = '') {
  if (condition) {
    console.log(`\x1b[32m✔ PASS:\x1b[0m ${testName}`);
    passCount++;
  } else {
    console.error(`\x1b[31m✖ FAIL:\x1b[0m ${testName}${extra ? ` (${extra})` : ''}`);
    failCount++;
  }
}

async function request(path, options = {}) {
  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const text = await res.text();
  let data = null;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, ok: res.ok, data };
}

async function runTests() {
  console.log('\n=== BẮT ĐẦU KIỂM THỬ ADMIN RBAC & CALL POLICY ===\n');

  await ensureTestDatabaseConnected();
  await SystemSetting.deleteMany({});
  await SystemSetting.create({
    key: 'global',
    callsEnabled: true,
    turnEnabled: true,
    systemMaxCallMinutes: 60,
    callInitRateLimitCount: 5,
    callInitRateLimitWindowMinutes: 10,
  });

  testServer = http.createServer(app);
  testIo = new SocketIOServer(testServer, { cors: { origin: '*', credentials: true } });
  app.set('io', testIo);
  setupSocketIO(testIo);

  const serverInfo = await listenTestServer(testServer, 'TEST_PORT_ADMIN');
  BASE_URL = serverInfo.apiBaseUrl;
  SOCKET_URL = serverInfo.baseUrl;

  const ts = Date.now();
  // 1. Đăng ký user thường (cố tình gửi role: 'admin' để test chống nâng quyền)
  const regUser1 = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `u1_${ts}`,
      email: `u1_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'User One',
      role: 'admin', // Cố tình truyền để kiểm tra bị bỏ qua
    }),
  });
  const regUser2 = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `u2_${ts}`,
      email: `u2_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'User Two',
    }),
  });
  const regAdmin = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `adm_${ts}`,
      email: `adm_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'System Admin',
    }),
  });

  const user1Id = regUser1.data?.user?._id;
  const user2Id = regUser2.data?.user?._id;
  const adminId = regAdmin.data?.user?._id;
  const token1 = regUser1.data?.token;
  const token2 = regUser2.data?.token;
  let adminToken = regAdmin.data?.token;

  assert(regUser1.data?.user?.role === 'user', 'Đăng ký không cho phép tự nâng role thành admin');
  assert(
    regUser1.data?.user?.callPermission === 'limited' &&
      regUser1.data?.user?.maxCallMinutes === 5 &&
      regUser1.data?.user?.dailyCallMinutes === 15,
    'User mới mặc định limited, 5 phút/cuộc, 15 phút/ngày'
  );

  // Thử tự nâng role qua PATCH /users/me
  const patchSelfRes = await request('/users/me', {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token1}` },
    body: JSON.stringify({ displayName: 'User One Updated', role: 'admin' }),
  });
  assert(patchSelfRes.data?.user?.role === 'user', 'PATCH /users/me không cho phép tự đổi role');

  // 2. User thường gọi Admin API -> 403
  const nonAdminRes = await request('/admin/overview', {
    headers: { Authorization: `Bearer ${token1}` },
  });
  assert(nonAdminRes.status === 403, 'User thường bị từ chối truy cập /api/admin/overview (403)');

  // Bootstrap admin hợp lệ qua DB
  await User.findByIdAndUpdate(adminId, { role: 'admin', callPermission: 'allowed' });

  const adminOverviewRes = await request('/admin/overview', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(
    adminOverviewRes.status === 200 && adminOverviewRes.data?.overview?.turnStatus?.maxGb === 700,
    'Admin truy cập được /api/admin/overview và ngưỡng TURN là 700 GB (không hardcode 900)'
  );

  // 3. Admin tự khóa chính mình / khóa admin cuối cùng -> bị chặn
  const selfSuspendRes = await request(`/admin/users/${adminId}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ accountStatus: 'suspended' }),
  });
  assert(selfSuspendRes.status === 400, 'Admin không thể tự khóa chính mình (400)');

  // 4. Mock Cloudflare TURN + kiểm tra user bị cấm gọi không lấy được TURN credentials
  const origFetch = global.fetch;
  const revokedUsernames = [];
  let cfCredCounter = 0;

  global.fetch = async (url, opts) => {
    const u = String(url);
    if (u.includes('rtc.live.cloudflare.com/v1/turn/keys/') && u.endsWith('/generate-ice-servers')) {
      cfCredCounter++;
      return {
        ok: true,
        status: 201,
        json: async () => ({
          iceServers: [
            { urls: ['stun:stun.cloudflare.com:3478'] },
            {
              urls: ['turn:turn.cloudflare.com:3478?transport=udp'],
              username: `cf_cred_session_${cfCredCounter}`,
              credential: 'secret_pass',
            },
          ],
        }),
      };
    }
    if (u.includes('/credentials/username/') && u.endsWith('/revoke') && opts?.method === 'DELETE') {
      const m = /\/credentials\/username\/([^/]+)\/revoke/.exec(u);
      if (m) revokedUsernames.push(decodeURIComponent(m[1]));
      return { ok: true, status: 204 };
    }
    return origFetch(url, opts);
  };

  process.env.CLOUDFLARE_TURN_KEY_ID = 'cf_key_test';
  process.env.CLOUDFLARE_TURN_API_TOKEN = 'cf_token_test';

  // Admin cấm gọi user1
  const blockCallRes = await request(`/admin/users/${user1Id}/call-policy`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ callPermission: 'blocked', reason: 'Test block call' }),
  });
  assert(blockCallRes.status === 200, 'Admin cập nhật callPermission = blocked cho user1');

  const blockedIceRes = await request('/webrtc/ice-servers', {
    headers: { Authorization: `Bearer ${token1}` },
  });
  assert(
    blockedIceRes.status === 200 && blockedIceRes.data?.hasTurn === false,
    'Tài khoản bị cấm gọi không được cấp TURN credentials'
  );

  // Mở lại quyền gọi limited (5 phút/cuộc, 15 phút/ngày)
  await request(`/admin/users/${user1Id}/call-policy`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ callPermission: 'limited', maxCallMinutes: 5, dailyCallMinutes: 15 }),
  });

  // Tạo hội thoại 1-1 đã chấp nhận giữa user1 và user2
  const conv = await Conversation.create({
    type: 'private',
    members: [user1Id, user2Id],
    createdBy: user1Id,
    messageRequest: { status: 'accepted' },
  });
  const convId = conv._id.toString();

  // Kết nối Socket.IO cho user1 (2 tab) và user2
  const sock1Tab1 = ClientIO(SOCKET_URL, { auth: { token: token1 }, transports: ['websocket'], forceNew: true });
  const sock1Tab2 = ClientIO(SOCKET_URL, { auth: { token: token1 }, transports: ['websocket'], forceNew: true });
  const sock2 = ClientIO(SOCKET_URL, { auth: { token: token2 }, transports: ['websocket'], forceNew: true });

  await Promise.all([
    new Promise((r) => sock1Tab1.on('connect', r)),
    new Promise((r) => sock1Tab2.on('connect', r)),
    new Promise((r) => sock2.on('connect', r)),
  ]);

  // 5. Khởi tạo cuộc gọi: kiểm tra maxAllowedSeconds = 300 (5 phút)
  const startAck1 = await new Promise((resolve) => {
    sock1Tab1.emit(
      'call:start',
      { conversationId: convId, targetUserId: user2Id, callType: 'voice', offer: { type: 'offer', sdp: 'v=0' } },
      resolve
    );
  });
  assert(
    startAck1.success === true && startAck1.maxAllowedSeconds === 300,
    'Giới hạn 5 phút/cuộc (maxAllowedSeconds === 300) được thực thi ở backend'
  );

  // 6. Tab 2 của user1 không thể mở cuộc gọi đồng thời thứ 2
  const concurrentAck = await new Promise((resolve) => {
    sock1Tab2.emit(
      'call:start',
      { conversationId: convId, targetUserId: user2Id, callType: 'voice' },
      resolve
    );
  });
  assert(
    concurrentAck.success === false && concurrentAck.code === 'ALREADY_IN_CALL',
    'Chống mở cuộc gọi đồng thời từ nhiều tab/thiết bị'
  );

  // Gắn TURN credential vào CallSession 1 và kiểm tra thu hồi đúng credential khi kết thúc
  await request(`/webrtc/ice-servers?callId=${startAck1.callId}`, {
    headers: { Authorization: `Bearer ${token1}` },
  });

  // Callee chấp nhận cuộc gọi
  const acceptAck = await new Promise((resolve) => {
    sock2.emit('call:accept', { callId: startAck1.callId, answer: { type: 'answer', sdp: 'v=0' } }, resolve);
  });
  assert(acceptAck.success === true && acceptAck.expiresAt > Date.now(), 'call:accept lưu expiresAt theo server clock');

  // Kiểm tra thu hồi TURN credential khi kết thúc cuộc gọi
  await terminateCallSessionUnified({
    io: testIo,
    callId: startAck1.callId,
    dbStatus: 'timeout_limit',
    reason: 'Hết giờ test',
    code: 'CALL_TIME_LIMIT_REACHED',
  });
  assert(
    revokedUsernames.includes('cf_cred_session_1'),
    'Thu hồi chính xác TURN credential gắn với CallSession khi cuộc gọi kết thúc/hết giờ'
  );

  // 7. Kiểm tra giới hạn 15 phút/ngày
  await User.findByIdAndUpdate(user1Id, {
    'dailyCallUsage.dateKey': getVietnamDayKey(),
    'dailyCallUsage.usedSeconds': 15 * 60,
  });
  const dailyExceededAck = await new Promise((resolve) => {
    sock1Tab1.emit('call:start', { conversationId: convId, targetUserId: user2Id, callType: 'voice' }, resolve);
  });
  assert(
    dailyExceededAck.success === false && dailyExceededAck.code === 'DAILY_QUOTA_EXCEEDED',
    'Chặn khởi tạo cuộc gọi khi đã hết hạn mức 15 phút/ngày',
    JSON.stringify(dailyExceededAck)
  );

  // Reset daily usage để test chống spam 5 lần / 10 phút
  await User.findByIdAndUpdate(user1Id, {
    'dailyCallUsage.dateKey': getVietnamDayKey(),
    'dailyCallUsage.usedSeconds': 0,
  });
  for (let i = 0; i < 4; i++) {
    await CallSession.create({
      callId: `spam_hist_${ts}_${i}`,
      conversationId: convId,
      callerId: user1Id,
      calleeId: user2Id,
      callType: 'voice',
      status: 'ended',
      startedAt: new Date(),
      maxAllowedSeconds: 300,
    });
  }
  // Đã có 1 cuộc gọi trước đó + 4 bản ghi = 5 lần trong 10 phút -> lần tiếp theo phải bị chặn!
  const spamAck = await new Promise((resolve) => {
    sock1Tab1.emit('call:start', { conversationId: convId, targetUserId: user2Id, callType: 'voice' }, resolve);
  });
  assert(
    spamAck.success === false && spamAck.code === 'CALL_RATE_LIMITED',
    'Chặn spam Socket.IO vượt quá 5 lần khởi tạo cuộc gọi trong 10 phút',
    JSON.stringify(spamAck)
  );

  // 8. Admin khóa user2 đang online -> vô hiệu hóa JWT & phát account:suspended & ngắt socket
  const suspendedEventPromise = new Promise((resolve) => {
    sock2.once('account:suspended', resolve);
  });
  const suspendRes = await request(`/admin/users/${user2Id}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ accountStatus: 'suspended', reason: 'Khóa test bảo mật' }),
  });
  const suspendedPayload = await suspendedEventPromise;
  assert(suspendRes.status === 200 && Boolean(suspendedPayload?.message), 'Admin khóa user đang online phát sự kiện account:suspended');

  const afterSuspendMe = await request('/auth/me', {
    headers: { Authorization: `Bearer ${token2}` },
  });
  assert(afterSuspendMe.status === 401, 'JWT cũ của tài khoản bị khóa bị vô hiệu hóa ngay lập tức (tokenVersion)');

  // 9. Kiểm tra Audit Logs có lưu lịch sử không lộ secrets
  const auditRes = await request('/admin/audit-logs', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(
    auditRes.status === 200 &&
      auditRes.data?.logs?.length >= 3 &&
      !JSON.stringify(auditRes.data).includes('cf_token_test'),
    'Audit logs ghi nhận đầy đủ thao tác admin và không lộ secrets'
  );

  // Dọn dẹp
  global.fetch = origFetch;
  delete process.env.CLOUDFLARE_TURN_KEY_ID;
  delete process.env.CLOUDFLARE_TURN_API_TOKEN;
  sock1Tab1.disconnect();
  sock1Tab2.disconnect();
  sock2.disconnect();

  await Promise.all([
    User.deleteMany({ _id: { $in: [user1Id, user2Id, adminId] } }),
    Conversation.findByIdAndDelete(convId),
    CallSession.deleteMany({ conversationId: convId }),
    AdminAuditLog.deleteMany({ adminId }),
  ]);

  testServer.close();

  console.log(`\n========================================`);
  console.log(`KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL`);
  console.log(`========================================\n`);
  process.exit(failCount > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Lỗi test Admin & Call Policy:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
