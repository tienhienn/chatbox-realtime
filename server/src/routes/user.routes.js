import express from 'express';
import {
  searchUsers,
  getFriendSuggestions,
  getUserById,
  updateMe,
  updateMyWallpaper,
  updateMyRingtone,
  getBlockedUsers,
  blockUser,
  unblockUser,
} from '../controllers/user.controller.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.use(protect); // Tất cả các route /api/users đều yêu cầu đăng nhập

router.get('/search', searchUsers);
router.get('/suggestions', getFriendSuggestions);
router.get('/blocked', getBlockedUsers);
router.patch('/me', updateMe);
router.patch('/me/wallpaper', updateMyWallpaper);
router.patch('/me/ringtone', updateMyRingtone);
router.post('/:id/block', blockUser);
router.delete('/:id/block', unblockUser);
router.get('/:id', getUserById);

export default router;
