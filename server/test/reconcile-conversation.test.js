/**
 * Unit Test Kiểm thử logic hợp nhất trạng thái cuộc trò chuyện (reconcileConversation)
 * Đảm bảo:
 * 1. Khi incoming conversation mang raw ID string hoặc unpopulated lastMessageId -> bảo toàn lastMessageId đã populate từ existing.
 * 2. Khi incoming conversation mang lastMessageId populated mới -> cập nhật lastMessageId.
 * 3. Bảo toàn unreadCount, isMuted, blockStatus, lastMessageAt khi incoming là partial payload.
 * 4. Xử lý chuẩn xác khi incoming mang `conversationId` thay vì `_id`.
 */
import { reconcileConversation } from '../../client/src/utils/conversationUtils.js';

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`✔ PASS: ${message}`);
}

async function run() {
  console.log('\n======================================================');
  console.log('🚀 BẮT ĐẦU KIỂM THỬ RECONCILE CONVERSATION LOGIC');
  console.log('======================================================\n');

  // Case 1: Both null/undefined
  assert(reconcileConversation(null, null) === null, 'Both null -> returns null');

  // Case 2: One null
  const sampleConv = { _id: 'conv1', name: 'Nhóm 1' };
  assert(reconcileConversation(null, sampleConv) === sampleConv, 'existing null -> returns incoming');
  assert(reconcileConversation(sampleConv, null) === sampleConv, 'incoming null -> returns existing');

  // Case 3: Preserves populated lastMessageId when incoming has raw ID string
  const populatedMsg = {
    _id: 'msg123',
    content: 'Tin nhắn xin chào',
    type: 'text',
    senderId: { _id: 'user1', displayName: 'Alice' },
    createdAt: '2026-11-05T01:00:00.000Z',
  };
  const existingWithPopulated = {
    _id: 'conv1',
    name: 'Nhóm Cũ',
    lastMessageId: populatedMsg,
    lastMessageAt: populatedMsg.createdAt,
    unreadCount: 3,
    isMuted: true,
  };

  // Incoming từ socket group:member-added với unpopulated raw ID
  const incomingRawId = {
    _id: 'conv1',
    name: 'Nhóm Cũ Đổi Tên',
    members: ['user1', 'user2', 'user3'],
    lastMessageId: 'msg123', // raw string ID
  };

  const reconciled1 = reconcileConversation(existingWithPopulated, incomingRawId);
  assert(reconciled1.name === 'Nhóm Cũ Đổi Tên', 'Tên nhóm được cập nhật theo incoming');
  assert(
    reconciled1.lastMessageId === populatedMsg,
    'lastMessageId populated được bảo toàn, không bị biến thành raw string ID'
  );
  assert(reconciled1.unreadCount === 3, 'unreadCount được bảo toàn từ existing');
  assert(reconciled1.isMuted === true, 'isMuted được bảo toàn từ existing');

  // Case 4: Incoming có lastMessageId là null hoặc missing
  const incomingNullMsg = {
    _id: 'conv1',
    members: ['user1', 'user2'],
  };
  const reconciled2 = reconcileConversation(existingWithPopulated, incomingNullMsg);
  assert(
    reconciled2.lastMessageId === populatedMsg,
    'lastMessageId populated được bảo toàn khi incoming không có trường lastMessageId'
  );

  // Case 5: Incoming có tin nhắn mới đã populated -> Cập nhật tin nhắn mới
  const newPopulatedMsg = {
    _id: 'msg456',
    content: 'Tin nhắn mới nhất vừa tới',
    type: 'text',
    senderId: { _id: 'user2', displayName: 'Bob' },
    createdAt: '2026-11-05T01:05:00.000Z',
  };
  const incomingWithNewMsg = {
    _id: 'conv1',
    lastMessageId: newPopulatedMsg,
    lastMessageAt: newPopulatedMsg.createdAt,
    unreadCount: 4,
  };
  const reconciled3 = reconcileConversation(existingWithPopulated, incomingWithNewMsg);
  assert(reconciled3.lastMessageId === newPopulatedMsg, 'lastMessageId được cập nhật lên tin nhắn mới populated');
  assert(reconciled3.lastMessageId.content === 'Tin nhắn mới nhất vừa tới', 'Nội dung tin nhắn mới chính xác');
  assert(reconciled3.unreadCount === 4, 'unreadCount cập nhật theo incoming');
  assert(reconciled3.isMuted === true, 'isMuted vẫn bảo toàn từ existing');

  // Case 6: Incoming mang conversationId thay vì _id (từ socket payload)
  const incomingSocketPayload = {
    conversationId: 'conv1',
    lastMessageId: 'msg123',
  };
  const reconciled4 = reconcileConversation(existingWithPopulated, incomingSocketPayload);
  assert(reconciled4._id === 'conv1', '_id được giữ nguyên chuẩn xác khi incoming dùng conversationId');
  assert(reconciled4.lastMessageId === populatedMsg, 'lastMessageId populated được bảo toàn');

  // Case 7: Thu hồi tin nhắn (deletedForEveryoneAt)
  const recalledMsg = {
    _id: 'msg123',
    content: 'Tin nhắn đã được thu hồi',
    deletedForEveryoneAt: '2026-11-05T01:10:00.000Z',
  };
  const incomingRecalled = {
    _id: 'conv1',
    lastMessageId: recalledMsg,
  };
  const reconciled5 = reconcileConversation(existingWithPopulated, incomingRecalled);
  assert(
    reconciled5.lastMessageId.content === 'Tin nhắn đã được thu hồi',
    'Trạng thái thu hồi tin nhắn được cập nhật chuẩn xác'
  );

  console.log('\n======================================================');
  console.log('🎉 TẤT CẢ KIỂM THỬ RECONCILE CONVERSATION ĐỀU PASS 100%!');
  console.log('======================================================\n');
  process.exit(0);
}

run().catch((err) => {
  console.error('Unhandled error in test:', err);
  process.exit(1);
});

