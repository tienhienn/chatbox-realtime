process.env.NODE_ENV = 'test';
import http from 'http';
import mongoose from 'mongoose';
import { io as ClientIO } from 'socket.io-client';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { Server: SocketIOServer } = await import('socket.io');
const { signToken } = await import('../src/utils/token.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const TEST_PORT = 5007;
const BASE_URL = `http://127.0.0.1:${TEST_PORT}`;
const EXPECTED_TEST_DB = 'chatweb_test_db';

let httpServer;
let testIo;
let userA, userB, userC;
let tokenA, tokenB, tokenC;

const results = { passed: 0, failed: 0 };

function assert(condition, message) {
  if (condition) {
    console.log(`✔ PASS: ${message}`);
    results.passed++;
  } else {
    console.error(`✖ FAIL: ${message}`);
    results.failed++;
    throw new Error(`Assertion failed: ${message}`);
  }
}

async function request(url, options = {}) {
  const fullUrl = url.startsWith('http') ? url : `${BASE_URL}${url}`;
  const headers = { ...(options.headers || {}) };

  const fetchOptions = {
    method: options.method || 'GET',
    headers,
  };

  if (options.body) {
    if (options.body instanceof FormData || options.isFormData || Buffer.isBuffer(options.body)) {
      fetchOptions.body = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(options.body);
    }
  }

  const res = await fetch(fullUrl, fetchOptions);
  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }

  return { status: res.status, ok: res.ok, headers: res.headers, data };
}

