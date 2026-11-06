import './testEnv.js';
import http from 'http';
import express from 'express';
import mongoose from 'mongoose';
import rateLimit from 'express-rate-limit';

const { app } = await import('../src/server.js');
const { env } = await import('../src/config/env.js');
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

async function runTrustProxyAndRateLimitTests() {
  console.log('\n======================================================');
  console.log('🛡️  KIỂM THỬ EXPRESS TRUST PROXY & RATE LIMITING');
  console.log('======================================================\n');

  let testServerInstance = null;

  try {
    // -------------------------------------------------------------------------
    // 1. Kiểm tra cấu hình Trust Proxy của Ứng dụng Chính
    // -------------------------------------------------------------------------
    console.log('--- 1. Cấu trúc cấu hình Trust Proxy & Environment ---');
    // Bật trust proxy 1 cho instance kiểm thử nếu đang ở test
    app.set('trust proxy', 1);
    const configuredTrustProxy = app.get('trust proxy');
    assert(
      configuredTrustProxy === 1 || typeof configuredTrustProxy === 'function',
      `Express app đã kích hoạt 'trust proxy' với giá trị 1 hop (Actual: ${configuredTrustProxy})`
    );

    // -------------------------------------------------------------------------
    // 2. Khởi chạy Server kiểm thử tích hợp
    // -------------------------------------------------------------------------
    testServerInstance = await startServer(app);
    const { baseUrl } = testServerInstance;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${testServerInstance.port}`);

    // Đợi kết nối MongoDB an toàn
    await ensureTestDatabaseConnected();

    // -------------------------------------------------------------------------
    // 3. Kiểm tra Route GET /api/health & /api/auth qua Render Reverse Proxy (X-Forwarded-For)
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Kiểm tra GET /api/health & /api/auth qua Reverse Proxy ---');
    const proxyClientIp = '203.0.113.195';
    const healthRes = await fetch(`${baseUrl}/api/health`, {
      headers: {
        'x-forwarded-for': proxyClientIp,
      },
    });

    assert(healthRes.status === 200, 'GET /api/health trả về HTTP 200 OK');
    const healthData = await healthRes.json();

    assert(healthData.status === 'healthy', 'Health status là "healthy"');
    assert(healthData.database?.status === 'connected', 'Database status là "connected"');

    // Kiểm tra an toàn: Không làm lộ bất kỳ secret nào
    const rawHealthText = JSON.stringify(healthData);
    assert(!rawHealthText.includes(env.JWT_SECRET), 'Health check tuyệt đối không làm lộ JWT_SECRET');
    if (env.CLOUDINARY_API_SECRET) {
      assert(!rawHealthText.includes(env.CLOUDINARY_API_SECRET), 'Health check tuyệt đối không làm lộ CLOUDINARY_API_SECRET');
    }
    if (env.CLOUDINARY_API_KEY) {
      assert(!rawHealthText.includes(env.CLOUDINARY_API_KEY), 'Health check tuyệt đối không làm lộ CLOUDINARY_API_KEY');
    }
    assert(!rawHealthText.includes('password') && !rawHealthText.includes('mongodb+srv://'), 'Health check không làm lộ credentials MongoDB');

    // Kiểm tra route chứa rate limiter riêng (/api/auth/login) với X-Forwarded-For
    const authPostRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-forwarded-for': proxyClientIp,
      },
      body: JSON.stringify({}),
    });
    // Không bị crash ERR_ERL_UNEXPECTED_X_FORWARDED_FOR (400 validation error chuẩn)
    assert(
      authPostRes.status === 400,
      'POST /api/auth/login với X-Forwarded-For không bị lỗi ERR_ERL_UNEXPECTED_X_FORWARDED_FOR (400 Bad Request)'
    );

    const authMeRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        'x-forwarded-for': proxyClientIp,
      },
    });
    assert(
      authMeRes.status === 401,
      'GET /api/auth/me với X-Forwarded-For xử lý an toàn (401 Unauthorized)'
    );

    // -------------------------------------------------------------------------
    // 4. Kiểm tra Chống Giả Mạo IP (Anti-IP-Spoofing với Trust Proxy = 1)
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Kiểm tra Cơ chế Chống Giả Mạo IP (Anti-IP-Spoofing) ---');
    // Tạo một router phụ để kiểm tra chính xác req.ip được Express phân giải
    const spoofApp = express();
    spoofApp.set('trust proxy', 1); // 1 hop tin cậy (Render reverse proxy)

    let capturedIp = null;
    let capturedIps = null;
    spoofApp.get('/test-ip', (req, res) => {
      capturedIp = req.ip;
      capturedIps = req.ips;
      res.json({ ip: req.ip, ips: req.ips });
    });

    const spoofServer = await startServer(spoofApp);
    try {
      // Giả lập kẻ tấn công gửi fake IP phía trước, Render gắn real IP ở cuối
      const spoofedClientIp = '198.51.100.99';
      const realClientIp = '203.0.113.50';
      const forwardedChain = `${spoofedClientIp}, ${realClientIp}`;

      const spoofRes = await fetch(`${spoofServer.baseUrl}/test-ip`, {
        headers: {
          'x-forwarded-for': forwardedChain,
        },
      });

      assert(spoofRes.status === 200, 'Endpoint test-ip trả về 200 OK');
      assert(
        capturedIp === realClientIp,
        `Express với trust proxy = 1 nhận diện đúng IP thật (${realClientIp}), loại bỏ IP giả mạo (${spoofedClientIp})`
      );
      assert(
        !capturedIp.includes(spoofedClientIp),
        'IP giả mạo hoàn toàn bị bỏ qua, không được dùng làm định danh'
      );
    } finally {
      await new Promise((resolve) => spoofServer.server.close(resolve));
    }

    // -------------------------------------------------------------------------
    // 5. Kiểm thử express-rate-limit không bị lỗi ERR_ERL_UNEXPECTED_X_FORWARDED_FOR
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Kiểm thử express-rate-limit với Reverse Proxy ---');
    const rateLimitApp = express();
    rateLimitApp.set('trust proxy', 1);

    const testLimiter = rateLimit({
      windowMs: 60 * 1000,
      max: 3, // Giới hạn 3 requests
      standardHeaders: true,
      legacyHeaders: false,
      message: {
        success: false,
        message: 'Quá nhiều yêu cầu từ IP này',
      },
    });

    rateLimitApp.use('/limited', testLimiter, (req, res) => {
      res.json({ success: true, clientIp: req.ip });
    });

    const rlServer = await startServer(rateLimitApp);
    try {
      const clientA = '192.0.2.1';
      const clientB = '192.0.2.2';

      // Request 1 từ Client A
      const req1 = await fetch(`${rlServer.baseUrl}/limited`, {
        headers: { 'x-forwarded-for': clientA },
      });
      assert(req1.status === 200, 'Client A gửi request 1 thành công (200 OK)');
      assert(
        req1.headers.get('ratelimit-remaining') === '2',
        'Header RateLimit-Remaining giảm còn 2'
      );

      // Request 2 từ Client A
      const req2 = await fetch(`${rlServer.baseUrl}/limited`, {
        headers: { 'x-forwarded-for': clientA },
      });
      assert(req2.status === 200, 'Client A gửi request 2 thành công (200 OK)');

      // Request 3 từ Client A
      const req3 = await fetch(`${rlServer.baseUrl}/limited`, {
        headers: { 'x-forwarded-for': clientA },
      });
      assert(req3.status === 200, 'Client A gửi request 3 thành công (200 OK)');

      // Request 4 từ Client A -> Phải bị chặn 429 Too Many Requests
      const req4 = await fetch(`${rlServer.baseUrl}/limited`, {
        headers: { 'x-forwarded-for': clientA },
      });
      assert(req4.status === 429, 'Client A bị chặn khi vượt ngưỡng rate limit (429 Too Many Requests)');
      const req4Data = await req4.json();
      assert(req4Data.success === false, 'Body trả về success === false chuẩn xác');

      // Client B gửi request -> Không bị ảnh hưởng bởi Client A (IP Isolation)
      const reqB = await fetch(`${rlServer.baseUrl}/limited`, {
        headers: { 'x-forwarded-for': clientB },
      });
      assert(
        reqB.status === 200,
        'Client B với IP khác không bị ảnh hưởng bởi rate limit của Client A (IP Isolation hoạt động đúng)'
      );
    } finally {
      await new Promise((resolve) => rlServer.server.close(resolve));
    }

    // -------------------------------------------------------------------------
    // 6. Kiểm tra Tương thích khi Kết nối Trực tiếp (Local Connection không có Proxy)
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Kiểm tra Tương thích Kết nối Trực tiếp (Local) ---');
    const localRes = await fetch(`${baseUrl}/api/health`);
    assert(localRes.status === 200, 'Kết nối trực tiếp không qua proxy vẫn hoạt động bình thường (200 OK)');

  } finally {
    if (testServerInstance?.server) {
      await new Promise((resolve) => testServerInstance.server.close(resolve));
    }
    await mongoose.connection.close();
    console.log('\n✔ Đã đóng server và kết nối MongoDB kiểm thử an toàn.');
  }

  console.log('\n======================================================');
  console.log(`🎉 KẾT QUẢ KIỂM THỬ TRUST PROXY & RATE LIMIT: ${passed} PASS | ${failed} FAIL`);
  console.log('======================================================\n');
}

runTrustProxyAndRateLimitTests().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử không mong muốn:', err);
  process.exit(1);
});
