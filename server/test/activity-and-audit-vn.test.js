/**
 * Integration & Unit Test: User Activity Tracking, Multi-Tab Deduplication, Anti-Fake Heartbeat & Vietnamese Audit Logs
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { UserActivitySession } = await import('../src/models/UserActivitySession.js');
const { UserDailyActivity } = await import('../src/models/UserDailyActivity.js');
const { AdminAuditLog } = await import('../src/models/AdminAuditLog.js');
const { getVietnamDayKey } = await import('../src/services/callPolicy.service.js');
const { processActivityHeartbeat } = await import('../src/services/activity.service.js');
const { formatAuditLogVN, formatReadableDurationVN } = await import(
  '../../client/src/utils/adminAuditFormatter.js'
);

let BASE_URL = '';
let testServer;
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

async function request(urlPath, options = {}) {
  const res = await fetch(`${BASE_URL}${urlPath}`, {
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
  console.log('\n=== BẮT ĐẦU KIỂM THỬ THỐNG KÊ HOẠT ĐỘNG & NHẬT KÝ TIẾNG VIỆT ===\n');

  await ensureTestDatabaseConnected();
  testServer = http.createServer(app);
  const serverInfo = await listenTestServer(testServer, 'TEST_PORT_ACTIVITY');
  BASE_URL = serverInfo.apiBaseUrl;

  const ts = Date.now();
  const regUser = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `act_u_${ts}`,
      email: `act_u_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Activity User',
    }),
  });
  const regAdmin = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      username: `act_adm_${ts}`,
      email: `act_adm_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Activity Admin',
    }),
  });

  const userId = regUser.data.user._id;
  const adminId = regAdmin.data.user._id;
  const userToken = regUser.data.token;
  const adminToken = regAdmin.data.token;

  await User.findByIdAndUpdate(adminId, { role: 'admin' });

  // 1. User thường không được xem thống kê admin
  const nonAdminActivity = await request('/admin/activity/overview', {
    headers: { Authorization: `Bearer ${userToken}` },
  });
  assert(nonAdminActivity.status === 403, 'User thường bị chặn 403 khi gọi /api/admin/activity/overview');

  // 2. Refresh trang không làm tăng lượt truy cập sai
  const sessKey1 = `sess_tab1_${ts}`;
  const s1 = await request('/activity/session', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ sessionKey: sessKey1 }),
  });
  const s1Refresh = await request('/activity/session', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ sessionKey: sessKey1 }),
  });
  assert(
    s1.data.isNewVisit === true && s1Refresh.data.isNewVisit === false,
    'Refresh trang cùng sessionKey không đếm trùng lượt truy cập'
  );

  // 3. Mở 2 tab cùng lúc -> không cộng trùng thời gian online / active
  const sessKey2 = `sess_tab2_${ts}`;
  await request('/activity/session', {
    method: 'POST',
    headers: { Authorization: `Bearer ${userToken}` },
    body: JSON.stringify({ sessionKey: sessKey2 }),
  });

  // Lùi lastHeartbeatAt của cả 2 tab về 45 giây trước để mô phỏng 1 chu kỳ heartbeat hợp lệ
  const past45s = new Date(Date.now() - 45000);
  await UserActivitySession.updateMany(
    { userId },
    { $set: { lastHeartbeatAt: past45s, lastOnlineTickAt: past45s, lastActiveTickAt: past45s } }
  );

  const hbTab1 = await processActivityHeartbeat({
    userId,
    sessionKey: sessKey1,
    isVisible: true,
    hasRecentInteraction: true,
  });
  const hbTab2 = await processActivityHeartbeat({
    userId,
    sessionKey: sessKey2,
    isVisible: true,
    hasRecentInteraction: true,
  });
  assert(
    hbTab1.creditedActiveSeconds >= 40 &&
      hbTab1.creditedActiveSeconds <= 50 &&
      hbTab2.creditedActiveSeconds === 0 &&
      hbTab2.creditedOnlineSeconds === 0,
    'Mở nhiều tab cùng lúc không bị cộng trùng thời gian online/active'
  );

  // 4. Tab ở background (isVisible: false) -> KHÔNG cộng activeSeconds
  const past45s2 = new Date(Date.now() - 45000);
  await UserActivitySession.updateOne(
    { userId, sessionKey: sessKey1 },
    { $set: { lastHeartbeatAt: past45s2, lastOnlineTickAt: past45s2, lastActiveTickAt: past45s2 } }
  );
  await UserDailyActivity.updateOne(
    { userId, dateKey: getVietnamDayKey() },
    { $set: { lastOnlineCreditAt: past45s2, lastActiveCreditAt: past45s2 } }
  );

  const hbBg = await processActivityHeartbeat({
    userId,
    sessionKey: sessKey1,
    isVisible: false,
    hasRecentInteraction: true,
  });
  assert(
    hbBg.creditedOnlineSeconds >= 40 && hbBg.creditedActiveSeconds === 0,
    'Tab background không cộng activeSeconds nhưng vẫn ghi nhận onlineSeconds'
  );

  // 5. User idle (hasRecentInteraction: false) -> KHÔNG cộng activeSeconds
  await UserActivitySession.updateOne(
    { userId, sessionKey: sessKey1 },
    { $set: { lastHeartbeatAt: past45s2, lastOnlineTickAt: past45s2, lastActiveTickAt: past45s2 } }
  );
  await UserDailyActivity.updateOne(
    { userId, dateKey: getVietnamDayKey() },
    { $set: { lastOnlineCreditAt: past45s2, lastActiveCreditAt: past45s2 } }
  );
  const hbIdle = await processActivityHeartbeat({
    userId,
    sessionKey: sessKey1,
    isVisible: true,
    hasRecentInteraction: false,
  });
  assert(hbIdle.creditedActiveSeconds === 0, 'User idle không được cộng activeSeconds');

  // 6. Heartbeat giả gửi quá dày (< 15s) bị chặn (throttled)
  const hbSpam = await processActivityHeartbeat({
    userId,
    sessionKey: sessKey1,
    isVisible: true,
    hasRecentInteraction: true,
  });
  assert(
    hbSpam.throttled === true && hbSpam.creditedActiveSeconds === 0,
    'Heartbeat gửi quá dày (< 15s) bị giới hạn chống gian lận'
  );

  // 7. Gián đoạn lớn / server restart (> 120s) -> không cộng bù thời gian ảo
  const past10m = new Date(Date.now() - 10 * 60 * 1000);
  await UserActivitySession.updateOne(
    { userId, sessionKey: sessKey1 },
    { $set: { lastHeartbeatAt: past10m, lastOnlineTickAt: past10m, lastActiveTickAt: past10m } }
  );
  await UserDailyActivity.updateOne(
    { userId, dateKey: getVietnamDayKey() },
    { $set: { lastOnlineCreditAt: past10m, lastActiveCreditAt: past10m } }
  );
  const hbAfterRestart = await processActivityHeartbeat({
    userId,
    sessionKey: sessKey1,
    isVisible: true,
    hasRecentInteraction: true,
  });
  assert(
    hbAfterRestart.creditedOnlineSeconds === 0 && hbAfterRestart.creditedActiveSeconds === 0,
    'Sau server restart / sleep (> 120s) không bị cộng bù thời gian sai'
  );

  // 8. Admin API thống kê trả về dữ liệu hợp lệ
  const adminOv = await request('/admin/activity/overview?range=7d', {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  const adminDetail = await request(`/admin/activity/users/${userId}`, {
    headers: { Authorization: `Bearer ${adminToken}` },
  });
  assert(
    adminOv.status === 200 &&
      adminOv.data.hasData === true &&
      adminDetail.status === 200 &&
      adminDetail.data.summary.today.visitCount === 2,
    'Admin API trả về thống kê hoạt động chuẩn xác'
  );

  // 9. Kiểm tra Việt hóa Audit Log & Thời lượng dễ hiểu
  const formattedTrusted = formatAuditLogVN({
    action: 'USER_MESSAGING_PERMISSION_UPDATE',
    adminId: { username: 'admin' },
    targetUserId: { username: 'tienhien' },
    before: { messagingPermission: 'normal' },
    after: {
      messagingPermission: 'trusted_tester',
      trustedTesterExpiresAt: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
    },
    reason: 'Admin cấp quyền kiểm thử tốc độ cao',
    createdAt: new Date().toISOString(),
  });
  assert(
    formattedTrusted.title === 'Đã cấp quyền nhắn tin liên tục' &&
      formattedTrusted.sentence.includes('tienhien') &&
      !formattedTrusted.sentence.includes('trusted_tester') &&
      formatReadableDurationVN(8100) === '2 giờ 15 phút',
    'Audit Log hiển thị tiếng Việt tự nhiên và formatReadableDurationVN chuẩn xác'
  );

  // 10. Kiểm tra AdminDashboard.jsx không còn window.prompt / window.confirm / window.alert
  const adminDashSource = fs.readFileSync(
    path.resolve(__dirname, '../../client/src/pages/AdminDashboard.jsx'),
    'utf8'
  );
  assert(
    !adminDashSource.includes('window.prompt') &&
      !adminDashSource.includes('window.confirm') &&
      !adminDashSource.includes('window.alert'),
    'AdminDashboard.jsx đã loại bỏ hoàn toàn window.prompt / window.confirm / window.alert'
  );

  // Dọn dẹp
  await Promise.all([
    User.deleteMany({ _id: { $in: [userId, adminId] } }),
    UserActivitySession.deleteMany({ userId }),
    UserDailyActivity.deleteMany({ userId }),
    AdminAuditLog.deleteMany({ adminId }),
  ]);

  testServer.close();

  console.log(`\n========================================`);
  console.log(`KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL`);
  console.log(`========================================\n`);
  process.exit(failCount > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Lỗi test Activity & Audit VN:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
