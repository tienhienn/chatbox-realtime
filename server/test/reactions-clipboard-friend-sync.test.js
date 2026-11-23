import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import http from 'http';
import mongoose from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { Friendship } = await import('../src/models/Friendship.js');
const { FriendRequest } = await import('../src/models/FriendRequest.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');

const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const createdUserIds = [];
const createdConvIds = [];

async function apiJson(baseUrl, method, path, body = null, token = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

async function run() {
  console.log('\n======================================================');
  console.log('💬 BẮT ĐẦU KIỂM THỬ REACTIONS, PASTE ẢNH & KẾT BẠN REALTIME');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, { cors: { origin: '*', credentials: true } });
  app.set('io', io);
  setupSocketIO(io);

  const { baseUrl } = await listenTestServer(httpServer, 'REACTIONS_FRIEND_SYNC_PORT');
  let socketA = null;
  let socketB = null;
  let socketC = null;

  try {
    const password = 'Password123!';
    const [regA, regB, regC, regOutsider] = await Promise.all([
      apiJson(baseUrl, 'POST', '/api/auth/register', {
        username: `rcf_a_${suffix}`,
        email: `rcf_a_${suffix}@chatweb.test`,
        password,
        displayName: 'User A',
      }),
      apiJson(baseUrl, 'POST', '/api/auth/register', {
        username: `rcf_b_${suffix}`,
        email: `rcf_b_${suffix}@chatweb.test`,
        password,
        displayName: 'User B',
      }),
      apiJson(baseUrl, 'POST', '/api/auth/register', {
        username: `rcf_c_${suffix}`,
        email: `rcf_c_${suffix}@chatweb.test`,
        password,
        displayName: 'User C',
      }),
      apiJson(baseUrl, 'POST', '/api/auth/register', {
        username: `rcf_out_${suffix}`,
        email: `rcf_out_${suffix}@chatweb.test`,
        password,
        displayName: 'Outsider',
      }),
    ]);

    const userA = regA.data.user;
    const tokenA = regA.data.token;
    const userB = regB.data.user;
    const tokenB = regB.data.token;
    const userC = regC.data.user;
    const tokenC = regC.data.token;
    const outsider = regOutsider.data.user;
    const tokenOut = regOutsider.data.token;
    createdUserIds.push(userA._id, userB._id, userC._id, outsider._id);

    socketA = ClientIO(baseUrl, { auth: { token: tokenA }, transports: ['websocket'], forceNew: true });
    socketB = ClientIO(baseUrl, { auth: { token: tokenB }, transports: ['websocket'], forceNew: true });
    socketC = ClientIO(baseUrl, { auth: { token: tokenC }, transports: ['websocket'], forceNew: true });
    await Promise.all([
      new Promise((resolve) => socketA.on('connect', resolve)),
      new Promise((resolve) => socketB.on('connect', resolve)),
      new Promise((resolve) => socketC.on('connect', resolve)),
    ]);

    // -----------------------------------------------------------------
    // 1. Gửi lời mời kết bạn -> chấp nhận -> nhắn tin ngay không cần F5
    // -----------------------------------------------------------------
    // User A mở cuộc trò chuyện private ở trạng thái pending (tin nhắn chờ) với User B
    const convRes = await apiJson(
      baseUrl,
      'POST',
      '/api/conversations/private',
      { recipientId: userB._id },
      tokenA
    );
    assert.ok([200, 201].includes(convRes.status), `Expected 200 or 201, got ${convRes.status}`);
    const privateConvId = convRes.data.conversation._id;
    createdConvIds.push(privateConvId);

    // Gửi 1 tin nhắn mở đầu (tạo messageRequest pending)
    await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/${privateConvId}/messages`,
      { content: 'Chào B, kết bạn nhé!' },
      tokenA
    );

    // A gửi lời mời kết bạn cho B
    const frRes = await apiJson(
      baseUrl,
      'POST',
      `/api/friends/request/${userB._id}`,
      {},
      tokenA
    );
    assert.equal(frRes.status, 201);

    // B chấp nhận kết bạn -> A phải nhận event friend:request-accepted kèm messageRequest.status === 'accepted'
    const acceptedEventA = new Promise((resolve) => socketA.once('friend:request-accepted', resolve));
    const acceptRes = await apiJson(
      baseUrl,
      'POST',
      `/api/friends/request/${userA._id}/accept`,
      {},
      tokenB
    );
    assert.equal(acceptRes.status, 200);
    const evPayload = await acceptedEventA;
    assert.equal(evPayload.conversationId, privateConvId);
    assert.equal(evPayload.messageRequest?.status, 'accepted');

    // A gửi tin nhắn thứ 2 ngay lập tức (không cần F5) -> thành công 201!
    const msgAfterAccept = await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/${privateConvId}/messages`,
      { content: 'Tuyệt vời, giờ mình nhắn tin luôn nhé!' },
      tokenA
    );
    assert.equal(msgAfterAccept.status, 201);

    // Kiểm tra Socket reconnect không tạo trùng private conversation
    socketA.disconnect();
    socketA.connect();
    await new Promise((resolve) => socketA.on('connect', resolve));
    const convCheckAgain = await apiJson(
      baseUrl,
      'POST',
      '/api/conversations/private',
      { recipientId: userB._id },
      tokenA
    );
    assert.equal(convCheckAgain.data.conversation._id, privateConvId);
    console.log('✔ PASS 1: Kết bạn xong cập nhật realtime cho cả hai phía, nhắn tin ngay không cần F5');

    // -----------------------------------------------------------------
    // 2. Reactions nhiều người trong Group + phân quyền + đồng thời
    // -----------------------------------------------------------------
    const groupRes = await apiJson(
      baseUrl,
      'POST',
      '/api/conversations/group',
      { name: `Group React ${suffix}`, memberIds: [userB._id, userC._id] },
      tokenA
    );
    assert.equal(groupRes.status, 201);
    const groupId = groupRes.data.conversation._id;
    createdConvIds.push(groupId);

    socketA.emit('conversation:join', { conversationId: groupId });
    socketB.emit('conversation:join', { conversationId: groupId });
    socketC.emit('conversation:join', { conversationId: groupId });

    const groupMsgRes = await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/${groupId}/messages`,
      { content: 'Chúc mừng cả nhóm!' },
      tokenA
    );
    assert.equal(groupMsgRes.status, 201);
    const groupMsgId = groupMsgRes.data.data._id;

    // A, B, C cùng thả reaction đồng thời (A & B thả ❤️, C thả 👍)
    await Promise.all([
      apiJson(baseUrl, 'POST', `/api/messages/${groupMsgId}/reactions`, { emoji: '❤️' }, tokenA),
      apiJson(baseUrl, 'POST', `/api/messages/${groupMsgId}/reactions`, { emoji: '❤️' }, tokenB),
      apiJson(baseUrl, 'POST', `/api/messages/${groupMsgId}/reactions`, { emoji: '👍' }, tokenC),
    ]);

    const reactDetailRes = await apiJson(
      baseUrl,
      'GET',
      `/api/messages/${groupMsgId}/reactions`,
      null,
      tokenA
    );
    assert.equal(reactDetailRes.status, 200);
    assert.equal(reactDetailRes.data.totalCount, 3);
    assert.ok(
      reactDetailRes.data.reactions.every((r) => r.user?.username && r.user?.displayName),
      'Reaction details phải trả về đầy đủ displayName, username, avatarUrl'
    );

    // Người ngoài nhóm (Outsider) bị chặn 403
    const outsiderReactRes = await apiJson(
      baseUrl,
      'GET',
      `/api/messages/${groupMsgId}/reactions`,
      null,
      tokenOut
    );
    assert.equal(outsiderReactRes.status, 403, 'Người ngoài cuộc trò chuyện không thể xem chi tiết reaction');

    // Gỡ reaction đồng thời của B và đổi của C
    await Promise.all([
      apiJson(baseUrl, 'DELETE', `/api/messages/${groupMsgId}/reactions`, null, tokenB),
      apiJson(baseUrl, 'POST', `/api/messages/${groupMsgId}/reactions`, { emoji: '😂' }, tokenC),
    ]);
    const reactAfter = await apiJson(
      baseUrl,
      'GET',
      `/api/messages/${groupMsgId}/reactions`,
      null,
      tokenA
    );
    assert.equal(reactAfter.data.totalCount, 2);
    console.log('✔ PASS 2: Reactions chi tiết trong nhóm, phân quyền 403 ngoài nhóm và đồng thời đều PASS');

    // -----------------------------------------------------------------
    // 3. Kiểm tra Upload ảnh PNG hợp lệ & chặn file giả mạo MIME / quá 5MB
    // -----------------------------------------------------------------
    const pngBuffer = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
      0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
      0x08, 0x06, 0x00, 0x00, 0x00, 0x1f, 0x15, 0xc4,
      0x89, 0x00, 0x00, 0x00, 0x0a, 0x49, 0x44, 0x41,
      0x54, 0x78, 0x9c, 0x63, 0x00, 0x01, 0x00, 0x00,
      0x05, 0x00, 0x01, 0x0d, 0x0a, 0x2d, 0xb4, 0x00,
      0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44, 0xae,
      0x42, 0x60, 0x82,
    ]);

    const formValid = new FormData();
    formValid.append('image', new Blob([pngBuffer], { type: 'image/png' }), 'pasted.png');
    const uploadOkRes = await fetch(`${baseUrl}/api/upload/image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: formValid,
    });
    assert.equal(uploadOkRes.status, 201, 'Upload ảnh PNG hợp lệ (clipboard) phải thành công 201');

    // File giả mạo MIME image/png nhưng nội dung là executable 'MZ...'
    const fakeMzBuffer = Buffer.from('MZFakeExecutablePayload1234567890');
    const formFake = new FormData();
    formFake.append('image', new Blob([fakeMzBuffer], { type: 'image/png' }), 'evil.png');
    const uploadFakeRes = await fetch(`${baseUrl}/api/upload/image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: formFake,
    });
    assert.ok(
      [400, 415].includes(uploadFakeRes.status),
      `File giả mạo MIME phải bị backend từ chối bằng magic bytes, nhận ${uploadFakeRes.status}`
    );

    // File ảnh vượt 5MB
    const tooLargeBuffer = Buffer.alloc(5 * 1024 * 1024 + 1024, 0xff);
    const formTooLarge = new FormData();
    formTooLarge.append('image', new Blob([tooLargeBuffer], { type: 'image/png' }), 'huge.png');
    const uploadLargeRes = await fetch(`${baseUrl}/api/upload/image`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: formTooLarge,
    });
    assert.ok(
      [400, 413].includes(uploadLargeRes.status),
      `Ảnh vượt quá 5MB phải bị chặn, nhận ${uploadLargeRes.status}`
    );

    // Kiểm tra frontend có onPaste={handleComposerPaste} & ReactionDetailsModal
    const chatAppSrc = fs.readFileSync(
      fileURLToPath(new URL('../../client/src/pages/ChatApp.jsx', import.meta.url)),
      'utf8'
    );
    assert.ok(chatAppSrc.includes('onPaste={handleComposerPaste}'));
    assert.ok(chatAppSrc.includes('<ReactionDetailsModal'));
    console.log('✔ PASS 3: Upload ảnh clipboard hợp lệ, chặn file giả mạo MIME / quá 5MB & tích hợp UI hoàn chỉnh');

    console.log('\n======================================================');
    console.log('🎉 ALL REACTIONS, CLIPBOARD & FRIEND SYNC TESTS PASSED');
    console.log('======================================================\n');
  } finally {
    if (socketA) socketA.disconnect();
    if (socketB) socketB.disconnect();
    if (socketC) socketC.disconnect();
    await new Promise((resolve) => httpServer.close(resolve));
    if (createdConvIds.length > 0) {
      await Message.deleteMany({ conversationId: { $in: createdConvIds } });
      await Conversation.deleteMany({ _id: { $in: createdConvIds } });
    }
    if (createdUserIds.length > 0) {
      await FriendRequest.deleteMany({
        $or: [{ requesterId: { $in: createdUserIds } }, { recipientId: { $in: createdUserIds } }],
      });
      await Friendship.deleteMany({ users: { $in: createdUserIds } });
      await User.deleteMany({ _id: { $in: createdUserIds } });
    }
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('REACTIONS / CLIPBOARD / FRIEND SYNC TEST FAILED:', err);
  process.exit(1);
});
