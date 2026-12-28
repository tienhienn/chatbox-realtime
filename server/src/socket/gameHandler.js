import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { isValidObjectId } from '../middleware/validate.js';
import {
  getRandomStarterWord,
  normalizeVietnamesePhrase,
  validateWordChainMove,
  findValidNextWord,
} from '../utils/wordChainDict.js';

export const CARO_BOARD_SIZE = 15;
export const WORD_CHAIN_MAX_PLAYERS = 6;
export const WORD_CHAIN_MAX_WRONG_ATTEMPTS = 3;

const getCaroTurnTimeoutMs = () => Number(process.env.GAME_CARO_TURN_MS) || 30_000;
const getWordTurnTimeoutMs = () => Number(process.env.GAME_WORD_TURN_MS) || 20_000;
const getLobbyAutoStartMs = () => Number(process.env.GAME_LOBBY_WAIT_MS) || 30_000;
const getLobbyExpireMs = () => Number(process.env.GAME_LOBBY_EXPIRE_MS) || 5 * 60_000;
const getDisconnectForfeitMs = () => Number(process.env.GAME_DISCONNECT_MS) || 30_000;

// Lưu toàn bộ ván đấu đang hoạt động trên RAM (nhẹ tài nguyên Render Free, tự dọn dẹp)
const activeGames = new Map(); // gameId -> GameRuntime
const conversationGames = new Map(); // conversationId -> Set<gameId>
const disconnectTimers = new Map(); // `${gameId}:${userId}` -> Timeout

function createEmptyBoard() {
  return Array.from({ length: CARO_BOARD_SIZE }, () => Array(CARO_BOARD_SIZE).fill(null));
}

function checkCaroWinner(board, row, col, symbol) {
  const directions = [
    [0, 1], // Ngang
    [1, 0], // Dọc
    [1, 1], // Chéo chính
    [1, -1], // Chéo phụ
  ];

  for (const [dr, dc] of directions) {
    const cells = [[row, col]];

    let r = row + dr;
    let c = col + dc;
    while (
      r >= 0 &&
      r < CARO_BOARD_SIZE &&
      c >= 0 &&
      c < CARO_BOARD_SIZE &&
      board[r][c] === symbol
    ) {
      cells.push([r, c]);
      r += dr;
      c += dc;
    }

    r = row - dr;
    c = col - dc;
    while (
      r >= 0 &&
      r < CARO_BOARD_SIZE &&
      c >= 0 &&
      c < CARO_BOARD_SIZE &&
      board[r][c] === symbol
    ) {
      cells.unshift([r, c]);
      r -= dr;
      c -= dc;
    }

    if (cells.length >= 5) {
      return cells.slice(0, 5);
    }
  }
  return null;
}

function buildGameSummaryContent(game) {
  const title = game.gameType === 'caro' ? 'Cờ Caro 15×15' : 'Nối Từ Tiếng Việt';
  if (game.status === 'waiting') {
    return `🎮 ${game.hostName} đã tạo ván ${title}`;
  }
  if (game.status === 'playing') {
    return `🎮 Ván ${title} đang diễn ra (${game.players.length} người chơi)`;
  }
  if (game.status === 'cancelled') {
    return `🎮 Ván ${title} đã hủy`;
  }
  if (game.isDraw) {
    return `🎮 Ván ${title} hòa (${game.movesCount} nước đi)`;
  }
  if (game.winnerName) {
    const stat =
      game.gameType === 'caro'
        ? `${game.movesCount} nước đi`
        : `${game.wordHistory.length} từ`;
    return `🏆 ${game.winnerName} đã thắng ván ${title} • ${stat}`;
  }
  return `🎮 Ván ${title} đã kết thúc`;
}

function buildGameInfoForDb(game) {
  return {
    gameId: game.gameId,
    gameType: game.gameType,
    status: game.status,
    hostId: game.hostId,
    hostName: game.hostName,
    players: game.players.map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      avatarUrl: p.avatarUrl || '',
      symbol: p.symbol || '',
    })),
    winnerId: game.winnerId || null,
    winnerName: game.winnerName || '',
    isDraw: Boolean(game.isDraw),
    endReason: game.endReason || '',
    movesCount: game.movesCount || 0,
    wordsCount: game.wordHistory?.length || 0,
    startedAt: new Date(game.startedAt),
    endedAt: game.endedAt ? new Date(game.endedAt) : null,
  };
}

