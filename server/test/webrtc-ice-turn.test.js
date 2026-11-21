/**
 * Test Suite: WebRTC ICE/TURN Server Configuration & Relay Policy
 * Kiểm thử nhóm B (B1-B5):
 * 1. GET /api/webrtc/ice-servers yêu cầu xác thực JWT (401 khi chưa đăng nhập)
 * 2. Trả về STUN mặc định từ Google khi không cấu hình TURN
 * 3. Hỗ trợ TURN tĩnh qua TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL
 * 4. Hỗ trợ TURN động (RFC 5766 REST API HMAC-SHA1 ephemeral credentials) qua TURN_SECRET
 * 5. Cấu hình tương thích chuẩn RTCPeerConnection W3C với iceTransportPolicy: "relay"
 */
import http from 'http';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';
import crypto from 'crypto';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');

let BASE_URL = '';
let testServer;
let passCount = 0;
let failCount = 0;

function assert(condition, testName, extraInfo = '') {
  if (condition) {
    console.log(`\x1b[32m✔ PASS:\x1b[0m ${testName}`);
    passCount++;
  } else {
    console.error(`\x1b[31m✖ FAIL:\x1b[0m ${testName} - ${extraInfo}`);
    failCount++;
  }
}

async function request(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const res = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }

  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, ok: res.ok, data, setCookie, headers: res.headers };
}

