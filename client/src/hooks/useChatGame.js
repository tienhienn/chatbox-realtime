import { useCallback, useEffect, useRef, useState } from 'react';
import { socket } from '../services/socket';
import { getGameMeta } from '../utils/gameMeta';

/**
 * Hook quản lý Game Center trong khung chat (8 mini-games).
 * Hoàn toàn tách biệt khỏi logic nhắn tin & WebRTC call.
 */
export function useChatGame({ activeConversationId, currentUserId, showToast }) {
  const [activeGamesByConv, setActiveGamesByConv] = useState({});
  const [openGame, setOpenGame] = useState(null);
  const [isMinimized, setIsMinimized] = useState(false);
  const [gameActionError, setGameActionError] = useState('');

  const openGameIdRef = useRef(null);
  openGameIdRef.current = openGame?.gameId || null;

  const isMinimizedRef = useRef(false);
  isMinimizedRef.current = isMinimized;

  const myId = currentUserId ? String(currentUserId) : '';

  const upsertGameInConvMap = useCallback((convId, game) => {
    if (!convId || !game?.gameId) return;
    setActiveGamesByConv((prev) => {
      const list = prev[convId] || [];
      const isLive = game.status === 'waiting' || game.status === 'playing';
      if (!isLive) {
        return {
          ...prev,
          [convId]: list.filter((g) => g.gameId !== game.gameId),
        };
      }
      const exists = list.some((g) => g.gameId === game.gameId);
      return {
        ...prev,
        [convId]: exists
          ? list.map((g) => (g.gameId === game.gameId ? game : g))
          : [game, ...list],
      };
    });
  }, []);

  // Nạp danh sách game đang chạy khi chuyển cuộc trò chuyện
  useEffect(() => {
    if (!activeConversationId || !socket.connected) return;
    socket.emit('game:get-active', { conversationId: activeConversationId }, (res) => {
      if (res?.success && Array.isArray(res.games)) {
        setActiveGamesByConv((prev) => ({
          ...prev,
          [activeConversationId]: res.games,
        }));
      }
    });
  }, [activeConversationId]);

  // Lắng nghe đồng bộ trạng thái & kết thúc game realtime
  useEffect(() => {
    const handleGameState = ({ conversationId, game }) => {
      if (!game?.gameId) return;
      upsertGameInConvMap(conversationId || game.conversationId, game);

      if (openGameIdRef.current === game.gameId) {
        setOpenGame((prev) => {
          const prevTurn = prev?.currentTurnUserId;
          if (
            isMinimizedRef.current &&
            game.status === 'playing' &&
            game.currentTurnUserId === myId &&
            prevTurn !== myId
          ) {
            const label = getGameMeta(game.gameType).shortTitle;
            showToast?.(`Đến lượt bạn trong ván ${label}!`, 'info');
          }
          return game;
        });
      }
    };

    const handleGameEnded = ({ conversationId, game }) => {
      if (!game?.gameId) return;
      upsertGameInConvMap(conversationId || game.conversationId, game);
      if (openGameIdRef.current === game.gameId) {
        setOpenGame(game);
      }
    };

    socket.on('game:state', handleGameState);
    socket.on('game:ended', handleGameEnded);
    return () => {
      socket.off('game:state', handleGameState);
      socket.off('game:ended', handleGameEnded);
    };
  }, [myId, showToast, upsertGameInConvMap]);

  const createGame = useCallback(
    (conversationId, gameType, options = {}) => {
      if (!conversationId) return;
      setGameActionError('');
      socket.emit('game:create', { conversationId, gameType, options }, (res) => {
        if (res?.success && res.game) {
          upsertGameInConvMap(conversationId, res.game);
          setOpenGame(res.game);
          setIsMinimized(false);
        } else {
          showToast?.(res?.error || 'Không thể tạo ván game.', 'error');
        }
      });
    },
    [showToast, upsertGameInConvMap]
  );

  const joinOrOpenGame = useCallback(
    (gameId) => {
      if (!gameId) return;
      setGameActionError('');
      socket.emit('game:join', { gameId }, (res) => {
        if (res?.success && res.game) {
          upsertGameInConvMap(res.game.conversationId, res.game);
          setOpenGame(res.game);
          setIsMinimized(false);
        } else {
          // Fallback: thử lấy state nếu ván đã kết thúc nhưng vẫn còn cache RAM
          socket.emit('game:get-state', { gameId }, (stateRes) => {
            if (stateRes?.success && stateRes.game) {
              setOpenGame(stateRes.game);
              setIsMinimized(false);
            } else {
              showToast?.(res?.error || 'Ván game đã kết thúc hoặc không còn tồn tại.', 'info');
            }
          });
        }
      });
    },
    [showToast, upsertGameInConvMap]
  );

  const startGame = useCallback((gameId) => {
    if (!gameId) return;
    setGameActionError('');
    socket.emit('game:start', { gameId }, (res) => {
      if (res?.success && res.game) {
        setOpenGame(res.game);
      } else if (res?.error) {
        setGameActionError(res.error);
      }
    });
  }, []);

  const sendCaroMove = useCallback((gameId, row, col) => {
    if (!gameId) return;
    setGameActionError('');
    socket.emit('game:move', { gameId, row, col }, (res) => {
      if (!res?.success && res?.error) {
        setGameActionError(res.error);
      }
    });
  }, []);

  const sendWordMove = useCallback((gameId, word) => {
    return new Promise((resolve) => {
      if (!gameId) return resolve(false);
      setGameActionError('');
      socket.emit('game:move', { gameId, word }, (res) => {
        if (res?.success) {
          resolve(true);
        } else {
          setGameActionError(res?.error || 'Từ không hợp lệ.');
          resolve(false);
        }
      });
    });
  }, []);

  const sendDrawGuess = useCallback((gameId, guess) => {
    return new Promise((resolve) => {
      if (!gameId) return resolve(false);
      setGameActionError('');
      socket.emit('game:move', { gameId, guess }, (res) => {
        if (res?.success) {
          resolve(true);
        } else {
          setGameActionError(res?.error || 'Không thể gửi đáp án.');
          resolve(false);
        }
      });
    });
  }, []);

  const sendBullsGuess = useCallback((gameId, guess) => {
    return new Promise((resolve) => {
      if (!gameId) return resolve(false);
      setGameActionError('');
      socket.emit('game:move', { gameId, guess }, (res) => {
        if (res?.success) {
          resolve(true);
        } else {
          setGameActionError(res?.error || 'Dãy số không hợp lệ.');
          resolve(false);
        }
      });
    });
  }, []);

  const sendChessMove = useCallback((gameId, { from, to, promotion = 'q' }) => {
    return new Promise((resolve) => {
      if (!gameId) return resolve(false);
      setGameActionError('');
      socket.emit('game:move', { gameId, from, to, promotion }, (res) => {
        if (res?.success) {
          resolve(true);
        } else {
          setGameActionError(res?.error || 'Nước đi không hợp lệ.');
          resolve(false);
        }
      });
    });
  }, []);

  const sendGameAction = useCallback((gameId, actionPayload) => {
    return new Promise((resolve) => {
      if (!gameId) return resolve({ success: false });
      setGameActionError('');
      socket.emit('game:action', { gameId, ...actionPayload }, (res) => {
        if (!res?.success && res?.error) {
          setGameActionError(res.error);
        }
        resolve(res || { success: false });
      });
    });
  }, []);

  const sendDrawStroke = useCallback((gameId, stroke) => {
    if (!gameId || !stroke) return;
    socket.emit('game:draw-stroke', { gameId, stroke });
  }, []);

  const clearDrawCanvas = useCallback((gameId) => {
    if (!gameId) return;
    socket.emit('game:draw-clear', { gameId });
  }, []);

  const surrenderGame = useCallback(
    (gameId) => {
      if (!gameId) return;
      socket.emit('game:surrender', { gameId }, (res) => {
        if (!res?.success && res?.error) {
          showToast?.(res.error, 'error');
        }
      });
    },
    [showToast]
  );

  const closeGameModal = useCallback(() => {
    const current = openGame;
    if (current && current.status === 'waiting') {
      setIsMinimized(true);
      return;
    }
    if (current && current.status === 'playing') {
      const isPlayer = (current.players || []).some(
        (p) => String(p.userId) === myId && !p.eliminated
      );
      if (isPlayer) {
        setIsMinimized(true);
        return;
      }
      socket.emit('game:leave', { gameId: current.gameId });
    }
    setOpenGame(null);
    setIsMinimized(false);
    setGameActionError('');
  }, [myId, openGame]);

  const forceDismissGame = useCallback(() => {
    if (openGame?.gameId) {
      socket.emit('game:leave', { gameId: openGame.gameId });
    }
    setOpenGame(null);
    setIsMinimized(false);
    setGameActionError('');
  }, [openGame]);

  return {
    activeGamesByConv,
    openGame,
    isMinimized,
    gameActionError,
    setGameActionError,
    createGame,
    joinOrOpenGame,
    startGame,
    sendCaroMove,
    sendWordMove,
    sendDrawGuess,
    sendBullsGuess,
    sendChessMove,
    sendGameAction,
    sendDrawStroke,
    clearDrawCanvas,
    surrenderGame,
    closeGameModal,
    forceDismissGame,
    minimizeGame: () => setIsMinimized(true),
    restoreGame: () => setIsMinimized(false),
  };
}
