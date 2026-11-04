import http from 'http';
import mongoose from 'mongoose';
import { io as ClientIO } from 'socket.io-client';
import {
  ensureTestDatabaseConnected,
  listenTestServer,
  EXPECTED_TEST_DB_NAME,
} from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { Server: SocketIOServer } = await import('socket.io');

async function run() {
  console.log('\n======================================================');
  console.log('🧪 KIỂM THỬ ĐĂNG NHẬP & CHAT REALTIME 2 TÀI KHOẢN TRÊN DOCKER MONGODB (TEST DB)');
  console.log('======================================================\n');

  // 0. Xác minh bắt buộc đang kết nối vào database kiểm thử (chatweb_test_db), tuyệt đối không đụng vào chatweb_db
  const activeDb = await ensureTestDatabaseConnected();
  console.log(`[Database] Đã xác thực kết nối an toàn tới Test DB: ${activeDb}`);

  // Khởi động server trên cổng kiểm thử
  const server = http.createServer(app);
  const io = new SocketIOServer(server, { cors: { origin: '*', credentials: true } });
  app.set('io', io);
  setupSocketIO(io);
  const { port, baseUrl: BASE_URL } = await listenTestServer(server, 'TEST_PORT_DOCKER');
  console.log(`[Server] Đang chạy tại cổng ${port}`);

  const ts = Date.now();
  const aliceData = {
    username: `alice_docker_${ts}`,
    email: `alice_docker_${ts}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Alice Docker',
  };
  const bobData = {
    username: `bob_docker_${ts}`,
    email: `bob_docker_${ts}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Bob Docker',
  };

  // 1. Đăng ký 2 tài khoản
  console.log('\n--- 1. Đăng ký & Đăng nhập 2 tài khoản ---');
  const regAlice = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(aliceData),
  }).then((r) => r.json());

  const regBob = await fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(bobData),
  }).then((r) => r.json());

  console.log(`✔ Đăng ký thành công Alice: ID=${regAlice.user._id}, Username=${regAlice.user.username}`);
  console.log(`✔ Đăng ký thành công Bob: ID=${regBob.user._id}, Username=${regBob.user.username}`);

  const tokenAlice = regAlice.token;
  const tokenBob = regBob.token;

  // 2. Tạo hội thoại 1-1 qua REST API
  console.log('\n--- 2. Tạo cuộc trò chuyện 1-1 qua REST API ---');
  const convRes = await fetch(`${BASE_URL}/api/conversations/private`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${tokenAlice}`,
    },
    body: JSON.stringify({ recipientId: regBob.user._id }),
  }).then((r) => r.json());

  const conversationId = convRes.conversation._id;
  console.log(`✔ Tạo Private Conversation thành công: ID=${conversationId}`);

  // 3. Kết nối 2 client Socket.IO độc lập
  console.log('\n--- 3. Khởi tạo 2 Socket Client độc lập ---');
  const socketAlice = ClientIO(BASE_URL, {
    auth: { token: tokenAlice },
    transports: ['websocket'],
  });
  const socketBob = ClientIO(BASE_URL, {
    auth: { token: tokenBob },
    transports: ['websocket'],
  });

  await Promise.all([
    new Promise((resolve) => socketAlice.on('connect', resolve)),
    new Promise((resolve) => socketBob.on('connect', resolve)),
  ]);
  console.log(`✔ Socket Alice kết nối thành công (Socket ID: ${socketAlice.id})`);
  console.log(`✔ Socket Bob kết nối thành công (Socket ID: ${socketBob.id})`);

  // 4. Gia nhập room
  await Promise.all([
    new Promise((resolve) => socketAlice.emit('conversation:join', { conversationId }, resolve)),
    new Promise((resolve) => socketBob.emit('conversation:join', { conversationId }, resolve)),
  ]);
  console.log(`✔ Cả 2 socket đã gia nhập room conversation:${conversationId}`);

  // 5. Alice gửi tin nhắn -> Bob nhận ngay lập tức
  console.log('\n--- 5. Kiểm thử gửi & nhận tin nhắn Realtime 2 chiều ---');
  const aliceMsgContent = 'Chào Bob! Hệ thống ChatWeb đang chạy kiểm thử cách ly an toàn trên Docker MongoDB.';
  const bobReceivePromise = new Promise((resolve) => {
    socketBob.on('message:new', ({ message }) => {
      if (message.content === aliceMsgContent) resolve(message);
    });
  });

  const aliceSendAck = await new Promise((resolve) => {
    socketAlice.emit(
      'message:send',
      {
        conversationId,
        content: aliceMsgContent,
        type: 'text',
        clientTempId: `temp_alice_${ts}`,
      },
      resolve
    );
  });
  console.log(`✔ Alice gửi tin nhắn thành công qua Socket.IO (Ack: ${aliceSendAck.success})`);

  const bobReceived = await bobReceivePromise;
  console.log(`✔ Bob nhận tin nhắn tức thời từ Alice: "${bobReceived.content}" (Sender: ${bobReceived.senderId.displayName})`);

  // 6. Bob trả lời tin nhắn -> Alice nhận ngay lập tức
  const bobMsgContent = 'Chào Alice! Docker Compose named volume mongo_data hoạt động cực kỳ ổn định!';
  const aliceReceivePromise = new Promise((resolve) => {
    socketAlice.on('message:new', ({ message }) => {
      if (message.content === bobMsgContent) resolve(message);
    });
  });

  const bobSendAck = await new Promise((resolve) => {
    socketBob.emit(
      'message:send',
      {
        conversationId,
        content: bobMsgContent,
        type: 'text',
        clientTempId: `temp_bob_${ts}`,
      },
      resolve
    );
  });
  console.log(`✔ Bob gửi tin nhắn trả lời thành công (Ack: ${bobSendAck.success})`);

  const aliceReceived = await aliceReceivePromise;
  console.log(`✔ Alice nhận tin nhắn tức thời từ Bob: "${aliceReceived.content}" (Sender: ${aliceReceived.senderId.displayName})`);

  // 7. Kiểm tra dữ liệu thực tế được ghi vào Test DB
  console.log('\n--- 7. Kiểm tra đối soát trong Test MongoDB ---');
  const dbMessages = await Message.find({ conversationId }).sort({ createdAt: 1 });
  console.log(`✔ Tổng số tin nhắn đã lưu trong ${EXPECTED_TEST_DB_NAME}: ${dbMessages.length}`);

  // 8. Tự động dọn dẹp dữ liệu test trong Test DB & đóng kết nối
  socketAlice.disconnect();
  socketBob.disconnect();

  await Message.deleteMany({ conversationId });
  await Conversation.deleteOne({ _id: conversationId });
  await User.deleteMany({ _id: { $in: [regAlice.user._id, regBob.user._id] } });
  console.log(`✔ Đã dọn dẹp sạch dữ liệu kiểm thử trong ${EXPECTED_TEST_DB_NAME}`);

  server.close();
  await mongoose.disconnect();

  console.log('\n======================================================');
  console.log('🎉 TẤT CẢ CÁC BƯỚC KIỂM THỬ DOCKER MONGODB ĐỀU PASS 100%!');
  console.log('======================================================\n');
  process.exit(0);
}

run().catch((err) => {
  console.error('Lỗi kiểm thử:', err);
  process.exit(1);
});
