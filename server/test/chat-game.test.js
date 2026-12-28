/**
 * Kiểm thử tự động toàn bộ 8 Mini-Game trong Game Center của ChatWeb:
 * 1. Cờ Caro 15x15
 * 2. Nối Từ Tiếng Việt
 * 3. Vẽ Hình Đoán Chữ (Draw & Guess)
 * 4. Ai Là Gián Điệp (Who is the Spy)
 * 5. Vòng Quay Chia Kèo (Lucky Wheel)
 * 6. Đoán Số Bí Mật (Bulls & Cows)
 * 7. Oẳn Tù Tì (RPS Bo3/Bo5)
 * 8. Cờ Vua (Chess)
 * Bao gồm kiểm tra bảo mật chống lộ dữ liệu bí mật và xác minh MongoDB nhẹ.
 */
import assert from 'node:assert/strict';
import { io as ioClient } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

// Rút ngắn timeout trong môi trường test
process.env.GAME_WORD_TURN_MS = '650';
process.env.GAME_CARO_TURN_MS = '5000';
process.env.GAME_WHEEL_SPIN_MS = '120';
process.env.GAME_RPS_REVEAL_MS = '120';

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

function waitForEvent(socket, eventName, predicate, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(eventName, handler);
      reject(new Error(`Timeout waiting for ${eventName}`));
    }, timeoutMs);
    const handler = (payload) => {
      if (!predicate || predicate(payload)) {
        clearTimeout(timer);
        socket.off(eventName, handler);
        resolve(payload);
      }
    };
    socket.on(eventName, handler);
  });
}

