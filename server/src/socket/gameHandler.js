import crypto from 'node:crypto';
import { Chess } from 'chess.js';
import { Conversation } from '../models/Conversation.js';
import { Message } from '../models/Message.js';
import { isValidObjectId } from '../middleware/validate.js';
import {
  getRandomStarterWord,
  normalizeVietnamesePhrase,
  validateWordChainMove,
  findValidNextWord,
} from '../utils/wordChainDict.js';
import {
  DEFAULT_WHEEL_OPTIONS,
  pickRandomDrawWord,
  pickRandomSpyPair,
  maskDrawWordHint,
  normalizeGuessText,
  generateRandom4DigitSecret,
  validate4DigitCode,
  evaluateBullsAndCows,
} from '../utils/gameDatasets.js';

export const CARO_BOARD_SIZE = 15;
export const WORD_CHAIN_MAX_PLAYERS = 6;
export const WORD_CHAIN_MAX_WRONG_ATTEMPTS = 3;

export const SUPPORTED_GAME_TYPES = new Set([
  'caro',
  'word_chain',
  'draw_guess',
  'who_is_spy',
  'lucky_wheel',
  'bulls_cows',
  'rps',
  'chess',
]);

const GAME_TITLES = {
  caro: 'Cờ Caro 15×15',
  word_chain: 'Nối Từ Tiếng Việt',
  draw_guess: 'Vẽ Hình Đoán Chữ',
  who_is_spy: 'Ai Là Gián Điệp',
  lucky_wheel: 'Vòng Quay May Mắn',
  bulls_cows: 'Đoán Số Bí Mật',
  rps: 'Oẳn Tù Tì',
  chess: 'Cờ Vua',
};

const getCaroTurnTimeoutMs = () => Number(process.env.GAME_CARO_TURN_MS) || 30_000;
const getWordTurnTimeoutMs = () => Number(process.env.GAME_WORD_TURN_MS) || 20_000;
const getDrawRoundMs = () => Number(process.env.GAME_DRAW_ROUND_MS) || 60_000;
const getSpyDescribeMs = () => Number(process.env.GAME_SPY_DESCRIBE_MS) || 25_000;
const getSpyVoteMs = () => Number(process.env.GAME_SPY_VOTE_MS) || 20_000;
const getBullsSetupMs = () => Number(process.env.GAME_BC_SETUP_MS) || 20_000;
const getBullsTurnMs = () => Number(process.env.GAME_BC_TURN_MS) || 25_000;
const getRpsRoundMs = () => Number(process.env.GAME_RPS_ROUND_MS) || 10_000;
const getRpsRevealMs = () => Number(process.env.GAME_RPS_REVEAL_MS) || 2_200;
const getChessTurnMs = () => Number(process.env.GAME_CHESS_TURN_MS) || 45_000;
const getLobbyAutoStartMs = () => Number(process.env.GAME_LOBBY_WAIT_MS) || 30_000;
const getLobbyExpireMs = () => Number(process.env.GAME_LOBBY_EXPIRE_MS) || 5 * 60_000;
const getDisconnectForfeitMs = () => Number(process.env.GAME_DISCONNECT_MS) || 30_000;

// Toàn bộ trạng thái ván đấu đang chạy lưu trên RAM (tiết kiệm tối đa MongoDB Atlas & nhẹ cho Render Free)
const activeGames = new Map(); // gameId -> GameRuntime
const conversationGames = new Map(); // conversationId -> Set<gameId>
const disconnectTimers = new Map(); // `${gameId}:${userId}` -> Timeout

function createEmptyBoard() {
  return Array.from({ length: CARO_BOARD_SIZE }, () => Array(CARO_BOARD_SIZE).fill(null));
}

function checkCaroWinner(board, row, col, symbol) {
  const directions = [
    [0, 1],
    [1, 0],
    [1, 1],
    [1, -1],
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
    if (cells.length >= 5) return cells.slice(0, 5);
  }
  return null;
}

function buildGameSummaryContent(game) {
  const title = GAME_TITLES[game.gameType] || 'Mini-Game';
  if (game.status === 'waiting') {
    return `🎮 ${game.hostName} đã tạo ván ${title}`;
  }
  if (game.status === 'playing') {
    return `🎮 Ván ${title} đang diễn ra (${game.players.length} người chơi)`;
  }
  if (game.status === 'cancelled') {
    return `🎮 Ván ${title} đã hủy`;
  }
  if (game.summaryText) {
    return game.summaryText;
  }
  if (game.isDraw) {
    return `🤝 Ván ${title} hòa nhau`;
  }
  if (game.winnerName) {
    if (game.gameType === 'caro') {
      return `🏆 ${game.winnerName} đã thắng ván ${title} • ${game.movesCount} nước đi`;
    }
    if (game.gameType === 'word_chain') {
      return `🏆 ${game.winnerName} đã thắng ván ${title} • ${game.wordHistory?.length || 0} từ`;
    }
    return `🏆 ${game.winnerName} đã thắng ván ${title}`;
  }
  return `🎮 Ván ${title} đã kết thúc`;
}

/**
 * CHỈ lưu metadata tóm tắt cực gọn vào MongoDB — TUYỆT ĐỐI KHÔNG lưu nét vẽ, FEN, từ khóa bí mật hay dãy số bí mật.
 */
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
    summaryText: game.summaryText || buildGameSummaryContent(game),
    movesCount: game.movesCount || 0,
    wordsCount: game.wordHistory?.length || 0,
    startedAt: new Date(game.startedAt),
    endedAt: game.endedAt ? new Date(game.endedAt) : null,
  };
}

/**
 * Tạo snapshot trạng thái an toàn riêng cho từng người xem (`viewerUserId`).
 * Chống lộ dữ liệu bí mật (từ khóa Gián điệp, từ khóa Vẽ hình, số bí mật Bulls & Cows, bài Oẳn Tù Tì).
 */
