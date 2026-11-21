import express from 'express';
import { protect, requireAdmin } from '../middleware/auth.js';
import {
  getAdminOverview,
  listUsers,
  updateUserStatus,
  updateUserCallPolicy,
  listActiveCalls,
  forceTerminateCall,
  updateSystemSettings,
  listAuditLogs,
  getSpamOverview,
  updateUserMessagingPermission,
  resetUserSpamViolations,
  updateSpamSettings,
  getActivityOverview,
  listActivityUsers,
  getUserActivityDetail,
} from '../controllers/admin.controller.js';

const router = express.Router();

// Toàn bộ Admin API bắt buộc xác thực JWT + role === 'admin'
router.use(protect, requireAdmin);

router.get('/overview', getAdminOverview);
router.get('/users', listUsers);
router.patch('/users/:id/status', updateUserStatus);
router.patch('/users/:id/call-policy', updateUserCallPolicy);
router.patch('/users/:id/messaging-permission', updateUserMessagingPermission);
router.post('/users/:id/spam-reset', resetUserSpamViolations);
router.get('/calls/active', listActiveCalls);
router.post('/calls/:callId/terminate', forceTerminateCall);
router.patch('/system/settings', updateSystemSettings);
router.patch('/system/spam-settings', updateSpamSettings);
router.get('/spam/overview', getSpamOverview);
router.get('/activity/overview', getActivityOverview);
router.get('/activity/users', listActivityUsers);
router.get('/activity/users/:id', getUserActivityDetail);
router.get('/audit-logs', listAuditLogs);

export default router;
