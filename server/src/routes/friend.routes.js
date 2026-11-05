import express from 'express';
import { protect } from '../middleware/auth.js';
import {
  getFriendshipStatus,
  getFriends,
  getIncomingRequests,
  getOutgoingRequests,
  sendFriendRequest,
  acceptFriendRequest,
  rejectFriendRequest,
  cancelFriendRequest,
  removeFriend,
} from '../controllers/friend.controller.js';

const router = express.Router();

router.use(protect);

router.get('/', getFriends);
router.get('/requests/incoming', getIncomingRequests);
router.get('/requests/outgoing', getOutgoingRequests);
router.get('/status/:targetUserId', getFriendshipStatus);

router.post('/request/:targetUserId', sendFriendRequest);
router.post('/request/:targetUserId/accept', acceptFriendRequest);
router.post('/request/:targetUserId/reject', rejectFriendRequest);
router.post('/request/:targetUserId/cancel', cancelFriendRequest);
router.delete('/request/:targetUserId', cancelFriendRequest);
router.delete('/:targetUserId', removeFriend);

export default router;