function serializeGameStateForUser(game, viewerUserId = null) {
  if (!game) return null;
  const viewerStr = viewerUserId ? String(viewerUserId) : '';
  const isFinished = game.status === 'finished' || game.status === 'cancelled';

  const base = {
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
      score: p.score || 0,
      eliminated: Boolean(p.eliminated),
      disconnected: Boolean(p.disconnected),
    })),
    minPlayers: game.minPlayers || 2,
    maxPlayers: game.maxPlayers || 2,
    currentTurnUserId: game.currentTurnUserId || null,
    turnDeadlineAt: game.turnDeadlineAt || null,
    turnDurationMs: game.turnDurationMs || 30_000,
    lobbyDeadlineAt: game.lobbyDeadlineAt || null,
    movesCount: game.movesCount || 0,
    winnerId: game.winnerId || null,
    winnerName: game.winnerName || '',
    isDraw: Boolean(game.isDraw),
    endReason: game.endReason || '',
    summaryText: game.summaryText || '',
    startedAt: game.startedAt,
    endedAt: game.endedAt || null,
  };

  if (game.gameType === 'caro') {
    base.board = game.board;
    base.lastMove = game.lastMove;
    base.winningCells = game.winningCells;
  } else if (game.gameType === 'word_chain') {
    base.currentWord = game.currentWord;
    base.wordHistory = game.wordHistory;
    base.wrongAttemptsInTurn = game.wrongAttemptsInTurn || 0;
    base.maxWrongAttempts = WORD_CHAIN_MAX_WRONG_ATTEMPTS;
  } else if (game.gameType === 'draw_guess') {
    const isDrawer = viewerStr && viewerStr === game.drawerId;
    base.roundIndex = game.roundIndex || 0;
    base.totalRounds = game.players.length;
    base.drawerId = game.drawerId || null;
    base.wordHint = game.drawSecretWord ? maskDrawWordHint(game.drawSecretWord) : '';
    // CHỈ họa sĩ (hoặc khi ván đã kết thúc) mới thấy từ khóa bí mật
    base.secretWord = isDrawer || isFinished ? game.drawSecretWord || '' : null;
    base.guessedUserIds = Array.from(game.guessedUserIds || []);
    base.guessFeed = game.guessFeed || [];
    base.strokes = game.strokes || [];
  } else if (game.gameType === 'who_is_spy') {
    const me = game.players.find((p) => p.userId === viewerStr);
    base.spyPhase = game.spyPhase || 'waiting'; // 'waiting' | 'describe' | 'vote' | 'finished'
    base.spyRound = game.spyRound || 1;
    // Mỗi người CHỈ thấy từ khóa của riêng mình; khán giả không thấy gì
    base.mySecretWord = me
      ? viewerStr === game.spyUserId
        ? game.spyWord
        : game.civilianWord
      : null;
    base.descriptions = game.descriptions || [];
    base.votedUserIds = Object.keys(game.votes || {});
    base.myVoteTargetId = viewerStr ? game.votes?.[viewerStr] || null : null;
    // Chỉ tiết lộ Gián điệp & 2 từ khóa khi ván đã kết thúc
    if (isFinished) {
      base.revealedSpyId = game.spyUserId;
      base.revealedCivilianWord = game.civilianWord;
      base.revealedSpyWord = game.spyWord;
    }
  } else if (game.gameType === 'lucky_wheel') {
    base.wheelOptions = game.wheelOptions || [];
    base.wheelSpinning = Boolean(game.wheelSpinning);
    base.wheelTargetAngle = game.wheelTargetAngle || 0;
    base.wheelWinnerIndex =
      typeof game.wheelWinnerIndex === 'number' ? game.wheelWinnerIndex : null;
    base.wheelWinnerText = game.wheelWinnerText || '';
    base.wheelSpinSeq = game.wheelSpinSeq || 0;
  } else if (game.gameType === 'bulls_cows') {
    base.bcPhase = game.bcPhase || 'waiting'; // 'waiting' | 'setup' | 'playing' | 'finished'
    base.mySecretCode = viewerStr ? game.bcSecrets?.[viewerStr] || '' : '';
    base.secretReadyUserIds = Object.keys(game.bcSecrets || {});
    base.guessHistory = game.bcHistory || [];
    if (isFinished) {
      base.revealedSecrets = { ...(game.bcSecrets || {}) };
    }
  } else if (game.gameType === 'rps') {
    base.bestOf = game.bestOf || 3;
    base.targetWins = game.targetWins || 2;
    base.rpsRound = game.rpsRound || 1;
    base.rpsPhase = game.rpsPhase || 'waiting'; // 'waiting' | 'choosing' | 'reveal' | 'finished'
    base.rpsScores = { ...(game.rpsScores || {}) };
    base.myChoice = viewerStr ? game.rpsChoices?.[viewerStr] || null : null;
    const otherPlayer = game.players.find((p) => p.userId !== viewerStr);
    base.opponentChosen = Boolean(otherPlayer && game.rpsChoices?.[otherPlayer.userId]);
    // CHỈ mở lựa chọn cả 2 bên khi đã sang phase reveal hoặc finished
    base.revealedChoices =
      game.rpsPhase === 'reveal' || isFinished ? { ...(game.rpsChoices || {}) } : null;
    base.lastRoundOutcome = game.lastRoundOutcome || null;
  } else if (game.gameType === 'chess') {
    base.fen = game.chess ? game.chess.fen() : '';
    base.turnColor = game.chess ? game.chess.turn() : 'w';
    base.inCheck = game.chess ? game.chess.inCheck() : false;
    base.lastMove = game.lastMove || null;
    base.drawOfferBy = game.drawOfferBy || null;
  }

  return base;
}

function clearGameTimers(game) {
  if (!game) return;
  for (const key of ['turnTimer', 'lobbyTimer', 'expireTimer', 'phaseTimer']) {
    if (game[key]) {
      clearTimeout(game[key]);
      game[key] = null;
    }
  }
  for (const p of game.players) {
    const dKey = `${game.gameId}:${p.userId}`;
    if (disconnectTimers.has(dKey)) {
      clearTimeout(disconnectTimers.get(dKey));
      disconnectTimers.delete(dKey);
    }
  }
}

function getActiveGamesListForConversation(conversationId, viewerUserId = null) {
  const set = conversationGames.get(String(conversationId));
  if (!set) return [];
  const list = [];
  for (const gid of set) {
    const g = activeGames.get(gid);
    if (g && (g.status === 'waiting' || g.status === 'playing')) {
      list.push(serializeGameStateForUser(g, viewerUserId));
    }
  }
  return list;
}

/**
 * Phát state riêng tư chuẩn xác cho từng thành viên trong cuộc trò chuyện
 * (mỗi user:${memberId} nhận đúng bản serializeGameStateForUser của mình để không bao giờ lộ bí mật).
 */
function emitGameState(io, game, eventName = 'game:state') {
  if (!io || !game) return;
  const memberIds = Array.isArray(game.conversationMemberIds) && game.conversationMemberIds.length > 0
    ? game.conversationMemberIds
    : game.players.map((p) => p.userId);

  for (const memberId of memberIds) {
    io.to(`user:${memberId}`).emit(eventName, {
      conversationId: game.conversationId,
      game: serializeGameStateForUser(game, memberId),
    });
  }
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
  {
    status = 'finished',
    winnerId = null,
    winnerName = '',
    isDraw = false,
    endReason = '',
    summaryText = '',
  } = {}
) {
  if (!game || game.isFinalized) return game;
  game.isFinalized = true;
  clearGameTimers(game);

  game.status = status;
  game.winnerId = winnerId;
  game.winnerName = winnerName;
  game.isDraw = isDraw;
  game.endReason = endReason;
  game.summaryText = summaryText || buildGameSummaryContent(game);
  game.endedAt = Date.now();
  game.currentTurnUserId = null;
  game.turnDeadlineAt = null;
  game.lobbyDeadlineAt = null;
  if (game.gameType === 'who_is_spy') game.spyPhase = 'finished';
  if (game.gameType === 'bulls_cows') game.bcPhase = 'finished';
  if (game.gameType === 'rps') game.rpsPhase = 'finished';

  emitGameState(io, game, 'game:ended');
  emitGameState(io, game, 'game:state');

  await persistFinishedGameMessage(io, game);

  // Giải phóng toàn bộ dữ liệu lớn trên RAM (nét vẽ, từ điển phiên) sau 90 giây
  const cleanupTimer = setTimeout(() => {
    game.strokes = [];
    game.board = null;
    game.chess = null;
    activeGames.delete(game.gameId);
    const set = conversationGames.get(game.conversationId);
    if (set) {
      set.delete(game.gameId);
      if (set.size === 0) conversationGames.delete(game.conversationId);
    }
  }, 90_000);
  if (typeof cleanupTimer.unref === 'function') cleanupTimer.unref();

  return game;
}

// ============================================================================
// WORD CHAIN HELPERS
// ============================================================================
function getAlivePlayers(game) {
  return game.players.filter((p) => !p.eliminated);
}

