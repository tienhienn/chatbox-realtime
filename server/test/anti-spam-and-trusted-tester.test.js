/**
 * Integration Test: Anti-Spam Messaging, Escalating Penalties, Trusted Tester & Admin Controls
 */
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';
import { setupSocketIO } from '../src/socket/socketHandler.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { SpamRateWindow } = await import('../src/models/SpamRateWindow.js');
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
  console.log('\n=== BẮT ĐẦU KIỂM THỬ HỆ THỐNG CHỐNG SPAM & TRUSTED TESTER ===\n');

  await ensureTestDatabaseConnected();
  await SystemSetting.deleteMany({});
  await SystemSetting.create({
    key: 'global',
    spamMaxMessages: 10,
    spamWindowSeconds: 10,
    spamCooldownSeconds: 30,
    spamTempRestrictMinutes: 5,
    spamTempSuspendMinutes: 60,
    spamPermanentLockThreshold: 4,
    spamRepeatContentThreshold: 4,
    spamBroadcastTargetsThreshold: 4,
    trustedTesterMaxBurstPer10s: 120,
  });

  testServer = http.createServer(app);
  testIo = new SocketIOServer(testServer, { cors: { origin: '*', credentials: true } });
  app.set('io', testIo);
  setupSocketIO(testIo);

  const serverInfo = await listenTestServer(testServer, 'TEST_PORT_SPAM');
  BASE_URL = serverInfo.apiBaseUrl;
  SOCKET_URL = serverInfo.baseUrl;

  const ts = Date.now();
  const regSpammer = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `spammer_${ts}`,
      email: `spammer_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Spammer User',
      messagingPermission: 'trusted_tester', // Cố tình gửi để kiểm tra bị bỏ qua
    }),
  });
  const regReceiver = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `recv_${ts}`,
      email: `recv_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Receiver User',
    }),
  });
  const regTester = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `tester_${ts}`,
      email: `tester_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Trusted Tester',
    }),
  });
  const regAdmin = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `adm_sp_${ts}`,
      email: `adm_sp_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Spam Admin',
    }),
  });

  const spammerId = regSpammer.data.user._id;
  const receiverId = regReceiver.data.user._id;
  const testerId = regTester.data.user._id;
  const adminId = regAdmin.data.user._id;
  const spammerToken = regSpammer.data.token;
  const receiverToken = regReceiver.data.token;
  const testerToken = regTester.data.token;
  const adminToken = regAdmin.data.token;

  await User.findByIdAndUpdate(adminId, { role: 'admin', callPermission: 'allowed' });

  assert(
    regSpammer.data.user.messagingPermission === 'normal',
    'Đăng ký không thể tự cấp quyền trusted_tester (mặc định normal)'
  );

  // User thường không thể gọi API cấp quyền nhắn tin
  const selfPromoteRes = await request(`/admin/users/${spammerId}/messaging-permission`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${spammerToken}` },
    body: JSON.stringify({ messagingPermission: 'trusted_tester' }),
  });
  assert(selfPromoteRes.status === 403, 'User thường bị chặn 403 khi tự gọi API cấp trusted_tester');

  // Tạo hội thoại 1-1 và Nhóm chat
  const dmConv = await Conversation.create({
    type: 'private',
    members: [spammerId, receiverId],
    createdBy: spammerId,
    messageRequest: { status: 'accepted' },
  });
  const groupConv = await Conversation.create({
    type: 'group',
    name: 'Test Group Spam',
    members: [spammerId, receiverId, testerId],
    admins: [spammerId],
    createdBy: spammerId,
  });
  const dmId = dmConv._id.toString();
  const groupId = groupConv._id.toString();

  // Kết nối Socket.IO cho spammer (2 tab) và receiver
  const sockSpam1 = ClientIO(SOCKET_URL, { auth: { token: spammerToken }, transports: ['websocket'], forceNew: true });
  const sockSpam2 = ClientIO(SOCKET_URL, { auth: { token: spammerToken }, transports: ['websocket'], forceNew: true });
  const sockRecv = ClientIO(SOCKET_URL, { auth: { token: receiverToken }, transports: ['websocket'], forceNew: true });

  await Promise.all([
    new Promise((r) => sockSpam1.on('connect', r)),
    new Promise((r) => sockSpam2.on('connect', r)),
    new Promise((r) => sockRecv.on('connect', r)),
  ]);
  await new Promise((r) => sockRecv.emit('conversation:join', { conversationId: dmId }, r));

  let receiverMsgCount = 0;
  sockRecv.on('message:new', () => {
    receiverMsgCount++;
  });

  // 1. Gửi 10 tin hợp lệ qua nhiều tab & HTTP/Socket (nội dung khác nhau để test tốc độ 10 tin/10s)
  for (let i = 1; i <= 5; i++) {
    const ack = await new Promise((resolve) => {
      sockSpam1.emit(
        'message:send',
        { conversationId: dmId, content: `Tin hop le socket ${i}`, clientTempId: `ok_s_${ts}_${i}` },
        resolve
      );
    });
    assert(ack?.success === true, `Gửi tin hợp lệ qua Socket tab 1 (${i}/5)`);
  }
  for (let i = 6; i <= 10; i++) {
    const res = await request(`/conversations/${dmId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${spammerToken}` },
      body: JSON.stringify({ content: `Tin hop le HTTP ${i}`, clientTempId: `ok_h_${ts}_${i}` }),
    });
    assert(res.status === 201, `Gửi tin hợp lệ qua REST API (${i}/10)`);
  }

  // 2. Retry cùng một clientTempId -> Idempotent, KHÔNG bị phạt spam
  const retryRes = await request(`/conversations/${dmId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${spammerToken}` },
    body: JSON.stringify({ content: 'Tin hop le HTTP 10', clientTempId: `ok_h_${ts}_10` }),
  });
  assert(retryRes.status === 200 || retryRes.status === 201, 'Retry cùng clientTempId không bị khóa nhầm');

  const countBeforeBlock = await Message.countDocuments({ conversationId: dmId });
  const recvBeforeBlock = receiverMsgCount;

  // 3. Tin thứ 11 trong 10 giây qua Tab 2 Socket -> Lần 1: SPAM_COOLDOWN 30s
  const spamAck1 = await new Promise((resolve) => {
    sockSpam2.emit(
      'message:send',
      { conversationId: dmId, content: 'Tin thu 11 vuot nguong', clientTempId: `sp_1_${ts}` },
      resolve
    );
  });
  assert(
    spamAck1.success === false &&
      spamAck1.code === 'SPAM_COOLDOWN' &&
      spamAck1.retryAfterSeconds > 0,
    'Vi phạm lần 1: cảnh báo và cooldown 30 giây (SPAM_COOLDOWN)',
    JSON.stringify(spamAck1)
  );

  // Thử lách qua REST API trong lúc đang cooldown -> vẫn bị chặn!
  const bypassHttpRes = await request(`/conversations/${dmId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${spammerToken}` },
    body: JSON.stringify({ content: 'Lach qua HTTP trong luc cooldown' }),
  });
  assert(
    bypassHttpRes.status === 429 && bypassHttpRes.data?.code === 'SPAM_COOLDOWN',
    'Không thể lách cooldown qua REST API'
  );

  // Đảm bảo tin bị từ chối KHÔNG lưu vào DB và KHÔNG emit tới người nhận
  const countAfterBlock = await Message.countDocuments({ conversationId: dmId });
  await new Promise((r) => setTimeout(r, 80));
  assert(
    countAfterBlock === countBeforeBlock && receiverMsgCount === recvBeforeBlock,
    'Tin bị từ chối không lưu vào MongoDB và không emit tới người nhận'
  );

  // 4. Mô phỏng hết cooldown -> tái phạm lần 2 -> khóa nhắn tin 5 phút (MESSAGE_RESTRICTED)
  await User.findByIdAndUpdate(spammerId, { spamCooldownUntil: new Date(Date.now() - 1000) });
  await SpamRateWindow.findOneAndUpdate(
    { userId: spammerId },
    { $set: { timestamps: Array(10).fill(Date.now()) } }
  );

  const spamRes2 = await request(`/conversations/${dmId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${spammerToken}` },
    body: JSON.stringify({ content: 'Tai pham lan 2' }),
  });
  assert(
    spamRes2.status === 429 && spamRes2.data?.code === 'MESSAGE_RESTRICTED',
    'Tái phạm lần 2: tạm khóa quyền nhắn tin 5 phút (MESSAGE_RESTRICTED)'
  );

  // 5. Mô phỏng hết hạn khóa 5 phút -> tự động khôi phục, rồi tái phạm lần 3 -> khóa tài khoản 1 giờ
  await User.findByIdAndUpdate(spammerId, {
    messageRestrictedUntil: new Date(Date.now() - 1000),
  });
  await SpamRateWindow.findOneAndUpdate(
    { userId: spammerId },
    { $set: { timestamps: Array(10).fill(Date.now()) } }
  );

  const suspendedPromise = new Promise((resolve) => {
    sockSpam1.once('account:suspended', resolve);
  });
  const spamRes3 = await request(`/conversations/${groupId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${spammerToken}` },
    body: JSON.stringify({ content: 'Tai pham lan 3 trong group' }),
  });
  const suspendedEvt = await suspendedPromise;
  assert(
    spamRes3.status === 403 &&
      spamRes3.data?.code === 'ACCOUNT_SUSPENDED' &&
      Boolean(suspendedEvt?.message),
    'Tái phạm lần 3: tự động khóa tài khoản 1 giờ, ngắt Socket.IO & vô hiệu hóa JWT'
  );

  const oldTokenMe = await request('/auth/me', {
    headers: { Authorization: `Bearer ${spammerToken}` },
  });
  assert(oldTokenMe.status === 401, 'JWT cũ bị vô hiệu hóa ngay sau khi tự động khóa');

  // 6. Kiểm tra tự động mở khóa khi hết hạn 1 giờ (autoSuspendedUntil <= now)
  await User.findByIdAndUpdate(spammerId, {
    autoSuspendedUntil: new Date(Date.now() - 1000),
  });
  const reloginRes = await request('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ login: `spammer_${ts}`, password: 'Password123!' }),
  });
  assert(reloginRes.status === 200, 'Tự động mở khóa thành công khi hết hạn tạm khóa 1 giờ');

  // 7. Tài khoản trusted_tester gửi liên tục 15 tin trong 10s -> KHÔNG bị khóa nhầm
  const grantTesterRes = await request(`/admin/users/${testerId}/messaging-permission`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ messagingPermission: 'trusted_tester', durationHours: 24 }),
  });
  assert(grantTesterRes.status === 200, 'Admin cấp quyền trusted_tester thành công');

  let testerAllSuccess = true;
  for (let i = 1; i <= 15; i++) {
    const r = await request(`/conversations/${groupId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${testerToken}` },
      body: JSON.stringify({ content: `Tester burst ${i}` }),
    });
    if (r.status !== 201) testerAllSuccess = false;
  }
  assert(testerAllSuccess, 'Tài khoản trusted_tester gửi liên tục 15 tin trong 10s không bị khóa');

  // 8. Admin khóa thủ công -> không tự mở khóa; kiểm tra spam overview & reset
  await request(`/admin/users/${testerId}/status`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ accountStatus: 'suspended', reason: 'Admin khóa thủ công' }),
  });
  const testerBlockedWhenSuspended = await request(`/conversations/${groupId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${testerToken}` },
    body: JSON.stringify({ content: 'Tester bi khoa tai khoan' }),
  });
  assert(
    testerBlockedWhenSuspended.status === 401 || testerBlockedWhenSuspended.status === 403,
    'trusted_tester không được miễn trừ khi accountStatus = suspended'
  );

  const spamOverviewRes = await request('/admin/spam/overview', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(
    spamOverviewRes.status === 200 &&
      spamOverviewRes.data.flaggedUsers.some((u) => u._id === spammerId) &&
      spamOverviewRes.data.trustedTesters.some((u) => u._id === testerId),
    'Admin Spam Overview hiển thị đúng danh sách vi phạm và trusted_tester'
  );

  const resetSpamRes = await request(`/admin/users/${spammerId}/spam-reset`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ reason: 'Reset sau test' }),
  });
  assert(
    resetSpamRes.status === 200 && resetSpamRes.data.user.spamViolationCount === 0,
    'Admin đặt lại vi phạm spam về 0 thành công'
  );

  // Dọn dẹp
  sockSpam1.disconnect();
  sockSpam2.disconnect();
  sockRecv.disconnect();

  await Promise.all([
    User.deleteMany({ _id: { $in: [spammerId, receiverId, testerId, adminId] } }),
    Conversation.deleteMany({ _id: { $in: [dmId, groupId] } }),
    Message.deleteMany({ conversationId: { $in: [dmId, groupId] } }),
    SpamRateWindow.deleteMany({ userId: { $in: [spammerId, testerId] } }),
    AdminAuditLog.deleteMany({ adminId }),
  ]);

  testServer.close();

  console.log(`\n========================================`);
  console.log(`KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL`);
  console.log(`========================================\n`);
  process.exit(failCount > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Lỗi test Anti-Spam:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
