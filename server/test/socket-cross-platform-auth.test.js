import './testEnv.js';
import http from 'http';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import { signToken } from '../src/utils/token.js';
import { User } from '../src/models/User.js';

const { app, server, io } = await import('../src/server.js');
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

async function startServer(targetServer) {
  await new Promise((resolve) => targetServer.listen(0, '127.0.0.1', resolve));
  const port = targetServer.address().port;
  return {
    port,
    baseUrl: `http://127.0.0.1:${port}`,
  };
}

async function runSocketCrossPlatformAuthTests() {
  console.log('\n======================================================');
  console.log('📱 KIỂM THỬ XÁC THỰC SOCKET.IO ĐA NỀN TẢNG (IOS SAFARI & MOBILE)');
  console.log('======================================================\n');

  let testServerInstance = null;
  let testUser = null;
  let validToken = null;

  try {
    await ensureTestDatabaseConnected();

    // 1. Khởi tạo người dùng kiểm thử
    await User.deleteMany({ username: 'socket_ios_user' });
    testUser = await User.create({
      username: 'socket_ios_user',
      displayName: 'iOS User Test',
      email: 'socket_ios_user@test.vn',
      passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
    });
    validToken = signToken({ id: testUser._id, username: testUser.username });

    // 2. Khởi chạy HTTP Server gắn Socket.IO
    testServerInstance = await startServer(server);
    const { baseUrl } = testServerInstance;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${testServerInstance.port}`);

    // -------------------------------------------------------------------------
    // Case 1: Giả lập iPhone Safari / WebKit chặn Cookie -> Dùng socket.auth = { token }
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Kiểm thử Kết nối qua socket.auth (Không dùng Cookie) ---');
    const client1 = ioClient(baseUrl, {
      autoConnect: false,
      transports: ['polling', 'websocket'],
      auth: { token: validToken },
      // Tuyệt đối không gửi cookie
    });

    const connectPromise1 = new Promise((resolve, reject) => {
      client1.on('connect', () => resolve());
      client1.on('connect_error', (err) => reject(err));
    });

    client1.connect();
    await connectPromise1;
    assert(client1.connected === true, 'Kết nối Socket.IO thành công qua socket.auth.token (Giải quyết lỗi chặn cookie trên iPhone)');
    assert(Boolean(client1.id), `Nhận socket.id hợp lệ (${client1.id})`);
    client1.disconnect();

    // -------------------------------------------------------------------------
    // Case 2: Kiểm thử socket.auth với tiền tố "Bearer <token>"
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Kiểm thử socket.auth với tiền tố "Bearer <token>" ---');
    const client2 = ioClient(baseUrl, {
      autoConnect: false,
      transports: ['polling', 'websocket'],
      auth: { token: `Bearer ${validToken}` },
    });

    const connectPromise2 = new Promise((resolve, reject) => {
      client2.on('connect', () => resolve());
      client2.on('connect_error', (err) => reject(err));
    });

    client2.connect();
    await connectPromise2;
    assert(client2.connected === true, 'Kết nối Socket.IO thành công khi token có tiền tố "Bearer "');
    client2.disconnect();

    // -------------------------------------------------------------------------
    // Case 3: Kiểm thử kết nối qua HTTP Authorization Header
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Kiểm thử kết nối qua Authorization Header ---');
    const client3 = ioClient(baseUrl, {
      autoConnect: false,
      transports: ['polling', 'websocket'],
      extraHeaders: {
        Authorization: `Bearer ${validToken}`,
      },
    });

    const connectPromise3 = new Promise((resolve, reject) => {
      client3.on('connect', () => resolve());
      client3.on('connect_error', (err) => reject(err));
    });

    client3.connect();
    await connectPromise3;
    assert(client3.connected === true, 'Kết nối Socket.IO thành công qua Authorization Header');
    client3.disconnect();

    // -------------------------------------------------------------------------
    // Case 4: Tương thích ngược: Kết nối bằng Cookie (Desktop / Android)
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Tương thích ngược: Kết nối bằng HttpOnly Cookie ---');
    const client4 = ioClient(baseUrl, {
      autoConnect: false,
      transports: ['polling', 'websocket'],
      extraHeaders: {
        Cookie: `token=${validToken}`,
      },
    });

    const connectPromise4 = new Promise((resolve, reject) => {
      client4.on('connect', () => resolve());
      client4.on('connect_error', (err) => reject(err));
    });

    client4.connect();
    await connectPromise4;
    assert(client4.connected === true, 'Tương thích ngược: Kết nối qua Cookie token vẫn hoạt động hoàn hảo');
    client4.disconnect();

    // -------------------------------------------------------------------------
    // Case 5: Từ chối Handshake khi không có Token (Chẩn đoán không log secret)
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Từ chối Handshake khi không có Token xác thực ---');
    const unauthClient = ioClient(baseUrl, {
      autoConnect: false,
      transports: ['polling', 'websocket'],
      reconnection: false,
    });

    let connectErrorReceived = null;
    const connectFailPromise = new Promise((resolve) => {
      unauthClient.on('connect_error', (err) => {
        connectErrorReceived = err;
        resolve();
      });
      unauthClient.on('connect', () => {
        resolve();
      });
    });

    unauthClient.connect();
    await connectFailPromise;
    assert(unauthClient.connected === false, 'Từ chối kết nối khi client không cung cấp token');
    assert(
      connectErrorReceived?.message?.includes('Authentication error'),
      `Nhận thông báo lỗi xác thực chẩn đoán rõ ràng: "${connectErrorReceived?.message}"`
    );
    unauthClient.disconnect();

    // -------------------------------------------------------------------------
    // Case 6: Từ chối Handshake khi Token không hợp lệ / Hết hạn
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Từ chối Handshake khi Token giả mạo hoặc sai chữ ký ---');
    const fakeClient = ioClient(baseUrl, {
      autoConnect: false,
      transports: ['polling', 'websocket'],
      auth: { token: 'invalid_token_payload.fake_signature' },
      reconnection: false,
    });

    let fakeErrorReceived = null;
    const fakePromise = new Promise((resolve) => {
      fakeClient.on('connect_error', (err) => {
        fakeErrorReceived = err;
        resolve();
      });
      fakeClient.on('connect', () => resolve());
    });

    fakeClient.connect();
    await fakePromise;
    assert(fakeClient.connected === false, 'Từ chối kết nối khi token sai chữ ký');
    assert(
      fakeErrorReceived?.message?.includes('Token không hợp lệ'),
      `Thông báo lỗi chính xác: "${fakeErrorReceived?.message}"`
    );
    fakeClient.disconnect();

    // -------------------------------------------------------------------------
    // Case 7: Kiểm tra API GET /api/auth/me trả kèm token khi xác thực qua Bearer
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Kiểm tra GET /api/auth/me với Authorization Bearer Header ---');
    const meRes = await fetch(`${baseUrl}/api/auth/me`, {
      headers: {
        Authorization: `Bearer ${validToken}`,
      },
    });

    assert(meRes.status === 200, 'GET /api/auth/me trả về 200 OK với Bearer Header');
    const meJson = await meRes.json();
    assert(meJson.success === true, 'Phản hồi thành công (success === true)');
    assert(meJson.user?.username === 'socket_ios_user', 'Trả đúng thông tin người dùng');
    assert(Boolean(meJson.token), 'Trả kèm token để frontend lưu trữ và cung cấp cho Socket.IO');

  } finally {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
    if (mongoose.connection && mongoose.connection.readyState !== 0) {
      await mongoose.connection.close(false);
      console.log('✔ Đã đóng server và kết nối MongoDB an toàn.');
    }
  }

  console.log('\n======================================================');
  console.log(`🎉 KẾT QUẢ KIỂM THỬ SOCKET ĐA NỀN TẢNG: ${passed} PASS | ${failed} FAIL`);
  console.log('======================================================\n');

  process.exit(failed > 0 ? 1 : 0);
}

runSocketCrossPlatformAuthTests().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử không mong muốn:', err);
  process.exit(1);
});

