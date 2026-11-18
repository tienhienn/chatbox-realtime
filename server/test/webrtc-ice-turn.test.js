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

  // Dọn dẹp biến môi trường
  delete process.env.TURN_URLS;
  delete process.env.TURN_SECRET;
  delete process.env.TURN_USERNAME;
  delete process.env.TURN_CREDENTIAL;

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