async function runTests() {
  console.log('\n=== BẮT ĐẦU TEST WEBRTC ICE & TURN SERVERS ===\n');

  await ensureTestDatabaseConnected();
  testServer = http.createServer(app);
  const serverInfo = await listenTestServer(testServer);
  BASE_URL = serverInfo.apiBaseUrl;

  // 1. Tạo user test qua API đăng ký
  const uniqueId = Date.now();
  const testUser = {
    username: `webrtc_tester_${uniqueId}`,
    email: `webrtc_${uniqueId}@example.com`,
    password: 'password123',
    displayName: 'WebRTC Tester',
  };

  const regRes = await request('/auth/register', {
    method: 'POST',
    body: JSON.stringify(testUser),
  });

  const token = regRes.data?.token;
  const cookie = regRes.setCookie;
  const authHeaders = token
    ? { Authorization: `Bearer ${token}` }
    : { Cookie: cookie };

  assert(regRes.status === 201 && (token || cookie), 'User test đăng ký thành công');

  // Test 1: GET /webrtc/ice-servers yêu cầu bảo vệ (401 khi không đăng nhập)
  const unauthRes = await request('/webrtc/ice-servers');
  assert(unauthRes.status === 401, 'Từ chối truy cập 401 Unauthorized khi chưa đăng nhập');

  // Test 2: Mặc định trả về STUN Google và hasTurn = false khi chưa cấu hình TURN
  const defaultRes = await request('/webrtc/ice-servers', {
    headers: authHeaders,
  });
  assert(defaultRes.status === 200, 'GET /webrtc/ice-servers trả về 200 khi đã đăng nhập');
  assert(defaultRes.data.success === true, 'Response data có success = true');
  assert(Array.isArray(defaultRes.data.iceServers) && defaultRes.data.iceServers.length >= 1, 'Trả về danh sách iceServers hợp lệ');
  assert(defaultRes.data.hasTurn === false, 'hasTurn = false khi chưa cấu hình máy chủ TURN');
  const stunUrls = defaultRes.data.iceServers[0].urls;
  assert(
    Array.isArray(stunUrls) && stunUrls.some((u) => u.includes('stun.l.google.com')),
    'Danh sách STUN mặc định chứa stun.l.google.com:19302'
  );

  // Test 3: Cấu hình TURN tĩnh qua biến môi trường
  process.env.TURN_URLS = 'turn:relay1.example.com:3478?transport=udp,turn:relay1.example.com:3478?transport=tcp';
  process.env.TURN_USERNAME = 'static_user';
  process.env.TURN_CREDENTIAL = 'static_password';

  const staticTurnRes = await request('/webrtc/ice-servers', {
    headers: authHeaders,
  });
  assert(staticTurnRes.data.hasTurn === true, 'hasTurn = true khi đã cấu hình TURN tĩnh');
  assert(staticTurnRes.data.iceServers.length === 2, 'Có 2 nhóm iceServers (STUN + TURN)');
  const turnServer = staticTurnRes.data.iceServers[1];
  assert(turnServer.username === 'static_user', 'Username TURN tĩnh khớp chính xác');
  assert(turnServer.credential === 'static_password', 'Credential TURN tĩnh khớp chính xác');
  assert(Array.isArray(turnServer.urls) && turnServer.urls.length === 2, 'Cung cấp cả transport=udp và transport=tcp cho TURN');

  // Test 4: Cấu hình TURN động (ephemeral tokens) qua TURN_SECRET (RFC 5766)
  process.env.TURN_SECRET = 'my_super_secret_turn_key';
  delete process.env.TURN_USERNAME;
  delete process.env.TURN_CREDENTIAL;

  const dynamicTurnRes = await request('/webrtc/ice-servers', {
    headers: authHeaders,
  });
  assert(dynamicTurnRes.data.hasTurn === true, 'hasTurn = true khi sử dụng TURN_SECRET động');
  const dynTurn = dynamicTurnRes.data.iceServers[1];
  assert(dynTurn.username && dynTurn.username.includes(':'), 'Username động chứa timestamp:userId chuẩn RFC 5766');
  assert(typeof dynTurn.credential === 'string' && dynTurn.credential.length > 10, 'Credential động được sinh bằng HMAC-SHA1 Base64');

  // Verify HMAC-SHA1 signature
  const expectedCred = crypto
    .createHmac('sha1', 'my_super_secret_turn_key')
    .update(dynTurn.username)
    .digest('base64');
  assert(dynTurn.credential === expectedCred, 'Chữ ký HMAC-SHA1 của TURN ephemeral credential hoàn toàn chính xác');

  // Test 5: Kiểm tra tương thích với cấu hình WebRTC Client RTCConfiguration (iceTransportPolicy: "relay")
  const clientRtcConfig = {
    iceServers: dynamicTurnRes.data.iceServers,
    iceTransportPolicy: 'relay', // Buộc WebRTC chỉ sử dụng TURN relay (chế độ kiểm thử kết nối liên mạng 4G/CGNAT)
  };
  assert(
    clientRtcConfig.iceTransportPolicy === 'relay' && clientRtcConfig.iceServers.length === 2,
    'Client RTCConfiguration hỗ trợ ép relay qua iceTransportPolicy: "relay" phục vụ kiểm thử mạng di động'
  );

  // Dọn dẹp biến môi trường TURN thủ công
  delete process.env.TURN_URLS;
  delete process.env.TURN_SECRET;
  delete process.env.TURN_USERNAME;
  delete process.env.TURN_CREDENTIAL;

  // Test 6: Kiểm tra Cloudflare Realtime TURN API + Cầu chì tự ngắt 900 GB
  const { _resetCloudflareUsageCache } = await import('../src/controllers/webrtc.controller.js');
  const origFetch = global.fetch;

  let mockEgressBytes = 50 * 1024 * 1024 * 1024; // 50 GB (dưới ngưỡng 900 GB)
  let mockCfTurnOk = true;

  global.fetch = async (url, opts) => {
    const urlStr = String(url);
    if (urlStr.includes('api.cloudflare.com/client/v4/graphql')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            viewer: {
              accounts: [
                {
                  turnAnalyticsAdaptiveGroups: [{ sum: { egressBytes: mockEgressBytes } }],
                },
              ],
            },
          },
        }),
      };
    }
    if (urlStr.includes('rtc.live.cloudflare.com/v1/turn/keys/')) {
      if (!mockCfTurnOk) {
        return { ok: false, status: 500, json: async () => ({}) };
      }
      return {
        ok: true,
        status: 201,
        json: async () => ({
          iceServers: [
            { urls: ['stun:stun.cloudflare.com:3478'] },
            {
              urls: [
                'turn:turn.cloudflare.com:3478?transport=udp',
                'turns:turn.cloudflare.com:443?transport=tcp',
              ],
              username: 'cf_temp_user_123',
              credential: 'cf_temp_cred_abc',
            },
          ],
        }),
      };
    }
    return origFetch(url, opts);
  };

  process.env.CLOUDFLARE_TURN_KEY_ID = 'cf_key_test';
  process.env.CLOUDFLARE_TURN_API_TOKEN = 'cf_token_test';
  process.env.CLOUDFLARE_ACCOUNT_ID = 'cf_acc_test';
  process.env.CLOUDFLARE_ANALYTICS_TOKEN = 'cf_analytics_test';
  process.env.CLOUDFLARE_TURN_MAX_GB = '700';
  _resetCloudflareUsageCache();

  const cfRes = await request('/webrtc/ice-servers', { headers: authHeaders });
  assert(
    cfRes.status === 200 && cfRes.data.hasTurn === true && cfRes.data.provider === 'cloudflare',
    'Cloudflare TURN trả về hasTurn = true và provider = cloudflare khi dưới ngưỡng 700 GB'
  );
  assert(
    cfRes.data.iceServers.some((s) => s.username === 'cf_temp_user_123'),
    'Nhận đúng credentials tạm thời từ Cloudflare TURN API'
  );

  // Mô phỏng chạm ngưỡng 700 GB -> Cầu chì tự ngắt phải kích hoạt
  mockEgressBytes = 701 * 1024 * 1024 * 1024;
  _resetCloudflareUsageCache();

  const cfBlockedRes = await request('/webrtc/ice-servers', { headers: authHeaders });
  assert(
    cfBlockedRes.status === 200 &&
      cfBlockedRes.data.hasTurn === false &&
      cfBlockedRes.data.turnQuotaExceeded === true,
    'Cầu chì 700 GB tự ngắt TURN khi vượt ngưỡng và fallback về STUN'
  );

  // Mô phỏng lỗi Cloudflare TURN API -> Fallback về STUN an toàn không crash
  mockEgressBytes = 10 * 1024 * 1024 * 1024;
  mockCfTurnOk = false;
  _resetCloudflareUsageCache();

  const cfFallbackRes = await request('/webrtc/ice-servers', { headers: authHeaders });
  assert(
    cfFallbackRes.status === 200 && cfFallbackRes.data.hasTurn === false && cfFallbackRes.data.iceServers.length >= 1,
    'Fallback an toàn về STUN mặc định khi Cloudflare API gặp lỗi'
  );

  // Test 7: TURN không cấp credentials khi toàn hệ thống tắt callsEnabled hoặc turnEnabled
  const { SystemSetting } = await import('../src/models/SystemSetting.js');
  const prevSetting = await SystemSetting.findOne({ key: 'global' }).lean();
  await SystemSetting.findOneAndUpdate(
    { key: 'global' },
    { $set: { callsEnabled: false, turnEnabled: true } },
    { upsert: true }
  );
  mockEgressBytes = 10 * 1024 * 1024 * 1024;
  mockCfTurnOk = true;
  _resetCloudflareUsageCache();

  const sysDisabledRes = await request('/webrtc/ice-servers', { headers: authHeaders });
  assert(
    sysDisabledRes.status === 200 &&
      sysDisabledRes.data.hasTurn === false &&
      sysDisabledRes.data.turnDisabledReason === 'SYSTEM_CALLS_DISABLED',
    'Không cấp TURN credentials khi toàn hệ thống tắt gọi điện (callsEnabled=false)'
  );

  await SystemSetting.findOneAndUpdate(
    { key: 'global' },
    { $set: { callsEnabled: true, turnEnabled: false } }
  );
  const turnDisabledRes = await request('/webrtc/ice-servers', { headers: authHeaders });
  assert(
    turnDisabledRes.status === 200 &&
      turnDisabledRes.data.hasTurn === false &&
      turnDisabledRes.data.turnDisabledReason === 'SYSTEM_TURN_DISABLED',
    'Không cấp TURN credentials khi turnEnabled=false'
  );

  // Khôi phục SystemSetting
  if (prevSetting) {
    await SystemSetting.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          callsEnabled: prevSetting.callsEnabled,
          turnEnabled: prevSetting.turnEnabled,
        },
      }
    );
  } else {
    await SystemSetting.findOneAndUpdate(
      { key: 'global' },
      { $set: { callsEnabled: true, turnEnabled: true } }
    );
  }

  global.fetch = origFetch;
  delete process.env.CLOUDFLARE_TURN_KEY_ID;
  delete process.env.CLOUDFLARE_TURN_API_TOKEN;
  delete process.env.CLOUDFLARE_ACCOUNT_ID;
  delete process.env.CLOUDFLARE_ANALYTICS_TOKEN;
  delete process.env.CLOUDFLARE_TURN_MAX_GB;
  _resetCloudflareUsageCache();

  if (regRes.data?.user?._id) {
    await User.findByIdAndDelete(regRes.data.user._id);
  }
  testServer.close();

  console.log(`\n========================================`);
  console.log(`KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL`);
  console.log(`========================================\n`);

  process.exit(failCount > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Lỗi khi chạy test:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