function advanceWordChainTurn(io, game) {
  const alive = getAlivePlayers(game);
  if (alive.length <= 1) {
    const winner = alive[0] || null;
    finishGame(io, game, {
      status: 'finished',
      winnerId: winner?.userId || null,
      winnerName: winner?.displayName || '',
      isDraw: !winner,
      endReason: winner ? `${winner.displayName} là người trụ lại cuối cùng!` : 'Trò chơi kết thúc.',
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
  const aliveBefore = getAlivePlayers(game);
  const oldIdx = aliveBefore.findIndex((p) => p.userId === targetUserId);
  player.eliminated = true;

  const aliveAfter = getAlivePlayers(game);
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

// ============================================================================
// DRAW & GUESS HELPERS
// ============================================================================
function startDrawGuessRound(io, game, roundIdx) {
  if (!game || game.isFinalized) return;
  if (roundIdx >= game.players.length) {
    const sorted = [...game.players].sort((a, b) => (b.score || 0) - (a.score || 0));
    const top = sorted[0];
    const isTie = sorted.length >= 2 && (sorted[0].score || 0) === (sorted[1].score || 0);
    finishGame(io, game, {
      status: 'finished',
      winnerId: isTie ? null : top?.userId || null,
      winnerName: isTie ? '' : top?.displayName || '',
      isDraw: isTie,
      endReason: isTie
        ? `Hòa điểm ở vị trí dẫn đầu (${top?.score || 0} điểm)!`
        : `${top?.displayName} vô địch với ${top?.score || 0} điểm!`,
      summaryText: isTie
        ? `🎨 Vẽ Hình Đoán Chữ kết thúc hòa (${top?.score || 0} điểm)`
        : `🏆 ${top?.displayName} thắng Vẽ Hình Đoán Chữ (${top?.score || 0} điểm)`,
    });
    return;
  }

  game.roundIndex = roundIdx;
  const drawer = game.players[roundIdx];
  game.drawerId = drawer.userId;
  game.currentTurnUserId = drawer.userId;
  const word = pickRandomDrawWord(game.usedDrawWords);
  game.usedDrawWords.add(word.toLowerCase());
  game.drawSecretWord = word;
  game.guessedUserIds = new Set();
  game.strokes = [];
  game.guessFeed = [
    {
      id: `sys_${Date.now()}`,
      text: `🎨 Vòng ${roundIdx + 1}/${game.players.length}: ${drawer.displayName} đang vẽ...`,
      isSystem: true,
    },
  ];

  io.to(`game:${game.gameId}`).emit('game:draw-cleared', { gameId: game.gameId });
  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

// ============================================================================
// WHO IS THE SPY HELPERS
// ============================================================================
function startSpyDescribePhase(io, game) {
  if (!game || game.isFinalized) return;
  const alive = getAlivePlayers(game);
  game.spyPhase = 'describe';
  game.descriptions = [];
  game.votes = {};
  game.describeOrder = alive.map((p) => p.userId);
  game.describeCursor = 0;
  game.currentTurnUserId = game.describeOrder[0] || null;
  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

function startSpyVotePhase(io, game) {
  if (!game || game.isFinalized) return;
  game.spyPhase = 'vote';
  game.votes = {};
  game.currentTurnUserId = null;
  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

function advanceSpyDescribeTurn(io, game) {
  game.describeCursor += 1;
  if (game.describeCursor >= game.describeOrder.length) {
    startSpyVotePhase(io, game);
    return;
  }
  game.currentTurnUserId = game.describeOrder[game.describeCursor];
  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

function resolveSpyVoteRound(io, game) {
  if (!game || game.isFinalized || game.spyPhase !== 'vote') return;
  const tally = new Map();
  for (const targetId of Object.values(game.votes || {})) {
    tally.set(targetId, (tally.get(targetId) || 0) + 1);
  }

  let topId = null;
  let topCount = 0;
  let isTie = false;
  for (const [tid, count] of tally.entries()) {
    if (count > topCount) {
      topCount = count;
      topId = tid;
      isTie = false;
    } else if (count === topCount && count > 0) {
      isTie = true;
    }
  }

  const spyPlayer = game.players.find((p) => p.userId === game.spyUserId);

  if (topId && !isTie) {
    const eliminated = game.players.find((p) => p.userId === topId);
    if (eliminated) {
      eliminated.eliminated = true;
      if (eliminated.userId === game.spyUserId) {
        finishGame(io, game, {
          status: 'finished',
          winnerId: null,
          winnerName: 'Dân thường',
          endReason: `Đã tìm ra Gián điệp ${eliminated.displayName} (Từ: "${game.spyWord}" vs "${game.civilianWord}")!`,
          summaryText: `🕵️ Dân thường đã tìm ra Gián điệp: ${eliminated.displayName}`,
        });
        return;
      }
    }
  }

  const aliveAfter = getAlivePlayers(game);
  if (aliveAfter.length <= 2) {
    finishGame(io, game, {
      status: 'finished',
      winnerId: spyPlayer?.userId || null,
      winnerName: spyPlayer?.displayName || 'Gián điệp',
      endReason: `Gián điệp ${spyPlayer?.displayName || ''} sống sót đến cuối cùng (Từ: "${game.spyWord}" vs "${game.civilianWord}")!`,
      summaryText: `🕵️ Gián điệp ${spyPlayer?.displayName || ''} đã chiến thắng!`,
    });
    return;
  }

  game.spyRound = (game.spyRound || 1) + 1;
  startSpyDescribePhase(io, game);
}

// ============================================================================
// BULLS & COWS HELPERS
// ============================================================================
function startBullsCowsPlaying(io, game) {
  if (!game || game.isFinalized) return;
  for (const p of game.players) {
    if (!game.bcSecrets[p.userId]) {
      game.bcSecrets[p.userId] = generateRandom4DigitSecret();
    }
  }
  game.bcPhase = 'playing';
  game.currentTurnUserId = game.players[0].userId;
  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

// ============================================================================
// ROCK PAPER SCISSORS HELPERS
// ============================================================================
function startRpsChoosingRound(io, game) {
  if (!game || game.isFinalized) return;
  game.rpsPhase = 'choosing';
  game.rpsChoices = {};
  game.lastRoundOutcome = null;
  game.currentTurnUserId = null;
  scheduleTurnTimer(io, game);
  emitGameState(io, game);
}

function compareRps(c1, c2) {
  if (c1 === c2) return 0;
  if (!c1 && c2) return -1;
  if (c1 && !c2) return 1;
  if (
    (c1 === 'rock' && c2 === 'scissors') ||
    (c1 === 'scissors' && c2 === 'paper') ||
    (c1 === 'paper' && c2 === 'rock')
  ) {
    return 1;
  }
  return -1;
}

function resolveRpsRound(io, game) {
  if (!game || game.isFinalized || game.rpsPhase !== 'choosing') return;
  if (game.turnTimer) {
    clearTimeout(game.turnTimer);
    game.turnTimer = null;
  }

  const [p1, p2] = game.players;
  const c1 = game.rpsChoices[p1.userId] || null;
  const c2 = game.rpsChoices[p2.userId] || null;
  const cmp = compareRps(c1, c2);

  let roundWinnerId = null;
  let outcomeText = 'Hiệp hòa!';
  if (cmp > 0) {
    game.rpsScores[p1.userId] = (game.rpsScores[p1.userId] || 0) + 1;
    p1.score = game.rpsScores[p1.userId];
    roundWinnerId = p1.userId;
    outcomeText = `${p1.displayName} thắng hiệp ${game.rpsRound}!`;
  } else if (cmp < 0) {
    game.rpsScores[p2.userId] = (game.rpsScores[p2.userId] || 0) + 1;
    p2.score = game.rpsScores[p2.userId];
    roundWinnerId = p2.userId;
    outcomeText = `${p2.displayName} thắng hiệp ${game.rpsRound}!`;
  }

  game.rpsPhase = 'reveal';
  game.lastRoundOutcome = { round: game.rpsRound, winnerId: roundWinnerId, text: outcomeText };
  game.turnDeadlineAt = null;
  emitGameState(io, game);

  const s1 = game.rpsScores[p1.userId] || 0;
  const s2 = game.rpsScores[p2.userId] || 0;
  if (s1 >= game.targetWins || s2 >= game.targetWins) {
    const winner = s1 >= game.targetWins ? p1 : p2;
    const scoreStr = s1 >= s2 ? `${s1}-${s2}` : `${s2}-${s1}`;
    finishGame(io, game, {
      status: 'finished',
      winnerId: winner.userId,
      winnerName: winner.displayName,
      endReason: `${winner.displayName} thắng chung cuộc tỷ số ${scoreStr}!`,
      summaryText: `🏆 ${winner.displayName} thắng Oẳn Tù Tì (${scoreStr})`,
    });
    return;
  }

  game.phaseTimer = setTimeout(() => {
    if (game.isFinalized) return;
    game.rpsRound += 1;
    startRpsChoosingRound(io, game);
  }, getRpsRevealMs());
  if (typeof game.phaseTimer.unref === 'function') game.phaseTimer.unref();
}

// ============================================================================
// UNIFIED TURN / PHASE TIMER
// ============================================================================
function scheduleTurnTimer(io, game) {
  if (game.turnTimer) {
    clearTimeout(game.turnTimer);
    game.turnTimer = null;
  }
  if (game.isFinalized || game.status !== 'playing') return;

  let timeoutMs = 30_000;
  if (game.gameType === 'caro') timeoutMs = getCaroTurnTimeoutMs();
  else if (game.gameType === 'word_chain') timeoutMs = getWordTurnTimeoutMs();
  else if (game.gameType === 'draw_guess') timeoutMs = getDrawRoundMs();
  else if (game.gameType === 'who_is_spy') {
    timeoutMs = game.spyPhase === 'vote' ? getSpyVoteMs() : getSpyDescribeMs();
  } else if (game.gameType === 'bulls_cows') {
    timeoutMs = game.bcPhase === 'setup' ? getBullsSetupMs() : getBullsTurnMs();
  } else if (game.gameType === 'rps') timeoutMs = getRpsRoundMs();
  else if (game.gameType === 'chess') timeoutMs = getChessTurnMs();
  else return; // lucky_wheel không dùng timer lượt

  game.turnDurationMs = timeoutMs;
  game.turnDeadlineAt = Date.now() + timeoutMs;

  game.turnTimer = setTimeout(() => {
    if (game.isFinalized || game.status !== 'playing') return;

    if (game.gameType === 'caro') {
      const timedOutId = game.currentTurnUserId;
      const timedOutPlayer = game.players.find((p) => p.userId === timedOutId);
      const winner = game.players.find((p) => p.userId !== timedOutId) || null;
      finishGame(io, game, {
        status: 'finished',
        winnerId: winner?.userId || null,
        winnerName: winner?.displayName || '',
        endReason: `${timedOutPlayer?.displayName || 'Đối thủ'} hết thời gian suy nghĩ (${Math.round(timeoutMs / 1000)}s).`,
      });
    } else if (game.gameType === 'word_chain') {
      const timedOutId = game.currentTurnUserId;
      const timedOutPlayer = game.players.find((p) => p.userId === timedOutId);
      eliminateWordChainPlayer(
        io,
        game,
        timedOutId,
        `${timedOutPlayer?.displayName || 'Người chơi'} hết thời gian nối từ (${Math.round(timeoutMs / 1000)}s).`
      );
    } else if (game.gameType === 'draw_guess') {
      game.guessFeed.push({
        id: `timeout_${Date.now()}`,
        text: `⏰ Hết giờ! Từ khóa là "${game.drawSecretWord}".`,
        isSystem: true,
      });
      startDrawGuessRound(io, game, (game.roundIndex || 0) + 1);
    } else if (game.gameType === 'who_is_spy') {
      if (game.spyPhase === 'describe') {
        const skipped = game.players.find((p) => p.userId === game.currentTurnUserId);
        game.descriptions.push({
          userId: game.currentTurnUserId,
          displayName: skipped?.displayName || 'Người chơi',
          text: '(Bỏ qua lượt do hết giờ)',
        });
        advanceSpyDescribeTurn(io, game);
      } else if (game.spyPhase === 'vote') {
        resolveSpyVoteRound(io, game);
      }
    } else if (game.gameType === 'bulls_cows') {
      if (game.bcPhase === 'setup') {
        startBullsCowsPlaying(io, game);
      } else {
        const timedOutId = game.currentTurnUserId;
        const timedOutPlayer = game.players.find((p) => p.userId === timedOutId);
        const winner = game.players.find((p) => p.userId !== timedOutId) || null;
        finishGame(io, game, {
          status: 'finished',
          winnerId: winner?.userId || null,
          winnerName: winner?.displayName || '',
          endReason: `${timedOutPlayer?.displayName || 'Đối thủ'} hết thời gian đoán số.`,
        });
      }
    } else if (game.gameType === 'rps') {
      resolveRpsRound(io, game);
    } else if (game.gameType === 'chess') {
      const timedOutId = game.currentTurnUserId;
      const timedOutPlayer = game.players.find((p) => p.userId === timedOutId);
      const winner = game.players.find((p) => p.userId !== timedOutId) || null;
      finishGame(io, game, {
        status: 'finished',
        winnerId: winner?.userId || null,
        winnerName: winner?.displayName || '',
        endReason: `${timedOutPlayer?.displayName || 'Đối thủ'} hết thời gian đi cờ.`,
        summaryText: `🏆 ${winner?.displayName || ''} thắng Cờ Vua (hết giờ)`,
      });
    }
  }, timeoutMs);
  if (typeof game.turnTimer.unref === 'function') game.turnTimer.unref();
}

// ============================================================================
// START PLAYING FOR EACH GAME TYPE
// ============================================================================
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
    scheduleTurnTimer(io, game);
    emitGameState(io, game);
  } else if (game.gameType === 'word_chain') {
    const starter = getRandomStarterWord();
    const normStarter = normalizeVietnamesePhrase(starter);
    game.currentWord = starter;
    game.usedWords = new Set([normStarter]);
    game.wordHistory = [
      { word: starter, userId: null, displayName: 'Hệ thống', createdAt: Date.now() },
    ];
    game.currentTurnUserId = game.players[0].userId;
    game.wrongAttemptsInTurn = 0;
    scheduleTurnTimer(io, game);
    emitGameState(io, game);
  } else if (game.gameType === 'draw_guess') {
    game.usedDrawWords = new Set();
    game.players.forEach((p) => {
      p.score = 0;
    });
    startDrawGuessRound(io, game, 0);
  } else if (game.gameType === 'who_is_spy') {
    const [civilianWord, spyWord] = pickRandomSpyPair();
    const spyIdx = crypto.randomInt(0, game.players.length);
    game.civilianWord = civilianWord;
    game.spyWord = spyWord;
    game.spyUserId = game.players[spyIdx].userId;
    game.spyRound = 1;
    startSpyDescribePhase(io, game);
  } else if (game.gameType === 'bulls_cows') {
    game.bcPhase = 'setup';
    game.bcSecrets = {};
    game.bcHistory = [];
    scheduleTurnTimer(io, game);
    emitGameState(io, game);
  } else if (game.gameType === 'rps') {
    game.rpsScores = {};
    game.players.forEach((p) => {
      game.rpsScores[p.userId] = 0;
      p.score = 0;
    });
    game.rpsRound = 1;
    startRpsChoosingRound(io, game);
  } else if (game.gameType === 'chess') {
    game.chess = new Chess();
    game.players[0].symbol = 'w';
    game.players[1].symbol = 'b';
    game.currentTurnUserId = game.players[0].userId;
    game.drawOfferBy = null;
    scheduleTurnTimer(io, game);
    emitGameState(io, game);
  }
}

async function verifyConversationMember(conversationId, userId) {
  if (!isValidObjectId(conversationId)) return null;
  return Conversation.findOne({ _id: conversationId, members: userId })
    .select('_id type name members')
    .lean();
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
    if (game.gameType === 'lucky_wheel') continue;
    const player = game.players.find((p) => p.userId === uidStr && !p.eliminated);
    if (!player) continue;

    player.disconnected = true;
    emitGameState(io, game);

    const key = `${game.gameId}:${uidStr}`;
    if (disconnectTimers.has(key)) clearTimeout(disconnectTimers.get(key));

    const timer = setTimeout(() => {
      disconnectTimers.delete(key);
      if (game.isFinalized || game.status !== 'playing' || !player.disconnected) return;

      if (['caro', 'bulls_cows', 'rps', 'chess'].includes(game.gameType)) {
        const opponent = game.players.find((p) => p.userId !== uidStr) || null;
        finishGame(io, game, {
          status: 'finished',
          winnerId: opponent?.userId || null,
          winnerName: opponent?.displayName || '',
          endReason: `${player.displayName} mất kết nối quá ${Math.round(graceMs / 1000)} giây.`,
        });
      } else if (game.gameType === 'word_chain') {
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
  handleUserReconnectToGame(io, socket, uidStr);

  // 1. Lấy danh sách game đang chạy trong 1 cuộc trò chuyện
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
      return callback?.({
        success: true,
        games: getActiveGamesListForConversation(conversationId, uidStr),
      });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Lỗi tải danh sách game.' });
    }
  });

  // 2. Lấy trạng thái chi tiết 1 ván game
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
      return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Lỗi tải trạng thái game.' });
    }
  });

  // 3. Tạo ván game mới
  socket.on('game:create', async ({ conversationId, gameType, options = {} } = {}, callback) => {
    try {
      if (!SUPPORTED_GAME_TYPES.has(gameType)) {
        return callback?.({
          success: false,
          code: 'INVALID_GAME_TYPE',
          error: 'Loại trò chơi không hợp lệ.',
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
      const existingList = getActiveGamesListForConversation(convIdStr, uidStr);
      const duplicateSameType = existingList.find((g) => g.gameType === gameType);
      if (duplicateSameType) {
        socket.join(`game:${duplicateSameType.gameId}`);
        return callback?.({ success: true, existing: true, game: duplicateSameType });
      }

      const gameId = `game_${gameType}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const hostDisplayName = socket.user.displayName || socket.user.username || 'Người chơi';

      let minPlayers = 2;
      let maxPlayers = 2;
      if (gameType === 'word_chain') {
        minPlayers = 2;
        maxPlayers = Math.min(WORD_CHAIN_MAX_PLAYERS, Math.max(2, conv.members.length));
      } else if (gameType === 'draw_guess') {
        minPlayers = 3;
        maxPlayers = 8;
      } else if (gameType === 'who_is_spy') {
        minPlayers = 4;
        maxPlayers = 8;
      } else if (gameType === 'lucky_wheel') {
        minPlayers = 1;
        maxPlayers = Math.max(2, conv.members.length);
      }

      const bestOf = gameType === 'rps' && Number(options?.bestOf) === 5 ? 5 : 3;
      const wheelItems =
        gameType === 'lucky_wheel' && Array.isArray(options?.wheelOptions)
          ? options.wheelOptions
              .map((s) => String(s || '').trim().slice(0, 40))
              .filter(Boolean)
              .slice(0, 12)
          : [...DEFAULT_WHEEL_OPTIONS];

      const game = {
        gameId,
        conversationId: convIdStr,
        conversationMemberIds: (conv.members || []).map((m) => String(m._id || m)),
        messageId: null,
        gameType,
        status: gameType === 'lucky_wheel' ? 'playing' : 'waiting',
        hostId: uidStr,
        hostName: hostDisplayName,
        players: [
          {
            userId: uidStr,
            username: socket.user.username || '',
            displayName: hostDisplayName,
            avatarUrl: socket.user.avatarUrl || '',
            symbol: gameType === 'caro' ? 'X' : gameType === 'chess' ? 'w' : '',
            score: 0,
            eliminated: false,
            disconnected: false,
          },
        ],
        minPlayers,
        maxPlayers,
        currentTurnUserId: null,
        turnDeadlineAt: null,
        turnDurationMs: 30_000,
        lobbyDeadlineAt: null,
        // Caro
        board: gameType === 'caro' ? createEmptyBoard() : null,
        lastMove: null,
        winningCells: null,
        movesCount: 0,
        // Word chain
        currentWord: '',
        usedWords: new Set(),
        wordHistory: [],
        wrongAttemptsInTurn: 0,
        // Draw & Guess
        roundIndex: 0,
        drawerId: null,
        drawSecretWord: '',
        usedDrawWords: new Set(),
        guessedUserIds: new Set(),
        guessFeed: [],
        strokes: [],
        // Who is the Spy
        spyPhase: 'waiting',
        spyRound: 1,
        spyUserId: null,
        civilianWord: '',
        spyWord: '',
        descriptions: [],
        votes: {},
        describeOrder: [],
        describeCursor: 0,
        // Lucky Wheel
        wheelOptions: wheelItems.length >= 2 ? wheelItems : [...DEFAULT_WHEEL_OPTIONS],
        wheelSpinning: false,
        wheelTargetAngle: 0,
        wheelWinnerIndex: null,
        wheelWinnerText: '',
        wheelSpinSeq: 0,
        // Bulls & Cows
        bcPhase: 'waiting',
        bcSecrets: {},
        bcHistory: [],
        // RPS
        bestOf,
        targetWins: bestOf === 5 ? 3 : 2,
        rpsRound: 1,
        rpsPhase: 'waiting',
        rpsScores: {},
        rpsChoices: {},
        lastRoundOutcome: null,
        // Chess
        chess: null,
        drawOfferBy: null,
        // Result
        winnerId: null,
        winnerName: '',
        isDraw: false,
        endReason: '',
        summaryText: '',
        startedAt: Date.now(),
        endedAt: null,
        isFinalized: false,
        turnTimer: null,
        lobbyTimer: null,
        expireTimer: null,
        phaseTimer: null,
      };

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

      // Ghi MongoDB lần #1: thẻ tin nhắn game tóm tắt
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
      return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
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

      if (game.players.some((p) => p.userId === uidStr)) {
        return callback?.({
          success: true,
          role: 'player',
          game: serializeGameStateForUser(game, uidStr),
        });
      }

      if (game.gameType === 'lucky_wheel') {
        game.players.push({
          userId: uidStr,
          username: socket.user.username || '',
          displayName: socket.user.displayName || socket.user.username || 'Thành viên',
          avatarUrl: socket.user.avatarUrl || '',
          symbol: '',
          score: 0,
          eliminated: false,
          disconnected: false,
        });
        emitGameState(io, game);
        return callback?.({
          success: true,
          role: 'player',
          game: serializeGameStateForUser(game, uidStr),
        });
      }

      if (game.status !== 'waiting' || game.players.length >= game.maxPlayers) {
        return callback?.({
          success: true,
          role: 'spectator',
          game: serializeGameStateForUser(game, uidStr),
        });
      }

      const displayName = socket.user.displayName || socket.user.username || 'Người chơi';
      game.players.push({
        userId: uidStr,
        username: socket.user.username || '',
        displayName,
        avatarUrl: socket.user.avatarUrl || '',
        symbol: game.gameType === 'caro' ? 'O' : game.gameType === 'chess' ? 'b' : '',
        score: 0,
        eliminated: false,
        disconnected: false,
      });

      const isTwoPlayerAutoStart = ['caro', 'bulls_cows', 'rps', 'chess'].includes(game.gameType);
      if (isTwoPlayerAutoStart && game.players.length === 2) {
        startPlayingGame(io, game);
      } else if (game.gameType === 'word_chain') {
        if (game.players.length >= game.maxPlayers) {
          startPlayingGame(io, game);
        } else if (game.players.length >= 2 && !game.lobbyTimer) {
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
      } else {
        // draw_guess & who_is_spy: chờ chủ phòng bấm Bắt đầu khi đủ minPlayers
        emitGameState(io, game);
      }

      return callback?.({
        success: true,
        role: 'player',
        game: serializeGameStateForUser(game, uidStr),
      });
    } catch (err) {
      console.error('[Socket game:join Error]', err);
      return callback?.({ success: false, error: 'Không thể tham gia ván game.' });
    }
  });

  // 5. Chủ phòng bấm "Bắt đầu ngay" (Nối Từ, Vẽ Hình Đoán Chữ, Ai Là Gián Điệp)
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
          error: 'Chỉ người tạo phòng mới có thể bắt đầu.',
        });
      }
      if (game.status !== 'waiting') {
        return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
      }
      if (game.players.length < game.minPlayers) {
        return callback?.({
          success: false,
          code: 'NOT_ENOUGH_PLAYERS',
          error: `Cần ít nhất ${game.minPlayers} người chơi để bắt đầu.`,
        });
      }

      startPlayingGame(io, game);
      return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Không thể bắt đầu ván đấu.' });
    }
  });

  // 6. Nước đi chính (Caro, Word Chain, Draw & Guess đoán từ, Bulls & Cows đoán số, Chess đi quân)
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

      // ---- 6A. CỜ CARO 15x15 ----
      if (game.gameType === 'caro') {
        if (game.currentTurnUserId !== uidStr) {
          return callback?.({ success: false, code: 'NOT_YOUR_TURN', error: 'Chưa tới lượt đi của bạn.' });
        }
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
          return callback?.({ success: false, code: 'CELL_OCCUPIED', error: 'Ô này đã có quân cờ rồi.' });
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
          return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
        }

        if (game.movesCount >= CARO_BOARD_SIZE * CARO_BOARD_SIZE) {
          await finishGame(io, game, {
            status: 'finished',
            isDraw: true,
            endReason: 'Bàn cờ đã kín — Hai bên hòa nhau!',
          });
          return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
        }

        const nextPlayer = game.players.find((p) => p.userId !== uidStr);
        game.currentTurnUserId = nextPlayer.userId;
        scheduleTurnTimer(io, game);
        emitGameState(io, game);
        return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
      }

      // ---- 6B. NỐI TỪ TIẾNG VIỆT ----
      if (game.gameType === 'word_chain') {
        if (game.currentTurnUserId !== uidStr) {
          return callback?.({ success: false, code: 'NOT_YOUR_TURN', error: 'Chưa tới lượt đi của bạn.' });
        }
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
              game: serializeGameStateForUser(game, uidStr),
            });
          }
          emitGameState(io, game);
          return callback?.({
            success: false,
            code: 'INVALID_WORD',
            error: `${validation.reason} (Còn ${WORD_CHAIN_MAX_WRONG_ATTEMPTS - game.wrongAttemptsInTurn} lần thử)`,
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
        if (game.wordHistory.length > 120) game.wordHistory = game.wordHistory.slice(-120);

        const nextRequiredSyl = validation.syllables?.[1];
        if (nextRequiredSyl && !findValidNextWord(nextRequiredSyl, game.usedWords)) {
          await finishGame(io, game, {
            status: 'finished',
            winnerId: player.userId,
            winnerName: player.displayName,
            endReason: `Không còn từ nào trong từ điển bắt đầu bằng "${nextRequiredSyl}" — ${player.displayName} thắng tuyệt đối!`,
          });
          return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
        }

        advanceWordChainTurn(io, game);
        return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
      }

      // ---- 6C. VẼ HÌNH ĐOÁN CHỮ (Đoán từ khóa) ----
      if (game.gameType === 'draw_guess') {
        if (uidStr === game.drawerId) {
          return callback?.({
            success: false,
            code: 'DRAWER_CANNOT_GUESS',
            error: 'Bạn đang là họa sĩ nên không thể tự đoán.',
          });
        }
        if (game.guessedUserIds.has(uidStr)) {
          return callback?.({ success: false, error: 'Bạn đã đoán đúng vòng này rồi!' });
        }
        const rawGuess = String(payload.guess || '').trim().slice(0, 80);
        if (!rawGuess) {
          return callback?.({ success: false, error: 'Vui lòng nhập đáp án.' });
        }

        const normGuess = normalizeGuessText(rawGuess);
        const normSecret = normalizeGuessText(game.drawSecretWord);

        if (normGuess === normSecret) {
          game.guessedUserIds.add(uidStr);
          const remainingMs = Math.max(0, (game.turnDeadlineAt || Date.now()) - Date.now());
          const ratio = Math.min(1, remainingMs / Math.max(1, game.turnDurationMs || 60_000));
          const pts = 40 + Math.round(60 * ratio);
          player.score = (player.score || 0) + pts;

          const drawer = game.players.find((p) => p.userId === game.drawerId);
          if (drawer) drawer.score = (drawer.score || 0) + 25;

          // Ẩn nội dung đoán đúng để không lộ đáp án cho người khác
          game.guessFeed.push({
            id: `ok_${Date.now()}_${uidStr}`,
            text: `🎉 ${player.displayName} đã đoán đúng! (+${pts} điểm)`,
            isCorrect: true,
          });
          if (game.guessFeed.length > 40) game.guessFeed = game.guessFeed.slice(-40);

          const nonDrawers = game.players.filter((p) => p.userId !== game.drawerId);
          if (game.guessedUserIds.size >= nonDrawers.length) {
            startDrawGuessRound(io, game, (game.roundIndex || 0) + 1);
          } else {
            emitGameState(io, game);
          }
          return callback?.({
            success: true,
            correct: true,
            points: pts,
            game: serializeGameStateForUser(game, uidStr),
          });
        }

        game.guessFeed.push({
          id: `g_${Date.now()}_${uidStr}`,
          userId: uidStr,
          displayName: player.displayName,
          text: rawGuess,
          isCorrect: false,
        });
        if (game.guessFeed.length > 40) game.guessFeed = game.guessFeed.slice(-40);
        emitGameState(io, game);
        return callback?.({
          success: true,
          correct: false,
          game: serializeGameStateForUser(game, uidStr),
        });
      }

      // ---- 6D. ĐOÁN SỐ BÍ MẬT (Bulls & Cows) ----
      if (game.gameType === 'bulls_cows') {
        if (game.bcPhase !== 'playing') {
          return callback?.({
            success: false,
            error: 'Đang chờ cả hai bên thiết lập 4 chữ số bí mật.',
          });
        }
        if (game.currentTurnUserId !== uidStr) {
          return callback?.({ success: false, code: 'NOT_YOUR_TURN', error: 'Chưa tới lượt đoán của bạn.' });
        }
        const check = validate4DigitCode(payload.guess);
        if (!check.valid) {
          return callback?.({ success: false, code: 'INVALID_CODE', error: check.reason });
        }

        const opponent = game.players.find((p) => p.userId !== uidStr);
        const oppSecret = game.bcSecrets[opponent.userId];
        const { bulls, cows } = evaluateBullsAndCows(oppSecret, check.code);

        game.movesCount += 1;
        game.bcHistory.push({
          userId: uidStr,
          displayName: player.displayName,
          guess: check.code,
          bulls,
          cows,
          createdAt: Date.now(),
        });

        if (bulls === 4) {
          await finishGame(io, game, {
            status: 'finished',
            winnerId: player.userId,
            winnerName: player.displayName,
            endReason: `${player.displayName} đã đoán trúng số bí mật ${oppSecret} sau ${game.movesCount} lượt!`,
            summaryText: `🏆 ${player.displayName} thắng Đoán Số Bí Mật (${game.movesCount} lượt)`,
          });
          return callback?.({ success: true, bulls, cows, game: serializeGameStateForUser(game, uidStr) });
        }

        game.currentTurnUserId = opponent.userId;
        scheduleTurnTimer(io, game);
        emitGameState(io, game);
        return callback?.({ success: true, bulls, cows, game: serializeGameStateForUser(game, uidStr) });
      }

      // ---- 6E. CỜ VUA (Chess) ----
      if (game.gameType === 'chess') {
        if (game.currentTurnUserId !== uidStr) {
          return callback?.({ success: false, code: 'NOT_YOUR_TURN', error: 'Chưa tới lượt đi của bạn.' });
        }
        const from = String(payload.from || '').trim().toLowerCase();
        const to = String(payload.to || '').trim().toLowerCase();
        const promotion = ['q', 'r', 'b', 'n'].includes(payload.promotion)
          ? payload.promotion
          : 'q';

        let moveResult = null;
        try {
          moveResult = game.chess.move({ from, to, promotion });
        } catch {
          moveResult = null;
        }
        if (!moveResult) {
          return callback?.({
            success: false,
            code: 'INVALID_CHESS_MOVE',
            error: 'Nước đi không hợp lệ theo luật Cờ Vua.',
          });
        }

        game.movesCount += 1;
        game.lastMove = { from: moveResult.from, to: moveResult.to, san: moveResult.san };
        game.drawOfferBy = null;

        if (game.chess.isCheckmate()) {
          await finishGame(io, game, {
            status: 'finished',
            winnerId: player.userId,
            winnerName: player.displayName,
            endReason: `${player.displayName} chiếu hết sau ${game.movesCount} nước đi!`,
            summaryText: `🏆 ${player.displayName} thắng Cờ Vua (Chiếu hết • ${game.movesCount} nước)`,
          });
          return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
        }

        if (
          game.chess.isDraw() ||
          game.chess.isStalemate() ||
          game.chess.isThreefoldRepetition() ||
          game.chess.isInsufficientMaterial()
        ) {
          const reason = game.chess.isStalemate()
            ? 'Hòa cờ do hết nước đi hợp lệ (Stalemate).'
            : 'Ván Cờ Vua kết thúc hòa.';
          await finishGame(io, game, {
            status: 'finished',
            isDraw: true,
            endReason: reason,
            summaryText: `🤝 Ván Cờ Vua hòa nhau (${game.movesCount} nước)`,
          });
          return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
        }

        const nextPlayer = game.players.find((p) => p.userId !== uidStr);
        game.currentTurnUserId = nextPlayer.userId;
        scheduleTurnTimer(io, game);
        emitGameState(io, game);
        return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
      }

      return callback?.({ success: false, error: 'Thao tác không hỗ trợ cho trò chơi này.' });
    } catch (err) {
      console.error('[Socket game:move Error]', err);
      return callback?.({ success: false, error: 'Không thể xử lý nước đi.' });
    }
  });

  // 7. Sự kiện nét vẽ realtime cho Vẽ Hình Đoán Chữ (chỉ họa sĩ hiện tại được gửi, không ghi MongoDB)
  socket.on('game:draw-stroke', ({ gameId, stroke } = {}) => {
    const game = activeGames.get(String(gameId || ''));
    if (!game || game.isFinalized || game.status !== 'playing' || game.gameType !== 'draw_guess') {
      return;
    }
    if (game.drawerId !== uidStr || !stroke || !Array.isArray(stroke.points)) return;

    const safeStroke = {
      color: String(stroke.color || '#111827').slice(0, 20),
      width: Math.max(1, Math.min(28, Number(stroke.width) || 4)),
      points: stroke.points.slice(0, 60).map((pt) => ({
        x: Math.max(0, Math.min(1, Number(pt.x) || 0)),
        y: Math.max(0, Math.min(1, Number(pt.y) || 0)),
      })),
    };
    if (safeStroke.points.length < 2) return;

    game.strokes.push(safeStroke);
    if (game.strokes.length > 500) game.strokes.shift();

    socket.to(`game:${game.gameId}`).emit('game:draw-stroke', {
      gameId: game.gameId,
      stroke: safeStroke,
    });
  });

  socket.on('game:draw-clear', ({ gameId } = {}) => {
    const game = activeGames.get(String(gameId || ''));
    if (!game || game.isFinalized || game.status !== 'playing' || game.gameType !== 'draw_guess') {
      return;
    }
    if (game.drawerId !== uidStr) return;
    game.strokes = [];
    io.to(`game:${game.gameId}`).emit('game:draw-cleared', { gameId: game.gameId });
  });

  // 8. Các hành động chuyên biệt theo game (`game:action`)
  socket.on('game:action', async (payload = {}, callback) => {
    try {
      const { gameId, action } = payload;
      const game = activeGames.get(String(gameId || ''));
      if (!game || game.isFinalized) {
        return callback?.({ success: false, error: 'Ván game không còn hoạt động.' });
      }
      const conv = await verifyConversationMember(game.conversationId, uidStr);
      if (!conv) {
        return callback?.({
          success: false,
          code: 'FORBIDDEN',
          error: 'Bạn không phải thành viên cuộc trò chuyện này.',
        });
      }

      // ---- 8A. AI LÀ GIÁN ĐIỆP: mô tả từ ----
      if (game.gameType === 'who_is_spy' && action === 'spy_describe') {
        if (game.spyPhase !== 'describe' || game.currentTurnUserId !== uidStr) {
          return callback?.({ success: false, code: 'NOT_YOUR_TURN', error: 'Chưa tới lượt bạn mô tả.' });
        }
        const text = String(payload.text || '').trim().slice(0, 120);
        if (!text) return callback?.({ success: false, error: 'Vui lòng nhập câu mô tả ngắn.' });

        const myWord = uidStr === game.spyUserId ? game.spyWord : game.civilianWord;
        if (normalizeGuessText(text).includes(normalizeGuessText(myWord))) {
          return callback?.({
            success: false,
            code: 'WORD_LEAKED',
            error: 'Không được ghi trực tiếp từ khóa bí mật trong câu mô tả!',
          });
        }

        const p = game.players.find((x) => x.userId === uidStr);
        game.descriptions.push({
          userId: uidStr,
          displayName: p?.displayName || 'Người chơi',
          text,
        });
        advanceSpyDescribeTurn(io, game);
        return callback?.({ success: true });
      }

      // ---- 8B. AI LÀ GIÁN ĐIỆP: bỏ phiếu ----
      if (game.gameType === 'who_is_spy' && action === 'spy_vote') {
        if (game.spyPhase !== 'vote') {
          return callback?.({ success: false, error: 'Hiện chưa tới vòng bỏ phiếu.' });
        }
        const voter = game.players.find((x) => x.userId === uidStr && !x.eliminated);
        if (!voter) {
          return callback?.({ success: false, error: 'Bạn đã bị loại hoặc chỉ đang xem.' });
        }
        const targetId = String(payload.targetUserId || '');
        const target = game.players.find((x) => x.userId === targetId && !x.eliminated);
        if (!target || targetId === uidStr) {
          return callback?.({ success: false, error: 'Lựa chọn bỏ phiếu không hợp lệ.' });
        }

        game.votes[uidStr] = targetId;
        const alive = getAlivePlayers(game);
        if (Object.keys(game.votes).length >= alive.length) {
          resolveSpyVoteRound(io, game);
        } else {
          emitGameState(io, game);
        }
        return callback?.({ success: true });
      }

      // ---- 8C. VÒNG QUAY MAY MẮN: cập nhật danh sách & quay ----
      if (game.gameType === 'lucky_wheel' && action === 'wheel_update_options') {
        if (game.hostId !== uidStr) {
          return callback?.({ success: false, error: 'Chỉ chủ phòng được sửa danh sách vòng quay.' });
        }
        if (game.wheelSpinning) {
          return callback?.({ success: false, error: 'Vòng quay đang quay.' });
        }
        const cleaned = Array.isArray(payload.options)
          ? payload.options
              .map((s) => String(s || '').trim().slice(0, 40))
              .filter(Boolean)
              .slice(0, 12)
          : [];
        if (cleaned.length < 2) {
          return callback?.({ success: false, error: 'Cần ít nhất 2 lựa chọn để quay.' });
        }
        game.wheelOptions = cleaned;
        emitGameState(io, game);
        return callback?.({ success: true, game: serializeGameStateForUser(game, uidStr) });
      }

      if (game.gameType === 'lucky_wheel' && action === 'wheel_spin') {
        if (game.hostId !== uidStr) {
          return callback?.({ success: false, error: 'Chỉ chủ phòng được bấm quay.' });
        }
        if (game.wheelSpinning) {
          return callback?.({ success: false, error: 'Vòng quay đang chạy.' });
        }
        const count = game.wheelOptions.length;
        if (count < 2) {
          return callback?.({ success: false, error: 'Cần ít nhất 2 lựa chọn để quay.' });
        }

        const winIdx = crypto.randomInt(0, count);
        const sliceDeg = 360 / count;
        // Kim chỉ ở góc 0 độ (đỉnh trên): quay 5 vòng + canh chính giữa lát winIdx
        const centerAngle = winIdx * sliceDeg + sliceDeg / 2;
        const jitter = (crypto.randomInt(0, 60) - 30) / 100 * sliceDeg * 0.5;
        const prevSpins = Math.floor((game.wheelTargetAngle || 0) / 360);
        const nextAngle = (prevSpins + 5) * 360 + (360 - centerAngle + jitter);

        game.wheelSpinning = true;
        game.wheelWinnerIndex = winIdx;
        game.wheelWinnerText = game.wheelOptions[winIdx];
        game.wheelTargetAngle = nextAngle;
        game.wheelSpinSeq = (game.wheelSpinSeq || 0) + 1;
        emitGameState(io, game);

        const spinDurationMs = Number(process.env.GAME_WHEEL_SPIN_MS) || 4_200;
        game.phaseTimer = setTimeout(() => {
          if (game.isFinalized) return;
          game.wheelSpinning = false;
          finishGame(io, game, {
            status: 'finished',
            winnerId: null,
            winnerName: game.wheelWinnerText,
            endReason: `Kết quả vòng quay: ${game.wheelWinnerText}`,
            summaryText: `🎯 Kết quả Vòng quay: ${game.wheelWinnerText}`,
          });
        }, spinDurationMs);
        if (typeof game.phaseTimer.unref === 'function') game.phaseTimer.unref();

        return callback?.({
          success: true,
          winnerIndex: winIdx,
          winnerText: game.wheelWinnerText,
        });
      }

      // ---- 8D. ĐOÁN SỐ BÍ MẬT: thiết lập 4 chữ số bí mật ----
      if (game.gameType === 'bulls_cows' && action === 'set_secret') {
        if (game.bcPhase !== 'setup') {
          return callback?.({ success: false, error: 'Đã qua giai đoạn đặt số bí mật.' });
        }
        const isPlayer = game.players.some((p) => p.userId === uidStr);
        if (!isPlayer) return callback?.({ success: false, error: 'Bạn không phải người chơi.' });

        let secret = '';
        if (payload.random) {
          secret = generateRandom4DigitSecret();
        } else {
          const check = validate4DigitCode(payload.code);
          if (!check.valid) return callback?.({ success: false, error: check.reason });
          secret = check.code;
        }

        game.bcSecrets[uidStr] = secret;
        if (Object.keys(game.bcSecrets).length >= 2) {
          startBullsCowsPlaying(io, game);
        } else {
          emitGameState(io, game);
        }
        return callback?.({ success: true, mySecretCode: secret });
      }

      // ---- 8E. OẲN TÙ TÌ: chọn Kéo / Búa / Bao bí mật ----
      if (game.gameType === 'rps' && action === 'rps_choice') {
        if (game.rpsPhase !== 'choosing') {
          return callback?.({ success: false, error: 'Hiệp đấu chưa sẵn sàng để chọn.' });
        }
        const isPlayer = game.players.some((p) => p.userId === uidStr);
        if (!isPlayer) return callback?.({ success: false, error: 'Bạn không phải người chơi.' });

        if (!['rock', 'paper', 'scissors'].includes(payload.choice)) {
          return callback?.({ success: false, error: 'Lựa chọn không hợp lệ.' });
        }

        game.rpsChoices[uidStr] = payload.choice;
        if (Object.keys(game.rpsChoices).length >= 2) {
          resolveRpsRound(io, game);
        } else {
          emitGameState(io, game);
        }
        return callback?.({ success: true });
      }

      // ---- 8F. CỜ VUA: Cầu hòa / Phản hồi cầu hòa ----
      if (game.gameType === 'chess' && action === 'chess_offer_draw') {
        const isPlayer = game.players.some((p) => p.userId === uidStr);
        if (!isPlayer || game.status !== 'playing') {
          return callback?.({ success: false, error: 'Không thể cầu hòa lúc này.' });
        }
        game.drawOfferBy = uidStr;
        emitGameState(io, game);
        return callback?.({ success: true });
      }

      if (game.gameType === 'chess' && action === 'chess_respond_draw') {
        if (!game.drawOfferBy || game.drawOfferBy === uidStr) {
          return callback?.({ success: false, error: 'Không có lời đề nghị hòa hợp lệ.' });
        }
        if (payload.accept) {
          await finishGame(io, game, {
            status: 'finished',
            isDraw: true,
            endReason: 'Hai bên đồng ý hòa cờ.',
            summaryText: `🤝 Ván Cờ Vua hòa nhau theo thỏa thuận (${game.movesCount} nước)`,
          });
        } else {
          game.drawOfferBy = null;
          emitGameState(io, game);
        }
        return callback?.({ success: true });
      }

      return callback?.({ success: false, error: 'Hành động không được hỗ trợ.' });
    } catch (err) {
      console.error('[Socket game:action Error]', err);
      return callback?.({ success: false, error: 'Không thể thực hiện thao tác.' });
    }
  });

  // 9. Đầu hàng / Xin thua / Hủy phòng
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

      if (['caro', 'bulls_cows', 'rps', 'chess'].includes(game.gameType)) {
        const winner = game.players.find((p) => p.userId !== uidStr) || null;
        await finishGame(io, game, {
          status: 'finished',
          winnerId: winner?.userId || null,
          winnerName: winner?.displayName || '',
          endReason: `${player.displayName} đã xin thua.`,
        });
      } else if (game.gameType === 'word_chain') {
        eliminateWordChainPlayer(io, game, uidStr, `${player.displayName} đã xin dừng cuộc chơi.`);
      } else if (game.gameType === 'lucky_wheel' && game.hostId === uidStr) {
        await finishGame(io, game, {
          status: 'cancelled',
          endReason: `${player.displayName} đã đóng vòng quay.`,
        });
      } else if (game.hostId === uidStr) {
        await finishGame(io, game, {
          status: 'cancelled',
          endReason: `${player.displayName} đã kết thúc sớm ván đấu.`,
        });
      }

      return callback?.({ success: true });
    } catch (err) {
      return callback?.({ success: false, error: err?.message || 'Không thể xin thua.' });
    }
  });

  // 10. Rời phòng chờ / chế độ xem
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
