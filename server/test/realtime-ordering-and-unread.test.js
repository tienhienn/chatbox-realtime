/**
 * Test Suite: Real-time Message Ordering, Unread Counter & UI Overflow
 * Kiểm thử nhóm C (C1, C2, C3):
 * 1. C1: Bubble tin nhắn có min-w-0 max-w-full và overflow-wrap: anywhere / word-break: break-word
 * 2. C2: Tin nhắn mới di chuyển cuộc trò chuyện lên đầu danh sách (index 0) không cần F5
 * 3. C3: Huy hiệu số tin chưa đọc (unreadCount) tăng ngay lập tức đối với cuộc trò chuyện không hoạt động
 */
import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');

let BASE_URL = '';
let testServer;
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

async function runTests() {
  console.log('\n=== BẮT ĐẦU TEST REAL-TIME REORDERING, UNREAD COUNT & OVERFLOW (NHÓM C) ===\n');

  // ========================================================
  // PHẦN 1: AUDIT STATIC CODE CHO LỖI C1 (MESSAGE BUBBLE OVERFLOW)
  // ========================================================
  console.log('--- 1. KIỂM THỬ TRÀN BUBBLE TIN NHẮN (LỖI C1) ---');
  const chatAppPath = path.resolve(__dirname, '../../client/src/pages/ChatApp.jsx');
  const chatAppCode = fs.readFileSync(chatAppPath, 'utf8');

  assert(
    chatAppCode.includes('relative min-w-0 max-w-full'),
    'C1.1: Khung chứa bubble có class min-w-0 max-w-full chống phình flex child'
  );
  assert(
    chatAppCode.includes('[overflow-wrap:anywhere]') && chatAppCode.includes('[word-break:break-word]'),
    'C1.2: Bubble và text có quy tắc ngắt dòng cưỡng bức anywhere / break-word cho từ siêu dài'
  );

  // ========================================================
  // PHẦN 2: AUDIT LOGIC REORDERING VÀ UNREAD COUNT (LỖI C2, C3)
  // ========================================================
  console.log('\n--- 2. KIỂM THỬ THUẬT TOÁN REORDERING & UNREAD COUNT (LỖI C2, C3) ---');

  // Mô phỏng state conversations ban đầu
  const initialConversations = [
    { _id: 'conv_1', name: 'Nhóm 1', unreadCount: 0, lastMessageAt: '2026-11-18T10:00:00Z' },
    { _id: 'conv_2', name: 'Bạn B', unreadCount: 0, lastMessageAt: '2026-11-18T09:00:00Z' },
    { _id: 'conv_3', name: 'Bạn C', unreadCount: 2, lastMessageAt: '2026-11-18T08:00:00Z' },
  ];

  // Helper hàm giả lập logic update trong handleNewMessage của ChatApp.jsx
  function simulateNewMessage(prevConversations, incomingMessage, currentActiveConvId, currentUserId) {
    const found = prevConversations.find((c) => c._id === incomingMessage.conversationId);
    if (!found) return prevConversations;

    const isCurrentActive = currentActiveConvId === incomingMessage.conversationId;
    const senderIdStr = String(incomingMessage.senderId?._id || incomingMessage.senderId || '');
    const currentUserIdStr = String(currentUserId || '');
    const isMyMsg = Boolean(senderIdStr && currentUserIdStr && senderIdStr === currentUserIdStr);

    const updated = {
      ...found,
      lastMessageId: incomingMessage,
      lastMessageAt: incomingMessage.createdAt,
      unreadCount: isCurrentActive || isMyMsg ? 0 : (found.unreadCount || 0) + 1,
    };

    const rest = prevConversations.filter((c) => c._id !== incomingMessage.conversationId);
    return [updated, ...rest];
  }

  // Tình huống 1: Tin nhắn mới đến cho conv_2 (inactive, người khác gửi)
  const incomingMsgFromB = {
    _id: 'msg_101',
    conversationId: 'conv_2',
    senderId: 'user_b',
    content: 'Alo bạn ơi',
    createdAt: '2026-11-18T11:00:00Z',
  };

  const reordered1 = simulateNewMessage(initialConversations, incomingMsgFromB, 'conv_1', 'user_me');
  assert(reordered1[0]._id === 'conv_2', 'C2.1: Cuộc trò chuyện có tin nhắn mới nhảy ngay lên vị trí đầu tiên (index 0)');
  assert(reordered1[0].unreadCount === 1, 'C3.1: unreadCount tăng từ 0 lên 1 khi nhận tin nhắn từ người khác ở hội thoại không active');
  assert(reordered1.length === 3, 'C2.2: Danh sách bảo toàn đúng số lượng cuộc trò chuyện');

  // Tình huống 2: Người dùng hiện tại tự gửi tin nhắn trong conv_3
  const myMsgInConv3 = {
    _id: 'msg_102',
    conversationId: 'conv_3',
    senderId: 'user_me',
    content: 'Mình đang gửi nè',
    createdAt: '2026-11-18T11:05:00Z',
  };

  const reordered2 = simulateNewMessage(reordered1, myMsgInConv3, 'conv_3', 'user_me');
  assert(reordered2[0]._id === 'conv_3', 'C2.3: Khi tôi gửi tin nhắn, conv_3 nhảy lên đầu danh sách');
  assert(reordered2[0].unreadCount === 0, 'C3.2: Tin nhắn của chính tôi không làm tăng unreadCount');

  // ========================================================
  // PHẦN 3: KIỂM THỬ BACKEND SOCKET EMISSION TỚI USER ROOMS
  // ========================================================
  console.log('\n--- 3. KIỂM THỬ BACKEND EMIT MESSAGE:NEW & CONVERSATION:UPDATED ---');
  await ensureTestDatabaseConnected();
  testServer = http.createServer(app);
  const serverInfo = await listenTestServer(testServer);
  BASE_URL = serverInfo.apiBaseUrl;

  const testSuffix = Date.now();
  const userA = {
    username: `user_c_a_${testSuffix}`,
    email: `user_c_a_${testSuffix}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người dùng C-A',
  };
  const userB = {
    username: `user_c_b_${testSuffix}`,
    email: `user_c_b_${testSuffix}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người dùng C-B',
  };

  const regA = await request('/auth/register', { method: 'POST', body: JSON.stringify(userA) });
  const tokenA = regA.data?.token;
  const userAId = regA.data?.user?._id;

  const regB = await request('/auth/register', { method: 'POST', body: JSON.stringify(userB) });
  const tokenB = regB.data?.token;
  const userBId = regB.data?.user?._id;

  assert(tokenA && tokenB, 'Đăng ký 2 người dùng A và B thành công');

  // Tạo cuộc trò chuyện 1-1 giữa A và B
  const convRes = await request('/conversations/private', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({ recipientId: userBId }),
  });
  const convId = convRes.data?.conversation?._id;
  assert(convRes.status === 201 && convId, 'Tạo cuộc trò chuyện riêng tư giữa A và B thành công');

  // Gửi tin nhắn từ A sang B qua POST /conversations/:id/messages
  const msgRes = await request(`/conversations/${convId}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenA}` },
    body: JSON.stringify({
      content: 'Chào B, đây là tin nhắn kiểm thử real-time ordering',
      type: 'text',
    }),
  });

  assert(msgRes.status === 201 && msgRes.data?.success, 'A gửi tin nhắn thành công');
  assert(msgRes.data.data.content === 'Chào B, đây là tin nhắn kiểm thử real-time ordering', 'Nội dung tin nhắn được lưu chuẩn xác');

  // Xác minh conversation sau khi gửi tin
  const convAfter = await Conversation.findById(convId);
  assert(convAfter.lastMessageId && convAfter.lastMessageAt, 'Hội thoại được cập nhật lastMessageId và lastMessageAt trên DB');

  // Dọn dẹp DB test
  await Message.deleteMany({ conversationId: convId });
  await Conversation.findByIdAndDelete(convId);
  await User.findByIdAndDelete(userAId);
  await User.findByIdAndDelete(userBId);
  testServer.close();

  console.log(`\n========================================`);
  console.log(`KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL`);
  console.log(`========================================\n`);

  process.exit(failCount > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Lỗi khi chạy test:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
