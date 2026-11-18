import express from 'express';
import { getIceServers } from '../controllers/webrtc.controller.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.use(protect);

router.get('/ice-servers', getIceServers);

export default router;
