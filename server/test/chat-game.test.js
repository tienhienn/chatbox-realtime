/**
 * Kiểm thử tự động tính năng Mini-Game trong khung chat (Cờ Caro 15x15 & Nối Từ Tiếng Việt)
 */
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

// Rút ngắn timeout lượt Nối Từ trong môi trường test để kiểm tra timeout nhanh
process.env.GAME_WORD_TURN_MS = '650';
process.env.GAME_CARO_TURN_MS = '5000';

const { server } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { signToken } = await import('../src/utils/token.js');
const {
  splitSyllables,
  getDictionarySize,
  findValidNextWord,
  normalizeVietnamesePhrase,
} = await import('../src/utils/wordChainDict.js');

function connectSocket(baseUrl, token) {
  return new Promise((resolve, reject) => {
    const s = ioClient(baseUrl, {
      auth: { token },
      transports: ['websocket'],
      forceNew: true,
    });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

async function run() {
  await ensureTestDatabaseConnected();
  const { baseUrl } = await listenTestServer(server, 'TEST_PORT_CHAT_GAME');

  const stamp = Date.now();
  const [userA, userB, outsider] = await Promise.all([
    User.create({
      username: `gm_a_${stamp}`,
      email: `gm_a_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Alice Game',
    }),
    User.create({
      username: `gm_b_${stamp}`,
      email: `gm_b_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Bob Game',
    }),
    User.create({
      username: `gm_out_${stamp}`,
      email: `gm_out_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Outsider Game',
    }),
  ]);

  const group = await Conversation.create({
    type: 'group',
    name: `Game Test Group ${stamp}`,
    createdBy: userA._id,
    admins: [userA._id],
    members: [userA._id, userB._id],
  });

  const convId = group._id.toString();
  const [sA, sB, sOut] = await Promise.all([
    connectSocket(baseUrl, signToken({ id: userA._id.toString() })),
    connectSocket(baseUrl, signToken({ id: userB._id.toString() })),
    connectSocket(baseUrl, signToken({ id: outsider._id.toString() })),
  ]);

  try {
    // =========================================================
    // PHẦN 1: CỜ CARO 15×15
    // =========================================================
    const createCaro = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'caro' }, r)
    );
    assert.equal(createCaro.success, true, '1a. A tạo ván Cờ Caro thành công');
    const caroId = createCaro.game.gameId;
    assert.equal(createCaro.game.status, 'waiting', '1b. Trạng thái ban đầu là waiting');

    // Chặn người ngoài cuộc trò chuyện
    const outJoin = await new Promise((r) => sOut.emit('game:join', { gameId: caroId }, r));
    assert.equal(outJoin.success, false, '1c. Chặn người ngoài nhóm tham gia game');
    assert.equal(outJoin.code, 'FORBIDDEN');

    // B tham gia -> tự bắt đầu
    const bJoin = await new Promise((r) => sB.emit('game:join', { gameId: caroId }, r));
    assert.equal(bJoin.success, true, '1d. B tham gia Cờ Caro thành công');
    assert.equal(bJoin.game.status, 'playing', '1e. Đủ 2 người chuyển ngay sang playing');
    assert.equal(bJoin.game.currentTurnUserId, userA._id.toString(), '1f. A (X) đi trước');

    // Chặn đánh sai lượt (B đi trước)
    const wrongTurn = await new Promise((r) =>
      sB.emit('game:move', { gameId: caroId, row: 7, col: 7 }, r)
    );
    assert.equal(wrongTurn.success, false);
    assert.equal(wrongTurn.code, 'NOT_YOUR_TURN', '1g. Chặn đánh sai lượt');

    // A đánh (7,7), B cố đánh đè (7,7) -> bị chặn
    const m1 = await new Promise((r) =>
      sA.emit('game:move', { gameId: caroId, row: 7, col: 7 }, r)
    );
    assert.equal(m1.success, true);

    const occupied = await new Promise((r) =>
      sB.emit('game:move', { gameId: caroId, row: 7, col: 7 }, r)
    );
    assert.equal(occupied.success, false);
    assert.equal(occupied.code, 'CELL_OCCUPIED', '1h. Chặn đánh đè ô đã có quân');

    // Outsider cố gửi nước đi -> bị chặn
    const outMove = await new Promise((r) =>
      sOut.emit('game:move', { gameId: caroId, row: 0, col: 0 }, r)
    );
    assert.equal(outMove.success, false);
    assert.equal(outMove.code, 'FORBIDDEN', '1i. Chặn người ngoài gửi nước đi');

    // Đánh luân phiên để A thắng 5 quân liên tiếp hàng 7: (7,7)..(7,11)
    await new Promise((r) => sB.emit('game:move', { gameId: caroId, row: 8, col: 7 }, r));
    await new Promise((r) => sA.emit('game:move', { gameId: caroId, row: 7, col: 8 }, r));
    await new Promise((r) => sB.emit('game:move', { gameId: caroId, row: 8, col: 8 }, r));
    await new Promise((r) => sA.emit('game:move', { gameId: caroId, row: 7, col: 9 }, r));
    await new Promise((r) => sB.emit('game:move', { gameId: caroId, row: 8, col: 9 }, r));
    await new Promise((r) => sA.emit('game:move', { gameId: caroId, row: 7, col: 10 }, r));
    await new Promise((r) => sB.emit('game:move', { gameId: caroId, row: 8, col: 10 }, r));

    const winMove = await new Promise((r) =>
      sA.emit('game:move', { gameId: caroId, row: 7, col: 11 }, r)
    );
    assert.equal(winMove.success, true);
    assert.equal(winMove.game.status, 'finished', '1j. Đủ 5 quân liên tiếp -> kết thúc ván');
    assert.equal(winMove.game.winnerId, userA._id.toString(), '1k. Xác định đúng người thắng (A)');
    assert.equal(winMove.game.winningCells.length, 5, '1l. Trả về đúng 5 ô chiến thắng');

    // Kiểm tra MongoDB chỉ có đúng 1 GameMessageCard và đã cập nhật finished
    const caroMsgs = await Message.find({
      conversationId: group._id,
      type: 'game',
      'gameInfo.gameId': caroId,
    }).lean();
    assert.equal(caroMsgs.length, 1, '1m. Chỉ ghi đúng 1 thẻ tin nhắn game (không spam)');
    assert.equal(caroMsgs[0].gameInfo.status, 'finished', '1n. Thẻ trong DB đã cập nhật finished');
    assert.equal(caroMsgs[0].gameInfo.winnerName, 'Alice Game', '1o. Lưu đúng tên người thắng');

    // =========================================================
    // PHẦN 2: NỐI TỪ TIẾNG VIỆT
    // =========================================================
    const createWord = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'word_chain' }, r)
    );
    assert.equal(createWord.success, true, '2a. A tạo ván Nối Từ thành công');
    const wordGameId = createWord.game.gameId;

    await new Promise((r) => sB.emit('game:join', { gameId: wordGameId }, r));
    const startWord = await new Promise((r) => sA.emit('game:start', { gameId: wordGameId }, r));
    assert.equal(startWord.success, true, '2b. A bấm Bắt đầu ngay thành công');
    assert.equal(startWord.game.status, 'playing');

    const starterWord = startWord.game.currentWord;
    const starterSyllables = splitSyllables(starterWord);
    assert.equal(starterSyllables.length, 2, '2c. Từ khởi đầu gồm đúng 2 tiếng');
    assert.ok(getDictionarySize() > 40000, '2c2. Nạp thành công > 40.000 từ ghép 2 tiếng tiếng Việt');
    const lastSyl = starterSyllables[1];

    // Chặn từ không khớp tiếng cuối
    const wrongWord = await new Promise((r) =>
      sA.emit('game:move', { gameId: wordGameId, word: 'zalo vui' }, r)
    );
    assert.equal(wrongWord.success, false);
    assert.equal(wrongWord.code, 'INVALID_WORD', '2d. Chặn từ không khớp tiếng cuối');

    // Chặn từ ghép bịa không có trong từ điển tiếng Việt (dù đúng tiếng đầu)
    const fakeDictWord = await new Promise((r) =>
      sA.emit('game:move', { gameId: wordGameId, word: `${lastSyl} bôbô` }, r)
    );
    assert.equal(fakeDictWord.success, false);
    assert.equal(fakeDictWord.code, 'INVALID_WORD', '2d2. Chặn từ bịa không có trong từ điển tiếng Việt');
    assert.ok(
      fakeDictWord.error?.includes('không có trong từ điển'),
      '2d3. Thông báo rõ từ không có trong từ điển tiếng Việt'
    );

    // Nối từ thật có trong từ điển tiếng Việt
    const validWord1 = findValidNextWord(
      lastSyl,
      new Set([normalizeVietnamesePhrase(starterWord)])
    );
    assert.ok(validWord1, '2e0. Tìm được từ thật có trong từ điển nối tiếp từ khởi đầu');
    const okWord = await new Promise((r) =>
      sA.emit('game:move', { gameId: wordGameId, word: validWord1 }, r)
    );
    assert.equal(okWord.success, true, '2e. A nối từ hợp lệ trong từ điển thành công');
    assert.equal(okWord.game.currentTurnUserId, userB._id.toString(), '2f. Đổi lượt sang B');

    // B thử nối lại từ khởi đầu hoặc từ trùng -> bị chặn
    const dupAttempt = await new Promise((r) =>
      sB.emit('game:move', { gameId: wordGameId, word: validWord1 }, r)
    );
    assert.equal(dupAttempt.success, false);
    assert.equal(dupAttempt.code, 'INVALID_WORD', '2g. Chặn từ trùng / không khớp');

    // Đợi B hết giờ (650ms trong test) -> A tự động thắng
    let wordEndedPayload = null;
    sA.once('game:ended', (p) => {
      if (p?.game?.gameId === wordGameId) wordEndedPayload = p;
    });
    await new Promise((r) => setTimeout(r, 850));

    assert.ok(wordEndedPayload, '2h. Nhận sự kiện game:ended khi B hết giờ');
    assert.equal(wordEndedPayload.game.status, 'finished');
    assert.equal(
      wordEndedPayload.game.winnerId,
      userA._id.toString(),
      '2i. A thắng khi B hết thời gian nối từ'
    );

    const wordMsgs = await Message.find({
      conversationId: group._id,
      type: 'game',
      'gameInfo.gameId': wordGameId,
    }).lean();
    assert.equal(wordMsgs.length, 1, '2j. Chỉ có đúng 1 thẻ Nối Từ trong DB');
    assert.equal(wordMsgs[0].gameInfo.status, 'finished', '2k. Thẻ Nối Từ trong DB cập nhật finished');

    console.log('\n🎉 TẤT CẢ KIỂM THỬ CHAT MINI-GAME (CARO & NỐI TỪ) ĐỀU PASS 100%!');
  } finally {
    sA.disconnect();
    sB.disconnect();
    sOut.disconnect();
    await Message.deleteMany({ conversationId: group._id });
    await Conversation.deleteOne({ _id: group._id });
    await User.deleteMany({ _id: { $in: [userA._id, userB._id, outsider._id] } });
    await new Promise((resolve) => server.close(resolve));
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ FAIL chat-game.test.js:', err);
    process.exit(1);
  });