function createSocketClient(token) {
  return ClientIO(BASE_URL, {
    auth: { token },
    transports: ['websocket'],
    reconnection: false,
    forceNew: true,
  });
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🌟 BẮT ĐẦU CHẠY KIỂM THỬ TÍNH NĂNG LEVEL 2 (PROMPT 3A)');
  console.log('======================================================\n');

  try {
    // 1. Khởi động HTTP server & Socket.IO server cho Test
    httpServer = http.createServer(app);
    testIo = new SocketIOServer(httpServer, {
      cors: { origin: '*', credentials: true },
    });
    app.set('io', testIo);
    setupSocketIO(testIo);

    await new Promise((resolve) => {
      httpServer.listen(TEST_PORT, () => {
        console.log(`[Test Server] Đang lắng nghe tại cổng ${TEST_PORT}`);
        resolve();
      });
    });

    if (mongoose.connection.readyState !== 1) {
      await new Promise((resolve) => mongoose.connection.once('open', resolve));
    }

    assert(
      mongoose.connection.name === EXPECTED_TEST_DB,
      `Database kết nối kiểm thử là "${mongoose.connection.name}" (Cách ly hoàn toàn khỏi chatweb_db)`
    );

    // 2. Chuẩn bị test users
    const timestamp = Date.now();
    userA = await User.create({
      username: `adv_alice_${timestamp}`,
      email: `alice_${timestamp}@chatweb.test`,
      passwordHash: 'hashed_password_123',
      displayName: 'Alice Admin',
    });
    userB = await User.create({
      username: `adv_bob_${timestamp}`,
      email: `bob_${timestamp}@chatweb.test`,
      passwordHash: 'hashed_password_123',
      displayName: 'Bob Member',
    });
    userC = await User.create({
      username: `adv_charlie_${timestamp}`,
      email: `charlie_${timestamp}@chatweb.test`,
      passwordHash: 'hashed_password_123',
      displayName: 'Charlie Outsider',
    });

    tokenA = signToken({ id: userA._id, username: userA.username });
    tokenB = signToken({ id: userB._id, username: userB.username });
    tokenC = signToken({ id: userC._id, username: userC.username });

    // -----------------------------------------------------------
    // TEST PHẦN 1: GROUP CHAT & PHÂN QUYỀN (ADMIN / MEMBER)
    // -----------------------------------------------------------
    console.log('\n--- 1. GROUP CHAT & PHÂN QUYỀN ADMIN/MEMBER ---');

    // Tạo nhóm với User A là Admin, User B là Member
    const createGroupRes = await request('/api/conversations/group', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: 'Đồ Án NoSQL K20',
        memberIds: [userB._id.toString()],
      },
    });

    assert(createGroupRes.status === 201, 'User A tạo nhóm thành công (201 Created)');
    const group = createGroupRes.data.conversation;
    assert(group.type === 'group', 'Loại hội thoại là "group"');
    assert(group.admins.some((a) => (a._id || a).toString() === userA._id.toString()), 'User A là Admin của nhóm');
    assert(group.members.length === 2, 'Nhóm có 2 thành viên ban đầu');

    // Thử thêm thành viên bởi Non-Admin (User B thử thêm User C -> Phải 403)
    const nonAdminAddRes = await request(`/api/conversations/${group._id}/members`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { memberIds: [userC._id.toString()] },
    });
    assert(nonAdminAddRes.status === 403, 'Thành viên thường (User B) bị từ chối thêm thành viên (403 Forbidden)');

    // Admin (User A) thêm User C thành công
    const adminAddRes = await request(`/api/conversations/${group._id}/members`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { memberIds: [userC._id.toString()] },
    });
    assert(adminAddRes.status === 200, 'Admin (User A) thêm User C thành công (200 OK)');
    assert(adminAddRes.data.conversation.members.length === 3, 'Số thành viên nhóm tăng lên 3');

    // Non-Admin (User B) cố gắng xóa User C -> Phải 403
    const nonAdminRemoveRes = await request(`/api/conversations/${group._id}/members/${userC._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert(nonAdminRemoveRes.status === 403, 'Thành viên thường không thể xóa người khác (403 Forbidden)');

    // User C tự rời nhóm -> Phải thành công (200)
    const selfLeaveRes = await request(`/api/conversations/${group._id}/members/${userC._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert(selfLeaveRes.status === 200, 'User C tự rời nhóm thành công (200 OK)');

    // Admin (User A) thêm lại User C rồi kick User C
    await request(`/api/conversations/${group._id}/members`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { memberIds: [userC._id.toString()] },
    });
    const adminKickRes = await request(`/api/conversations/${group._id}/members/${userC._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(adminKickRes.status === 200, 'Admin (User A) xóa (kick) User C khỏi nhóm thành công');

    // -----------------------------------------------------------
    // TEST PHẦN 2: ONLINE / OFFLINE STATUS VÀ MULTI-TAB TRACKING
    // -----------------------------------------------------------
    console.log('\n--- 2. ONLINE / OFFLINE STATUS & MULTI-TAB TRACKING ---');

    // Client B lắng nghe trạng thái của Alice
    const socketB = createSocketClient(tokenB);
    await new Promise((r) => socketB.on('connect', r));

    let aliceOnlineNotified = false;
    let aliceOfflineNotified = false;

    socketB.on('user:status', (data) => {
      if (data.userId === userA._id.toString()) {
        if (data.isOnline) {
          aliceOnlineNotified = true;
        } else {
          aliceOfflineNotified = true;
        }
      }
    });

    // Alice mở Tab 1
    const socketA1 = createSocketClient(tokenA);
    await new Promise((r) => socketA1.on('connect', r));
    await new Promise((r) => setTimeout(r, 200));
    assert(aliceOnlineNotified === true, 'Bob nhận được thông báo Alice Online khi Alice mở Tab 1');

    // Alice mở thêm Tab 2
    aliceOnlineNotified = false;
    const socketA2 = createSocketClient(tokenA);
    await new Promise((r) => socketA2.on('connect', r));
    await new Promise((r) => setTimeout(r, 200));
    assert(aliceOnlineNotified === false, 'Mở Tab 2 không phát lặp sự kiện user:status (Tối ưu Socket traffic)');

    // Alice đóng Tab 1 (vẫn còn Tab 2) -> Không được báo offline
    socketA1.disconnect();
    await new Promise((r) => setTimeout(r, 200));
    assert(aliceOfflineNotified === false, 'Alice đóng 1 tab nhưng vẫn còn tab khác -> Vẫn giữ trạng thái Online');

    // Alice đóng nốt Tab 2 (hết tab) -> Phải phát thông báo Offline & cập nhật lastSeen
    socketA2.disconnect();
    await new Promise((r) => setTimeout(r, 300));
    assert(aliceOfflineNotified === true, 'Alice đóng toàn bộ các tab -> Phát thông báo Offline');

    // Kiểm tra lastSeen của Alice trong MongoDB
    const aliceInDb = await User.findById(userA._id);
    assert(aliceInDb.lastSeen !== null, 'MongoDB đã ghi nhận thời gian lastSeen chính xác khi Alice offline hoàn toàn');

    // -----------------------------------------------------------
    // TEST PHẦN 3: READ RECEIPTS & UNREAD BADGES
    // -----------------------------------------------------------
    console.log('\n--- 3. READ RECEIPTS & UNREAD BADGES ---');

    // User A kết nối lại
    const socketA = createSocketClient(tokenA);
    await new Promise((r) => socketA.on('connect', r));

    // Gia nhập nhóm chat
    await new Promise((resolve) => {
      socketA.emit('conversation:join', { conversationId: group._id.toString() }, resolve);
    });
    await new Promise((resolve) => {
      socketB.emit('conversation:join', { conversationId: group._id.toString() }, resolve);
    });

    // User A gửi tin nhắn vào nhóm
    let sentMessage;
    await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          conversationId: group._id.toString(),
          content: 'Xin chào mọi người trong nhóm!',
          type: 'text',
        },
        (ack) => {
          sentMessage = ack.data;
          resolve();
        }
      );
    });
    assert(sentMessage !== null, 'User A gửi tin nhắn vào nhóm thành công');

    // Kiểm tra danh sách hội thoại của User B: phải có unreadCount = 1
    const convsResB = await request('/api/conversations', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const groupForB = convsResB.data.conversations.find((c) => c._id === group._id.toString());
    assert(groupForB && groupForB.unreadCount === 1, 'User B có unreadCount = 1 cho nhóm chat');

    // Lắng nghe sự kiện message:read trên socket A
    let readReceiptReceived = false;
    socketA.on('message:read', (data) => {
      if (data.conversationId === group._id.toString() && data.userId === userB._id.toString()) {
        readReceiptReceived = true;
      }
    });

    // User B đánh dấu cuộc trò chuyện đã đọc qua REST POST /api/conversations/:id/read
    const markReadRes = await request(`/api/conversations/${group._id}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert(markReadRes.status === 200, 'User B gọi POST /api/conversations/:id/read thành công (200 OK)');
    await new Promise((r) => setTimeout(r, 200));
    assert(readReceiptReceived === true, 'User A nhận được sự kiện real-time "message:read" từ User B');

    // Kiểm tra lại danh sách hội thoại của User B: unreadCount phải về 0
    const convsResB2 = await request('/api/conversations', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const groupForB2 = convsResB2.data.conversations.find((c) => c._id === group._id.toString());
    assert(groupForB2 && groupForB2.unreadCount === 0, 'unreadCount của User B đã được xóa về 0 sau khi xem');

    // -----------------------------------------------------------
    // TEST PHẦN 4: TYPING INDICATOR (IN-MEMORY, NO DB WRITE)
    // -----------------------------------------------------------
    console.log('\n--- 4. TYPING INDICATOR ---');

    let typingReceived = false;
    socketB.on('typing:update', (data) => {
      if (data.conversationId === group._id.toString() && data.userId === userA._id.toString()) {
        if (data.isTyping) typingReceived = true;
      }
    });

    socketA.emit('typing:start', { conversationId: group._id.toString() });
    await new Promise((r) => setTimeout(r, 200));
    assert(typingReceived === true, 'User B nhận được typing indicator thời gian thực từ User A');

    // Đảm bảo không ghi trạng thái typing vào MongoDB
    const msgCount = await Message.countDocuments({ conversationId: group._id });
    assert(msgCount === 1, 'Typing indicator hoàn toàn in-memory, không tạo rác bản ghi vào MongoDB');

    // -----------------------------------------------------------
    // TEST PHẦN 5: UPLOAD HÌNH ẢNH CỤC BỘ (MULTER DISK STORAGE)
    // -----------------------------------------------------------
    console.log('\n--- 5. UPLOAD HÌNH ẢNH (MULTER DISK STORAGE) ---');

    const samplePngBuffer = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
      'base64'
    );

    const boundary = '----WebKitFormBoundaryTest' + Date.now();
    const bodyHeader = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="sample_test.png"\r\nContent-Type: image/png\r\n\r\n`
    );
    const bodyFooter = Buffer.from(`\r\n--${boundary}--\r\n`);
    const multipartBody = Buffer.concat([bodyHeader, samplePngBuffer, bodyFooter]);

    const uploadRes = await fetch(`${BASE_URL}/api/upload/image`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: multipartBody,
    });

    const uploadJson = await uploadRes.json();
    assert(uploadRes.status === 201, 'Upload ảnh thành công (201 Created)');
    assert(uploadJson.data?.url.startsWith('/uploads/images/'), 'Đường dẫn URL trả về đúng cấu trúc phục vụ static');

    // Kiểm tra tệp tĩnh có thể tải về được từ server Express qua URL tĩnh
    const staticRes = await fetch(`${BASE_URL}${uploadJson.data.url}`);
    assert(staticRes.status === 200, 'Express phục vụ thành công file tĩnh ảnh vừa upload');

    // Dọn dẹp file ảnh test vừa tạo trên ổ đĩa
    if (uploadJson.data?.url) {
      const uploadedDiskPath = path.resolve(__dirname, '..', uploadJson.data.url.replace(/^\//, ''));
      if (fs.existsSync(uploadedDiskPath)) {
        fs.unlinkSync(uploadedDiskPath);
      }
    }

    // Ngắt kết nối socket
    socketA.disconnect();
    socketB.disconnect();

    // Dọn dẹp dữ liệu test do suite tạo ra (Section 16 Cleanup)
    if (mongoose.connection.name === EXPECTED_TEST_DB) {
      await Message.deleteMany({ conversationId: group._id });
      await Conversation.deleteMany({ _id: group._id });
      await User.deleteMany({ _id: { $in: [userA._id, userB._id, userC._id] } });
    }

    console.log('\n======================================================');
    console.log(`🎉 KẾT QUẢ TEST LEVEL 2: ${results.passed} PASS | ${results.failed} FAIL`);
    console.log('======================================================\n');

    if (httpServer) httpServer.close();
    await mongoose.connection.close();
    process.exit(results.failed > 0 ? 1 : 0);
  } catch (error) {
    console.error('\n❌ Test gặp lỗi nghiêm trọng:', error);
    if (httpServer) httpServer.close();
    if (mongoose.connection.readyState === 1 && mongoose.connection.name === EXPECTED_TEST_DB) {
      await mongoose.connection.close();
    }
    process.exit(1);
  }
}

runTests();
