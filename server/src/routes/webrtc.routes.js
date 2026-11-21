import express from 'express';
import rateLimit from 'express-rate-limit';
import { getIceServers } from '../controllers/webrtc.controller.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.use(protect);

// Giới hạn tần suất xin/gia hạn ICE/TURN credentials theo user để chống spam lạm dụng TURN
const iceServersLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?._id?.toString() || req.ip,
  skip: () => process.env.NODE_ENV === 'test' && process.env.TEST_RATE_LIMIT !== 'true',
  message: {
    success: false,
    message: 'Bạn yêu cầu cấu hình cuộc gọi quá nhiều lần. Vui lòng thử lại sau ít phút.',
  },
});

router.get('/ice-servers', iceServersLimiter, getIceServers);
router.post('/ice-servers/refresh', iceServersLimiter, getIceServers);

export default router;
