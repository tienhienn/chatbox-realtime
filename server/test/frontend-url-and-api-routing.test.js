import './testEnv.js';
import http from 'http';
import mongoose from 'mongoose';
import axios from '../../client/node_modules/axios/index.js';
import { normalizeApiUrl, normalizeSocketUrl } from '../../client/src/config/env.js';

const { app } = await import('../src/server.js');
const { ensureTestDatabaseConnected } = await import('./testEnv.js');

let passed = 0;
let failed = 0;

function assert(condition, message) {
  if (condition) {
    passed++;
    console.log(`✔ PASS: ${message}`);
  } else {
    failed++;
    console.error(`✖ FAIL: ${message}`);
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function startServer(targetApp) {
  const srv = http.createServer(targetApp);
  await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
  const port = srv.address().port;
  return {
    server: srv,
    port,
    baseUrl: `http://127.0.0.1:${port}`,
  };
}

async function runFrontendUrlAndRoutingTests() {
  console.log('\n======================================================');
  console.log('🔗 KIỂM THỬ CHUẨN HÓA URL FRONTEND & ĐIỀU HƯỚNG REST API');
  console.log('======================================================\n');

  let testServerInstance = null;

  try {
    // -------------------------------------------------------------------------
    // 1. Kiểm thử Chuẩn Hóa VITE_API_URL (normalizeApiUrl)
    // -------------------------------------------------------------------------
    console.log('--- 1. Kiểm thử Chuẩn Hóa VITE_API_URL (normalizeApiUrl) ---');

    // Case 1.1: Người dùng cấu hình thiếu /api (Render URL gốc)
    const renderNoApi = 'https://chatweb-api-xk7a.onrender.com';
    assert(
      normalizeApiUrl(renderNoApi) === 'https://chatweb-api-xk7a.onrender.com/api',
      'Tự động bổ sung /api khi VITE_API_URL là Render URL gốc không có /api'
    );

    // Case 1.2: Người dùng cấu hình có dấu gạch chéo cuối
    const renderTrailingSlash = 'https://chatweb-api-xk7a.onrender.com/';
    assert(
      normalizeApiUrl(renderTrailingSlash) === 'https://chatweb-api-xk7a.onrender.com/api',
      'Tự động loại bỏ trailing slash và bổ sung /api'
    );

    // Case 1.3: Người dùng đã cấu hình chuẩn có /api
    const renderWithApi = 'https://chatweb-api-xk7a.onrender.com/api';
    assert(
      normalizeApiUrl(renderWithApi) === 'https://chatweb-api-xk7a.onrender.com/api',
      'Giữ nguyên chính xác /api khi VITE_API_URL đã có /api'
    );

    // Case 1.4: Người dùng cấu hình /api/ có dấu gạch chéo
    const renderWithApiSlash = 'https://chatweb-api-xk7a.onrender.com/api/';
    assert(
      normalizeApiUrl(renderWithApiSlash) === 'https://chatweb-api-xk7a.onrender.com/api',
      'Chuẩn hóa /api/ thành /api duy nhất'
    );

    // Case 1.5: Ngăn chặn lặp /api/api
    const renderRepeatedApi = 'https://chatweb-api-xk7a.onrender.com/api/api';
    assert(
      normalizeApiUrl(renderRepeatedApi) === 'https://chatweb-api-xk7a.onrender.com/api',
      'Khử hoàn toàn trường hợp lặp /api/api thành đúng 1 /api'
    );

    // Case 1.6: Môi trường Localhost
    assert(
      normalizeApiUrl('http://localhost:5000') === 'http://localhost:5000/api',
      'Bổ sung /api cho http://localhost:5000 cục bộ'
    );
    assert(
      normalizeApiUrl('http://localhost:5000/api') === 'http://localhost:5000/api',
      'Giữ nguyên http://localhost:5000/api'
    );

    // -------------------------------------------------------------------------
    // 2. Kiểm thử Chuẩn Hóa VITE_SOCKET_URL (normalizeSocketUrl)
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Kiểm thử Chuẩn Hóa VITE_SOCKET_URL (normalizeSocketUrl) ---');

    // Case 2.1: Socket URL gốc của Render
    assert(
      normalizeSocketUrl('https://chatweb-api-xk7a.onrender.com') ===
        'https://chatweb-api-xk7a.onrender.com',
      'Giữ nguyên URL gốc Render cho kết nối Socket.IO (không chứa /api)'
    );

    // Case 2.2: Người dùng vô tình thêm /api vào VITE_SOCKET_URL
    assert(
      normalizeSocketUrl('https://chatweb-api-xk7a.onrender.com/api') ===
        'https://chatweb-api-xk7a.onrender.com',
      'Tự động loại bỏ /api khỏi Socket URL để Socket.IO kết nối đúng HTTP server root'
    );

    // Case 2.3: Không cung cấp VITE_SOCKET_URL -> Tự động suy ra từ VITE_API_URL gốc
    assert(
      normalizeSocketUrl('', 'https://chatweb-api-xk7a.onrender.com/api') ===
        'https://chatweb-api-xk7a.onrender.com',
      'Tự động suy ra Socket URL từ gốc của VITE_API_URL khi không khai báo VITE_SOCKET_URL'
    );

    // -------------------------------------------------------------------------
    // 3. Kiểm thử Axios Request Interceptor (Chống Lặp /api/api khi Gọi Service)
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Kiểm thử Axios Request Interceptor ---');
    const clientApi = axios.create({
      baseURL: normalizeApiUrl('https://chatweb-api-xk7a.onrender.com'),
    });

    clientApi.interceptors.request.use((config) => {
      if (config.url && typeof config.url === 'string') {
        config.url = config.url.replace(/^\/?api\//i, '/');
      }
      return config;
    });

    const testUrls = [
      { input: '/health', expectedPath: '/api/health' },
      { input: '/api/health', expectedPath: '/api/health' },
      { input: 'api/health', expectedPath: '/api/health' },
      { input: '/auth/me', expectedPath: '/api/auth/me' },
      { input: '/api/auth/me', expectedPath: '/api/auth/me' },
      { input: '/conversations', expectedPath: '/api/conversations' },
      { input: '/api/conversations', expectedPath: '/api/conversations' },
    ];

    for (const item of testUrls) {
      const cfg = clientApi.interceptors.request.handlers[0].fulfilled({
        url: item.input,
        baseURL: clientApi.defaults.baseURL,
      });
      const resolvedUri = axios.getUri(cfg);
      const expectedUri = `https://chatweb-api-xk7a.onrender.com${item.expectedPath}`;
      assert(
        resolvedUri === expectedUri,
        `Gọi api.get('${item.input}') phân giải thành: ${resolvedUri} (Không bị thiếu hoặc lặp /api)`
      );
    }

    // -------------------------------------------------------------------------
    // 4. Khởi chạy Backend Kiểm Thử và Đối Chiếu Tất Cả Express Endpoints
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Đối Chiếu Tuyến Đường Backend (Express Routes Match) ---');
    await ensureTestDatabaseConnected();
    testServerInstance = await startServer(app);
    const { baseUrl } = testServerInstance;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${testServerInstance.port}`);

    // Case 4.1: GET /api/health (Endpoint chính thức)
    const healthApiRes = await fetch(`${baseUrl}/api/health`);
    assert(healthApiRes.status === 200, 'GET /api/health phản hồi HTTP 200 OK');
    const healthApiJson = await healthApiRes.json();
    assert(healthApiJson.status === 'healthy', 'GET /api/health trả về status: healthy');

    // Case 4.2: GET /health (Alias chống 404 cho probes/cũ)
    const healthAliasRes = await fetch(`${baseUrl}/health`);
    assert(healthAliasRes.status === 200, 'GET /health (alias) phản hồi HTTP 200 OK (Chống 404)');
    const healthAliasJson = await healthAliasRes.json();
    assert(healthAliasJson.status === 'healthy', 'GET /health alias trả về status: healthy');

    // Case 4.3: GET /api/auth/me (Tuyến đường xác thực cá nhân)
    const authMeRes = await fetch(`${baseUrl}/api/auth/me`);
    assert(
      authMeRes.status === 401,
      'GET /api/auth/me trả về 401 Unauthorized khi chưa đăng nhập (Không phải 404 Not Found)'
    );

    // Case 4.4: POST /api/auth/login (Đăng nhập)
    const authLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert(
      authLoginRes.status === 400,
      'POST /api/auth/login trả về 400 Validation Error (Không phải 404 Not Found)'
    );

    // Case 4.5: POST /api/auth/register (Đăng ký)
    const authRegisterRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert(
      authRegisterRes.status === 400,
      'POST /api/auth/register trả về 400 Validation Error (Không phải 404 Not Found)'
    );

    // Case 4.6: GET /api/conversations (Danh sách cuộc trò chuyện)
    const convRes = await fetch(`${baseUrl}/api/conversations`);
    assert(
      convRes.status === 401,
      'GET /api/conversations tồn tại và yêu cầu xác thực (401 Unauthorized, không phải 404)'
    );

    // Case 4.7: GET /api/friends (Danh sách bạn bè)
    const friendsRes = await fetch(`${baseUrl}/api/friends`);
    assert(
      friendsRes.status === 401,
      'GET /api/friends tồn tại và yêu cầu xác thực (401 Unauthorized, không phải 404)'
    );

    // Case 4.8: Tuyến đường không tồn tại thực sự -> Phải trả về 404 với thông điệp rõ ràng
    const notFoundRes = await fetch(`${baseUrl}/api/definitely-not-exist`);
    assert(notFoundRes.status === 404, 'Đường dẫn thực sự không tồn tại trả về 404 Not Found');

  } finally {
    if (testServerInstance?.server) {
      await new Promise((resolve) => testServerInstance.server.close(resolve));
    }
    if (mongoose.connection && mongoose.connection.readyState !== 0) {
      await mongoose.connection.close(false);
      console.log('✔ Đã đóng kết nối MongoDB kiểm thử an toàn.');
    }
  }

  console.log('\n======================================================');
  console.log(`🎉 KẾT QUẢ KIỂM THỬ: ${passed} PASS | ${failed} FAIL`);
  console.log('======================================================\n');

  process.exit(failed > 0 ? 1 : 0);
}

runFrontendUrlAndRoutingTests().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử không mong muốn:', err);
  process.exit(1);
});

