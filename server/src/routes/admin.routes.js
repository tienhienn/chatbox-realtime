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
} from '../controllers/admin.controller.js';

const router = express.Router();

// Toàn bộ Admin API bắt buộc xác thực JWT + role === 'admin'
router.use(protect, requireAdmin);

router.get('/overview', getAdminOverview);
router.get('/users', listUsers);
router.patch('/users/:id/status', updateUserStatus);
router.patch('/users/:id/call-policy', updateUserCallPolicy);
router.get('/calls/active', listActiveCalls);
router.post('/calls/:callId/terminate', forceTerminateCall);
router.patch('/system/settings', updateSystemSettings);
router.get('/audit-logs', listAuditLogs);

export default router;
