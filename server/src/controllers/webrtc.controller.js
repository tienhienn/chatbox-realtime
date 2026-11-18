import crypto from 'crypto';

/**
 * Lấy cấu hình máy chủ ICE (STUN/TURN) phục vụ kết nối WebRTC 1-1
 * Tuyệt đối không hardcode credentials trong client/git.
 * Hỗ trợ:
 * - STUN mặc định từ Google (hoặc cấu hình qua STUN_URLS)
 * - TURN Relay tĩnh qua TURN_URLS, TURN_USERNAME, TURN_CREDENTIAL
 * - TURN Relay động (RFC 5766 REST API HMAC-SHA1) qua TURN_SECRET
 */
export const getIceServers = async (req, res, next) => {
  try {
    const rawStunUrls = (process.env.STUN_URLS || '').trim();
    const stunList = rawStunUrls
      ? rawStunUrls
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean)
      : [
          'stun:stun.l.google.com:19302',
          'stun:stun1.l.google.com:19302',
          'stun:stun2.l.google.com:19302',
        ];

    const iceServers = [
      {
        urls: stunList,
      },
    ];

    const rawTurnUrls = (process.env.TURN_URLS || process.env.TURN_URL || '').trim();
    const turnUsername = (process.env.TURN_USERNAME || '').trim();
    const turnCredential = (process.env.TURN_CREDENTIAL || '').trim();
    const turnSecret = (process.env.TURN_SECRET || '').trim();

    let hasTurn = false;

    if (rawTurnUrls) {
      const turnList = rawTurnUrls
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);

      // Nếu cấu hình TURN_SECRET: Cấp phát thông tin đăng nhập ngắn hạn (RFC 5766 ephemeral credentials)
      if (turnSecret) {
        const ttlSeconds = 24 * 3600; // 24 giờ
        const timestamp = Math.floor(Date.now() / 1000) + ttlSeconds;
        const username = `${timestamp}:${req.user?._id || 'user'}`;
        const credential = crypto
          .createHmac('sha1', turnSecret)
          .update(username)
          .digest('base64');

        iceServers.push({
          urls: turnList,
          username,
          credential,
        });
        hasTurn = true;
      } else if (turnUsername && turnCredential) {
        // Cấu hình thông tin đăng nhập TURN tĩnh
        iceServers.push({
          urls: turnList,
          username: turnUsername,
          credential: turnCredential,
        });
        hasTurn = true;
      } else {
        // TURN không yêu cầu xác thực (nội bộ/test)
        iceServers.push({
          urls: turnList,
        });
        hasTurn = true;
      }
    }

    return res.status(200).json({
      success: true,
      iceServers,
      hasTurn,
    });
  } catch (error) {
    next(error);
  }
};
