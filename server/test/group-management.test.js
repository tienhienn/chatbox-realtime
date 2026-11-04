/**
 * Kiểm thử tính năng Quản lý nhóm, Chống trùng lặp, Chặn & Tắt thông báo
 */
import http from 'http';
import mongoose from 'mongoose';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { signToken } = await import('../src/utils/token.js');

let BASE_URL = '';
let server;

async function request(method, path, body = null, token = null) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = await res.text();
  }
  return { status: res.status, data };
}

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`✔ PASS: ${message}`);
}

async function run() {
  console.log('\n======================================================');
  console.log('🚀 BẮT ĐẦU KIỂM THỬ GROUP MANAGEMENT, BLOCK & MUTE');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();
  server = http.createServer(app);
  const { port, baseUrl } = await listenTestServer(server, 'TEST_PORT_GROUP_MGMT');
  BASE_URL = baseUrl;
  console.log(`[Test Server] Đang lắng nghe tại cổng ${port}`);

  const stamp = Date.now();
  const userA = await User.create({
    username: `gm_alice_${stamp}`,
    email: `alice_${stamp}@test.com`,
    passwordHash: 'hash',
    displayName: 'Alice GM',
  });
  const userB = await User.create({
    username: `gm_bob_${stamp}`,
    email: `bob_${stamp}@test.com`,
    passwordHash: 'hash',
    displayName: 'Bob GM',
  });

  const tokenA = signToken({ id: userA._id, username: userA.username });
  const tokenB = signToken({ id: userB._id, username: userB.username });

  // 1. Chống tạo nhóm trùng với clientRequestId
  const clientRequestId = `req_group_${stamp}`;
  const res1 = await request(
    'POST',
    '/api/conversations/group',
    {
      name: 'Nhóm Nghiên Cứu NoSQL',
      memberIds: [userB._id.toString()],
      clientRequestId,
    },
    tokenA
  );
  assert(res1.status === 201, 'Tạo nhóm với clientRequestId thành công (201 Created)');
  assert(res1.data.conversation.clientRequestId === clientRequestId, 'clientRequestId được lưu chính xác');

  // Gửi lại cùng clientRequestId
  const res2 = await request(
    'POST',
    '/api/conversations/group',
    {
      name: 'Nhóm Nghiên Cứu NoSQL',
      memberIds: [userB._id.toString()],
      clientRequestId,
    },
    tokenA
  );
  assert(res2.status === 200, 'Gửi lại cùng clientRequestId trả về 200 OK (Idempotent)');
  assert(res2.data.conversation._id === res1.data.conversation._id, 'Trả về đúng nhóm cũ, không tạo trùng');

  const countGroups = await Conversation.countDocuments({
    createdBy: userA._id,
    clientRequestId,
  });
  assert(countGroups === 1, 'MongoDB chỉ tồn tại duy nhất 1 nhóm (Không bị duplicate)');

  // 2. Mute / Unmute hội thoại
  const convId = res1.data.conversation._id;
  const resMute = await request('POST', `/api/conversations/${convId}/mute`, { muted: true }, tokenA);
  assert(resMute.status === 200, 'Tắt thông báo thành công (200 OK)');
  assert(resMute.data.isMuted === true, 'Trạng thái isMuted = true');

  const resUnmute = await request('DELETE', `/api/conversations/${convId}/mute`, null, tokenA);
  assert(resUnmute.status === 200, 'Bật lại thông báo thành công (200 OK)');
  assert(resUnmute.data.isMuted === false, 'Trạng thái isMuted = false');

  // 3. Block / Unblock người dùng và kiểm tra chặn gửi tin nhắn 1-1
  const resPrivate = await request(
    'POST',
    '/api/conversations/private',
    { recipientId: userB._id.toString() },
    tokenA
  );
  const privConvId = resPrivate.data.conversation._id;

  // Alice chặn Bob
  const resBlock = await request('POST', `/api/users/${userB._id}/block`, {}, tokenA);
  assert(resBlock.status === 200, 'Alice chặn Bob thành công (200 OK)');
  assert(resBlock.data.isBlocked === true, 'isBlocked = true');

  // Alice thử gửi tin nhắn cho Bob -> Bị từ chối
  const resSendBlockedByMe = await request(
    'POST',
    `/api/conversations/${privConvId}/messages`,
    {
      content: 'Tin nhắn gửi khi đã chặn',
      clientTempId: `tmp_${stamp}_1`,
    },
    tokenA
  );
  assert(resSendBlockedByMe.status === 403, 'Alice bị chặn gửi tin nhắn vì đã chặn Bob (403 Forbidden)');
  assert(resSendBlockedByMe.data.code === 'BLOCKED_BY_ME', 'Mã lỗi đúng là BLOCKED_BY_ME');

  // Bob thử gửi tin nhắn cho Alice -> Bị từ chối
  const resSendBlockedByOther = await request(
    'POST',
    `/api/conversations/${privConvId}/messages`,
    {
      content: 'Tin nhắn Bob gửi cho Alice',
      clientTempId: `tmp_${stamp}_2`,
    },
    tokenB
  );
  assert(resSendBlockedByOther.status === 403, 'Bob bị chặn gửi tin nhắn vì đã bị Alice chặn (403 Forbidden)');
  assert(resSendBlockedByOther.data.code === 'BLOCKED_BY_OTHER', 'Mã lỗi đúng là BLOCKED_BY_OTHER');

  // Alice bỏ chặn Bob
  const resUnblock = await request('DELETE', `/api/users/${userB._id}/block`, {}, tokenA);
  assert(resUnblock.status === 200, 'Alice bỏ chặn Bob thành công (200 OK)');

  // Alice gửi lại tin nhắn cho Bob -> Thành công
  const resSendSuccess = await request(
    'POST',
    `/api/conversations/${privConvId}/messages`,
    {
      content: 'Tin nhắn sau khi bỏ chặn',
      clientTempId: `tmp_${stamp}_3`,
    },
    tokenA
  );
  assert(resSendSuccess.status === 201, 'Gửi tin nhắn thành công sau khi bỏ chặn (201 Created)');

  // 4. API Shared Attachments
  const resAtt = await request('GET', `/api/conversations/${convId}/attachments?type=all`, null, tokenA);
  assert(resAtt.status === 200, 'Lấy danh sách tệp/ảnh đính kèm thành công (200 OK)');
  assert(Array.isArray(resAtt.data.items), 'items là mảng danh sách đính kèm');

  // 5. Kiểm tra bảo toàn preview tin nhắn cuối cùng (lastMessageId) sau khi thêm / xóa thành viên nhóm
  const userC = await User.create({
    username: `gm_charlie_${stamp}`,
    email: `charlie_${stamp}@test.com`,
    passwordHash: 'hash',
    displayName: 'Charlie GM',
  });

  // Alice gửi tin nhắn vào nhóm
  const groupMsgContent = 'Tin nhắn nhóm kiểm tra preview trước khi thêm thành viên';
  const resGroupMsg = await request(
    'POST',
    `/api/conversations/${convId}/messages`,
    {
      content: groupMsgContent,
      clientTempId: `tmp_group_${stamp}`,
    },
    tokenA
  );
  assert(resGroupMsg.status === 201, 'Gửi tin nhắn vào nhóm thành công (201 Created)');

  // Alice thêm Charlie vào nhóm
  const resAddMember = await request(
    'POST',
    `/api/conversations/${convId}/members`,
    {
      memberIds: [userC._id.toString()],
    },
    tokenA
  );
  assert(resAddMember.status === 200, 'Thêm Charlie vào nhóm thành công (200 OK)');
  const convAfterAdd = resAddMember.data.conversation;
  assert(convAfterAdd && convAfterAdd.lastMessageId, 'Conversation trả về có lastMessageId');
  assert(
    typeof convAfterAdd.lastMessageId === 'object' && convAfterAdd.lastMessageId !== null,
    'lastMessageId trả về là đối tượng đã populate (không phải raw string/ID)'
  );
  assert(
    convAfterAdd.lastMessageId.content === groupMsgContent,
    'lastMessageId.content được bảo toàn chính xác'
  );
  assert(
    (convAfterAdd.lastMessageId.senderId?._id || convAfterAdd.lastMessageId.senderId).toString() ===
      userA._id.toString(),
    'lastMessageId.senderId được populate chính xác với thông tin người gửi'
  );

  // Alice xóa Charlie khỏi nhóm
  const resRemoveMember = await request(
    'DELETE',
    `/api/conversations/${convId}/members/${userC._id.toString()}`,
    null,
    tokenA
  );
  assert(resRemoveMember.status === 200, 'Xóa Charlie khỏi nhóm thành công (200 OK)');
  const convAfterRemove = resRemoveMember.data.conversation;
  assert(convAfterRemove && convAfterRemove.lastMessageId, 'Conversation sau khi xóa member vẫn có lastMessageId');
  assert(
    typeof convAfterRemove.lastMessageId === 'object' && convAfterRemove.lastMessageId !== null,
    'lastMessageId sau khi xóa member vẫn là đối tượng đã populate'
  );
  assert(
    convAfterRemove.lastMessageId.content === groupMsgContent,
    'lastMessageId.content được bảo toàn chính xác sau khi xóa member'
  );

  // Dọn dẹp dữ liệu kiểm thử
  await Message.deleteMany({ conversationId: { $in: [convId, privConvId] } });
  await Conversation.deleteMany({ _id: { $in: [convId, privConvId] } });
  await User.deleteMany({ _id: { $in: [userA._id, userB._id, userC._id] } });
  console.log('✔ PASS: Đã dọn dẹp sạch dữ liệu kiểm thử');

  console.log('\n======================================================');
  console.log('🎉 TẤT CẢ KIỂM THỬ GROUP MANAGEMENT ĐỀU PASS 100%!');
  console.log('======================================================\n');

  await mongoose.disconnect();
  server.close();
  process.exit(0);
}

run().catch((err) => {
  console.error('Unhandled error in test:', err);
  process.exit(1);
});
