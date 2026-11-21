import express from 'express';
import rateLimit from 'express-rate-limit';
import { protect } from '../middleware/auth.js';
import {
  startOrResumeActivitySession,
  processActivityHeartbeat,
  endActivitySession,
} from '../services/activity.service.js';

const router = express.Router();
router.use(protect);

// Giới hạn tần suất gửi heartbeat để tránh spam DB
const heartbeatLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => req.user?._id?.toString() || req.ip,
  skip: () => process.env.NODE_ENV === 'test' && process.env.TEST_RATE_LIMIT !== 'true',
});

router.post('/session', async (req, res, next) => {
  try {
    const { sessionKey } = req.body || {};
    const result = await startOrResumeActivitySession(req.user._id, sessionKey);
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/heartbeat', heartbeatLimiter, async (req, res, next) => {
  try {
    const { sessionKey, isVisible, hasRecentInteraction } = req.body || {};
    const result = await processActivityHeartbeat({
      userId: req.user._id,
      sessionKey,
      isVisible: Boolean(isVisible),
      hasRecentInteraction: Boolean(hasRecentInteraction),
    });
    res.status(200).json({ success: true, ...result });
  } catch (err) {
    next(err);
  }
});

router.post('/end', async (req, res, next) => {
  try {
    const { sessionKey } = req.body || {};
    await endActivitySession(req.user._id, sessionKey);
    res.status(200).json({ success: true });
  } catch (err) {
    next(err);
  }
});

export default router;
