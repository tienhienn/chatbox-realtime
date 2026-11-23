import express from 'express';
import {
  editMessage,
  recallMessage,
  deleteMessageForMe,
  getMessageReactions,
  addOrUpdateReaction,
  removeReaction,
} from '../controllers/message.controller.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.use(protect);

// Chỉnh sửa tin nhắn
router.patch('/:id', editMessage);

// Thu hồi tin nhắn đối với mọi người (Recall for everyone)
router.delete('/:id', recallMessage);
router.post('/:id/recall', recallMessage);

// Xóa tin nhắn chỉ ở phía tôi (Delete for me)
router.delete('/:id/me', deleteMessageForMe);

// Bày tỏ cảm xúc (Message Reactions)
router.get('/:id/reactions', getMessageReactions);
router.post('/:id/reactions', addOrUpdateReaction);
router.delete('/:id/reactions', removeReaction);

export default router;