function serializeGameState(game) {
  if (!game) return null;
  return {
    gameId: game.gameId,
    conversationId: game.conversationId,
    messageId: game.messageId ? String(game.messageId) : null,
    gameType: game.gameType,
    status: game.status,
    hostId: game.hostId,
    hostName: game.hostName,
    players: game.players.map((p) => ({
      userId: p.userId,
      username: p.username || '',
      displayName: p.displayName,
      avatarUrl: p.avatarUrl || '',
      symbol: p.symbol || '',
      eliminated: Boolean(p.eliminated),
      disconnected: Boolean(p.disconnected),
    })),
    maxPlayers: game.maxPlayers,
    currentTurnUserId: game.currentTurnUserId || null,
    turnDeadlineAt: game.turnDeadlineAt || null,
    turnDurationMs: game.turnDurationMs || 30_000,
    lobbyDeadlineAt: game.lobbyDeadlineAt || null,
    // Caro fields
    board: game.gameType === 'caro' ? game.board : undefined,
    lastMove: game.gameType === 'caro' ? game.lastMove : undefined,
    winningCells: game.gameType === 'caro' ? game.winningCells : undefined,
    movesCount: game.movesCount || 0,
    // Word chain fields
    currentWord: game.gameType === 'word_chain' ? game.currentWord : undefined,
    wordHistory: game.gameType === 'word_chain' ? game.wordHistory : undefined,
    wrongAttemptsInTurn: game.gameType === 'word_chain' ? game.wrongAttemptsInTurn : 0,
    maxWrongAttempts: WORD_CHAIN_MAX_WRONG_ATTEMPTS,
    // Result
    winnerId: game.winnerId || null,
    winnerName: game.winnerName || '',
    isDraw: Boolean(game.isDraw),
    endReason: game.endReason || '',
    startedAt: game.startedAt,
    endedAt: game.endedAt || null,
  };
}

function clearGameTimers(game) {
  if (!game) return;
  if (game.turnTimer) {
    clearTimeout(game.turnTimer);
    game.turnTimer = null;
  }
  if (game.lobbyTimer) {
    clearTimeout(game.lobbyTimer);
    game.lobbyTimer = null;
  }
  if (game.expireTimer) {
    clearTimeout(game.expireTimer);
    game.expireTimer = null;
  }
  for (const p of game.players) {
    const key = `${game.gameId}:${p.userId}`;
    if (disconnectTimers.has(key)) {
      clearTimeout(disconnectTimers.get(key));
      disconnectTimers.delete(key);
    }
  }
}

function getActiveGamesListForConversation(conversationId) {
  const set = conversationGames.get(String(conversationId));
  if (!set) return [];
  const list = [];
  for (const gid of set) {
    const g = activeGames.get(gid);
    if (g && (g.status === 'waiting' || g.status === 'playing')) {
      list.push(serializeGameState(g));
    }
  }
  return list;
}

function emitGameState(io, game) {
  const serialized = serializeGameState(game);
  io.to(`game:${game.gameId}`)
    .to(`conversation:${game.conversationId}`)
    .emit('game:state', {
      conversationId: game.conversationId,
      game: serialized,
    });
}

async function persistFinishedGameMessage(io, game) {
  if (!game.messageId) return;
  try {
    const updatedMessage = await Message.findByIdAndUpdate(
      game.messageId,
      {
        $set: {
          content: buildGameSummaryContent(game),
          gameInfo: buildGameInfoForDb(game),
        },
      },
      { new: true }
    )
      .populate('senderId', 'username displayName avatarUrl')
      .populate('gameInfo.hostId', 'username displayName avatarUrl')
      .populate('gameInfo.winnerId', 'username displayName avatarUrl');

    if (io && updatedMessage) {
      io.to(`conversation:${game.conversationId}`).emit('message:updated', {
        conversationId: game.conversationId,
        message: updatedMessage,
      });

      // Cập nhật preview nếu đây đang là tin nhắn cuối của hội thoại
      const conv = await Conversation.findById(game.conversationId)
        .select('members lastMessageId')
        .lean();
      if (conv && conv.lastMessageId?.toString() === updatedMessage._id.toString()) {
        for (const mId of conv.members || []) {
          io.to(`user:${mId.toString()}`).emit('conversation:updated', {
            conversationId: game.conversationId,
            lastMessageId: updatedMessage,
            lastMessageAt: updatedMessage.createdAt,
          });
        }
      }
    }
  } catch (err) {
    console.warn('[ChatGame] persistFinishedGameMessage warning:', err?.message);
  }
}

