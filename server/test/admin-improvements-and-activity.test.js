import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import http from 'http';
import mongoose from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { CallSession } = await import('../src/models/CallSession.js');
const { SystemSetting } = await import('../src/models/SystemSetting.js');
const { UserActivitySession } = await import('../src/models/UserActivitySession.js');
const { UserDailyActivity } = await import('../src/models/UserDailyActivity.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { getVietnamDayKey } = await import('../src/services/callPolicy.service.js');

const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const createdUserIds = [];
let createdConvId = null;

async function apiJson(baseUrl, method, path, body = null, token = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function run() {
  console.log('\n======================================================');
  console.log('🧪 BẮT ĐẦU KIỂM THỬ CẢI TIẾN ADMIN & LƯỢT TRUY CẬP');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, { cors: { origin: '*', credentials: true } });
  app.set('io', io);
  setupSocketIO(io);

  const { baseUrl } = await listenTestServer(httpServer, 'ADMIN_IMPROVEMENTS_TEST_PORT');
  let socketUser = null;
  let socketPeer = null;
  let socketAdmin = null;

  try {
    await SystemSetting.findOneAndUpdate(
      { key: 'global' },
      { $set: { callsEnabled: true, turnEnabled: true, systemMaxCallMinutes: 60 } },
      { upsert: true }
    );

    const password = 'Password123!';
    const regUser = await apiJson(baseUrl, 'POST', '/api/auth/register', {
      username: `act_adv_${suffix}`,
      email: `act_adv_${suffix}@chatweb.test`,
      password,
      displayName: 'Activity Advanced User',
    });
    assert.equal(regUser.status, 201);
    const user = regUser.data.user;
    let userToken = regUser.data.token;
    createdUserIds.push(user._id);

    const regPeer = await apiJson(baseUrl, 'POST', '/api/auth/register', {
      username: `act_peer_${suffix}`,
      email: `act_peer_${suffix}@chatweb.test`,
      password,
      displayName: 'Peer User',
    });
    assert.equal(regPeer.status, 201);
    const peer = regPeer.data.user;
    const peerToken = regPeer.data.token;
    createdUserIds.push(peer._id);

    const adminUser = await User.create({
      username: `act_admin_${suffix}`,
      email: `act_admin_${suffix}@chatweb.test`,
      passwordHash: await User.hashPassword(password),
      displayName: 'Admin Reviewer',
      role: 'admin',
      callPermission: 'allowed',
    });
    createdUserIds.push(adminUser._id);
    const loginAdmin = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: adminUser.email,
      password,
    });
    assert.equal(loginAdmin.status, 200);
    const adminToken = loginAdmin.data.token;

    const todayKey = getVietnamDayKey();

    // 1. Đăng nhập lần đầu -> visitCount +1
    const sess1 = `sess_login1_${suffix}`;
    const r1 = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/session',
      { sessionKey: sess1, isNewLogin: true },
      userToken
    );
    assert.equal(r1.status, 200);
    assert.equal(r1.data.isNewVisit, true, '1. Đăng nhập lần đầu phải tính isNewVisit = true');

    let daily = await UserDailyActivity.findOne({ userId: user._id, dateKey: todayKey });
    assert.equal(daily?.visitCount, 1, '1. visitCount phải bằng 1 sau đăng nhập lần đầu');
    console.log('✔ PASS 1: Đăng nhập lần đầu -> visitCount +1');

    // 2. Logout rồi Login lại trong vòng < 30 phút -> visitCount +1 lần nữa
    const endRes = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/end',
      { sessionKey: sess1, isLogout: true },
      userToken
    );
    assert.equal(endRes.status, 200);

    const login2 = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: user.email,
      password,
    });
    assert.equal(login2.status, 200);
    userToken = login2.data.token;

    const sess2 = `sess_login2_${suffix}`;
    const r2 = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/session',
      { sessionKey: sess2, isNewLogin: true },
      userToken
    );
    assert.equal(r2.data.isNewVisit, true, '2. Đăng nhập lại sau khi logout (<30 phút) phải tính là lượt mới');
    daily = await UserDailyActivity.findOne({ userId: user._id, dateKey: todayKey });
    assert.equal(daily?.visitCount, 2, '2. visitCount phải tăng lên 2');
    console.log('✔ PASS 2: Logout/login trong vòng 30 phút -> visitCount +1');

    // 3. Refresh F5 (cùng sessionKey, isNewLogin = false) -> không tăng
    const rF5 = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/session',
      { sessionKey: sess2, isNewLogin: false },
      userToken
    );
    assert.equal(rF5.data.isNewVisit, false, '3. Refresh F5 không được tính lượt truy cập mới');
    daily = await UserDailyActivity.findOne({ userId: user._id, dateKey: todayKey });
    assert.equal(daily?.visitCount, 2);
    console.log('✔ PASS 3: Refresh F5 -> không tăng');

    // 4. Mở thêm tab (sessionKey khác nhưng tab 1 đang active) -> không tăng
    const sessTab2 = `sess_tab2_${suffix}`;
    const rTab2 = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/session',
      { sessionKey: sessTab2, isNewLogin: false },
      userToken
    );
    assert.equal(rTab2.data.isNewVisit, false, '4. Mở thêm tab trong cùng phiên không được tăng visitCount');
    daily = await UserDailyActivity.findOne({ userId: user._id, dateKey: todayKey });
    assert.equal(daily?.visitCount, 2);
    console.log('✔ PASS 4: Mở thêm tab -> không tăng');

    // 5. Socket.IO reconnect nhiều lần -> không tăng visitCount
    socketUser = ClientIO(baseUrl, { auth: { token: userToken }, transports: ['websocket'], forceNew: true });
    await new Promise((resolve) => socketUser.on('connect', resolve));
    socketUser.disconnect();
    socketUser.connect();
    await new Promise((resolve) => socketUser.on('connect', resolve));
    daily = await UserDailyActivity.findOne({ userId: user._id, dateKey: todayKey });
    assert.equal(daily?.visitCount, 2, '5. Socket reconnect không làm tăng visitCount');
    console.log('✔ PASS 5: Socket reconnect -> không tăng');

    // 6. Đóng toàn bộ website (đóng hết các tab đang mở -> /activity/end) rồi mở lại khi JWT còn hiệu lực -> tăng visitCount +1
    await apiJson(baseUrl, 'POST', '/api/activity/end', { sessionKey: sess2 }, userToken);
    await apiJson(baseUrl, 'POST', '/api/activity/end', { sessionKey: sessTab2 }, userToken);

    const sessReopen = `sess_reopen_${suffix}`;
    const rReopen = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/session',
      { sessionKey: sessReopen, isNewLogin: false },
      userToken
    );
    assert.equal(rReopen.data.isNewVisit, true, '6. Đóng toàn bộ website rồi mở lại phải tính phiên truy cập mới');
    daily = await UserDailyActivity.findOne({ userId: user._id, dateKey: todayKey });
    assert.equal(daily?.visitCount, 3, '6. visitCount phải tăng lên 3 khi mở lại sau khi đóng toàn bộ tab');
    console.log('✔ PASS 6: Đóng toàn bộ website rồi vào lại -> nhận diện đúng phiên mới');

    // 7. Hai thiết bị cùng tài khoản -> không cộng trùng onlineSeconds và activeSeconds
    const sessDevice2 = `sess_dev2_${suffix}`;
    await apiJson(
      baseUrl,
      'POST',
      '/api/activity/session',
      { sessionKey: sessDevice2, isNewLogin: false },
      userToken
    );
    const past45s = new Date(Date.now() - 45 * 1000);
    await UserActivitySession.updateMany(
      { userId: user._id },
      { $set: { startedAt: past45s, lastHeartbeatAt: past45s, lastOnlineTickAt: past45s, lastActiveTickAt: past45s } }
    );
    const hbDev1 = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/heartbeat',
      { sessionKey: sessReopen, isVisible: true, hasRecentInteraction: true },
      userToken
    );
    const hbDev2 = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/heartbeat',
      { sessionKey: sessDevice2, isVisible: true, hasRecentInteraction: true },
      userToken
    );
    assert.ok(hbDev1.data.creditedOnlineSeconds >= 40 && hbDev1.data.creditedOnlineSeconds <= 50);
    assert.equal(hbDev2.data.creditedOnlineSeconds, 0, '7. Thiết bị thứ 2 không được cộng trùng onlineSeconds');
    assert.equal(hbDev2.data.creditedActiveSeconds, 0, '7. Thiết bị thứ 2 không được cộng trùng activeSeconds');
    console.log('✔ PASS 7: Hai thiết bị cùng tài khoản -> không cộng trùng onlineSeconds và activeSeconds');

    // 8. Đồng hồ cập nhật liên tục và cleanup interval
    const clockSource = fs.readFileSync(
      fileURLToPath(new URL('../../client/src/components/AdminRealtimeClock.jsx', import.meta.url)),
      'utf8'
    );
    assert.ok(clockSource.includes("timeZone: 'Asia/Ho_Chi_Minh'"), '8. Đồng hồ phải dùng timezone Asia/Ho_Chi_Minh');
    assert.ok(clockSource.includes('setInterval') && clockSource.includes('clearInterval'), '8. Đồng hồ phải tạo interval và cleanup interval khi unmount');
    const vnTime = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).format(new Date('2026-11-22T11:07:35.000Z'));
    const vnDate = new Intl.DateTimeFormat('vi-VN', {
      timeZone: 'Asia/Ho_Chi_Minh',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(new Date('2026-11-22T11:07:35.000Z'));
    assert.equal(vnTime, '18:07:35', '8. Giờ múi giờ Asia/Ho_Chi_Minh phải hiển thị đúng 18:07:35');
    assert.match(vnDate, /22\/11\/2026/, '8. Ngày tháng năm hiển thị đúng dd/MM/yyyy');
    console.log('✔ PASS 8: Đồng hồ realtime Asia/Ho_Chi_Minh chuẩn định dạng & có cleanup interval');

    // 9. Mobile không bị tràn bảng hoạt động & đã xóa mục Cuộc gọi đang diễn ra
    const dashboardSource = fs.readFileSync(
      fileURLToPath(new URL('../../client/src/pages/AdminDashboard.jsx', import.meta.url)),
      'utf8'
    );
    assert.ok(dashboardSource.includes('data-testid="activity-mobile-cards"'), '9. Mobile phải dùng thẻ User Cards cho thống kê hoạt động');
    assert.ok(dashboardSource.includes('hidden md:block'), '9. Desktop giữ bảng đầy đủ với hidden md:block');
    assert.ok(!dashboardSource.includes('Cuộc gọi đang diễn ra'), '9/10. Không còn hiển thị Cuộc gọi đang diễn ra trên AdminDashboard');
    assert.ok(dashboardSource.includes('<AdminRealtimeClock />'), '9. AdminDashboard header phải nhúng AdminRealtimeClock');
    console.log('✔ PASS 9: Mobile dùng User Cards chống tràn & giao diện giám sát cuộc gọi đã được gỡ bỏ');

    // 10. Xóa API giám sát cuộc gọi không ảnh hưởng CallSession và các cuộc gọi thật
    const removedActiveCallsRes = await apiJson(baseUrl, 'GET', '/api/admin/calls/active', null, adminToken);
    assert.equal(removedActiveCallsRes.status, 404, '10. Endpoint /api/admin/calls/active phải bị loại bỏ (404)');
    const removedTerminateRes = await apiJson(baseUrl, 'POST', '/api/admin/calls/fake-id/terminate', { reason: 'test' }, adminToken);
    assert.equal(removedTerminateRes.status, 404, '10. Endpoint /api/admin/calls/:callId/terminate phải bị loại bỏ (404)');

    // Kiểm tra Admin nhận sự kiện Socket.IO cập nhật realtime khi có hoạt động
    socketAdmin = ClientIO(baseUrl, { auth: { token: adminToken }, transports: ['websocket'], forceNew: true });
    await new Promise((resolve) => socketAdmin.on('connect', resolve));
    const adminRealtimePromise = new Promise((resolve) => {
      socketAdmin.once('admin:activity-updated', resolve);
    });
    await apiJson(baseUrl, 'POST', '/api/activity/session', { sessionKey: `sess_rt_${suffix}`, isNewLogin: true }, peerToken);
    const rtPayload = await adminRealtimePromise;
    assert.equal(rtPayload.isNewVisit, true, 'Admin nhận sự kiện realtime admin:activity-updated không cần F5');

    // Thực hiện cuộc gọi thật để xác nhận CallSession & giới hạn 5 phút/cuộc vẫn hoạt động bình thường
    const conv = await Conversation.create({
      type: 'private',
      members: [user._id, peer._id],
      createdBy: user._id,
      messageRequest: { status: 'accepted' },
    });
    createdConvId = conv._id;

    socketPeer = ClientIO(baseUrl, { auth: { token: peerToken }, transports: ['websocket'], forceNew: true });
    await new Promise((resolve) => socketPeer.on('connect', resolve));

    const startAck = await new Promise((resolve) => {
      socketUser.emit(
        'call:start',
        {
          conversationId: conv._id.toString(),
          targetUserId: peer._id.toString(),
          callType: 'video',
          offer: { type: 'offer', sdp: 'v=0' },
        },
        resolve
      );
    });
    assert.equal(startAck.success, true, '10. Cuộc gọi thật vẫn hoạt động bình thường');
    assert.equal(startAck.maxAllowedSeconds, 300, '10. Giới hạn 5 phút/cuộc vẫn được áp dụng');
    const callSession = await CallSession.findOne({ callId: startAck.callId });
    assert.ok(callSession, '10. CallSession vẫn được lưu và quản lý bình thường');
    socketUser.emit('call:end', { callId: startAck.callId, reason: 'Done' });
    await new Promise((resolve) => setTimeout(resolve, 150));
    console.log('✔ PASS 10: Bỏ API/UI giám sát cuộc gọi không ảnh hưởng CallSession và cuộc gọi thật');

    // 11. Admin vẫn kiểm soát được giới hạn và ngân sách Cloudflare TURN
    const ovRes = await apiJson(baseUrl, 'GET', '/api/admin/overview', null, adminToken);
    assert.equal(ovRes.status, 200);
    assert.equal(ovRes.data.overview.calls.activeCount, undefined, '11. Overview không lộ activeCount chi tiết');
    assert.equal(ovRes.data.overview.turnStatus.maxGb, 700, '11. Ngưỡng Cloudflare TURN vẫn giữ 700 GB');

    const toggleTurnRes = await apiJson(
      baseUrl,
      'PATCH',
      '/api/admin/system/settings',
      { turnEnabled: false, reason: 'Bảo vệ ngân sách TURN' },
      adminToken
    );
    assert.equal(toggleTurnRes.status, 200);
    assert.equal(toggleTurnRes.data.systemSettings.turnEnabled, false, '11. Admin vẫn tắt/bật được TURN toàn hệ thống');

    await apiJson(
      baseUrl,
      'PATCH',
      '/api/admin/system/settings',
      { callsEnabled: true, turnEnabled: true, reason: 'Khôi phục sau test' },
      adminToken
    );
    console.log('✔ PASS 11: Admin vẫn kiểm soát được giới hạn cuộc gọi và ngân sách Cloudflare TURN (700 GB)');

    console.log('\n======================================================');
    console.log('🎉 ALL ADMIN IMPROVEMENTS & ACTIVITY TESTS PASSED');
    console.log('======================================================\n');
  } finally {
    if (socketUser) socketUser.disconnect();
    if (socketPeer) socketPeer.disconnect();
    if (socketAdmin) socketAdmin.disconnect();
    await new Promise((resolve) => httpServer.close(resolve));
    if (createdConvId) {
      const { Message } = await import('../src/models/Message.js');
      await Message.deleteMany({ conversationId: createdConvId });
      await CallSession.deleteMany({ conversationId: createdConvId });
      await Conversation.findByIdAndDelete(createdConvId);
    }
    if (createdUserIds.length > 0) {
      const { AdminAuditLog } = await import('../src/models/AdminAuditLog.js');
      await AdminAuditLog.deleteMany({
        $or: [{ adminId: { $in: createdUserIds } }, { targetUserId: { $in: createdUserIds } }],
      });
      await UserActivitySession.deleteMany({ userId: { $in: createdUserIds } });
      await UserDailyActivity.deleteMany({ userId: { $in: createdUserIds } });
      await User.deleteMany({ _id: { $in: createdUserIds } });
    }
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('ADMIN IMPROVEMENTS TEST FAILED:', err);
  process.exit(1);
});
