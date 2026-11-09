/**
 * Test Suite: Quản lý cuộc trò chuyện (Xóa cuộc trò chuyện của tôi) & Trạng thái hoạt động (Presence)
 * Kiểm thử Phần A & Phần B theo yêu cầu:
 * - A3: formatShortPresence & formatConversationPresence (dưới 1h, >= 60m ẩn số phút, online không hiện phút)
 * - B1, B2, B3: Xóa cuộc trò chuyện theo từng thành viên (clearedBy / deletedForUsers)
 *   + Không xóa document DB
 *   + Tài khoản A xóa thì chỉ A không thấy
 *   + Tài khoản B vẫn thấy bình thường
 *   + Khi có tin nhắn mới, hội thoại xuất hiện lại cho A nhưng tin cũ trước clearedAt vẫn ẩn
 *   + Nhóm: xóa không làm rời nhóm
 *   + Không cho phép người ngoài xóa (403)
 */
import http from 'http';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';
import { formatShortPresence, formatConversationPresence } from '../../client/src/utils/formatters.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');

let BASE_URL = '';
let testServer;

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

  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, ok: res.ok, data, setCookie, headers: res.headers };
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
  console.log('🚀 BẮT ĐẦU KIỂM THỬ: PRESENCE FORMATTERS & DELETE CONVERSATION FOR ME');
  console.log('======================================================\n');

  // =========================================================
  // PHẦN 1: KIỂM THỬ PRESENCE FORMATTERS (PHẦN A3)
  // =========================================================
  console.log('--- KIỂM THỬ PRESENCE BADGE & FORMATTER (PHẦN A3) ---');
  const now = Date.now();

  // A3.1: Đang online -> không hiện badge số phút
  assert(formatShortPresence(new Date(now - 5 * 60000), true) === null, 'A3.1: Online -> formatShortPresence trả về null');
  assert(formatConversationPresence(new Date(now - 5 * 60000), true) === 'Đang hoạt động', 'A3.1: Online -> formatConversationPresence trả về "Đang hoạt động"');

  // A3.2: Dưới 1 phút -> vừa xong / Vừa mới truy cập
  assert(formatShortPresence(new Date(now - 20000), false) === 'vừa xong', 'A3.2: Offline 20s -> formatShortPresence trả về "vừa xong"');
  assert(formatConversationPresence(new Date(now - 20000), false) === 'Vừa mới truy cập', 'A3.2: Offline 20s -> formatConversationPresence trả về "Vừa mới truy cập"');

  // A3.2: 1–59 phút -> 1m, 27m, 59m
  assert(formatShortPresence(new Date(now - 1 * 60000), false) === '1m', 'A3.2: Offline 1m -> "1m"');
  assert(formatShortPresence(new Date(now - 27 * 60000), false) === '27m', 'A3.2: Offline 27m -> "27m" (như ảnh tham khảo)');
  assert(formatConversationPresence(new Date(now - 27 * 60000), false) === 'Hoạt động 27 phút trước', 'A3.2: Header offline 27m -> "Hoạt động 27 phút trước"');
  assert(formatShortPresence(new Date(now - 59 * 60000), false) === '59m', 'A3.2: Offline 59m -> "59m"');

  // A3.3: Từ 60 phút trở lên -> badge avatar ẩn số phút (null), dòng chữ hiển thị thời gian chi tiết (như ảnh 2)
  assert(formatShortPresence(new Date(now - 60 * 60000), false) === null, 'A3.3: Offline 60m -> ẩn badge số phút (null)');
  assert(formatConversationPresence(new Date(now - 60 * 60000), false) === 'Hoạt động 1 giờ trước', 'A3.3: Offline 60m -> header hiển thị "Hoạt động 1 giờ trước"');
  assert(formatShortPresence(new Date(now - 120 * 60000), false) === null, 'A3.3: Offline 120m (2h) -> ẩn badge số phút (null)');
  assert(formatConversationPresence(new Date(now - 120 * 60000), false) === 'Hoạt động 2 giờ trước', 'A3.3: Offline 2h -> header hiển thị "Hoạt động 2 giờ trước"');
  assert(formatShortPresence(new Date(now - 86400000 * 2), false) === null, 'A3.3: Offline 2 ngày -> ẩn badge số phút (null)');
  assert(/^Hoạt động lúc \d{2}:\d{2} ngày \d{2}-\d{2}$/.test(formatConversationPresence(new Date(now - 86400000 * 2), false)), 'A3.3: Offline 2 ngày -> hiển thị "Hoạt động lúc HH:mm ngày DD-MM" (như ảnh 2)');

  // A3.4: Không có lastSeen hợp lệ -> không hiển thị thời gian giả
  assert(formatShortPresence(null, false) === null, 'A3.4: lastSeen null -> formatShortPresence trả về null');
  assert(formatShortPresence('invalid-date', false) === null, 'A3.4: lastSeen không hợp lệ -> formatShortPresence trả về null');
  assert(formatConversationPresence(null, false) === 'Ngoại tuyến', 'A3.4: lastSeen null -> "Ngoại tuyến"');

  // =========================================================
  // PHẦN 2: KIỂM THỬ XÓA CUỘC TRÒ CHUYỆN (PHẦN B)
  // =========================================================
  console.log('\n--- KHỞI TẠO TEST SERVER & MONGODB TEST DB ---');
  await ensureTestDatabaseConnected();

  testServer = http.createServer(app);
  const serverInfo = await listenTestServer(testServer);
  BASE_URL = serverInfo.apiBaseUrl;

  const testSuffix = Date.now();
  const userA = {
    username: `test_dela_${testSuffix}`,
    email: `test_dela_${testSuffix}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người dùng A',
  };
  const userB = {
    username: `test_delb_${testSuffix}`,
    email: `test_delb_${testSuffix}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người dùng B',
  };
  const userC = {
    username: `test_delc_${testSuffix}`,
    email: `test_delc_${testSuffix}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người dùng C',
  };

  // Đăng ký 3 tài khoản
  const regA = await request('/auth/register', { method: 'POST', body: JSON.stringify(userA) });
  const tokenA = regA.data?.token;
  const userAId = regA.data?.user?._id;

  const regB = await request('/auth/register', { method: 'POST', body: JSON.stringify(userB) });
  const tokenB = regB.data?.token;
  const userBId = regB.data?.user?._id;

  const regC = await request('/auth/register', { method: 'POST', body: JSON.stringify(userC) });
  const tokenC = regC.data?.token;
  const userCId = regC.data?.user?._id;

  assert(tokenA && tokenB && tokenC, 'Đăng ký thành công 3 người dùng thử nghiệm');

  // Tạo cuộc trò chuyện 1-1 giữa A và B qua POST /conversations/private
  const convRes = await request('/conversations/private', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ recipientId: userBId }),
  });
  const convId = convRes.data?.conversation?._id;
  assert(convRes.status === 201 && Boolean(convId), 'Tạo cuộc trò chuyện 1-1 giữa A và B');

  // Gửi 2 tin nhắn trong hội thoại
  const msg1Res = await request(`/conversations/${convId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ content: 'Tin nhắn số 1 từ A', type: 'text' }),
  });
  assert(msg1Res.status === 201, 'User A gửi tin nhắn 1');

  const msg2Res = await request(`/conversations/${convId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenB}` },
    body: JSON.stringify({ content: 'Tin nhắn số 2 từ B', type: 'text' }),
  });
  assert(msg2Res.status === 201, 'User B gửi tin nhắn 2');

  // Kiểm tra ban đầu: cả A và B đều thấy cuộc trò chuyện trong getConversations
  const listA_init = await request('/conversations', {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const convsAInit = listA_init.data?.conversations || [];
  assert(convsAInit.some((c) => c._id === convId), 'B1. Ban đầu: User A thấy hội thoại');

  const listB_init = await request('/conversations', {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  const convsBInit = listB_init.data?.conversations || [];
  assert(convsBInit.some((c) => c._id === convId), 'B1. Ban đầu: User B thấy hội thoại');

  // User C (không tham gia) cố xóa hội thoại -> 403 Forbidden
  const delByC = await request(`/conversations/${convId}/for-me`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenC}` },
  });
  assert(delByC.status === 403, 'B3.1: User C không trong hội thoại cố xóa -> 403 Forbidden');

  // User A xóa cuộc trò chuyện khỏi danh sách của mình
  console.log('\n--- USER A XÓA CUỘC TRÒ CHUYỆN KHỎI GÓC NHÌN CỦA MÌNH ---');
  const delByA = await request(`/conversations/${convId}/for-me`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert(delByA.status === 200 && delByA.data?.success, 'B1 & B2: User A gọi DELETE /for-me thành công');

  // Kiểm tra sau khi xóa:
  // 1. User A KHÔNG còn thấy hội thoại
  const listA_afterDel = await request('/conversations', {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const convsAAfterDel = listA_afterDel.data?.conversations || [];
  assert(!convsAAfterDel.some((c) => c._id === convId), 'B1.1: User A không còn thấy hội thoại trong danh sách');

  // 2. User B VẪN thấy hội thoại bình thường
  const listB_afterDel = await request('/conversations', {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  const convsBAfterDel = listB_afterDel.data?.conversations || [];
  assert(convsBAfterDel.some((c) => c._id === convId), 'B1.2: User B vẫn thấy hội thoại bình thường');

  // 3. User B xem tin nhắn -> vẫn đủ cả 2 tin nhắn
  const msgsB = await request(`/conversations/${convId}/messages`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenB}` },
  });
  assert(msgsB.data?.messages?.length === 2, 'B1.3: User B vẫn đọc được toàn bộ 2 tin nhắn cũ');

  // 4. User A xem tin nhắn -> không thấy tin cũ trước thời điểm xóa
  const msgsA = await request(`/conversations/${convId}/messages`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert(msgsA.data?.messages?.length === 0, 'B1.4: User A không còn thấy tin nhắn cũ trước thời điểm xóa');

  // 5. Kiểm tra tài liệu MongoDB không bị xóa (Non-destructive)
  const rawConv = await Conversation.findById(convId);
  assert(rawConv !== null, 'B1.5: Document Conversation vẫn tồn tại trong MongoDB');
  const rawMsgs = await Message.find({ conversationId: convId });
  assert(rawMsgs.length === 2, 'B1.6: Toàn bộ Document Message vẫn tồn tại trong MongoDB');

  // 6. User B gửi tin nhắn MỚI sau khi A đã xóa
  console.log('\n--- USER B GỬI TIN NHẮN MỚI SAU KHI A ĐÃ XÓA ---');
  await new Promise((r) => setTimeout(r, 80));

  const newMsgRes = await request(`/conversations/${convId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenB}` },
    body: JSON.stringify({ content: 'Tin nhắn mới sau khi A xóa', type: 'text' }),
  });
  assert(newMsgRes.status === 201, 'User B gửi tin nhắn mới thành công');

  // 7. Hội thoại xuất hiện trở lại trong danh sách của User A!
  const listA_afterNewMsg = await request('/conversations', {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const convsAAfterNew = listA_afterNewMsg.data?.conversations || [];
  assert(convsAAfterNew.some((c) => c._id === convId), 'B1.7: Hội thoại tự động xuất hiện trở lại cho A khi có tin nhắn mới');

  // 8. User A đọc tin nhắn -> chỉ thấy tin nhắn mới, 2 tin cũ vẫn bị ẩn
  const msgsA_afterNewMsg = await request(`/conversations/${convId}/messages`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const aMessages = msgsA_afterNewMsg.data?.messages || [];
  assert(
    aMessages.length === 1 && aMessages[0].content === 'Tin nhắn mới sau khi A xóa',
    'B1.8: User A chỉ thấy tin nhắn mới, lịch sử cũ trước clearedAt vẫn ẩn an toàn'
  );

  // =========================================================
  // PHẦN 3: KIỂM THỬ NHÓM CHAT (GROUP CONVERSATION)
  // =========================================================
  console.log('\n--- KIỂM THỬ CHAT NHÓM: XÓA KHÔNG LÀM RỜI NHÓM ---');
  const groupRes = await request('/conversations/group', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ name: 'Nhóm Thử Nghiệm Xóa', memberIds: [userBId, userCId] }),
  });
  const groupId = groupRes.data?.conversation?._id;
  assert(groupRes.status === 201 && Boolean(groupId), 'Tạo nhóm chat 3 người thành công');

  // Gửi tin nhắn vào nhóm
  await request(`/conversations/${groupId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ content: 'Chào nhóm', type: 'text' }),
  });

  // User A xóa nhóm khỏi góc nhìn của mình
  const delGroupA = await request(`/conversations/${groupId}/for-me`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  assert(delGroupA.status === 200, 'User A xóa nhóm khỏi danh sách của mình');

  // Nhóm ẩn khỏi User A
  const listA_group = await request('/conversations', {
    method: 'GET',
    headers: { Authorization: `Bearer ${tokenA}` },
  });
  const convsAGroup = listA_group.data?.conversations || [];
  assert(!convsAGroup.some((c) => c._id === groupId), 'Nhóm đã ẩn khỏi danh sách của User A');

  // Kiểm tra trong DB: User A vẫn là thành viên của nhóm (KHÔNG BỊ RỜI NHÓM)
  const groupDoc = await Conversation.findById(groupId);
  const isAStillMember = groupDoc.members.some((m) => m.toString() === userAId.toString());
  assert(isAStillMember === true, 'B1.9: User A vẫn là thành viên trong mảng members (không bị rời nhóm)');

  // Dọn dẹp tài khoản test trong DB
  try {
    await Message.deleteMany({ conversationId: { $in: [convId, groupId] } });
    await Conversation.deleteMany({ _id: { $in: [convId, groupId] } });
    await User.deleteMany({ _id: { $in: [userAId, userBId, userCId] } });
  } catch (cleanErr) {
    console.warn('Lỗi dọn dẹp:', cleanErr.message);
  }

  // Kết thúc test server
  await new Promise((resolve) => testServer.close(resolve));

  console.log('\n======================================================');
  console.log(`📊 KẾT QUẢ KIỂM THỬ: ${passCount} PASS / ${failCount} FAIL`);
  console.log('======================================================\n');

  if (failCount > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Lỗi khi chạy bộ kiểm thử:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