async function finishGame(
  io,
  game,
  { status = 'finished', winnerId = null, winnerName = '', isDraw = false, endReason = '' } = {}
) {
  if (!game || game.isFinalized) return game;
  game.isFinalized = true;
  clearGameTimers(game);

  game.status = status;
  game.winnerId = winnerId;
  game.winnerName = winnerName;
  game.isDraw = isDraw;
  game.endReason = endReason;
  game.endedAt = Date.now();
  game.currentTurnUserId = null;
  game.turnDeadlineAt = null;
  game.lobbyDeadlineAt = null;

  const serialized = serializeGameState(game);
  io.to(`game:${game.gameId}`)
    .to(`conversation:${game.conversationId}`)
    .emit('game:ended', {
      conversationId: game.conversationId,
      game: serialized,
    });
  emitGameState(io, game);

  // Ghi MongoDB lần thứ 2 (cập nhật đúng thẻ tin nhắn game ban đầu, không spam tin mới)
  await persistFinishedGameMessage(io, game);

  // Giữ kết quả trên RAM ngắn hạn (2 phút) để người xem kịp đọc, sau đó dọn sạch chống rò rỉ RAM
  const cleanupTimer = setTimeout(() => {
    activeGames.delete(game.gameId);
    const set = conversationGames.get(game.conversationId);
    if (set) {
      set.delete(game.gameId);
      if (set.size === 0) conversationGames.delete(game.conversationId);
    }
  }, 2 * 60_000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  return game;
}

function getActiveWordChainPlayers(game) {
  return game.players.filter((p) => !p.eliminated);
}

function advanceWordChainTurn(io, game) {
  const alive = getActiveWordChainPlayers(game);
  if (alive.length <= 1) {
    const winner = alive[0] || null;
    finishGame(io, game, {
      status: 'finished',
      winnerId: winner?.userId || null,
      winnerName: winner?.displayName || '',
      isDraw: !winner,
      endReason: winner
        ? `${winner.displayName} là người trụ lại cuối cùng!`
        : 'Trò chơi kết thúc.',
    });
    return;
  }

  const currentIdx = alive.findIndex((p) => p.userId === game.currentTurnUserId);
  const nextPlayer = alive[(currentIdx + 1) % alive.length];
  game.currentTurnUserId = nextPlayer.userId;
  game.wrongAttemptsInTurn = 0;
  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

function eliminateWordChainPlayer(io, game, targetUserId, reason) {
  if (!game || game.isFinalized || game.status !== 'playing') return;
  const player = game.players.find((p) => p.userId === targetUserId && !p.eliminated);
  if (!player) return;

  const wasCurrentTurn = game.currentTurnUserId === targetUserId;
  const aliveBefore = getActiveWordChainPlayers(game);
  const oldIdx = aliveBefore.findIndex((p) => p.userId === targetUserId);
  player.eliminated = true;

  const aliveAfter = getActiveWordChainPlayers(game);
  if (aliveAfter.length <= 1) {
    const winner = aliveAfter[0] || null;
    finishGame(io, game, {
      status: 'finished',
      winnerId: winner?.userId || null,
      winnerName: winner?.displayName || '',
      isDraw: !winner,
      endReason: reason || `${player.displayName} đã bị loại.`,
    });
    return;
  }

  if (wasCurrentTurn) {
    const nextPlayer = aliveAfter[oldIdx % aliveAfter.length];
    game.currentTurnUserId = nextPlayer.userId;
    game.wrongAttemptsInTurn = 0;
    scheduleTurnTimer(io, game);
  }
  emitGameState(io, game);
}

function scheduleTurnTimer(io, game) {
  if (game.turnTimer) {
    clearTimeout(game.turnTimer);
    game.turnTimer = null;
  }
  if (game.isFinalized || game.status !== 'playing') return;

  const timeoutMs =
    game.gameType === 'caro' ? getCaroTurnTimeoutMs() : getWordTurnTimeoutMs();
  game.turnDurationMs = timeoutMs;
  game.turnDeadlineAt = Date.now() + timeoutMs;

  game.turnTimer = setTimeout(() => {
    if (game.isFinalized || game.status !== 'playing') return;
    const timedOutUserId = game.currentTurnUserId;
    const timedOutPlayer = game.players.find((p) => p.userId === timedOutUserId);

    if (game.gameType === 'caro') {
      const winner = game.players.find((p) => p.userId !== timedOutUserId) || null;
      finishGame(io, game, {
        status: 'finished',
        winnerId: winner?.userId || null,
        winnerName: winner?.displayName || '',
        endReason: `${timedOutPlayer?.displayName || 'Đối thủ'} hết thời gian suy nghĩ (${Math.round(
          timeoutMs / 1000
        )}s).`,
      });
    } else {
      eliminateWordChainPlayer(
        io,
        game,
        timedOutUserId,
        `${timedOutPlayer?.displayName || 'Người chơi'} hết thời gian nối từ (${Math.round(
          timeoutMs / 1000
        )}s).`
      );
    }
  }, timeoutMs);
  if (typeof game.turnTimer.unref === 'function') game.turnTimer.unref();
}

function startPlayingGame(io, game) {
  if (!game || game.isFinalized || game.status !== 'waiting') return;
  if (game.lobbyTimer) {
    clearTimeout(game.lobbyTimer);
    game.lobbyTimer = null;
  }
  if (game.expireTimer) {
    clearTimeout(game.expireTimer);
    game.expireTimer = null;
  }
  game.lobbyDeadlineAt = null;
  game.status = 'playing';
  game.startedAt = Date.now();

  if (game.gameType === 'caro') {
    game.board = createEmptyBoard();
    game.currentTurnUserId = game.players[0].userId;
  } else {
    const starter = getRandomStarterWord();
    const normStarter = normalizeVietnamesePhrase(starter);
    game.currentWord = starter;
    game.usedWords = new Set([normStarter]);
    game.wordHistory = [
      {
        word: starter,
        userId: null,
        displayName: 'Hệ thống',
        createdAt: Date.now(),
      },
    ];
    game.currentTurnUserId = game.players[0].userId;
    game.wrongAttemptsInTurn = 0;
  }

  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

async function verifyConversationMember(conversationId, userId) {
  if (!isValidObjectId(conversationId)) return null;
  const conv = await Conversation.findOne({
    _id: conversationId,
    members: userId,
  })
    .select('_id type name members')
    .lean();
  return conv;
}

export function handleUserReconnectToGame(io, socket, userId) {
  const uidStr = String(userId);
  for (const game of activeGames.values()) {
    if (game.isFinalized) continue;
    const player = game.players.find((p) => p.userId === uidStr);
    if (!player) continue;

    socket.join(`game:${game.gameId}`);
    player.disconnected = false;
    const key = `${game.gameId}:${uidStr}`;
    if (disconnectTimers.has(key)) {
      clearTimeout(disconnectTimers.get(key));
      disconnectTimers.delete(key);
    }
    emitGameState(io, game);
  }
}

export function handleUserDisconnectFromGame(io, userId) {
  const uidStr = String(userId);
  const graceMs = getDisconnectForfeitMs();

  for (const game of activeGames.values()) {
    if (game.isFinalized || game.status !== 'playing') continue;
    const player = game.players.find((p) => p.userId === uidStr && !p.eliminated);
    if (!player) continue;

    player.disconnected = true;
    emitGameState(io, game);

    const key = `${game.gameId}:${uidStr}`;
    if (disconnectTimers.has(key)) {
      clearTimeout(disconnectTimers.get(key));
    }

    const timer = setTimeout(() => {
      disconnectTimers.delete(key);
      if (game.isFinalized || game.status !== 'playing' || !player.disconnected) return;

      if (game.gameType === 'caro') {
        const opponent = game.players.find((p) => p.userId !== uidStr) || null;
        finishGame(io, game, {
          status: 'finished',
          winnerId: opponent?.userId || null,
          winnerName: opponent?.displayName || '',
          endReason: `${player.displayName} mất kết nối quá ${Math.round(graceMs / 1000)} giây.`,
        });
      } else {
        eliminateWordChainPlayer(
          io,
          game,
          uidStr,
          `${player.displayName} mất kết nối quá ${Math.round(graceMs / 1000)} giây.`
        );
      }
    }, graceMs);
    if (typeof timer.unref === 'function') timer.unref();
    disconnectTimers.set(key, timer);
  }
}

export function registerGameHandlers(io, socket, userId) {
  const uidStr = String(userId);

  // Khi user kết nối lại, tự hủy đồng hồ xử thua mất kết nối (nếu có)
  handleUserReconnectToGame(io, socket, uidStr);

  // 1. Lấy danh sách game đang mở trong 1 cuộc trò chuyện
  socket.on('game:get-active', async ({ conversationId } = {}, callback) => {
    try {
      const conv = await verifyConversationMember(conversationId, uidStr);
      if (!conv) {
        return callback?.({
          success: false,
          code: 'FORBIDDEN',
          error: 'Bạn không phải thành viên cuộc trò chuyện này.',
        });
      }
      const games = getActiveGamesListForConversation(conversationId);
      return callback?.({ success: true, games });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Lỗi tải danh sách game.' });
    }
  });

  // 2. Lấy trạng thái chi tiết 1 ván game & vào phòng theo dõi (cho cả người chơi lẫn người xem)
  socket.on('game:get-state', async ({ gameId } = {}, callback) => {
    try {
      const game = activeGames.get(String(gameId || ''));
      if (!game) {
        return callback?.({
          success: false,
          code: 'GAME_NOT_FOUND',
          error: 'Ván game đã kết thúc hoặc không còn tồn tại.',
        });
      }
      const conv = await verifyConversationMember(game.conversationId, uidStr);
      if (!conv) {
        return callback?.({
          success: false,
          code: 'FORBIDDEN',
          error: 'Bạn không có quyền truy cập ván game này.',
        });
      }
      socket.join(`game:${game.gameId}`);
      return callback?.({ success: true, game: serializeGameState(game) });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Lỗi tải trạng thái game.' });
    }
  });

  // 3. Tạo ván game mới trong cuộc trò chuyện (Ghi MongoDB lần #1)
  socket.on('game:create', async ({ conversationId, gameType } = {}, callback) => {
    try {
      if (gameType !== 'caro' && gameType !== 'word_chain') {
        return callback?.({
          success: false,
          code: 'INVALID_GAME_TYPE',
          error: 'Loại trò chơi không hợp lệ (chỉ hỗ trợ caro hoặc word_chain).',
        });
      }

      const conv = await verifyConversationMember(conversationId, uidStr);
      if (!conv) {
        return callback?.({
          success: false,
          code: 'FORBIDDEN',
          error: 'Bạn không có quyền tạo trò chơi trong cuộc trò chuyện này.',
        });
      }

      const convIdStr = conv._id.toString();
      // Hạn chế spam: mỗi cuộc trò chuyện chỉ có tối đa 1 ván đang chờ/đang chơi cho mỗi loại game
      const existingList = getActiveGamesListForConversation(convIdStr);
      const duplicateSameType = existingList.find((g) => g.gameType === gameType);
      if (duplicateSameType) {
        socket.join(`game:${duplicateSameType.gameId}`);
        return callback?.({
          success: true,
          existing: true,
          game: duplicateSameType,
        });
      }

      const gameId = `game_${gameType}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const hostDisplayName = socket.user.displayName || socket.user.username || 'Người chơi';
      const maxPlayers =
        gameType === 'caro' ? 2 : Math.min(WORD_CHAIN_MAX_PLAYERS, Math.max(2, conv.members.length));

      const game = {
        gameId,
        conversationId: convIdStr,
        messageId: null,
        gameType,
        status: 'waiting',
        hostId: uidStr,
        hostName: hostDisplayName,
        players: [
          {
            userId: uidStr,
            username: socket.user.username || '',
            displayName: hostDisplayName,
            avatarUrl: socket.user.avatarUrl || '',
            symbol: gameType === 'caro' ? 'X' : '',
            eliminated: false,
            disconnected: false,
          },
        ],
        maxPlayers,
        currentTurnUserId: null,
        turnDeadlineAt: null,
        turnDurationMs:
          gameType === 'caro' ? getCaroTurnTimeoutMs() : getWordTurnTimeoutMs(),
        lobbyDeadlineAt: null,
        board: gameType === 'caro' ? createEmptyBoard() : null,
        lastMove: null,
        winningCells: null,
        movesCount: 0,
        currentWord: '',
        usedWords: new Set(),
        wordHistory: [],
        wrongAttemptsInTurn: 0,
        winnerId: null,
        winnerName: '',
        isDraw: false,
        endReason: '',
        startedAt: Date.now(),
        endedAt: null,
        isFinalized: false,
        turnTimer: null,
        lobbyTimer: null,
        expireTimer: null,
      };

      // Tự động hủy phòng chờ nếu quá lâu không có ai tham gia (chống rác RAM)
      game.expireTimer = setTimeout(() => {
        if (!game.isFinalized && game.status === 'waiting') {
          if (game.gameType === 'word_chain' && game.players.length >= 2) {
            startPlayingGame(io, game);
          } else {
            finishGame(io, game, {
              status: 'cancelled',
              endReason: 'Hết thời gian chờ người chơi tham gia.',
            });
          }
        }
      }, getLobbyExpireMs());
      if (typeof game.expireTimer.unref === 'function') game.expireTimer.unref();

      activeGames.set(gameId, game);
      if (!conversationGames.has(convIdStr)) {
        conversationGames.set(convIdStr, new Set());
      }
      conversationGames.get(convIdStr).add(gameId);

      socket.join(`game:${gameId}`);

      // Ghi MongoDB lần #1: tạo thẻ tin nhắn GameMessageCard trong cuộc trò chuyện
      const msg = await Message.create({
        conversationId: conv._id,
        senderId: socket.user._id,
        content: buildGameSummaryContent(game),
        type: 'game',
        gameInfo: buildGameInfoForDb(game),
        readBy: [{ userId: socket.user._id, readAt: new Date() }],
      });
      game.messageId = msg._id;

      await Conversation.findByIdAndUpdate(conv._id, {
        lastMessageId: msg._id,
        lastMessageAt: msg.createdAt,
      });

      const populatedMsg = await Message.findById(msg._id)
        .populate('senderId', 'username displayName avatarUrl')
        .populate('gameInfo.hostId', 'username displayName avatarUrl');

      if (populatedMsg) {
        let msgTarget = io.to(`conversation:${convIdStr}`);
        for (const mId of conv.members || []) {
          msgTarget = msgTarget.to(`user:${mId.toString()}`);
        }
        msgTarget.emit('message:new', {
          conversationId: convIdStr,
          message: populatedMsg,
        });

        for (const mId of conv.members || []) {
          io.to(`user:${mId.toString()}`).emit('conversation:updated', {
            conversationId: convIdStr,
            lastMessageId: populatedMsg,
            lastMessageAt: populatedMsg.createdAt,
            senderId: uidStr,
          });
        }
      }

      emitGameState(io, game);
      return callback?.({ success: true, game: serializeGameState(game) });
    } catch (err) {
      console.error('[Socket game:create Error]', err);
      return callback?.({ success: false, error: 'Không thể tạo ván game mới.' });
    }
  });

  // 4. Tham gia ván game
  socket.on('game:join', async ({ gameId } = {}, callback) => {
    try {
      const game = activeGames.get(String(gameId || ''));
      if (!game || game.isFinalized) {
        return callback?.({
          success: false,
          code: 'GAME_NOT_FOUND',
          error: 'Ván game đã kết thúc hoặc không tồn tại.',
        });
      }

      const conv = await verifyConversationMember(game.conversationId, uidStr);
      if (!conv) {
        return callback?.({
          success: false,
          code: 'FORBIDDEN',
          error: 'Bạn không phải thành viên cuộc trò chuyện này.',
        });
      }

      socket.join(`game:${game.gameId}`);

      const alreadyIn = game.players.some((p) => p.userId === uidStr);
      if (alreadyIn) {
        return callback?.({ success: true, role: 'player', game: serializeGameState(game) });
      }

      // Nếu ván đã bắt đầu hoặc đủ người -> cho vào chế độ xem trực tiếp (spectator)
      if (game.status !== 'waiting' || game.players.length >= game.maxPlayers) {
        return callback?.({ success: true, role: 'spectator', game: serializeGameState(game) });
      }

      const displayName = socket.user.displayName || socket.user.username || 'Người chơi';
      game.players.push({
        userId: uidStr,
        username: socket.user.username || '',
        displayName,
        avatarUrl: socket.user.avatarUrl || '',
        symbol: game.gameType === 'caro' ? 'O' : '',
        eliminated: false,
        disconnected: false,
      });

      if (game.gameType === 'caro' && game.players.length === 2) {
        // Cờ Caro đủ 2 người -> bắt đầu ván đấu ngay lập tức
        startPlayingGame(io, game);
      } else if (game.gameType === 'word_chain') {
        if (game.players.length >= game.maxPlayers) {
          startPlayingGame(io, game);
        } else if (game.players.length >= 2 && !game.lobbyTimer) {
          // Đủ tối thiểu 2 người -> đếm ngược 30 giây tự bắt đầu (chủ phòng có thể bấm Bắt đầu ngay)
          const waitMs = getLobbyAutoStartMs();
          game.lobbyDeadlineAt = Date.now() + waitMs;
          game.lobbyTimer = setTimeout(() => {
            if (!game.isFinalized && game.status === 'waiting' && game.players.length >= 2) {
              startPlayingGame(io, game);
            }
          }, waitMs);
          if (typeof game.lobbyTimer.unref === 'function') game.lobbyTimer.unref();
          emitGameState(io, game);
        } else {
          emitGameState(io, game);
        }
      }

      return callback?.({ success: true, role: 'player', game: serializeGameState(game) });
    } catch (err) {
      console.error('[Socket game:join Error]', err);
      return callback?.({ success: false, error: 'Không thể tham gia ván game.' });
    }
  });

  // 5. Chủ phòng bấm "Bắt đầu ngay" cho Nối Từ (khi đã có >= 2 người)
  socket.on('game:start', async ({ gameId } = {}, callback) => {
    try {
      const game = activeGames.get(String(gameId || ''));
      if (!game || game.isFinalized) {
        return callback?.({ success: false, error: 'Ván game không tồn tại.' });
      }
      if (game.hostId !== uidStr) {
        return callback?.({
          success: false,
          code: 'FORBIDDEN',
          error: 'Chỉ người tạo phòng mới có thể bắt đầu sớm.',
        });
      }
      if (game.status !== 'waiting') {
        return callback?.({ success: true, game: serializeGameState(game) });
      }
      if (game.players.length < 2) {
        return callback?.({
          success: false,
          code: 'NOT_ENOUGH_PLAYERS',
          error: 'Cần ít nhất 2 người chơi để bắt đầu.',
        });
      }

      startPlayingGame(io, game);
      return callback?.({ success: true, game: serializeGameState(game) });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Không thể bắt đầu ván đấu.' });
    }
  });

  // 6. Thực hiện nước đi (Cờ Caro: { row, col } | Nối Từ: { word })
  socket.on('game:move', async (payload = {}, callback) => {
    try {
      const { gameId } = payload;
      const game = activeGames.get(String(gameId || ''));
      if (!game || game.isFinalized || game.status !== 'playing') {
        return callback?.({
          success: false,
          code: 'GAME_NOT_PLAYING',
          error: 'Ván đấu không còn ở trạng thái đang chơi.',
        });
      }

      const conv = await verifyConversationMember(game.conversationId, uidStr);
      if (!conv) {
        return callback?.({
          success: false,
          code: 'FORBIDDEN',
          error: 'Bạn không phải thành viên cuộc trò chuyện này.',
        });
      }

      const player = game.players.find((p) => p.userId === uidStr && !p.eliminated);
      if (!player) {
        return callback?.({
          success: false,
          code: 'NOT_A_PLAYER',
          error: 'Bạn không phải người chơi đang tham gia ván này.',
        });
      }

      if (game.currentTurnUserId !== uidStr) {
        return callback?.({
          success: false,
          code: 'NOT_YOUR_TURN',
          error: 'Chưa tới lượt đi của bạn.',
        });
      }

      if (game.gameType === 'caro') {
        const row = Number(payload.row);
        const col = Number(payload.col);
        if (
          !Number.isInteger(row) ||
          !Number.isInteger(col) ||
          row < 0 ||
          row >= CARO_BOARD_SIZE ||
          col < 0 ||
          col >= CARO_BOARD_SIZE
        ) {
          return callback?.({ success: false, code: 'INVALID_CELL', error: 'Vị trí ô cờ không hợp lệ.' });
        }
        if (game.board[row][col] !== null) {
          return callback?.({
            success: false,
            code: 'CELL_OCCUPIED',
            error: 'Ô này đã có quân cờ rồi.',
          });
        }

        game.board[row][col] = player.symbol;
        game.movesCount += 1;
        game.lastMove = { row, col, symbol: player.symbol, userId: uidStr };

        const winCells = checkCaroWinner(game.board, row, col, player.symbol);
        if (winCells) {
          game.winningCells = winCells;
          await finishGame(io, game, {
            status: 'finished',
            winnerId: player.userId,
            winnerName: player.displayName,
            endReason: `${player.displayName} (${player.symbol}) thắng với 5 quân liên tiếp!`,
          });
          return callback?.({ success: true, game: serializeGameState(game) });
        }

        if (game.movesCount >= CARO_BOARD_SIZE * CARO_BOARD_SIZE) {
          await finishGame(io, game, {
            status: 'finished',
            isDraw: true,
            endReason: 'Bàn cờ đã kín — Hai bên hòa nhau!',
          });
          return callback?.({ success: true, game: serializeGameState(game) });
        }

        const nextPlayer = game.players.find((p) => p.userId !== uidStr);
        game.currentTurnUserId = nextPlayer.userId;
        scheduleTurnTimer(io, game);
        emitGameState(io, game);
        return callback?.({ success: true, game: serializeGameState(game) });
      }

      // Trò chơi Nối Từ Tiếng Việt
      const validation = validateWordChainMove(payload.word, game.currentWord, game.usedWords);
      if (!validation.valid) {
        game.wrongAttemptsInTurn += 1;
        if (game.wrongAttemptsInTurn >= WORD_CHAIN_MAX_WRONG_ATTEMPTS) {
          eliminateWordChainPlayer(
            io,
            game,
            uidStr,
            `${player.displayName} nhập sai quá ${WORD_CHAIN_MAX_WRONG_ATTEMPTS} lần trong lượt.`
          );
          return callback?.({
            success: false,
            code: 'ELIMINATED_WRONG_ATTEMPTS',
            error: `${validation.reason} (Đã sai ${WORD_CHAIN_MAX_WRONG_ATTEMPTS}/${WORD_CHAIN_MAX_WRONG_ATTEMPTS} lần — bạn bị loại!)`,
            game: serializeGameState(game),
          });
        }
        emitGameState(io, game);
        return callback?.({
          success: false,
          code: 'INVALID_WORD',
          error: `${validation.reason} (Còn ${WORD_CHAIN_MAX_WRONG_ATTEMPTS - game.wrongAttemptsInTurn} lần thử)`,
          wrongAttemptsInTurn: game.wrongAttemptsInTurn,
        });
      }

      game.usedWords.add(validation.normalized);
      game.currentWord = validation.displayWord;
      game.movesCount += 1;
      game.wordHistory.push({
        word: validation.displayWord,
        userId: player.userId,
        displayName: player.displayName,
        createdAt: Date.now(),
      });
      // Giới hạn lịch sử hiển thị 120 từ gần nhất trên RAM
      if (game.wordHistory.length > 120) {
        game.wordHistory = game.wordHistory.slice(-120);
      }

      // Kiểm tra "từ bí" (không còn từ nào hợp lệ trong từ điển để nối tiếp) -> người vừa đi thắng tuyệt đối
      const nextRequiredSyl = validation.syllables?.[1];
      if (nextRequiredSyl && !findValidNextWord(nextRequiredSyl, game.usedWords)) {
        await finishGame(io, game, {
          status: 'finished',
          winnerId: player.userId,
          winnerName: player.displayName,
          endReason: `Không còn từ nào trong từ điển bắt đầu bằng "${nextRequiredSyl}" — ${player.displayName} thắng tuyệt đối!`,
        });
        return callback?.({ success: true, game: serializeGameState(game) });
      }

      advanceWordChainTurn(io, game);
      return callback?.({ success: true, game: serializeGameState(game) });
    } catch (err) {
      console.error('[Socket game:move Error]', err);
      return callback?.({ success: false, error: 'Không thể xử lý nước đi.' });
    }
  });

  // 7. Đầu hàng / Xin thua
  socket.on('game:surrender', async ({ gameId } = {}, callback) => {
    try {
      const game = activeGames.get(String(gameId || ''));
      if (!game || game.isFinalized) {
        return callback?.({ success: false, error: 'Ván game không còn hoạt động.' });
      }
      const player = game.players.find((p) => p.userId === uidStr && !p.eliminated);
      if (!player) {
        return callback?.({ success: false, error: 'Bạn không phải người chơi trong ván này.' });
      }

      if (game.status === 'waiting') {
        if (game.hostId === uidStr) {
          await finishGame(io, game, {
            status: 'cancelled',
            endReason: `${player.displayName} đã hủy phòng chờ.`,
          });
        } else {
          game.players = game.players.filter((p) => p.userId !== uidStr);
          emitGameState(io, game);
        }
        return callback?.({ success: true });
      }

      if (game.gameType === 'caro') {
        const winner = game.players.find((p) => p.userId !== uidStr) || null;
        await finishGame(io, game, {
          status: 'finished',
          winnerId: winner?.userId || null,
          winnerName: winner?.displayName || '',
          endReason: `${player.displayName} đã xin thua.`,
        });
      } else {
        eliminateWordChainPlayer(io, game, uidStr, `${player.displayName} đã xin dừng cuộc chơi.`);
      }

      return callback?.({ success: true });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Không thể xin thua.' });
    }
  });

  // 8. Rời phòng chờ / rời chế độ xem
  socket.on('game:leave', async ({ gameId } = {}, callback) => {
    try {
      const game = activeGames.get(String(gameId || ''));
      if (!game) return callback?.({ success: true });
      socket.leave(`game:${game.gameId}`);

      if (game.status === 'waiting') {
        const isPlayer = game.players.some((p) => p.userId === uidStr);
        if (isPlayer) {
          if (game.hostId === uidStr) {
            await finishGame(io, game, {
              status: 'cancelled',
              endReason: `${game.hostName} đã đóng phòng chờ.`,
            });
          } else {
            game.players = game.players.filter((p) => p.userId !== uidStr);
            if (game.players.length < 2 && game.lobbyTimer) {
              clearTimeout(game.lobbyTimer);
              game.lobbyTimer = null;
              game.lobbyDeadlineAt = null;
            }
            emitGameState(io, game);
          }
        }
      }
      return callback?.({ success: true });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Lỗi rời phòng game.' });
    }
  });
}
