process.env.NODE_ENV = 'test';
import http from 'http';
import mongoose from 'mongoose';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');

const TEST_PORT = 5005;
const BASE_URL = `http://localhost:${TEST_PORT}/api`;

let testServer;

// Helper fetch wrapper
async function request(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const res = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }

  // Lấy Set-Cookie header nếu có
  const setCookie = res.headers.get('set-cookie');

  return {
    status: res.status,
    ok: res.ok,
    data,
    setCookie,
    headers: res.headers,
  };
}

let passCount = 0;
let failCount = 0;

function assert(condition, testName, extraInfo = '') {
  if (condition) {
    console.log(`\x1b[32m✔ PASS:\x1b[0m ${testName}`);
    passCount++;
  } else {
    console.error(`\x1b[31m✖ FAIL:\x1b[0m ${testName} - ${extraInfo}`);
    failCount++;
  }
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🚀 BẮT ĐẦU CHẠY BỘ KIỂM THỬ AUTOMATED INTEGRATION TESTS');
  console.log('======================================================\n');

  try {
    // 0. Khởi động Test Server trên cổng TEST_PORT
    testServer = http.createServer(app);
    await new Promise((resolve) => testServer.listen(TEST_PORT, resolve));
    console.log(`[Test Server] Đang lắng nghe tại cổng ${TEST_PORT}`);

    // Đợi kết nối MongoDB
    if (mongoose.connection.readyState !== 1) {
      await new Promise((resolve) => mongoose.connection.once('open', resolve));
    }

    // Dọn dẹp dữ liệu test cũ (chỉ dọn các user có tiền tố test_)
    const testUsers = await User.find({ username: /^test_/ });
    const testUserIds = testUsers.map((u) => u._id);
    await Message.deleteMany({ senderId: { $in: testUserIds } });
    await Conversation.deleteMany({ members: { $in: testUserIds } });
    await User.deleteMany({ username: /^test_/ });

    const timestamp = Date.now();
    const userA = {
      username: `test_alice_${timestamp}`,
      email: `test_alice_${timestamp}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Alice Tester',
    };
    const userB = {
      username: `test_bob_${timestamp}`,
      email: `test_bob_${timestamp}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Bob Tester',
    };
    const userC = {
      username: `test_charlie_${timestamp}`,
      email: `test_charlie_${timestamp}@chatweb.test`,
      password: 'Password123!',
      displayName: 'Charlie Tester',
    };

    let tokenA = '';
    let tokenB = '';
    let tokenC = '';
    let cookieA = '';
    let idA = '';
    let idB = '';
    let idC = '';

    // ==========================================
    // NHÓM 1: AUTHENTICATION & VALIDATION TESTS
    // ==========================================
    console.log('\n--- 1. AUTHENTICATION & VALIDATION TESTS ---');

    // 1.1 Đăng ký User A
    const regResA = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(userA),
    });
    assert(regResA.status === 201 && regResA.data.success, 'Register User A (201 Created)');
    assert(regResA.data.user && !regResA.data.user.passwordHash, 'Response không lộ passwordHash');
    tokenA = regResA.data.token;
    cookieA = regResA.setCookie ? regResA.setCookie.split(';')[0] : '';
    idA = regResA.data.user._id;

    // 1.2 Đăng ký trùng username
    const dupUserRes = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...userB, username: userA.username }),
    });
    assert(dupUserRes.status === 409, 'Duplicate username bị từ chối (409 Conflict)');

    // 1.3 Đăng ký trùng email
    const dupEmailRes = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ ...userB, email: userA.email }),
    });
    assert(dupEmailRes.status === 409, 'Duplicate email bị từ chối (409 Conflict)');

    // 1.4 Đăng ký User B và User C
    const regResB = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(userB),
    });
    tokenB = regResB.data.token;
    idB = regResB.data.user._id;
    assert(regResB.status === 201, 'Register User B thành công');

    const regResC = await request('/auth/register', {
      method: 'POST',
      body: JSON.stringify(userC),
    });
    tokenC = regResC.data.token;
    idC = regResC.data.user._id;
    assert(regResC.status === 201, 'Register User C thành công');

    // 1.5 Đăng nhập sai mật khẩu (Invalid credentials)
    const invalidLoginRes = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login: userA.username, password: 'WrongPassword' }),
    });
    assert(invalidLoginRes.status === 401, 'Invalid credentials trả về 401 Unauthorized');

    // 1.6 Đăng nhập thành công bằng email
    const loginRes = await request('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ login: userA.email, password: userA.password }),
    });
    assert(loginRes.status === 200 && loginRes.data.user.username === userA.username, 'Login bằng email thành công (200 OK)');

    // 1.7 GET /api/auth/me với token hợp lệ
    const meRes = await request('/auth/me', {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(meRes.status === 200 && meRes.data.user._id === idA, 'GET /api/auth/me trả đúng thông tin người dùng');

    // 1.8 GET /api/auth/me với cookie HTTP-only
    const meCookieRes = await request('/auth/me', {
      method: 'GET',
      headers: { Cookie: cookieA },
    });
    assert(meCookieRes.status === 200, 'GET /api/auth/me xác thực qua HTTP-only Cookie thành công');

    // 1.9 GET /api/auth/me không có token (Authorization check)
    const unauthorizedRes = await request('/auth/me', { method: 'GET' });
    assert(unauthorizedRes.status === 401, 'Truy cập không token bị từ chối 401');

    // 1.10 Logout
    const logoutRes = await request('/auth/logout', { method: 'POST' });
    assert(logoutRes.status === 200, 'Logout thành công (200 OK)');

    // ==========================================
    // NHÓM 2: USER REST API TESTS
    // ==========================================
    console.log('\n--- 2. USERS REST API TESTS ---');

    // 2.1 Search users
    const searchRes = await request(`/users/search?q=${userB.username}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(searchRes.status === 200 && searchRes.data.users.length >= 1, 'Search users tìm thấy kết quả phù hợp');
    assert(!searchRes.data.users.some((u) => u._id === idA), 'Search users không trả về chính mình');

    // 2.2 Get User by ID
    const getUserRes = await request(`/users/${idB}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(getUserRes.status === 200 && getUserRes.data.user.displayName === userB.displayName, 'GET /api/users/:id thành công');

    // 2.3 Update Me (PATCH /api/users/me)
    const updateMeRes = await request('/users/me', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        displayName: 'Alice Updated',
        bio: 'Senior Software Engineer & Mentor',
      }),
    });
    assert(
      updateMeRes.status === 200 && updateMeRes.data.user.displayName === 'Alice Updated',
      'PATCH /api/users/me cập nhật thành công'
    );

    // ==========================================
    // NHÓM 3: CONVERSATION REST API TESTS
    // ==========================================
    console.log('\n--- 3. CONVERSATION REST API TESTS ---');

    // 3.1 Tạo Private Conversation giữa Alice và Bob
    const createPrivRes1 = await request('/conversations/private', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ recipientId: idB }),
    });
    assert(createPrivRes1.status === 201 && createPrivRes1.data.conversation.type === 'private', 'Tạo Private Conversation (201 Created)');
    const privConvId = createPrivRes1.data.conversation._id;

    // 3.2 Chống tạo trùng Private Conversation cho cùng một cặp user
    const createPrivRes2 = await request('/conversations/private', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({ recipientId: idA }),
    });
    assert(
      createPrivRes2.status === 200 && createPrivRes2.data.conversation._id === privConvId,
      'Chống tạo trùng Private Conversation: trả về đúng conversation đã có'
    );

    // 3.3 Tạo Group Conversation (Alice, Bob, Charlie)
    const createGroupRes = await request('/conversations/group', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        name: 'Đồ Án NoSQL Nhóm 2',
        memberIds: [idB, idC],
      }),
    });
    assert(createGroupRes.status === 201 && createGroupRes.data.conversation.name === 'Đồ Án NoSQL Nhóm 2', 'Tạo Group Conversation thành công');
    const groupConvId = createGroupRes.data.conversation._id;

    // 3.4 Lấy danh sách Conversations của Alice
    const getConvsRes = await request('/conversations', {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(getConvsRes.status === 200 && getConvsRes.data.conversations.length >= 2, 'GET /api/conversations trả đúng danh sách');

    // 3.5 Authorization check: Charlie không có trong Private Conversation giữa Alice & Bob
    const charlieAccessDenied = await request(`/conversations/${privConvId}`, {
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert(charlieAccessDenied.status === 403, 'Người ngoài không thể xem Private Conversation (403 Forbidden)');

    // 3.6 Update Group name (Alice là admin)
    const updateGroupRes = await request(`/conversations/${groupConvId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ name: 'Đồ Án NoSQL - Đã Cập Nhật' }),
    });
    assert(updateGroupRes.status === 200 && updateGroupRes.data.conversation.name === 'Đồ Án NoSQL - Đã Cập Nhật', 'Update Group name thành công');

    // 3.7 Charlie rời nhóm (DELETE /api/conversations/:id/members/:userId)
    const leaveGroupRes = await request(`/conversations/${groupConvId}/members/${idC}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenC}` },
    });
    assert(leaveGroupRes.status === 200, 'Thành viên tự rời nhóm thành công');

    // ==========================================
    // NHÓM 4: MESSAGE REST API & IDEMPOTENCY TESTS
    // ==========================================
    console.log('\n--- 4. MESSAGE REST API & IDEMPOTENCY TESTS ---');

    // 4.1 Gửi tin nhắn mới vào cuộc trò chuyện 1-1
    const clientTempId = `temp_${Date.now()}_abc`;
    const sendMsgRes1 = await request(`/conversations/${privConvId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        content: 'Chào Bob, bài tập lớn NoSQL làm đến đâu rồi?',
        type: 'text',
        clientTempId,
      }),
    });
    assert(sendMsgRes1.status === 201 && sendMsgRes1.data.data.content.includes('Chào Bob'), 'Gửi tin nhắn 1-1 (201 Created)');
    const msgId1 = sendMsgRes1.data.data._id;

    // 4.2 Chống gửi trùng khi client retry với cùng clientTempId
    const retryMsgRes = await request(`/conversations/${privConvId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({
        content: 'Chào Bob, bài tập lớn NoSQL làm đến đâu rồi?',
        type: 'text',
        clientTempId,
      }),
    });
    assert(
      (retryMsgRes.status === 200 || retryMsgRes.status === 201) && retryMsgRes.data.data._id === msgId1,
      'Cơ chế chống gửi trùng khi client retry hoạt động hoàn hảo (Idempotent)'
    );

    // 4.3 Bob trả lời tin nhắn (replyTo msgId1)
    const bobReplyRes = await request(`/conversations/${privConvId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenB}` },
      body: JSON.stringify({
        content: 'Mình đang làm phần thiết kế schema Mongoose và cursor pagination đây!',
        type: 'text',
        replyTo: msgId1,
      }),
    });
    assert(bobReplyRes.status === 201 && bobReplyRes.data.data.replyTo, 'Gửi tin nhắn replyTo thành công');
    const bobMsgId = bobReplyRes.data.data._id;

    // 4.4 Authorization: Người ngoài (Charlie) không thể gửi tin nhắn vào Private Conversation
    const charlieSendDenied = await request(`/conversations/${privConvId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenC}` },
      body: JSON.stringify({ content: 'Tôi muốn chen ngang' }),
    });
    assert(charlieSendDenied.status === 403, 'Người ngoài không thể gửi tin nhắn vào cuộc trò chuyện (403 Forbidden)');

    // 4.5 Chỉnh sửa tin nhắn (PATCH /api/messages/:id)
    const editMsgRes = await request(`/messages/${msgId1}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenA}` },
      body: JSON.stringify({ content: 'Chào Bob, bài tập lớn NoSQL đã hoàn thành chưa?' }),
    });
    assert(editMsgRes.status === 200 && editMsgRes.data.data.content.includes('đã hoàn thành chưa?'), 'Chỉnh sửa tin nhắn thành công');

    // 4.6 Thu hồi tin nhắn (DELETE /api/messages/:id - Soft Delete)
    const delMsgRes = await request(`/messages/${msgId1}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(delMsgRes.status === 200 && delMsgRes.data.data.deletedForEveryoneAt, 'Thu hồi tin nhắn thành công (Soft Delete)');

    // ==========================================
    // NHÓM 5: CURSOR PAGINATION TESTS
    // ==========================================
    console.log('\n--- 5. CURSOR PAGINATION TESTS ---');

    // Tạo thêm 10 tin nhắn để kiểm thử phân trang
    for (let i = 1; i <= 10; i++) {
      await request(`/conversations/${privConvId}/messages`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${tokenA}` },
        body: JSON.stringify({ content: `Tin nhắn kiểm thử phân trang số ${i}` }),
      });
    }

    // Trang 1: lấy 5 tin nhắn
    const page1Res = await request(`/conversations/${privConvId}/messages?limit=5`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(page1Res.status === 200 && page1Res.data.messages.length === 5, 'Lấy 5 tin nhắn đầu tiên thành công');
    assert(page1Res.data.hasMore === true, 'hasMore = true khi còn tin nhắn');
    const cursor = page1Res.data.nextCursor;
    assert(!!cursor, 'Trả về nextCursor hợp lệ');

    // Trang 2: dùng cursor từ trang 1
    const page2Res = await request(`/conversations/${privConvId}/messages?limit=5&cursor=${encodeURIComponent(cursor)}`, {
      headers: { Authorization: `Bearer ${tokenA}` },
    });
    assert(page2Res.status === 200 && page2Res.data.messages.length >= 1, 'Cursor pagination trang 2 lấy dữ liệu chính xác');

    // Tổng kết
    console.log('\n======================================================');
    console.log(`🎉 KẾT QUẢ TEST: ${passCount} PASS | ${failCount} FAIL`);
    console.log('======================================================\n');

    // Dọn dẹp
    await Message.deleteMany({ conversationId: { $in: [privConvId, groupConvId] } });
    await Conversation.deleteMany({ _id: { $in: [privConvId, groupConvId] } });
    await User.deleteMany({ _id: { $in: [idA, idB, idC] } });

    testServer.close();
    process.exit(failCount === 0 ? 0 : 1);
  } catch (err) {
    console.error('Lỗi ngoại lệ trong quá trình chạy test:', err);
    if (testServer) testServer.close();
    process.exit(1);
  }
}

runTests();
