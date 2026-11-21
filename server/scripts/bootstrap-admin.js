/**
 * bootstrap-admin.js
 * Script quản trị thủ công để nâng quyền một tài khoản đã tồn tại lên role = 'admin'.
 * Không tạo admin mặc định với mật khẩu hardcode.
 *
 * Cách dùng:
 *   node scripts/bootstrap-admin.js --email admin@example.com
 *   node scripts/bootstrap-admin.js --username myadmin
 *   BOOTSTRAP_ADMIN_EMAIL=admin@example.com node scripts/bootstrap-admin.js
 */
import mongoose from 'mongoose';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { AdminAuditLog } from '../src/models/AdminAuditLog.js';

function parseArg(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx !== -1 && process.argv[idx + 1]) {
    return process.argv[idx + 1].trim();
  }
  return '';
}

async function main() {
  const email = (parseArg('--email') || process.env.BOOTSTRAP_ADMIN_EMAIL || '').toLowerCase();
  const username = (parseArg('--username') || process.env.BOOTSTRAP_ADMIN_USERNAME || '').toLowerCase();

  if (!email && !username) {
    console.error('❌ Vui lòng truyền --email <email> hoặc --username <username>');
    process.exit(1);
  }

  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 8000 });

  const query = email ? { email } : { username };
  const user = await User.findOne(query);
  if (!user) {
    console.error(`❌ Không tìm thấy người dùng khớp với ${email || username}`);
    await mongoose.disconnect();
    process.exit(1);
  }

  const before = { role: user.role, callPermission: user.callPermission };
  user.role = 'admin';
  user.accountStatus = 'active';
  user.callPermission = 'allowed';
  await user.save();

  await AdminAuditLog.create({
    adminId: user._id,
    targetUserId: user._id,
    action: 'ADMIN_BOOTSTRAP_PROMOTE',
    before,
    after: { role: user.role, callPermission: user.callPermission },
    reason: 'Manual CLI bootstrap promotion',
  });

  console.log(`✅ Đã nâng quyền admin thành công cho tài khoản: ${user.username} (${user.email})`);
  await mongoose.disconnect();
}

main().catch(async (err) => {
  console.error('❌ Lỗi bootstrap admin:', err.message);
  try {
    await mongoose.disconnect();
  } catch (_) {}
  process.exit(1);
});
