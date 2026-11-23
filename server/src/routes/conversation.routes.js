import express from 'express';
import {
  createPrivateConversation,
  createGroupConversation,
  getConversations,
  getConversationById,
  updateConversation,
  addMembers,
  removeMember,
  markConversationAsRead,
  setConversationMute,
  getConversationAttachments,
  getMessageRequests,
  acceptMessageRequest,
  rejectMessageRequest,
  deleteConversationForMe,
  getGroupInvitations,
  acceptGroupInvitation,
  rejectGroupInvitation,
  cancelGroupInvitation,
  createOrGetGroupInviteLink,
  revokeGroupInviteLink,
  getGroupInvitePreview,
  joinGroupByInviteCode,
} from '../controllers/conversation.controller.js';
import { getMessages, createMessage, searchMessages } from '../controllers/message.controller.js';
import { protect } from '../middleware/auth.js';

const router = express.Router();

router.use(protect); // Tất cả các thao tác conversation đều cần đăng nhập

// Conversation CRUD & Settings
router.post('/private', createPrivateConversation);
router.post('/group', createGroupConversation);
router.get('/', getConversations);
router.get('/requests', getMessageRequests);
router.get('/group-invitations', getGroupInvitations);
router.post('/group-invitations/:invitationId/accept', acceptGroupInvitation);
router.post('/group-invitations/:invitationId/reject', rejectGroupInvitation);
router.post('/group-invitations/:invitationId/cancel', cancelGroupInvitation);
router.get('/invite/:code', getGroupInvitePreview);
router.post('/invite/:code/join', joinGroupByInviteCode);
router.post('/:id/invite-link', createOrGetGroupInviteLink);
router.delete('/:id/invite-link', revokeGroupInviteLink);
router.post('/:id/accept-request', acceptMessageRequest);
router.post('/:id/reject-request', rejectMessageRequest);
router.get('/:id', getConversationById);
router.patch('/:id', updateConversation);
router.post('/:id/read', markConversationAsRead);
router.post('/:id/mute', setConversationMute);
router.delete('/:id/mute', setConversationMute);
router.get('/:id/attachments', getConversationAttachments);
router.post('/:id/members', addMembers);
router.delete('/:id/members/:userId', removeMember);
router.delete('/:id/for-me', deleteConversationForMe);
router.delete('/:id/clear', deleteConversationForMe);

// Messages nested under Conversation
router.get('/:id/messages/search', searchMessages);
router.get('/:id/messages', getMessages);
router.post('/:id/messages', createMessage);

export default router;
