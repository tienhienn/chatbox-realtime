import express from 'express';
import { editMessage, deleteMessage } from '../controllers/message.controller.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.use(protect);

router.patch('/:id', editMessage);
router.delete('/:id', deleteMessage);

export default router;

