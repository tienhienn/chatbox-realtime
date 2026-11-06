/**
 * Kiểm thử toàn diện Hệ thống Bạn bè & Tin nhắn chờ (Friend System & Message Requests)
 */
import http from 'http';
import mongoose from 'mongoose';
import { io as Client } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { Friendship } = await import('../src/models/Friendship.js');
const { FriendRequest } = await import('../src/models/FriendRequest.js');
const { signToken } = await import('../src/utils/token.js');

let BASE_URL = '';
let server;

async function request(method, path, body = null, token = null) {
  const headers = { 'Content-Type': 'application/json' };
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
  console.log('🤝 BẮT ĐẦU KIỂM THỬ FRIEND SYSTEM & MESSAGE REQUESTS');
  console.log('======================================================\n');

  try {
    await ensureTestDatabaseConnected();
    server = http.createServer(app);
    const { port, baseUrl } = await listenTestServer(server, 'TEST_PORT_FRIENDS');
    BASE_URL = baseUrl;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${port}`);

    const stamp = Date.now();
    const userA = await User.create({
      username: `fr_alice_${stamp}`,
      email: `alice_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Alice Friend',
    });
    const userB = await User.create({
      username: `fr_bob_${stamp}`,
      email: `bob_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Bob Friend',
    });
    const userC = await User.create({
      username: `fr_charlie_${stamp}`,
      email: `charlie_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Charlie Friend',
    });

    const tokenA = signToken({ id: userA._id, username: userA.username });
    const tokenB = signToken({ id: userB._id, username: userB.username });
    const tokenC = signToken({ id: userC._id, username: userC.username });

    // -------------------------------------------------------------
    // 1. Kiểm tra trạng thái bạn bè ban đầu (Mặc định: 'none')
    // -------------------------------------------------------------
    console.log('\n--- 1. Kiểm tra trạng thái bạn bè ban đầu ---');
    const statusInitialA = await request('GET', `/api/friends/status/${userB._id}`, null, tokenA);
    assert(statusInitialA.status === 200, 'Lấy trạng thái thành công (200 OK)');
    assert(statusInitialA.data.status === 'none', 'Trạng thái ban đầu giữa Alice và Bob là "none"');

    // -------------------------------------------------------------
    // 2. Gửi lời mời kết bạn (Alice gửi Bob)
    // -------------------------------------------------------------
    console.log('\n--- 2. Gửi lời mời kết bạn ---');
    // Không thể tự gửi lời mời cho chính mình
    const selfRes = await request('POST', `/api/friends/request/${userA._id}`, {}, tokenA);
    assert(selfRes.status === 400, 'Không thể tự gửi lời mời kết bạn cho chính mình (400)');

    const sendRes = await request('POST', `/api/friends/request/${userB._id}`, {}, tokenA);
    assert(sendRes.status === 201, 'Alice gửi lời mời kết bạn cho Bob thành công (201)');

    // Trạng thái đối xứng: Alice thấy outgoing_pending, Bob thấy incoming_pending
    const statusAfterSendA = await request('GET', `/api/friends/status/${userB._id}`, null, tokenA);
    assert(statusAfterSendA.data.status === 'outgoing_pending', 'Alice thấy trạng thái là "outgoing_pending"');

    const statusAfterSendB = await request('GET', `/api/friends/status/${userA._id}`, null, tokenB);
    assert(statusAfterSendB.data.status === 'incoming_pending', 'Bob thấy trạng thái là "incoming_pending"');

    // Không thể gửi trùng lặp
    const dupRes = await request('POST', `/api/friends/request/${userB._id}`, {}, tokenA);
    assert(dupRes.status === 400, 'Chặn gửi trùng lời mời kết bạn (400)');

    // Kiểm tra danh sách incoming & outgoing
    const outListA = await request('GET', '/api/friends/requests/outgoing', null, tokenA);
    assert(outListA.data.requests.length === 1, 'Alice có 1 lời mời đã gửi đi');

    const inListB = await request('GET', '/api/friends/requests/incoming', null, tokenB);
    assert(inListB.data.requests.length === 1, 'Bob có 1 lời mời nhận được');

    // -------------------------------------------------------------
    // 3. Hủy lời mời kết bạn (Cancel)
    // -------------------------------------------------------------
    console.log('\n--- 3. Hủy lời mời kết bạn ---');
    const cancelRes = await request('POST', `/api/friends/request/${userB._id}/cancel`, {}, tokenA);
    assert(cancelRes.status === 200, 'Alice hủy lời mời kết bạn thành công (200 OK)');

    const statusAfterCancel = await request('GET', `/api/friends/status/${userB._id}`, null, tokenA);
    assert(statusAfterCancel.data.status === 'none', 'Trạng thái sau khi hủy quay về "none"');

    // -------------------------------------------------------------
    // 4. Từ chối lời mời kết bạn (Reject)
    // -------------------------------------------------------------
    console.log('\n--- 4. Từ chối lời mời kết bạn ---');
    await request('POST', `/api/friends/request/${userB._id}`, {}, tokenA);
    const rejectRes = await request('POST', `/api/friends/request/${userA._id}/reject`, {}, tokenB);
    assert(rejectRes.status === 200, 'Bob từ chối lời mời kết bạn thành công (200 OK)');

    const statusAfterReject = await request('GET', `/api/friends/status/${userB._id}`, null, tokenA);
    assert(statusAfterReject.data.status === 'none', 'Trạng thái sau khi từ chối quay về "none"');

    // -------------------------------------------------------------
    // 5. Hai bên gửi chéo lời mời kết bạn -> Tự động chấp nhận (Cross-Request Auto-Accept)
    // -------------------------------------------------------------
    console.log('\n--- 5. Gửi chéo lời mời kết bạn đồng thời ---');
    await request('POST', `/api/friends/request/${userB._id}`, {}, tokenA); // Alice gửi Bob
    const crossRes = await request('POST', `/api/friends/request/${userA._id}`, {}, tokenB); // Bob gửi Alice
    assert(crossRes.status === 200, 'Bob gửi cho Alice khi Alice đã gửi -> Thành công (200 OK)');
    assert(crossRes.data.autoAccepted === true, 'Hệ thống tự động đồng ý kết bạn hai chiều');

    const statusCrossA = await request('GET', `/api/friends/status/${userB._id}`, null, tokenA);
    assert(statusCrossA.data.status === 'friends', 'Alice và Bob đã chính thức là bạn bè ("friends")');

    // -------------------------------------------------------------
    // 6. Xóa bạn bè (Unfriend / Remove friend)
    // -------------------------------------------------------------
    console.log('\n--- 6. Xóa bạn bè ---');
    const removeRes = await request('DELETE', `/api/friends/${userB._id}`, null, tokenA);
    assert(removeRes.status === 200, 'Alice hủy kết bạn với Bob thành công (200 OK)');

    const statusAfterRemove = await request('GET', `/api/friends/status/${userB._id}`, null, tokenA);
    assert(statusAfterRemove.data.status === 'none', 'Trạng thái sau khi hủy kết bạn quay về "none"');

    // -------------------------------------------------------------
    // 7. Chấp nhận kết bạn thông thường
    // -------------------------------------------------------------
    console.log('\n--- 7. Chấp nhận kết bạn thông thường ---');
    await request('POST', `/api/friends/request/${userB._id}`, {}, tokenA);
    const acceptRes = await request('POST', `/api/friends/request/${userA._id}/accept`, {}, tokenB);
    assert(acceptRes.status === 200, 'Bob chấp nhận kết bạn thành công (200 OK)');

    const friendsListA = await request('GET', '/api/friends', null, tokenA);
    assert(friendsListA.data.friends.length === 1, 'Alice có 1 người bạn trong danh sách');
    assert(friendsListA.data.friends[0]._id.toString() === userB._id.toString(), 'Bạn của Alice là Bob');

    // -------------------------------------------------------------
    // 8. Tin nhắn chờ (Message Requests) giữa người lạ (Alice và Charlie)
    // -------------------------------------------------------------
    console.log('\n--- 8. Kiểm thử Tin nhắn chờ (Message Requests) ---');
    // Alice tạo cuộc trò chuyện với Charlie (chưa phải bạn bè)
    const convACRes = await request('POST', '/api/conversations/private', { recipientId: userC._id }, tokenA);
    assert(convACRes.status === 200 || convACRes.status === 201, 'Tạo cuộc trò chuyện riêng giữa Alice và Charlie');
    const convAC = convACRes.data.conversation;
    assert(convAC.messageRequest.status === 'none', 'Trạng thái yêu cầu tin nhắn ban đầu là "none"');

    // Alice gửi tin nhắn đầu tiên cho Charlie
    const msg1Res = await request(
      'POST',
      `/api/conversations/${convAC._id}/messages`,
      { content: 'Chào Charlie, mình là Alice!' },
      tokenA
    );
    assert(msg1Res.status === 201, 'Alice gửi tin nhắn đầu tiên thành công (201 Created)');

    // Cuộc trò chuyện phải chuyển sang pending message request
    const requestsCharlie = await request('GET', '/api/conversations/requests', null, tokenC);
    assert(requestsCharlie.status === 200, 'Charlie lấy danh sách tin nhắn chờ thành công');
    assert(requestsCharlie.data.requests.length === 1, 'Charlie có đúng 1 tin nhắn chờ từ Alice');
    assert(requestsCharlie.data.requests[0]._id.toString() === convAC._id.toString(), 'Đúng ID cuộc trò chuyện chờ duyệt');

    // Charlie không thấy cuộc trò chuyện này trong hộp thư chính /api/conversations
    const regularCharlie = await request('GET', '/api/conversations', null, tokenC);
    const hasPendingInRegular = regularCharlie.data.conversations.some((c) => c._id.toString() === convAC._id.toString());
    assert(!hasPendingInRegular, 'Charlie KHÔNG thấy cuộc trò chuyện pending trong danh sách Tất cả thông thường');

    // -------------------------------------------------------------
    // 9. Chống Spam: Alice không thể gửi thêm tin nhắn khi đang pending
    // -------------------------------------------------------------
    console.log('\n--- 9. Chống Spam khi tin nhắn chờ đang pending ---');
    const spamMsgRes = await request(
      'POST',
      `/api/conversations/${convAC._id}/messages`,
      { content: 'Alo Charlie, bạn có ở đó không???' },
      tokenA
    );
    assert(spamMsgRes.status === 403, 'Chặn Alice spam tin nhắn thứ 2 khi chưa được chấp nhận (403 Forbidden)');
    assert(spamMsgRes.data.code === 'MESSAGE_REQUEST_PENDING', 'Mã lỗi đúng là MESSAGE_REQUEST_PENDING');

    // -------------------------------------------------------------
    // 10. Charlie chấp nhận yêu cầu tin nhắn (Accept Message Request)
    // -------------------------------------------------------------
    console.log('\n--- 10. Chấp nhận yêu cầu tin nhắn ---');
    const acceptMsgReq = await request('POST', `/api/conversations/${convAC._id}/accept-request`, {}, tokenC);
    assert(acceptMsgReq.status === 200, 'Charlie chấp nhận yêu cầu tin nhắn thành công (200 OK)');
    assert(acceptMsgReq.data.conversation.messageRequest.status === 'accepted', 'Trạng thái chuyển sang "accepted"');

    // Kiểm tra tính độc lập: Chấp nhận tin nhắn KHÔNG tự động biến họ thành bạn bè
    const friendStatusAfterMsgAccept = await request('GET', `/api/friends/status/${userC._id}`, null, tokenA);
    assert(friendStatusAfterMsgAccept.data.status === 'none', 'Alice và Charlie VẪN CHƯA là bạn bè (status === "none")');

    // Sau khi chấp nhận, cuộc trò chuyện xuất hiện trong hộp thư chính của Charlie
    const regularCharlieAfter = await request('GET', '/api/conversations', null, tokenC);
    const nowInRegular = regularCharlieAfter.data.conversations.some((c) => c._id.toString() === convAC._id.toString());
    assert(nowInRegular, 'Cuộc trò chuyện đã xuất hiện trong danh sách hội thoại chính của Charlie');

    // Alice bây giờ có thể gửi tin nhắn bình thường
    const msg2Res = await request(
      'POST',
      `/api/conversations/${convAC._id}/messages`,
      { content: 'Cảm ơn Charlie đã duyệt tin nhắn!' },
      tokenA
    );
    assert(msg2Res.status === 201, 'Alice gửi được tin nhắn tiếp theo sau khi được duyệt (201 Created)');

    // -------------------------------------------------------------
    // 11. Từ chối yêu cầu tin nhắn (Reject Message Request)
    // -------------------------------------------------------------
    console.log('\n--- 11. Từ chối yêu cầu tin nhắn ---');
    const userD = await User.create({
      username: `fr_david_${stamp}`,
      email: `david_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'David Stranger',
    });
    const tokenD = signToken({ id: userD._id, username: userD.username });

    const convAD = await request('POST', '/api/conversations/private', { recipientId: userD._id }, tokenA);
    const convADId = convAD.data.conversation._id;
    await request('POST', `/api/conversations/${convADId}/messages`, { content: 'Xin chào David!' }, tokenA);

    const rejectMsgReq = await request('POST', `/api/conversations/${convADId}/reject-request`, {}, tokenD);
    assert(rejectMsgReq.status === 200, 'David từ chối yêu cầu tin nhắn thành công (200 OK)');

    // Sau khi từ chối, Alice không thể gửi tin nhắn tiếp
    const sendAfterReject = await request(
      'POST',
      `/api/conversations/${convADId}/messages`,
      { content: 'David ơi sao từ chối vậy?' },
      tokenA
    );
    assert(sendAfterReject.status === 403, 'Không thể gửi tin nhắn sau khi đã bị từ chối (403)');

    // -------------------------------------------------------------
    // 12. Kiểm tra Tìm kiếm người dùng (searchUsers) đính kèm friendshipStatus
    // -------------------------------------------------------------
    console.log('\n--- 12. Kiểm tra Search Users đính kèm friendshipStatus ---');
    const searchRes = await request('GET', `/api/users/search?q=${stamp}`, null, tokenA);
    assert(searchRes.status === 200, 'Tìm kiếm người dùng thành công (200 OK)');
    const foundBob = searchRes.data.users.find((u) => u._id.toString() === userB._id.toString());
    const foundCharlie = searchRes.data.users.find((u) => u._id.toString() === userC._id.toString());
    assert(foundBob?.friendshipStatus === 'friends', 'Bob hiển thị đúng friendshipStatus: "friends"');
    assert(foundCharlie?.friendshipStatus === 'none', 'Charlie hiển thị đúng friendshipStatus: "none"');

    // -------------------------------------------------------------
    // 13. Kiểm tra Chặn người dùng (Block) ghi đè tất cả
    // -------------------------------------------------------------
    console.log('\n--- 13. Kiểm tra tính năng Chặn người dùng ---');
    const blockRes = await request('POST', `/api/users/${userB._id}/block`, {}, tokenA); // Alice chặn Bob
    assert(blockRes.status === 200, 'Alice chặn Bob thành công (200 OK)');
    const statusBlockedA = await request('GET', `/api/friends/status/${userB._id}`, null, tokenA);
    assert(statusBlockedA.data.status === 'blocked', 'Trạng thái khi bị chặn là "blocked"');

    // Bob không thể gửi lời mời kết bạn cho Alice khi bị chặn
    const bobSendBlocked = await request('POST', `/api/friends/request/${userA._id}`, {}, tokenB);
    assert(bobSendBlocked.status === 403, 'Bob không thể gửi lời mời kết bạn khi bị chặn (403)');

    // -------------------------------------------------------------
    console.log('\n--- 14. Kiểm tra trường friendshipStatus trong danh sách cuộc trò chuyện ---');
    // Alice và Charlie đã có cuộc trò chuyện từ mục 8-10 và chưa là bạn bè
    const convsAliceInitial = await request('GET', '/api/conversations', null, tokenA);
    const convAC_AliceInitial = (convsAliceInitial.data.conversations || []).find((c) =>
      c.type === 'private' && (c.members || []).some((m) => (m._id || m).toString() === userC._id.toString())
    );
    assert(convAC_AliceInitial !== undefined, 'Alice tìm thấy cuộc trò chuyện với Charlie');
    assert(convAC_AliceInitial.friendshipStatus === 'none', 'Alice thấy ban đầu friendshipStatus là "none"');

    // Alice gửi lời mời kết bạn cho Charlie
    await request('POST', `/api/friends/request/${userC._id}`, {}, tokenA);

    // Kiểm tra danh sách cuộc trò chuyện của Alice và Charlie sau khi gửi lời mời
    const convsAlicePending = await request('GET', '/api/conversations', null, tokenA);
    const convAC_AlicePending = (convsAlicePending.data.conversations || []).find((c) =>
      c.type === 'private' && (c.members || []).some((m) => (m._id || m).toString() === userC._id.toString())
    );
    assert(convAC_AlicePending.friendshipStatus === 'outgoing_pending', 'Alice thấy friendshipStatus là "outgoing_pending"');

    const convsCharliePending = await request('GET', '/api/conversations', null, tokenC);
    const convAC_CharliePending = (convsCharliePending.data.conversations || []).find((c) =>
      c.type === 'private' && (c.members || []).some((m) => (m._id || m).toString() === userA._id.toString())
    );
    assert(convAC_CharliePending !== undefined, 'Charlie tìm thấy cuộc trò chuyện với Alice');
    assert(convAC_CharliePending.friendshipStatus === 'incoming_pending', 'Charlie thấy friendshipStatus là "incoming_pending"');

    // Charlie chấp nhận lời mời kết bạn của Alice
    await request('POST', `/api/friends/request/${userA._id}/accept`, {}, tokenC);

    // Sau khi chấp nhận, cả hai bên đều thấy friendshipStatus chuyển sang 'friends'
    const convsAliceFriends = await request('GET', '/api/conversations', null, tokenA);
    const convAC_AliceFriends = (convsAliceFriends.data.conversations || []).find((c) =>
      c.type === 'private' && (c.members || []).some((m) => (m._id || m).toString() === userC._id.toString())
    );
    assert(convAC_AliceFriends.friendshipStatus === 'friends', 'Alice thấy friendshipStatus chuyển sang "friends"');

    const convsCharlieFriends = await request('GET', '/api/conversations', null, tokenC);
    const convAC_CharlieFriends = (convsCharlieFriends.data.conversations || []).find((c) =>
      c.type === 'private' && (c.members || []).some((m) => (m._id || m).toString() === userA._id.toString())
    );
    assert(convAC_CharlieFriends.friendshipStatus === 'friends', 'Charlie thấy friendshipStatus chuyển sang "friends"');

    // -------------------------------------------------------------
    // Dọn dẹp dữ liệu kiểm thử
    // -------------------------------------------------------------
    await User.deleteMany({ _id: { $in: [userA._id, userB._id, userC._id, userD._id] } });
    await Conversation.deleteMany({ members: { $in: [userA._id, userB._id, userC._id, userD._id] } });
    await Message.deleteMany({ senderId: { $in: [userA._id, userB._id, userC._id, userD._id] } });
    await Friendship.deleteMany({ users: { $in: [userA._id, userB._id, userC._id, userD._id] } });
    await FriendRequest.deleteMany({
      $or: [
        { requesterId: { $in: [userA._id, userB._id, userC._id, userD._id] } },
        { recipientId: { $in: [userA._id, userB._id, userC._id, userD._id] } },
      ],
    });

    console.log('\n======================================================');
    console.log('🎉 TẤT CẢ KIỂM THỬ FRIEND & MESSAGE REQUESTS ĐỀU PASS 100%!');
    console.log('======================================================\n');

    server.close();
    process.exit(0);
  } catch (err) {
    console.error('❌ Lỗi ngoại lệ trong quá trình kiểm thử:', err);
    if (server) server.close();
    process.exit(1);
  }
}

run();
