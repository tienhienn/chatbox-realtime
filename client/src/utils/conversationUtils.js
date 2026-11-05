/**
 * Module tiện ích quản lý và đồng bộ trạng thái cuộc trò chuyện (Conversation State Utilities)
 */

/**
 * Đồng bộ an toàn giữa state conversation hiện tại và dữ liệu conversation mới cập nhật từ REST hoặc Socket.IO.
 * Đảm bảo không bị mất lastMessageId đã populate (preview tin nhắn), unreadCount, isMuted, blockStatus,...
 * ngay cả khi backend trả về đối tượng conversation với lastMessageId là raw string/ID hoặc thiếu trường.
 *
 * @param {Object|null} existingConv - Conversation hiện tại trong state
 * @param {Object|null} incomingConv - Conversation cập nhật từ socket hoặc REST API
 * @returns {Object|null} - Conversation đã được đồng bộ hợp nhất an toàn
 */
export function reconcileConversation(existingConv, incomingConv) {
  if (!existingConv && !incomingConv) return null;
  if (!existingConv) return incomingConv;
  if (!incomingConv) return existingConv;

  const convId = incomingConv._id || incomingConv.conversationId || existingConv._id;

  // 1. Xác định lastMessageId
  const existingMsg = existingConv.lastMessageId;
  const incomingMsg = incomingConv.lastMessageId;

  const isExistingPopulated =
    existingMsg &&
    typeof existingMsg === 'object' &&
    (existingMsg.content !== undefined ||
      existingMsg.type !== undefined ||
      existingMsg.deletedForEveryoneAt !== undefined);

  const isIncomingPopulated =
    incomingMsg &&
    typeof incomingMsg === 'object' &&
    (incomingMsg.content !== undefined ||
      incomingMsg.type !== undefined ||
      incomingMsg.deletedForEveryoneAt !== undefined);

  let mergedLastMessageId = incomingMsg;
  if (isIncomingPopulated) {
    // Incoming mang message object đã populate -> ưu tiên incoming
    mergedLastMessageId = incomingMsg;
  } else if (isExistingPopulated) {
    // Incoming không chứa message object đầy đủ (có thể là unpopulated ID string, null, hoặc undefined)
    const incomingIdStr = incomingMsg?._id || incomingMsg;
    const existingIdStr = existingMsg?._id || existingMsg;
    if (!incomingIdStr || String(incomingIdStr) === String(existingIdStr)) {
      mergedLastMessageId = existingMsg;
    } else {
      mergedLastMessageId = existingMsg;
    }
  } else {
    mergedLastMessageId = incomingMsg || existingMsg || null;
  }

  // 2. Xác định lastMessageAt
  const lastMessageAt =
    incomingConv.lastMessageAt ||
    existingConv.lastMessageAt ||
    (isIncomingPopulated
      ? incomingMsg.createdAt
      : isExistingPopulated
        ? existingMsg.createdAt
        : null);

  // 3. Xác định unreadCount
  const unreadCount =
    incomingConv.unreadCount !== undefined
      ? incomingConv.unreadCount
      : existingConv.unreadCount !== undefined
        ? existingConv.unreadCount
        : 0;

  // 4. Xác định isMuted
  const isMuted =
    incomingConv.isMuted !== undefined
      ? incomingConv.isMuted
      : existingConv.isMuted !== undefined
        ? existingConv.isMuted
        : false;

  // 5. Xác định blockStatus
  const blockStatus =
    incomingConv.blockStatus !== undefined
      ? incomingConv.blockStatus
      : existingConv.blockStatus;

  return {
    ...existingConv,
    ...incomingConv,
    _id: convId,
    lastMessageId: mergedLastMessageId,
    lastMessageAt,
    unreadCount,
    isMuted,
    blockStatus,
  };
}

