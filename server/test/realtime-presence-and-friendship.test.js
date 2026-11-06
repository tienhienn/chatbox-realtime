import './testEnv.js';
import http from 'http';
import mongoose from 'mongoose';
import { io as ioClient } from 'socket.io-client';
import { signToken } from '../src/utils/token.js';
import { User } from '../src/models/User.js';
import { Friendship } from '../src/models/Friendship.js';
import { FriendRequest } from '../src/models/FriendRequest.js';
import { Conversation } from '../src/models/Conversation.js';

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

async function runRealtimePresenceAndFriendshipTests() {
  console.log('\n======================================================');
  console.log('⚡ KIỂM THỬ PRESENCE THỜI GIAN THỰC & ĐỒNG BỘ KẾT BẠN');
  console.log('======================================================\n');

  let testServerInstance = null;
  let userA = null;
  let userB = null;
  let tokenA = null;
  let tokenB = null;

  try {
    await ensureTestDatabaseConnected();

    // 1. Tạo 2 người dùng kiểm thử
    await Promise.all([
      User.deleteMany({ username: { $in: ['presence_user_a', 'presence_user_b'] } }),
      Friendship.deleteMany({}),
      FriendRequest.deleteMany({}),
      Conversation.deleteMany({}),
    ]);

    userA = await User.create({
      username: 'presence_user_a',
      displayName: 'Người Dùng A',
      email: 'user_a@test.vn',
      passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
    });
    userB = await User.create({
      username: 'presence_user_b',
      displayName: 'Người Dùng B',
      email: 'user_b@test.vn',
      passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
    });

    tokenA = signToken({ id: userA._id, username: userA.username });
    tokenB = signToken({ id: userB._id, username: userB.username });

    testServerInstance = await startServer(server);
    const { baseUrl } = testServerInstance;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${testServerInstance.port}`);

    // -------------------------------------------------------------------------
    // TEST 1: User A kết nối & sự kiện users:online / users:get-online
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Kiểm tra kết nối & users:get-online ---');
    const clientA1 = ioClient(baseUrl, {
      auth: { token: tokenA },
      transports: ['polling', 'websocket'],
      forceNew: true,
    });

    const onlineList = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout chờ users:online')), 4000);
      clientA1.on('users:online', (list) => {
        clearTimeout(timeout);
        resolve(list);
      });
    });

    assert(Array.isArray(onlineList), 'Client nhận được sự kiện users:online dạng mảng');
    assert(onlineList.includes(userA._id.toString()), 'Danh sách online chứa userA');

    // Kiểm tra gọi chủ động users:get-online
    const getOnlineAck = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout users:get-online')), 3000);
      clientA1.emit('users:get-online', (res) => {
        clearTimeout(timeout);
        resolve(res);
      });
    });
    assert(getOnlineAck.success === true, 'users:get-online phản hồi thành công');
    assert(getOnlineAck.userIds.includes(userA._id.toString()), 'Ack chứa ID của User A');

    // -------------------------------------------------------------------------
    // TEST 2: Đa tab (Multi-tab) & Broadcast trạng thái trực tuyến
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Kiểm tra multi-tab & User B nhận diện User A online ---');
    const clientB = ioClient(baseUrl, {
      auth: { token: tokenB },
      transports: ['polling', 'websocket'],
      forceNew: true,
    });

    await new Promise((resolve) => clientB.on('connect', resolve));
    assert(clientB.connected, 'User B đã kết nối Socket.IO thành công');

    // Mở thêm Tab thứ 2 cho User A
    const clientA2 = ioClient(baseUrl, {
      auth: { token: tokenA },
      transports: ['polling', 'websocket'],
      forceNew: true,
    });
    await new Promise((resolve) => clientA2.on('connect', resolve));
    assert(clientA2.connected, 'User A kết nối thêm Tab 2 thành công');

    // Lắng nghe xem User B có bị nhận thông báo offline giả khi User A đóng Tab 1 không
    let userBReceivedOfflineForA = false;
    const offlineHandler = ({ userId, isOnline }) => {
      if (userId === userA._id.toString() && !isOnline) {
        userBReceivedOfflineForA = true;
      }
    };
    clientB.on('user:status', offlineHandler);

    // Đóng Tab 1 của User A
    clientA1.disconnect();
    await new Promise((r) => setTimeout(r, 600));

    assert(!userBReceivedOfflineForA, 'Đóng Tab 1: User A vẫn giữ online vì Tab 2 vẫn mở (Multi-tab an toàn)');

    clientB.off('user:status', offlineHandler);

    // -------------------------------------------------------------------------
    // TEST 3: Gửi, nhận và chấp nhận lời mời kết bạn Real-time cả 2 phía
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Kiểm tra lời mời kết bạn cập nhật tức thời (Không cần F5) ---');

    // User B lắng nghe lời mời kết bạn
    const friendRequestPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout chờ friend:request-received')), 4000);
      clientB.on('friend:request-received', (reqData) => {
        clearTimeout(timeout);
        resolve(reqData);
      });
    });

    // User A gọi API gửi lời mời kết bạn cho User B
    const sendRes = await fetch(`${baseUrl}/api/friends/request/${userB._id}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
      },
    });
    assert(sendRes.status === 201, 'User A gửi lời mời kết bạn thành công (HTTP 201)');

    const receivedReq = await friendRequestPromise;
    assert(
      (receivedReq.requesterId?._id || receivedReq.requesterId).toString() === userA._id.toString(),
      'User B nhận sự kiện friend:request-received với đúng ID của User A'
    );

    // Chuẩn bị lắng nghe friend:request-accepted trên cả 2 client A và B
    const acceptPromiseA = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout chờ User A nhận friend:request-accepted')), 4000);
      clientA2.on('friend:request-accepted', (payload) => {
        clearTimeout(timeout);
        resolve(payload);
      });
    });

    const acceptPromiseB = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Timeout chờ User B nhận friend:request-accepted')), 4000);
      clientB.on('friend:request-accepted', (payload) => {
        clearTimeout(timeout);
        resolve(payload);
      });
    });

    // User B chấp nhận lời mời
    const acceptRes = await fetch(`${baseUrl}/api/friends/request/${userA._id}/accept`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenB}`,
      },
    });
    assert(acceptRes.status === 200, 'User B chấp nhận lời mời thành công (HTTP 200)');

    const [payloadA, payloadB] = await Promise.all([acceptPromiseA, acceptPromiseB]);
    assert(
      (payloadA.friend?._id || payloadA.friend).toString() === userB._id.toString(),
      'User A nhận friend:request-accepted chứa thông tin User B'
    );
    assert(
      (payloadB.friend?._id || payloadB.friend).toString() === userA._id.toString(),
      'User B nhận friend:request-accepted chứa thông tin User A'
    );

    // -------------------------------------------------------------------------
    // TEST 4: API Private Conversation trả đúng isFriend: true & friendshipStatus: 'friends'
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Kiểm tra hội thoại 1-1 trả đúng trạng thái bạn bè ---');
    const convRes = await fetch(`${baseUrl}/api/conversations/private`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${tokenA}`,
      },
      body: JSON.stringify({ recipientId: userB._id.toString() }),
    });

    assert(convRes.status === 200 || convRes.status === 201, 'Tạo/mở cuộc trò chuyện 1-1 thành công');
    const convJson = await convRes.json();
    assert(convJson.conversation.isFriend === true, 'Conversation trả về isFriend === true');
    assert(convJson.conversation.friendshipStatus === 'friends', 'Conversation trả về friendshipStatus === "friends"');

    // -------------------------------------------------------------------------
    // TEST 5: Kiểm tra GET /api/health không lộ internal host/port
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Kiểm tra bảo mật endpoint GET /api/health ---');
    const healthRes = await fetch(`${baseUrl}/api/health`);
    assert(healthRes.status === 200, 'GET /api/health phản hồi 200 OK');
    const healthJson = await healthRes.json();
    assert(healthJson.status === 'healthy', 'Health check trạng thái: healthy');
    assert(healthJson.database?.provider === 'MongoDB Atlas', 'Hiển thị chuẩn xác provider: MongoDB Atlas');
    assert(healthJson.database?.host === undefined, 'Không để lộ thuộc tính host nội bộ');
    assert(healthJson.database?.port === undefined, 'Không để lộ thuộc tính port nội bộ');

    // Dọn dẹp clients
    clientA2.disconnect();
    clientB.disconnect();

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
  console.log(`🎉 KẾT QUẢ KIỂM THỬ: ${passed} PASS | ${failed} FAIL`);
  console.log('======================================================\n');

  process.exit(failed > 0 ? 1 : 0);
}

runRealtimePresenceAndFriendshipTests().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử không mong muốn:', err);
  process.exit(1);
});

