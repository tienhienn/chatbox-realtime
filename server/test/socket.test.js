process.env.NODE_ENV = 'test';
import http from 'http';
import mongoose from 'mongoose';
import { io as ClientIO } from 'socket.io-client';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { Server: SocketIOServer } = await import('socket.io');

const TEST_PORT = 5006;
const BASE_URL = `http://localhost:${TEST_PORT}`;

let testHttpServer;
let testIo;

let passCount = 0;
let failCount = 0;

function assert(condition, testName, extraInfo = '') {
  if (condition) {
    console.log(`\x1b[32m✔ PASS:\x1b[0m ${testName}`);
    passCount++;
  } else {
    console.error(`\x1b[31m✖ FAIL:\x1b[0m ${testName} ${extraInfo ? `- ${extraInfo}` : ''}`);
    failCount++;
  }
}

// Helper REST fetch
async function restRequest(path, options = {}) {
  const url = `${BASE_URL}/api${path}`;
  const res = await fetch(url, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  const data = await res.json();
  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, data, setCookie };
}

async function runSocketTests() {
  console.log('\n======================================================');
  console.log('⚡ BẮT ĐẦU CHẠY KIỂM THỬ REAL-TIME SOCKET.IO & MONGODB');
  console.log('======================================================\n');

  try {
    // 1. Khởi động HTTP Server và Socket.IO Server riêng cho Test
    testHttpServer = http.createServer(app);
    testIo = new SocketIOServer(testHttpServer, {
      cors: { origin: '*', credentials: true },
    });
    app.set('io', testIo);
    setupSocketIO(testIo);

    await new Promise((resolve) => testHttpServer.listen(TEST_PORT, resolve));
    console.log(`[Test Socket Server] Đang lắng nghe tại cổng ${TEST_PORT}`);

    if (mongoose.connection.readyState !== 1) {
      await new Promise((resolve) => mongoose.connection.once('open', resolve));
    }

    // 2. Dọn dẹp test data cũ
    const oldUsers = await User.find({ username: /^socket_/ });
    const oldUserIds = oldUsers.map((u) => u._id);
    await Message.deleteMany({ senderId: { $in: oldUserIds } });
    await Conversation.deleteMany({ members: { $in: oldUserIds } });
    await User.deleteMany({ username: /^socket_/ });

    // 3. Đăng ký 3 tài khoản thử nghiệm
    const ts = Date.now();
    const userAData = {
      username: `socket_alice_${ts}`,
      email: `socket_alice_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Alice Realtime',
    };
    const userBData = {
      username: `socket_bob_${ts}`,
      email: `socket_bob_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Bob Realtime',
    };
    const userCData = {
      username: `socket_charlie_${ts}`,
      email: `socket_charlie_${ts}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Charlie Outsider',
    };

    const regA = await restRequest('/auth/register', { method: 'POST', body: JSON.stringify(userAData) });
    const regB = await restRequest('/auth/register', { method: 'POST', body: JSON.stringify(userBData) });
    const regC = await restRequest('/auth/register', { method: 'POST', body: JSON.stringify(userCData) });

    const tokenA = regA.data.token;
    const tokenB = regB.data.token;
    const tokenC = regC.data.token;
    const userA = regA.data.user;
    const userB = regB.data.user;
    const userC = regC.data.user;

    // 4. Tạo Private Conversation giữa Alice (User A) và Bob (User B)
    const convRes = await restRequest('/conversations/private', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ recipientId: userB._id }),
    });
    const conversationId = convRes.data.conversation._id;
    console.log(`[Test Conv] Đã khởi tạo Private Conversation: ${conversationId}`);

    // =========================================================
    // TEST 1: KẾT NỐI SOCKET VỚI XÁC THỰC JWT
    // =========================================================
    console.log('\n--- TEST 1: KẾT NỐI & XÁC THỰC SOCKET.IO ---');

    // 1.1 Kết nối không có token -> Bị từ chối
    const unauthSocket = ClientIO(BASE_URL, {
      transports: ['websocket'],
      reconnection: false,
      timeout: 3000,
    });

    const rejectSuccess = await new Promise((resolve) => {
      unauthSocket.on('connect_error', (err) => {
        resolve(err.message.includes('Authentication error'));
      });
      unauthSocket.on('connect', () => {
        resolve(false);
      });
    });
    assert(rejectSuccess, 'Socket không có token bị từ chối kết nối (Reject 401)');
    unauthSocket.disconnect();

    // 1.2 Kết nối Client A với token hợp lệ
    const socketA = ClientIO(BASE_URL, {
      auth: { token: tokenA },
      transports: ['websocket'],
    });
    await new Promise((resolve) => socketA.on('connect', resolve));
    assert(socketA.connected, 'Client A (Alice) kết nối Socket thành công với JWT');

    // 1.3 Kết nối Client B với token hợp lệ
    const socketB = ClientIO(BASE_URL, {
      auth: { token: tokenB },
      transports: ['websocket'],
    });
    await new Promise((resolve) => socketB.on('connect', resolve));
    assert(socketB.connected, 'Client B (Bob) kết nối Socket thành công với JWT');

    // 1.4 Kết nối Client C (Người ngoài)
    const socketC = ClientIO(BASE_URL, {
      auth: { token: tokenC },
      transports: ['websocket'],
    });
    await new Promise((resolve) => socketC.on('connect', resolve));
    assert(socketC.connected, 'Client C (Charlie - Outsider) kết nối Socket thành công');

    // =========================================================
    // TEST 2: GIA NHẬP ROOM & AUTHORIZATION
    // =========================================================
    console.log('\n--- TEST 2: GIA NHẬP ROOM & BẢO VỆ CUỘC TRÒ CHUYỆN ---');

    // 2.1 Alice gia nhập room cuộc trò chuyện của mình
    const joinResA = await new Promise((resolve) => {
      socketA.emit('conversation:join', { conversationId }, resolve);
    });
    assert(joinResA.success === true, 'Alice gia nhập conversation room thành công');

    // 2.2 Bob gia nhập room
    const joinResB = await new Promise((resolve) => {
      socketB.emit('conversation:join', { conversationId }, resolve);
    });
    assert(joinResB.success === true, 'Bob gia nhập conversation room thành công');

    // 2.3 Người ngoài (Charlie) cố tình gia nhập room của Alice và Bob
    const joinResC = await new Promise((resolve) => {
      socketC.emit('conversation:join', { conversationId }, resolve);
    });
    assert(
      joinResC.success === false && joinResC.error.includes('không có quyền'),
      'Người ngoài (Charlie) bị từ chối gia nhập room hội thoại (403 Authorization)'
    );

    // =========================================================
    // TEST 3: GỬI VÀ NHẬN TIN NHẮN REAL-TIME (USER A GỬI, B NHẬN NGAY)
    // =========================================================
    console.log('\n--- TEST 3: REAL-TIME MESSAGE SEND & RECEIVE ---');

    const clientTempId1 = `temp_${Date.now()}_test1`;
    const messageContent = 'Xin chào Bob! Tin nhắn này truyền qua Socket.IO real-time.';

    // Chuẩn bị listener trên Client B để lắng nghe sự kiện message:new
    const receivePromise = new Promise((resolve) => {
      socketB.on('message:new', ({ message, conversationId: cId }) => {
        if (cId === conversationId && message.content === messageContent) {
          resolve(message);
        }
      });
    });

    // Client A gửi tin nhắn kèm Acknowledgement
    const sendAck = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          conversationId,
          content: messageContent,
          type: 'text',
          clientTempId: clientTempId1,
        },
        resolve
      );
    });

    assert(sendAck.success === true && sendAck.data?._id, 'Client A nhận Acknowledgement gửi tin nhắn thành công');
    const savedMessageId = sendAck.data._id;

    // Đợi Bob nhận tin nhắn tức thì qua Socket
    const receivedMsg = await Promise.race([
      receivePromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout nhận tin nhắn')), 3000)),
    ]);
    assert(receivedMsg && receivedMsg._id === savedMessageId, 'Client B nhận ngay tin nhắn mới mà không cần reload trang');

    // Kiểm tra tin nhắn đã lưu thực sự vào MongoDB
    const dbMsg = await Message.findById(savedMessageId);
    assert(dbMsg !== null && dbMsg.content === messageContent, 'Tin nhắn đã được lưu kiên cố trong MongoDB');

    // =========================================================
    // TEST 4: CHỐNG LƯU TRÙNG TIN NHẮN KHI CLIENT RETRY (IDEMPOTENCY)
    // =========================================================
    console.log('\n--- TEST 4: CHỐNG LƯU TRÙNG KHI RETRY (IDEMPOTENT) ---');

    // Client A gửi lại y hệt với cùng clientTempId
    const retryAck = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          conversationId,
          content: messageContent,
          type: 'text',
          clientTempId: clientTempId1, // Cùng clientTempId
        },
        resolve
      );
    });

    assert(retryAck.success === true && retryAck.data._id === savedMessageId, 'Gửi lại với cùng clientTempId trả về đúng tin nhắn cũ');

    // Đếm số lượng document trong MongoDB
    const duplicateCount = await Message.countDocuments({
      conversationId,
      clientTempId: clientTempId1,
    });
    assert(duplicateCount === 1, 'MongoDB chỉ tồn tại duy nhất 1 tin nhắn (Không bị nhân đôi bản ghi)');

    // =========================================================
    // TEST 5: CHỈNH SỬA VÀ THU HỒI TIN NHẮN REAL-TIME
    // =========================================================
    console.log('\n--- TEST 5: ĐỒNG BỘ CHỈNH SỬA & THU HỒI TIN NHẮN ---');

    // 5.1 Alice chỉnh sửa tin nhắn
    const updatedContent = 'Nội dung tin nhắn đã được Alice chỉnh sửa lúc ' + new Date().toLocaleTimeString();
    const updatePromise = new Promise((resolve) => {
      socketB.on('message:updated', ({ message }) => {
        if (message._id === savedMessageId && message.content === updatedContent) {
          resolve(message);
        }
      });
    });

    const editAck = await new Promise((resolve) => {
      socketA.emit('message:edit', { messageId: savedMessageId, content: updatedContent }, resolve);
    });
    assert(editAck.success === true, 'Alice sửa tin nhắn thành công qua Socket.IO');

    const receivedUpdate = await Promise.race([
      updatePromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout nhận update')), 3000)),
    ]);
    assert(receivedUpdate.content === updatedContent, 'Bob nhận được sự kiện message:updated đồng bộ tức thì');

    // 5.2 Người ngoài (Charlie) cố sửa tin nhắn của Alice -> Bị từ chối
    const outsiderEditAck = await new Promise((resolve) => {
      socketC.emit('message:edit', { messageId: savedMessageId, content: 'Charlie hack nội dung' }, resolve);
    });
    assert(outsiderEditAck.success === false, 'Người ngoài không thể chỉnh sửa tin nhắn của người khác');

    // 5.3 Alice thu hồi tin nhắn (Soft delete)
    const deletePromise = new Promise((resolve) => {
      socketB.on('message:deleted', ({ messageId, deletedForEveryoneAt }) => {
        if (messageId === savedMessageId && deletedForEveryoneAt) {
          resolve(true);
        }
      });
    });

    const deleteAck = await new Promise((resolve) => {
      socketA.emit('message:delete', { messageId: savedMessageId }, resolve);
    });
    assert(deleteAck.success === true, 'Alice thu hồi tin nhắn thành công');

    const receivedDelete = await Promise.race([
      deletePromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout nhận delete')), 3000)),
    ]);
    assert(receivedDelete === true, 'Bob nhận được sự kiện message:deleted đồng bộ tức thì');

    // Kiểm tra MongoDB đã soft-delete
    const dbDeletedMsg = await Message.findById(savedMessageId);
    assert(
      dbDeletedMsg.deletedForEveryoneAt !== null && ((dbDeletedMsg.content === 'Tin nhắn đã được thu hồi') || (dbDeletedMsg.content === 'Tin nhắn này đã bị xóa')),
      'MongoDB đã cập nhật nội dung che giấu và thời gian thu hồi'
    );

    // =========================================================
    // TEST 6: TYPING INDICATOR REAL-TIME
    // =========================================================
    console.log('\n--- TEST 6: TYPING INDICATOR ---');

    const typingStartPromise = new Promise((resolve) => {
      socketB.on('typing:update', ({ conversationId: cId, userId, isTyping }) => {
        if (cId === conversationId && userId === userA._id && isTyping === true) {
          resolve(true);
        }
      });
    });

    socketA.emit('typing:start', { conversationId });
    const typingReceived = await Promise.race([
      typingStartPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout typing:start')), 3000)),
    ]);
    assert(typingReceived === true, 'Bob nhận được thông báo Alice đang gõ tin nhắn (typing:start)');

    const typingStopPromise = new Promise((resolve) => {
      socketB.on('typing:update', ({ conversationId: cId, userId, isTyping }) => {
        if (cId === conversationId && userId === userA._id && isTyping === false) {
          resolve(true);
        }
      });
    });

    socketA.emit('typing:stop', { conversationId });
    const typingStopReceived = await Promise.race([
      typingStopPromise,
      new Promise((_, reject) => setTimeout(() => reject(new Error('Timeout typing:stop')), 3000)),
    ]);
    assert(typingStopReceived === true, 'Bob nhận được thông báo Alice đã dừng gõ (typing:stop)');

    // =========================================================
    // TEST 7: DISCONNECT VÀ RECONNECT ĐỒNG BỘ TIN NHẮN
    // =========================================================
    console.log('\n--- TEST 7: DISCONNECT & RECONNECT LƯU TRỮ MONGODB ---');

    // Bob ngắt kết nối
    socketB.disconnect();
    assert(!socketB.connected, 'Bob đã ngắt kết nối Socket');

    // Trong lúc Bob offline, Alice gửi một tin nhắn mới
    const offlineMsgContent = 'Bob ơi, tin nhắn này gửi khi bạn đang offline!';
    const offlineSendAck = await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          conversationId,
          content: offlineMsgContent,
          type: 'text',
        },
        resolve
      );
    });
    assert(offlineSendAck.success === true, 'Alice gửi tin nhắn khi đối phương đang offline thành công');

    // Bob kết nối lại (Reconnect)
    socketB.connect();
    await new Promise((resolve) => socketB.on('connect', resolve));
    assert(socketB.connected, 'Bob đã reconnect lại thành công');

    // Bob join lại room và tải lại tin nhắn từ MongoDB
    socketB.emit('conversation:join', { conversationId });
    const reloadMessages = await restRequest(`/conversations/${conversationId}/messages`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const foundOfflineMsg = reloadMessages.data.messages.some((m) => m.content === offlineMsgContent);
    assert(foundOfflineMsg, 'Sau khi reconnect, Bob tải lại đầy đủ tin nhắn đã gửi trong lúc offline từ MongoDB');

    // =========================================================
    // TEST 8: TỔNG KẾT
    // =========================================================
    console.log('\n======================================================');
    console.log(`🎉 KẾT QUẢ TEST REAL-TIME SOCKET.IO: ${passCount} PASS | ${failCount} FAIL`);
    console.log('======================================================\n');

    // Dọn dẹp sockets
    socketA.disconnect();
    socketB.disconnect();
    socketC.disconnect();

    // Dọn dẹp dữ liệu MongoDB
    await Message.deleteMany({ conversationId });
    await Conversation.deleteMany({ _id: conversationId });
    await User.deleteMany({ _id: { $in: [userA._id, userB._id, userC._id] } });

    testHttpServer.close();
    process.exit(failCount === 0 ? 0 : 1);
  } catch (err) {
    console.error('Lỗi ngoại lệ trong quá trình chạy Socket test:', err);
    if (testHttpServer) testHttpServer.close();
    process.exit(1);
  }
}

runSocketTests();

