import assert from 'node:assert/strict';
import http from 'http';
import mongoose from 'mongoose';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { UserActivitySession } = await import('../src/models/UserActivitySession.js');
const { UserDailyActivity } = await import('../src/models/UserDailyActivity.js');
const { getVietnamDayKey } = await import('../src/services/callPolicy.service.js');

const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
let testUserId = null;

async function postJson(baseUrl, path, body, token) {
  const res = await fetch(`${baseUrl}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json() };
}

async function run() {
  await ensureTestDatabaseConnected();
  const httpServer = http.createServer(app);
  const { baseUrl } = await listenTestServer(httpServer, 'ACTIVITY_MULTI_TAB_TEST_PORT');

  try {
    const password = 'Password123!';
    const reg = await postJson(
      baseUrl,
      '/api/auth/register',
      {
        username: `act_tab_${suffix}`,
        email: `act_tab_${suffix}@example.com`,
        password,
        displayName: 'Multi Tab User',
      },
      ''
    );
    assert.equal(reg.status, 201);
    testUserId = reg.data.user._id;
    const token = reg.data.token;

    const tab1Key = `tab1_${suffix}`;
    const tab2Key = `tab2_${suffix}`;

    // 1. Tab 1 mở phiên -> visitCount = 1
    const s1 = await postJson(baseUrl, '/api/activity/session', { sessionKey: tab1Key }, token);
    assert.equal(s1.status, 200);
    assert.equal(s1.data.isNewVisit, true, 'Tab 1 mở đầu tiên phải tính là 1 lượt truy cập mới');

    // 2. Tab 2 mở song song với sessionKey khác -> KHÔNG được tăng visitCount
    const s2 = await postJson(baseUrl, '/api/activity/session', { sessionKey: tab2Key }, token);
    assert.equal(s2.status, 200);
    assert.equal(s2.data.isNewVisit, false, 'Tab 2 mở song song không được tính thêm lượt truy cập');

    const todayKey = getVietnamDayKey();
    const dailyAfterOpen = await UserDailyActivity.findOne({ userId: testUserId, dateKey: todayKey });
    assert.equal(dailyAfterOpen?.visitCount, 1, 'visitCount phải giữ nguyên là 1 khi mở nhiều tab');

    // 3. Lùi mốc lastOnlineTickAt / lastActiveTickAt / lastHeartbeatAt của cả 2 tab về 45 giây trước để mô phỏng heartbeat song song
    const past45s = new Date(Date.now() - 45 * 1000);
    await UserActivitySession.updateMany(
      { userId: testUserId },
      { $set: { startedAt: past45s, lastHeartbeatAt: past45s, lastOnlineTickAt: past45s, lastActiveTickAt: past45s } }
    );

    const hb1 = await postJson(
      baseUrl,
      '/api/activity/heartbeat',
      { sessionKey: tab1Key, isVisible: true, hasRecentInteraction: true },
      token
    );
    const hb2 = await postJson(
      baseUrl,
      '/api/activity/heartbeat',
      { sessionKey: tab2Key, isVisible: true, hasRecentInteraction: true },
      token
    );

    assert.equal(hb1.status, 200);
    assert.equal(hb2.status, 200);
    assert.ok(hb1.data.creditedOnlineSeconds >= 40 && hb1.data.creditedOnlineSeconds <= 50, 'Tab 1 cộng đúng ~45s online');
    assert.equal(hb2.data.creditedOnlineSeconds, 0, 'Tab 2 gửi ngay sau Tab 1 không được cộng trùng onlineSeconds');
    assert.equal(hb2.data.creditedActiveSeconds, 0, 'Tab 2 gửi ngay sau Tab 1 không được cộng trùng activeSeconds');

    const dailyAfterHb = await UserDailyActivity.findOne({ userId: testUserId, dateKey: todayKey });
    assert.ok(
      dailyAfterHb.onlineSeconds >= 40 && dailyAfterHb.onlineSeconds <= 50,
      `Tổng onlineSeconds phải ~45s (không bị nhân đôi thành ~90s), thực tế: ${dailyAfterHb.onlineSeconds}`
    );
    assert.ok(
      dailyAfterHb.activeSeconds >= 40 && dailyAfterHb.activeSeconds <= 50,
      `Tổng activeSeconds phải ~45s (không bị nhân đôi thành ~90s), thực tế: ${dailyAfterHb.activeSeconds}`
    );

    console.log('ALL MULTI-TAB ACTIVITY DEDUPLICATION TESTS PASSED');
  } finally {
    await new Promise((resolve) => httpServer.close(resolve));
    if (testUserId) {
      await UserActivitySession.deleteMany({ userId: testUserId });
      await UserDailyActivity.deleteMany({ userId: testUserId });
      await User.findByIdAndDelete(testUserId);
    }
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('MULTI-TAB ACTIVITY TEST FAILED:', err);
  process.exit(1);
});