async function run() {
  await ensureTestDatabaseConnected();
  const { baseUrl } = await listenTestServer(server, 'TEST_PORT_CHAT_GAME');

  const stamp = Date.now();
  const [userA, userB, userC, userD, outsider] = await Promise.all([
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
      username: `gm_c_${stamp}`,
      email: `gm_c_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Charlie Game',
    }),
    User.create({
      username: `gm_d_${stamp}`,
      email: `gm_d_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Daisy Game',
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
    members: [userA._id, userB._id, userC._id, userD._id],
  });

  const convId = group._id.toString();
  const [sA, sB, sC, sD, sOut] = await Promise.all([
    connectSocket(baseUrl, signToken({ id: userA._id.toString() })),
    connectSocket(baseUrl, signToken({ id: userB._id.toString() })),
    connectSocket(baseUrl, signToken({ id: userC._id.toString() })),
    connectSocket(baseUrl, signToken({ id: userD._id.toString() })),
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

    const outJoin = await new Promise((r) => sOut.emit('game:join', { gameId: caroId }, r));
    assert.equal(outJoin.success, false, '1c. Chặn người ngoài nhóm tham gia game');
    assert.equal(outJoin.code, 'FORBIDDEN');

    const bJoin = await new Promise((r) => sB.emit('game:join', { gameId: caroId }, r));
    assert.equal(bJoin.success, true, '1d. B tham gia Cờ Caro thành công');
    assert.equal(bJoin.game.status, 'playing', '1e. Đủ 2 người chuyển ngay sang playing');
    assert.equal(bJoin.game.currentTurnUserId, userA._id.toString(), '1f. A (X) đi trước');

    const wrongTurn = await new Promise((r) =>
      sB.emit('game:move', { gameId: caroId, row: 7, col: 7 }, r)
    );
    assert.equal(wrongTurn.success, false);
    assert.equal(wrongTurn.code, 'NOT_YOUR_TURN', '1g. Chặn đánh sai lượt');

    const m1 = await new Promise((r) =>
      sA.emit('game:move', { gameId: caroId, row: 7, col: 7 }, r)
    );
    assert.equal(m1.success, true);

    const occupied = await new Promise((r) =>
      sB.emit('game:move', { gameId: caroId, row: 7, col: 7 }, r)
    );
    assert.equal(occupied.success, false);
    assert.equal(occupied.code, 'CELL_OCCUPIED', '1h. Chặn đánh đè ô đã có quân');

    const outMove = await new Promise((r) =>
      sOut.emit('game:move', { gameId: caroId, row: 0, col: 0 }, r)
    );
    assert.equal(outMove.success, false);
    assert.equal(outMove.code, 'FORBIDDEN', '1i. Chặn người ngoài gửi nước đi');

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

    const wrongWord = await new Promise((r) =>
      sA.emit('game:move', { gameId: wordGameId, word: 'zalo vui' }, r)
    );
    assert.equal(wrongWord.success, false);
    assert.equal(wrongWord.code, 'INVALID_WORD', '2d. Chặn từ không khớp tiếng cuối');

    const fakeDictWord = await new Promise((r) =>
      sA.emit('game:move', { gameId: wordGameId, word: `${lastSyl} bôbô` }, r)
    );
    assert.equal(fakeDictWord.success, false);
    assert.equal(fakeDictWord.code, 'INVALID_WORD', '2d2. Chặn từ bịa không có trong từ điển');

    const validWord1 = findValidNextWord(
      lastSyl,
      new Set([normalizeVietnamesePhrase(starterWord)])
    );
    assert.ok(validWord1, '2e0. Tìm được từ thật có trong từ điển nối tiếp từ khởi đầu');
    const okWord = await new Promise((r) =>
      sA.emit('game:move', { gameId: wordGameId, word: validWord1 }, r)
    );
    assert.equal(okWord.success, true, '2e. A nối từ hợp lệ trong từ điển thành công');

    if (okWord.game.status === 'playing') {
      assert.equal(okWord.game.currentTurnUserId, userB._id.toString(), '2f. Đổi lượt sang B');

      const dupAttempt = await new Promise((r) =>
        sB.emit('game:move', { gameId: wordGameId, word: validWord1 }, r)
      );
      assert.equal(dupAttempt.success, false);
      assert.equal(dupAttempt.code, 'INVALID_WORD', '2g. Chặn từ trùng / không khớp');

      let wordEndedPayload = null;
      sA.once('game:ended', (p) => {
        if (p?.game?.gameId === wordGameId) wordEndedPayload = p;
      });
      await new Promise((r) => setTimeout(r, 850));

      assert.ok(wordEndedPayload, '2h. Nhận sự kiện game:ended khi B hết giờ');
      assert.equal(wordEndedPayload.game.status, 'finished');
      assert.equal(wordEndedPayload.game.winnerId, userA._id.toString());
    } else {
      assert.equal(okWord.game.status, 'finished', '2f. Từ chốt hạ không còn từ nối tiếp -> A thắng luôn');
      assert.equal(okWord.game.winnerId, userA._id.toString());
    }

    // =========================================================
    // PHẦN 3: VẼ HÌNH ĐOÁN CHỮ (DRAW & GUESS — 3 NGƯỜI)
    // =========================================================
    const createDraw = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'draw_guess' }, r)
    );
    assert.equal(createDraw.success, true, '3a. A tạo phòng Vẽ Hình Đoán Chữ thành công');
    const drawId = createDraw.game.gameId;

    await new Promise((r) => sB.emit('game:join', { gameId: drawId }, r));
    await new Promise((r) => sC.emit('game:join', { gameId: drawId }, r));

    const bStateP = waitForEvent(
      sB,
      'game:state',
      (p) => p?.game?.gameId === drawId && p?.game?.status === 'playing'
    );
    const startDraw = await new Promise((r) => sA.emit('game:start', { gameId: drawId }, r));
    assert.equal(startDraw.success, true, '3b. Đủ 3 người -> Bắt đầu Vẽ Hình Đoán Chữ');
    assert.ok(startDraw.game.secretWord, '3c. Họa sĩ (A) thấy được từ khóa bí mật');

    const bDrawState = await bStateP;
    assert.equal(bDrawState.game.secretWord, null, '3d. Người đoán (B) KHÔNG bị lộ từ khóa bí mật');
    assert.ok(bDrawState.game.wordHint.includes('_'), '3e. Người đoán nhận được gợi ý số chữ cái');

    // Gửi nét vẽ realtime -> B nhận được
    const strokeP = waitForEvent(sB, 'game:draw-stroke', (p) => p?.gameId === drawId);
    sA.emit('game:draw-stroke', {
      gameId: drawId,
      stroke: {
        color: '#EF4444',
        width: 5,
        points: [
          { x: 0.1, y: 0.1 },
          { x: 0.5, y: 0.5 },
        ],
      },
    });
    const strokeEvt = await strokeP;
    assert.equal(strokeEvt.stroke.points.length, 2, '3f. Nét vẽ phát realtime qua Socket.IO');

    // B đoán đúng từ khóa -> ẩn đáp án trong feed và cộng điểm
    const bGuessOk = await new Promise((r) =>
      sB.emit('game:move', { gameId: drawId, guess: startDraw.game.secretWord }, r)
    );
    assert.equal(bGuessOk.success, true, '3g. B đoán đúng từ khóa');
    assert.equal(bGuessOk.correct, true);
    const feedLast = bGuessOk.game.guessFeed[bGuessOk.game.guessFeed.length - 1];
    assert.ok(
      !feedLast.text.includes(startDraw.game.secretWord),
      '3h. Ẩn nội dung đáp án đúng trong feed để không lộ cho người khác'
    );

    // Kết thúc sớm để kiểm tra MongoDB nhẹ
    await new Promise((r) => sA.emit('game:surrender', { gameId: drawId }, r));
    const drawDbDoc = await Message.findOne({ 'gameInfo.gameId': drawId }).lean();
    assert.ok(drawDbDoc, '3i. Có đúng bản ghi thẻ game trong MongoDB');
    assert.equal(drawDbDoc.gameInfo.strokes, undefined, '3j. MongoDB KHÔNG lưu nét vẽ canvas');
    assert.equal(drawDbDoc.gameInfo.secretWord, undefined, '3k. MongoDB KHÔNG lưu từ khóa bí mật');

    // =========================================================
    // PHẦN 4: AI LÀ GIÁN ĐIỆP (WHO IS THE SPY — 4 NGƯỜI)
    // =========================================================
    const createSpy = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'who_is_spy' }, r)
    );
    assert.equal(createSpy.success, true, '4a. A tạo phòng Ai Là Gián Điệp thành công');
    const spyId = createSpy.game.gameId;

    await new Promise((r) => sB.emit('game:join', { gameId: spyId }, r));
    await new Promise((r) => sC.emit('game:join', { gameId: spyId }, r));
    await new Promise((r) => sD.emit('game:join', { gameId: spyId }, r));

    const spyStatesP = Promise.all([
      waitForEvent(sA, 'game:state', (p) => p?.game?.gameId === spyId && p?.game?.status === 'playing'),
      waitForEvent(sB, 'game:state', (p) => p?.game?.gameId === spyId && p?.game?.status === 'playing'),
      waitForEvent(sC, 'game:state', (p) => p?.game?.gameId === spyId && p?.game?.status === 'playing'),
      waitForEvent(sD, 'game:state', (p) => p?.game?.gameId === spyId && p?.game?.status === 'playing'),
    ]);
    const startSpy = await new Promise((r) => sA.emit('game:start', { gameId: spyId }, r));
    assert.equal(startSpy.success, true, '4b. Đủ 4 người -> Bắt đầu Ai Là Gián Điệp');

    const [stA, stB, stC, stD] = await spyStatesP;
    const allSpyStates = [
      { uid: userA._id.toString(), sock: sA, st: stA.game },
      { uid: userB._id.toString(), sock: sB, st: stB.game },
      { uid: userC._id.toString(), sock: sC, st: stC.game },
      { uid: userD._id.toString(), sock: sD, st: stD.game },
    ];

    for (const item of allSpyStates) {
      assert.ok(item.st.mySecretWord, '4c. Mỗi người nhận được từ khóa bí mật của riêng mình');
      assert.equal(item.st.revealedSpyId, undefined, '4d. KHÔNG lộ danh tính Gián điệp khi đang chơi');
    }

    // Xác định ai là Gián điệp (người có từ khóa xuất hiện đúng 1 lần)
    const wordCounts = {};
    for (const item of allSpyStates) {
      wordCounts[item.st.mySecretWord] = (wordCounts[item.st.mySecretWord] || 0) + 1;
    }
    const spyPlayer = allSpyStates.find((item) => wordCounts[item.st.mySecretWord] === 1);
    const civilians = allSpyStates.filter((item) => item.uid !== spyPlayer.uid);
    assert.ok(spyPlayer && civilians.length === 3, '4e. Đúng 1 Gián điệp và 3 Dân thường');

    // Kiểm tra chặn nói lộ từ khóa trực tiếp trong vòng mô tả
    const leakTry = await new Promise((r) =>
      sA.emit(
        'game:action',
        { gameId: spyId, action: 'spy_describe', text: `Đồ này chính là ${stA.game.mySecretWord}` },
        r
      )
    );
    assert.equal(leakTry.success, false);
    assert.equal(leakTry.code, 'WORD_LEAKED', '4f. Chặn nói trực tiếp từ khóa trong mô tả');

    // 4 người lần lượt gửi mô tả hợp lệ -> chuyển sang phase vote
    const votePhaseP = waitForEvent(
      sA,
      'game:state',
      (p) => p?.game?.gameId === spyId && p?.game?.spyPhase === 'vote'
    );
    for (const item of allSpyStates) {
      const descRes = await new Promise((r) =>
        item.sock.emit('game:action', { gameId: spyId, action: 'spy_describe', text: 'Rất quen thuộc' }, r)
      );
      assert.equal(descRes.success, true);
    }
    await votePhaseP;

    // 3 Dân thường đồng loạt vote loại Gián điệp -> Dân thường thắng
    const spyEndP = waitForEvent(sA, 'game:ended', (p) => p?.game?.gameId === spyId);
    for (const civ of civilians) {
      await new Promise((r) =>
        civ.sock.emit('game:action', { gameId: spyId, action: 'spy_vote', targetUserId: spyPlayer.uid }, r)
      );
    }
    await new Promise((r) =>
      spyPlayer.sock.emit(
        'game:action',
        { gameId: spyId, action: 'spy_vote', targetUserId: civilians[0].uid },
        r
      )
    );
    const spyEnded = await spyEndP;
    assert.equal(spyEnded.game.status, 'finished', '4g. Loại trúng Gián điệp -> ván kết thúc');
    assert.equal(spyEnded.game.revealedSpyId, spyPlayer.uid, '4h. Tiết lộ đúng Gián điệp sau khi kết thúc');

    const spyDbDoc = await Message.findOne({ 'gameInfo.gameId': spyId }).lean();
    assert.equal(spyDbDoc.gameInfo.spyWord, undefined, '4i. MongoDB KHÔNG lưu từ khóa Gián điệp');

    // =========================================================
    // PHẦN 5: VÒNG QUAY CHIA KÈO (LUCKY WHEEL)
    // =========================================================
    const createWheel = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'lucky_wheel' }, r)
    );
    assert.equal(createWheel.success, true, '5a. A tạo Vòng Quay thành công');
    const wheelId = createWheel.game.gameId;

    const updWheel = await new Promise((r) =>
      sA.emit(
        'game:action',
        { gameId: wheelId, action: 'wheel_update_options', options: ['Bún đậu', 'Phở bò', 'Trà sữa'] },
        r
      )
    );
    assert.equal(updWheel.success, true, '5b. Cập nhật danh sách lựa chọn thành công');

    const wheelEndP = waitForEvent(sA, 'game:ended', (p) => p?.game?.gameId === wheelId);
    const spinRes = await new Promise((r) =>
      sA.emit('game:action', { gameId: wheelId, action: 'wheel_spin' }, r)
    );
    assert.equal(spinRes.success, true, '5c. Quay vòng quay thành công');
    assert.ok(['Bún đậu', 'Phở bò', 'Trà sữa'].includes(spinRes.winnerText));

    const wheelEnded = await wheelEndP;
    assert.equal(wheelEnded.game.status, 'finished', '5d. Vòng quay kết thúc và đồng bộ kết quả');
    assert.ok(wheelEnded.game.summaryText.includes(spinRes.winnerText));

    // =========================================================
    // PHẦN 6: ĐOÁN SỐ BÍ MẬT (BULLS & COWS)
    // =========================================================
    const createBC = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'bulls_cows' }, r)
    );
    assert.equal(createBC.success, true, '6a. A tạo ván Đoán Số Bí Mật thành công');
    const bcId = createBC.game.gameId;

    await new Promise((r) => sB.emit('game:join', { gameId: bcId }, r));

    const bAfterASecretP = waitForEvent(
      sB,
      'game:state',
      (p) => p?.game?.gameId === bcId && p?.game?.secretReadyUserIds?.includes(userA._id.toString())
    );
    const setA = await new Promise((r) =>
      sA.emit('game:action', { gameId: bcId, action: 'set_secret', code: '1234' }, r)
    );
    assert.equal(setA.success, true, '6b. A đặt số bí mật 1234 thành công');

    const bAfterASecret = await bAfterASecretP;
    assert.equal(bAfterASecret.game.mySecretCode, '', '6c. B KHÔNG thấy số bí mật của A');
    assert.equal(bAfterASecret.game.revealedSecrets, undefined, '6d. Không lộ revealedSecrets khi đang chơi');

    const setB = await new Promise((r) =>
      sB.emit('game:action', { gameId: bcId, action: 'set_secret', code: '5678' }, r)
    );
    assert.equal(setB.success, true, '6e. B đặt số bí mật 5678 -> sang giai đoạn đoán');

    const g1 = await new Promise((r) =>
      sA.emit('game:move', { gameId: bcId, guess: '5687' }, r)
    );
    assert.equal(g1.success, true);
    assert.equal(g1.bulls, 2, '6f. Tính đúng 2 Bulls');
    assert.equal(g1.cows, 2, '6g. Tính đúng 2 Cows');

    const gWin = await new Promise((r) =>
      sB.emit('game:move', { gameId: bcId, guess: '1234' }, r)
    );
    assert.equal(gWin.success, true);
    assert.equal(gWin.bulls, 4, '6h. B đoán trúng 4 Bulls');
    assert.equal(gWin.game.status, 'finished');
    assert.equal(gWin.game.winnerId, userB._id.toString(), '6i. B thắng Đoán Số Bí Mật');

    // =========================================================
    // PHẦN 7: OẲN TÙ TÌ (RPS Bo3)
    // =========================================================
    const createRps = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'rps', options: { bestOf: 3 } }, r)
    );
    assert.equal(createRps.success, true, '7a. A tạo Oẳn Tù Tì Bo3 thành công');
    const rpsId = createRps.game.gameId;

    await new Promise((r) => sB.emit('game:join', { gameId: rpsId }, r));

    // A chọn Búa trước -> B chỉ thấy opponentChosen=true, KHÔNG thấy A chọn gì
    const bAfterAPickP = waitForEvent(
      sB,
      'game:state',
      (p) => p?.game?.gameId === rpsId && p?.game?.opponentChosen === true
    );
    await new Promise((r) =>
      sA.emit('game:action', { gameId: rpsId, action: 'rps_choice', choice: 'rock' }, r)
    );
    const bAfterAPick = await bAfterAPickP;
    assert.equal(bAfterAPick.game.revealedChoices, null, '7b. KHÔNG lộ lựa chọn của A trước khi mở bài');

    // B chọn Kéo -> A thắng hiệp 1 (1-0)
    const round2P = waitForEvent(
      sA,
      'game:state',
      (p) => p?.game?.gameId === rpsId && p?.game?.rpsRound === 2 && p?.game?.rpsPhase === 'choosing'
    );
    await new Promise((r) =>
      sB.emit('game:action', { gameId: rpsId, action: 'rps_choice', choice: 'scissors' }, r)
    );
    await round2P;

    // Hiệp 2: A chọn Bao, B chọn Búa -> A thắng Bo3 (2-0)
    const rpsEndP = waitForEvent(sA, 'game:ended', (p) => p?.game?.gameId === rpsId);
    await new Promise((r) =>
      sA.emit('game:action', { gameId: rpsId, action: 'rps_choice', choice: 'paper' }, r)
    );
    await new Promise((r) =>
      sB.emit('game:action', { gameId: rpsId, action: 'rps_choice', choice: 'rock' }, r)
    );
    const rpsEnded = await rpsEndP;
    assert.equal(rpsEnded.game.status, 'finished', '7c. A thắng 2-0 Bo3 kết thúc ván');
    assert.equal(rpsEnded.game.winnerId, userA._id.toString());

    // =========================================================
    // PHẦN 8: CỜ VUA (CHESS — FOOL'S MATE)
    // =========================================================
    const createChess = await new Promise((r) =>
      sA.emit('game:create', { conversationId: convId, gameType: 'chess' }, r)
    );
    assert.equal(createChess.success, true, '8a. A tạo ván Cờ Vua thành công');
    const chessId = createChess.game.gameId;

    await new Promise((r) => sB.emit('game:join', { gameId: chessId }, r));

    // Chặn nước đi trái luật
    const badChess = await new Promise((r) =>
      sA.emit('game:move', { gameId: chessId, from: 'e2', to: 'e5' }, r)
    );
    assert.equal(badChess.success, false);
    assert.equal(badChess.code, 'INVALID_CHESS_MOVE', '8b. Chặn nước đi sai luật Cờ Vua');

    // Chiếu hết nhanh Fool's Mate: 1. f3 e5 2. g4 Qh4#
    await new Promise((r) => sA.emit('game:move', { gameId: chessId, from: 'f2', to: 'f3' }, r));
    await new Promise((r) => sB.emit('game:move', { gameId: chessId, from: 'e7', to: 'e5' }, r));
    await new Promise((r) => sA.emit('game:move', { gameId: chessId, from: 'g2', to: 'g4' }, r));
    const mateMove = await new Promise((r) =>
      sB.emit('game:move', { gameId: chessId, from: 'd8', to: 'h4' }, r)
    );
    assert.equal(mateMove.success, true, '8c. Nước chiếu hết Qh4# hợp lệ');
    assert.equal(mateMove.game.status, 'finished', '8d. Phát hiện chiếu hết và kết thúc ván');
    assert.equal(mateMove.game.winnerId, userB._id.toString(), '8e. B (Quân Đen) thắng Cờ Vua');

    const chessDbDoc = await Message.findOne({ 'gameInfo.gameId': chessId }).lean();
    assert.equal(chessDbDoc.gameInfo.fen, undefined, '8f. MongoDB KHÔNG lưu FEN/lịch sử bàn cờ');
    assert.ok(chessDbDoc.gameInfo.summaryText.includes('Cờ Vua'), '8g. Lưu tóm tắt nhẹ trong MongoDB');

    console.log('\n🎉 TẤT CẢ KIỂM THỬ 8 MINI-GAME TRONG GAME CENTER ĐỀU PASS 100%!');
  } finally {
    sA.disconnect();
    sB.disconnect();
    sC.disconnect();
    sD.disconnect();
    sOut.disconnect();
    await Message.deleteMany({ conversationId: group._id });
    await Conversation.deleteOne({ _id: group._id });
    await User.deleteMany({
      _id: { $in: [userA._id, userB._id, userC._id, userD._id, outsider._id] },
    });
    await new Promise((resolve) => server.close(resolve));
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ FAIL chat-game.test.js:', err);
    process.exit(1);
  });
