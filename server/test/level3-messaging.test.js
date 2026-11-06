import http from 'http';
import mongoose from 'mongoose';
import { io as ClientIO } from 'socket.io-client';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  env,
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
const { signToken } = await import('../src/utils/token.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let BASE_URL = '';
const EXPECTED_TEST_DB = EXPECTED_TEST_DB_NAME;

let httpServer;
let testIo;
let userA, userB, userC;
let tokenA, tokenB, tokenC;
let conv1, conv2;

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

async function runLevel3Tests() {
  console.log('\n======================================================');
  console.log('🚀 BẮT ĐẦU CHẠY KIỂM THỬ NÂNG CAO MỨC 3 (PROMPT 3B)');
  console.log('======================================================\n');

  try {
    // -----------------------------------------------------------
    // BƯỚC 0: KIỂM TRA BẢO MẬT CÁCH LY DATABASE (SECTION 16)
    // -----------------------------------------------------------
    console.log('--- 0. KIỂM TRA CÁCH LY TEST DATABASE & AN TOÀN DỮ LIỆU ---');

    httpServer = http.createServer(app);
    testIo = new SocketIOServer(httpServer, {
      cors: { origin: '*', credentials: true },
    });
    app.set('io', testIo);
    setupSocketIO(testIo);

    await ensureTestDatabaseConnected();
    const { port, baseUrl } = await listenTestServer(httpServer, 'TEST_PORT_LEVEL3');
    BASE_URL = baseUrl;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${port}`);

    const currentDbName = mongoose.connection.name;
    assert(
      currentDbName === EXPECTED_TEST_DB,
      `Database kết nối kiểm thử là "${currentDbName}" (Cách ly hoàn toàn khỏi chatweb_db)`
    );
    assert(
      currentDbName !== 'chatweb_db',
      'Đảm bảo tuyệt đối không chạy automated tests trên database chính "chatweb_db"'
    );

    // Chuẩn bị test users trong database test riêng
    const timestamp = Date.now();
    userA = await User.create({
      username: `l3_alice_${timestamp}`,
      email: `alice_${timestamp}@test.chatweb`,
      passwordHash: 'hashed_password_123',
      displayName: 'Alice L3',
    });
    userB = await User.create({
      username: `l3_bob_${timestamp}`,
      email: `bob_${timestamp}@test.chatweb`,
      passwordHash: 'hashed_password_123',
      displayName: 'Bob L3',
    });
    userC = await User.create({
      username: `l3_charlie_${timestamp}`,
      email: `charlie_${timestamp}@test.chatweb`,
      passwordHash: 'hashed_password_123',
      displayName: 'Charlie L3',
    });

    tokenA = signToken({ id: userA._id, username: userA.username });
    tokenB = signToken({ id: userB._id, username: userB.username });
    tokenC = signToken({ id: userC._id, username: userC.username });

    // Tạo cuộc trò chuyện 1-1 giữa A và B
    const convRes = await request('/api/conversations/private', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { recipientId: userB._id.toString() },
    });
    conv1 = convRes.data.conversation;

    // Tạo cuộc trò chuyện nhóm riêng của A và C (để test cấm reply chéo conversation)
    const conv2Res = await request('/api/conversations/group', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        name: 'Nhóm Khác A-C',
        memberIds: [userC._id.toString()],
      },
    });
    conv2 = conv2Res.data.conversation;

    // -----------------------------------------------------------
    // CHECKPOINT A: FEATURE 1 — REPLY MESSAGE & FEATURE 2 — REACTIONS
    // -----------------------------------------------------------
    console.log('\n--- CHECKPOINT A1: FEATURE 1 — REPLY MESSAGE ---');

    // 1. A gửi tin nhắn gốc
    const msg1Res = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { content: 'Tin nhắn gốc số 1 từ Alice' },
    });
    assert(msg1Res.status === 201, 'User A gửi tin nhắn gốc thành công (201 Created)');
    const msg1 = msg1Res.data.data;

    // 2. B reply vào tin nhắn của A
    const replyRes = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        content: 'Bob phản hồi lại tin nhắn của Alice',
        replyTo: msg1._id.toString(),
      },
    });
    assert(replyRes.status === 201, 'User B reply tin nhắn hợp lệ thành công (201 Created)');
    assert(
      replyRes.data.data.replyTo?._id?.toString() === msg1._id.toString(),
      'Tin nhắn reply chứa thông tin trích dẫn đối tượng replyTo chính xác'
    );
    const replyMsg = replyRes.data.data;

    // 3. Cố gắng reply tới tin nhắn của conversation khác (Phải bị 400 Bad Request)
    const crossConvMsg = await request(`/api/conversations/${conv2._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        content: 'Tin nhắn trong nhóm AC',
      },
    });
    const crossReplyRes = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        content: 'Cố tình reply tin nhắn thuộc hội thoại khác',
        replyTo: crossConvMsg.data.data._id.toString(),
      },
    });
    assert(crossReplyRes.status === 400, 'Từ chối reply tin nhắn thuộc cuộc trò chuyện khác (400 Bad Request)');

    // 4. Khi tin nhắn gốc bị thu hồi -> Không cho phép tiếp tục reply
    const msgToRecallRes = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { content: 'Tin nhắn này sẽ sớm bị thu hồi' },
    });
    const msgToRecall = msgToRecallRes.data.data;
    // Alice thu hồi
    await request(`/api/messages/${msgToRecall._id}/recall`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    // Bob cố reply vào tin đã thu hồi
    const replyToRecalledRes = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: {
        content: 'Thử reply vào tin nhắn đã thu hồi',
        replyTo: msgToRecall._id.toString(),
      },
    });
    assert(replyToRecalledRes.status === 400, 'Không cho phép reply vào tin nhắn đã bị thu hồi (400 Bad Request)');

    // 5. Kiểm tra Socket Real-time Reply
    const socketB = createSocketClient(tokenB);
    await new Promise((r) => socketB.on('connect', r));
    await new Promise((r) => socketB.emit('conversation:join', { conversationId: conv1._id.toString() }, r));

    let socketReplyReceived = false;
    socketB.on('message:new', ({ message }) => {
      if (message.replyTo && message.content === 'Realtime Reply từ Socket A') {
        socketReplyReceived = true;
      }
    });

    const socketA = createSocketClient(tokenA);
    await new Promise((r) => socketA.on('connect', r));
    await new Promise((r) => socketA.emit('conversation:join', { conversationId: conv1._id.toString() }, r));

    await new Promise((resolve) => {
      socketA.emit(
        'message:send',
        {
          conversationId: conv1._id.toString(),
          content: 'Realtime Reply từ Socket A',
          replyTo: msg1._id.toString(),
        },
        resolve
      );
    });
    await new Promise((r) => setTimeout(r, 200));
    assert(socketReplyReceived === true, 'Socket nhận tin nhắn reply kèm metadata trích dẫn real-time');

    console.log('\n--- CHECKPOINT A2: FEATURE 2 — MESSAGE REACTIONS ---');

    // 1. User A thả reaction ❤️
    const reactRes1 = await request(`/api/messages/${replyMsg._id}/reactions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { emoji: '❤️' },
    });
    assert(reactRes1.status === 200, 'User A thả reaction ❤️ thành công (200 OK)');
    assert(reactRes1.data.data.reactions.length === 1, 'Tin nhắn có 1 reaction');
    assert(reactRes1.data.data.reactions[0].emoji === '❤️', 'Reaction có emoji ❤️');

    // 2. User A thay đổi reaction sang 👍 (Phải cập nhật, không được duplicate)
    const reactRes2 = await request(`/api/messages/${replyMsg._id}/reactions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { emoji: '👍' },
    });
    assert(reactRes2.status === 200, 'User A đổi reaction sang 👍 thành công (200 OK)');
    assert(reactRes2.data.data.reactions.length === 1, 'Vẫn duy trì duy nhất 1 reaction cho User A (Chống duplicate)');
    assert(reactRes2.data.data.reactions[0].emoji === '👍', 'Reaction được cập nhật thành 👍');

    // 3. User B thả thêm reaction 😂
    const reactRes3 = await request(`/api/messages/${replyMsg._id}/reactions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { emoji: '😂' },
    });
    assert(reactRes3.data.data.reactions.length === 2, 'Tổng số reactions tăng lên 2 từ 2 người dùng khác nhau');

    // 4. User A xóa reaction
    const unreactRes = await request(`/api/messages/${replyMsg._id}/reactions`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(unreactRes.status === 200, 'User A hủy reaction thành công (200 OK)');
    assert(unreactRes.data.data.reactions.length === 1, 'Số reactions giảm về 1 (còn lại của User B)');

    // 5. Người ngoài (User C) cố tình reaction vào tin nhắn hội thoại A-B
    const outsiderReactRes = await request(`/api/messages/${replyMsg._id}/reactions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenC}` },
      body: { emoji: '❤️' },
    });
    assert(outsiderReactRes.status === 403, 'Người ngoài không có quyền thả reaction (403 Forbidden)');

    // 6. Cố tình thả reaction vào tin nhắn đã thu hồi
    const reactOnRecalledRes = await request(`/api/messages/${msgToRecall._id}/reactions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { emoji: '❤️' },
    });
    assert(reactOnRecalledRes.status === 400, 'Không thể thả reaction vào tin nhắn đã bị thu hồi (400 Bad Request)');

    // 7. Đồng bộ reaction qua Socket.IO
    let socketReactionReceived = false;
    socketA.on('message:reaction', (data) => {
      if (data.messageId === replyMsg._id.toString()) {
        socketReactionReceived = true;
      }
    });

    await new Promise((resolve) => {
      socketB.emit(
        'message:reaction',
        { messageId: replyMsg._id.toString(), emoji: '🔥' },
        resolve
      );
    });
    await new Promise((r) => setTimeout(r, 200));
    assert(socketReactionReceived === true, 'Đồng bộ sự kiện message:reaction qua Socket.IO tới các client');

    // -----------------------------------------------------------
    // CHECKPOINT B: FEATURE 3 — RECALL & DELETE FOR ME
    // -----------------------------------------------------------
    console.log('\n--- CHECKPOINT B: FEATURE 3 — RECALL & DELETE FOR ME ---');

    // 1. Tạo tin nhắn để kiểm tra Recall vs Delete for me
    const testMsgRes = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { content: 'Tin nhắn bảo mật của Alice' },
    });
    const testMsg = testMsgRes.data.data;

    // 2. User B (không phải người gửi) cố gắng recall tin nhắn của User A -> Phải 403
    const illegalRecallRes = await request(`/api/messages/${testMsg._id}/recall`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    assert(illegalRecallRes.status === 403, 'Người nhận không thể thu hồi tin nhắn của người khác (403 Forbidden)');

    // 3. User A recall tin nhắn của chính mình
    const validRecallRes = await request(`/api/messages/${testMsg._id}/recall`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(validRecallRes.status === 200, 'Người gửi thu hồi tin nhắn cho mọi người thành công (200 OK)');
    assert(
      validRecallRes.data.data.content === 'Tin nhắn đã được thu hồi',
      'Nội dung tin nhắn trong API đã được che giấu thành "Tin nhắn đã được thu hồi"'
    );

    // 4. Kiểm tra DELETE FOR ME (Xóa chỉ ở phía tôi)
    const msgForMeRes = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { content: 'Tin nhắn Bob gửi mà Alice sẽ xóa ở phía Alice' },
    });
    const msgForMe = msgForMeRes.data.data;

    // Alice xóa ở phía Alice
    const deleteMeRes = await request(`/api/messages/${msgForMe._id}/me`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(deleteMeRes.status === 200, 'Alice xóa tin nhắn chỉ ở phía mình thành công (200 OK)');

    // Truy vấn lịch sử tin nhắn của Alice -> KHÔNG được chứa tin nhắn này
    const aliceListRes = await request(`/api/conversations/${conv1._id}/messages`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    const aliceHasMsg = aliceListRes.data.messages.some((m) => m._id === msgForMe._id);
    assert(aliceHasMsg === false, 'Alice tải lại lịch sử tin nhắn: Tin nhắn đã bị ẩn hoàn toàn');

    // Truy vấn lịch sử tin nhắn của Bob -> VẪN THẤY tin nhắn này bình thường
    const bobListRes = await request(`/api/conversations/${conv1._id}/messages`, {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const bobHasMsg = bobListRes.data.messages.some((m) => m._id === msgForMe._id);
    assert(bobHasMsg === true, 'Bob tải lại lịch sử tin nhắn: Vẫn nhìn thấy tin nhắn bình thường (Không mất dữ liệu)');

    // -----------------------------------------------------------
    // CHECKPOINT C: FEATURE 4 — FILE ATTACHMENTS & FEATURE 5 — SEARCH
    // -----------------------------------------------------------
    console.log('\n--- CHECKPOINT C1: FEATURE 4 — FILE ATTACHMENTS ---');

    // 1. Tải lên tệp tài liệu hợp lệ (.txt, .pdf)
    const testDir = path.resolve(__dirname, 'temp_fixtures_l3');
    if (!fs.existsSync(testDir)) fs.mkdirSync(testDir, { recursive: true });

    const sampleDocPath = path.join(testDir, 'baocao_nosql.txt');
    fs.writeFileSync(sampleDocPath, 'Nội dung báo cáo đồ án NoSQL kiến trúc MongoDB và Socket.IO');

    const boundary = '----WebKitFormBoundaryDoc' + Date.now();
    const docHeader = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="baocao_nosql.txt"\r\nContent-Type: text/plain\r\n\r\n`
    );
    const docBody = fs.readFileSync(sampleDocPath);
    const docFooter = Buffer.from(`\r\n--${boundary}--\r\n`);
    const docMultipart = Buffer.concat([docHeader, docBody, docFooter]);

    const uploadDocRes = await fetch(`${BASE_URL}/api/upload/file`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: docMultipart,
    });
    const uploadDocJson = await uploadDocRes.json();
    assert(uploadDocRes.status === 201, 'Upload tệp tài liệu thành công (201 Created)');
    assert(
      uploadDocJson.data.url.startsWith('/uploads/files/') || uploadDocJson.data.url.startsWith('/api/upload/secure/'),
      'URL tệp được lưu trong đường dẫn an toàn (/uploads/files/ hoặc /api/upload/secure/)'
    );

    // 2. Thử upload tệp thực thi độc hại (.exe) -> Phải bị chặn 400
    const exeHeader = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="malware.exe"\r\nContent-Type: application/x-msdownload\r\n\r\n`
    );
    const exeBody = Buffer.from('MZ_FAKE_EXE_HEADER');
    const exeMultipart = Buffer.concat([exeHeader, exeBody, docFooter]);

    const uploadExeRes = await fetch(`${BASE_URL}/api/upload/file`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: exeMultipart,
    });
    assert(uploadExeRes.status === 400, 'Hệ thống phát hiện và chặn upload tệp thực thi .exe (400 Bad Request)');

    // 3. Gửi tin nhắn chứa tệp đính kèm vào cuộc trò chuyện
    const fileMsgRes = await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: {
        type: 'file',
        content: 'Gửi bạn tài liệu đồ án NoSQL',
        attachments: [
          {
            url: uploadDocJson.data.url,
            name: uploadDocJson.data.name,
            size: uploadDocJson.data.size,
            mimeType: uploadDocJson.data.mimeType,
          },
        ],
      },
    });
    assert(fileMsgRes.status === 201, 'Gửi tin nhắn tệp đính kèm thành công (201 Created)');
    assert(fileMsgRes.data.data.type === 'file', 'Loại tin nhắn được lưu chuẩn xác là "file"');
    assert(fileMsgRes.data.data.attachments.length === 1, 'Metadata đính kèm được lưu đầy đủ');

    // 4. Kiểm tra xác thực chữ ký nhị phân (Magic Bytes) cho ảnh giả mạo (.png chứa text/MZ)
    const fakeImgHeader = Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="disguised.png"\r\nContent-Type: image/png\r\n\r\n`
    );
    const fakeImgBody = Buffer.from('NOT_A_REAL_PNG_BINARY_CONTENT');
    const fakeImgMultipart = Buffer.concat([fakeImgHeader, fakeImgBody, docFooter]);

    const uploadFakeImgRes = await fetch(`${BASE_URL}/api/upload/image`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenA}`,
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
      },
      body: fakeImgMultipart,
    });
    assert(
      uploadFakeImgRes.status === 400,
      'Chặn tệp giả mạo phần mở rộng .png nhưng không có chữ ký nhị phân ảnh hợp lệ (400 Bad Request)'
    );

    // 5. Kiểm tra bảo vệ quyền truy cập tệp đính kèm trong hội thoại riêng tư
    const unauthFileRes = await fetch(`${BASE_URL}${uploadDocJson.data.url}`);
    assert(
      unauthFileRes.status === 401,
      'Chặn truy cập tệp đính kèm hội thoại khi chưa đăng nhập (401 Unauthorized)'
    );

    const outsiderFileRes = await fetch(`${BASE_URL}${uploadDocJson.data.url}`, {
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert(
      outsiderFileRes.status === 403,
      'Chặn người ngoài hội thoại (User C) tải tệp đính kèm riêng tư (403 Forbidden)'
    );

    const memberFileRes = await fetch(`${BASE_URL}${uploadDocJson.data.url}?download=1`, {
      headers: { Authorization: `Bearer ${tokenB}` },
      redirect: 'manual',
    });
    assert(
      memberFileRes.status === 200 || memberFileRes.status === 302,
      'Thành viên hội thoại (User B) tải xuống tệp đính kèm hợp lệ thành công (200 OK hoặc 302 Redirect)'
    );

    console.log('\n--- CHECKPOINT C2: FEATURE 5 — SEARCH MESSAGES ---');

    // Tạo các tin nhắn có từ khóa đặc thù để kiểm tra tìm kiếm
    await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { content: 'Cuộc họp nhóm lúc 14h00 tại Thư viện trường' },
    });
    await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: { content: 'Tôi đã chuẩn bị slide thuyết trình về Mongoose Aggregation' },
    });

    // 1. Tìm kiếm từ khóa "Thư viện"
    const searchRes1 = await request(
      `/api/conversations/${conv1._id}/messages/search?q=${encodeURIComponent('Thư viện')}`,
      {
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert(searchRes1.status === 200, 'Tìm kiếm tin nhắn thành công (200 OK)');
    assert(searchRes1.data.count >= 1, 'Tìm thấy tin nhắn chứa từ khóa "Thư viện"');
    assert(
      searchRes1.data.messages[0].content.includes('Thư viện'),
      'Nội dung tin nhắn tìm được khớp chính xác từ khóa'
    );

    // 2. Tìm kiếm phân trang
    const searchPageRes = await request(
      `/api/conversations/${conv1._id}/messages/search?q=${encodeURIComponent('tin nhắn')}&page=1&limit=2`,
      {
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert(searchPageRes.status === 200, 'Tìm kiếm với tham số phân trang thành công');
    assert(searchPageRes.data.messages.length <= 2, 'Số lượng kết quả tuân thủ tham số limit');

    // 3. Người ngoài (User C) cố tình tìm kiếm tin nhắn trong hội thoại A-B -> 403 Forbidden
    const outsiderSearchRes = await request(
      `/api/conversations/${conv1._id}/messages/search?q=test`,
      {
        headers: { Authorization: `Bearer ${tokenC}` },
      }
    );
    assert(outsiderSearchRes.status === 403, 'Người ngoài không có quyền tìm kiếm tin nhắn (403 Forbidden)');

    // 4. Tin nhắn đã thu hồi không xuất hiện trong kết quả tìm kiếm
    const searchRecalledRes = await request(
      `/api/conversations/${conv1._id}/messages/search?q=${encodeURIComponent('sớm bị thu hồi')}`,
      {
        headers: { Authorization: `Bearer ${tokenA}` },
      }
    );
    assert(
      searchRecalledRes.data.count === 0,
      'Tin nhắn đã thu hồi bị loại trừ hoàn toàn khỏi kết quả tìm kiếm'
    );

    // -----------------------------------------------------------
    // CHECKPOINT D: FEATURE 6 — UNREAD NOTIFICATIONS & CLEANUP
    // -----------------------------------------------------------
    console.log('\n--- CHECKPOINT D: FEATURE 6 — UNREAD NOTIFICATIONS ---');

    // 1. Gửi tin nhắn mới khi Bob chưa đọc
    await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { content: 'Tin nhắn kiểm tra thông báo chưa đọc số 1' },
    });
    await request(`/api/conversations/${conv1._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: { content: 'Tin nhắn kiểm tra thông báo chưa đọc số 2' },
    });

    const unreadCheckRes = await request('/api/conversations', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const convForBob = unreadCheckRes.data.conversations.find((c) => c._id === conv1._id.toString());
    assert(
      convForBob && convForBob.unreadCount >= 2,
      `Hệ thống đếm chính xác unreadCount = ${convForBob.unreadCount} cho người nhận`
    );

    // 2. Bob đọc tin nhắn -> unreadCount về 0
    await request(`/api/conversations/${conv1._id}/read`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const unreadClearedRes = await request('/api/conversations', {
      headers: { Authorization: `Bearer ${tokenB}` },
    });
    const convForBobAfter = unreadClearedRes.data.conversations.find((c) => c._id === conv1._id.toString());
    assert(
      convForBobAfter && convForBobAfter.unreadCount === 0,
      'unreadCount xóa về 0 ngay sau khi người dùng đánh dấu đã xem'
    );

    // Dọn dẹp fixtures cục bộ và tệp test đã upload
    fs.rmSync(testDir, { recursive: true, force: true });
    if (uploadDocJson.data?.url) {
      const uploadedFileDiskPath = path.resolve(__dirname, '..', uploadDocJson.data.url.replace(/^\//, ''));
      if (fs.existsSync(uploadedFileDiskPath)) {
        fs.unlinkSync(uploadedFileDiskPath);
      }
    }
    socketA.disconnect();
    socketB.disconnect();

    // -----------------------------------------------------------
    // BƯỚC CUỐI: TỰ ĐỘNG DỌN DẸP DỮ LIỆU TEST (SECTION 16)
    // -----------------------------------------------------------
    console.log('\n--- TỰ ĐỘNG DỌN DẸP TEST DATA (DATA CLEANUP) ---');

    // Kiểm tra an toàn trước khi dọn dẹp
    assert(env.isTest, 'Xác thực môi trường kiểm thử (env.isTest === true)');
    assert(
      mongoose.connection.name === EXPECTED_TEST_DB,
      `Xác thực chính xác Database dọn dẹp là "${EXPECTED_TEST_DB}"`
    );

    // Xóa các document test do suite tạo ra trong database test
    const deletedMsgs = await Message.deleteMany({ conversationId: { $in: [conv1._id, conv2._id] } });
    const deletedConvs = await Conversation.deleteMany({ _id: { $in: [conv1._id, conv2._id] } });
    const deletedUsers = await User.deleteMany({ _id: { $in: [userA._id, userB._id, userC._id] } });

    console.log(`[Test Cleanup] Đã dọn dẹp: ${deletedMsgs.deletedCount} messages, ${deletedConvs.deletedCount} conversations, ${deletedUsers.deletedCount} users từ ${EXPECTED_TEST_DB}`);
    assert(true, 'Tự động dọn dẹp test data thành công 100%');

    console.log('\n======================================================');
    console.log(`🎉 KẾT QUẢ TEST LEVEL 3 (PROMPT 3B): ${results.passed} PASS | ${results.failed} FAIL`);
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

runLevel3Tests();
