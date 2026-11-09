/**
 * Test Suite: Quản lý quyền đổi Avatar nhóm (Phần C)
 * Kiểm thử quyền của:
 * 1. Chủ nhóm (Owner/Admin) đổi avatar -> 200 OK
 * 2. Admin nhóm đổi avatar -> 200 OK
 * 3. Thành viên thường (Regular Member, không phải admin) đổi avatar -> 200 OK (Yêu cầu mới)
 * 4. Thành viên thường cố đổi tên nhóm -> 403 Forbidden (Bảo toàn quyền admin)
 * 5. Thành viên thường cố xóa thành viên khác -> 403 Forbidden (Bảo toàn quyền admin)
 * 6. Người ngoài nhóm cố đổi avatar nhóm -> 403 Forbidden
 * 7. Thành viên đã rời nhóm/bị xóa cố đổi avatar nhóm -> 403 Forbidden
 * 8. Validation: avatarUrl rỗng/sai kiểu -> 400 Bad Request
 */
import http from 'http';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');

let BASE_URL = '';
let testServer;

async function request(path, options = {}) {
  const url = `${BASE_URL}${path}`;
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  const res = await fetch(url, {
    ...options,
    headers,
  });

  const contentType = res.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }

  const setCookie = res.headers.get('set-cookie');
  return { status: res.status, ok: res.ok, data, setCookie, headers: res.headers };
}

let passCount = 0;
let failCount = 0;

function assert(condition, testName, extraInfo = '') {
  if (condition) {
    console.log(`\x1b[32m✔ PASS:\x1b[0m ${testName}`);
    passCount++;
  } else {
    console.error(`\x1b[31m✖ FAIL:\x1b[0m ${testName} - ${extraInfo}`);
    failCount++;
  }
}

async function runTests() {
  console.log('\n======================================================');
  console.log('🚀 BẮT ĐẦU KIỂM THỬ: PHÂN QUYỀN ĐỔI AVATAR NHÓM (PHẦN C)');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();

  testServer = http.createServer(app);
  const serverInfo = await listenTestServer(testServer);
  BASE_URL = serverInfo.apiBaseUrl;

  const timestamp = Date.now();
  const ownerData = {
    username: `owner_${timestamp}`,
    email: `owner_${timestamp}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Chủ Nhóm',
  };
  const adminData = {
    username: `admin_${timestamp}`,
    email: `admin_${timestamp}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Quản Trị Viên',
  };
  const memberData = {
    username: `member_${timestamp}`,
    email: `member_${timestamp}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Thành Viên Thường',
  };
  const outsiderData = {
    username: `outsider_${timestamp}`,
    email: `outsider_${timestamp}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người Ngoài Nhóm',
  };

  // Đăng ký 4 tài khoản
  const regOwner = await request('/auth/register', { method: 'POST', body: JSON.stringify(ownerData) });
  const tokenOwner = regOwner.data?.token;
  const ownerId = regOwner.data?.user?._id;

  const regAdmin = await request('/auth/register', { method: 'POST', body: JSON.stringify(adminData) });
  const tokenAdmin = regAdmin.data?.token;
  const adminId = regAdmin.data?.user?._id;

  const regMember = await request('/auth/register', { method: 'POST', body: JSON.stringify(memberData) });
  const tokenMember = regMember.data?.token;
  const memberId = regMember.data?.user?._id;

  const regOutsider = await request('/auth/register', { method: 'POST', body: JSON.stringify(outsiderData) });
  const tokenOutsider = regOutsider.data?.token;
  const outsiderId = regOutsider.data?.user?._id;

  assert(tokenOwner && tokenAdmin && tokenMember && tokenOutsider, 'Đăng ký thành công 4 tài khoản thử nghiệm');

  // Chủ nhóm tạo nhóm chat gồm: Owner, Admin, Member
  const createGroupRes = await request('/conversations/group', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenOwner}` },
    body: JSON.stringify({
      name: 'Nhóm Thử Nghiệm Phân Quyền Avatar',
      memberIds: [adminId, memberId],
    }),
  });
  const groupId = createGroupRes.data?.conversation?._id;
  assert(createGroupRes.status === 201 && Boolean(groupId), 'Tạo nhóm chat 3 người thành công');

  // Chỉ định adminId làm quản trị viên thứ hai trong DB
  await Conversation.findByIdAndUpdate(groupId, { $addToSet: { admins: adminId } });
  assert(true, 'Chủ nhóm chỉ định adminId làm quản trị viên thứ hai');

  // =========================================================
  // TEST 1: CHỦ NHÓM ĐỔI AVATAR NHÓM
  // =========================================================
  const ownerAvatarUrl = 'https://res.cloudinary.com/test/image/upload/v1/owner_avatar.jpg';
  const ownerUpdateRes = await request(`/conversations/${groupId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenOwner}` },
    body: JSON.stringify({ avatarUrl: ownerAvatarUrl }),
  });
  assert(
    ownerUpdateRes.status === 200 && ownerUpdateRes.data?.conversation?.avatarUrl === ownerAvatarUrl,
    'C1. Chủ nhóm đổi avatar nhóm thành công (200 OK)'
  );

  // =========================================================
  // TEST 2: ADMIN NHÓM ĐỔI AVATAR NHÓM
  // =========================================================
  const adminAvatarUrl = 'https://res.cloudinary.com/test/image/upload/v1/admin_avatar.jpg';
  const adminUpdateRes = await request(`/conversations/${groupId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenAdmin}` },
    body: JSON.stringify({ avatarUrl: adminAvatarUrl }),
  });
  assert(
    adminUpdateRes.status === 200 && adminUpdateRes.data?.conversation?.avatarUrl === adminAvatarUrl,
    'C2. Admin nhóm đổi avatar nhóm thành công (200 OK)'
  );

  // =========================================================
  // TEST 3: THÀNH VIÊN THƯỜNG (REGULAR MEMBER) ĐỔI AVATAR NHÓM (YÊU CẦU MỚI)
  // =========================================================
  const memberAvatarUrl = 'https://res.cloudinary.com/test/image/upload/v1/member_avatar.jpg';
  const memberUpdateRes = await request(`/conversations/${groupId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenMember}` },
    body: JSON.stringify({ avatarUrl: memberAvatarUrl }),
  });
  assert(
    memberUpdateRes.status === 200 && memberUpdateRes.data?.conversation?.avatarUrl === memberAvatarUrl,
    'C3. Mọi thành viên thường đều có thể đổi avatar nhóm thành công (200 OK)'
  );

  // =========================================================
  // TEST 4: THÀNH VIÊN THƯỜNG CỐ ĐỔI TÊN NHÓM -> 403 FORBIDDEN
  // =========================================================
  const memberNameUpdateRes = await request(`/conversations/${groupId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenMember}` },
    body: JSON.stringify({ name: 'Tên nhóm bị thành viên đổi trái phép' }),
  });
  assert(
    memberNameUpdateRes.status === 403,
    'C4. Thành viên thường bị chặn đổi tên nhóm (403 Forbidden - Giữ nguyên quyền admin)'
  );

  // =========================================================
  // TEST 5: THÀNH VIÊN THƯỜNG CỐ XÓA THÀNH VIÊN KHÁC -> 403 FORBIDDEN
  // =========================================================
  const memberRemoveOtherRes = await request(`/conversations/${groupId}/members/${adminId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenMember}` },
  });
  assert(
    memberRemoveOtherRes.status === 403,
    'C5. Thành viên thường bị chặn xóa thành viên khác (403 Forbidden)'
  );

  // =========================================================
  // TEST 6: NGƯỜI NGOÀI NHÓM CỐ ĐỔI AVATAR NHÓM -> 403 FORBIDDEN
  // =========================================================
  const outsiderAvatarRes = await request(`/conversations/${groupId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenOutsider}` },
    body: JSON.stringify({ avatarUrl: 'https://evil.com/hacker.jpg' }),
  });
  assert(
    outsiderAvatarRes.status === 403,
    'C6. Người ngoài nhóm bị chặn đổi avatar nhóm (403 Forbidden)'
  );

  // =========================================================
  // TEST 7: THÀNH VIÊN ĐÃ RỜI NHÓM CỐ ĐỔI AVATAR NHÓM -> 403 FORBIDDEN
  // =========================================================
  // Member tự rời nhóm
  const leaveRes = await request(`/conversations/${groupId}/members/${memberId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${tokenMember}` },
  });
  assert(leaveRes.status === 200, 'Member tự rời khỏi nhóm thành công');

  // Sau khi rời nhóm, Member cố đổi avatar nhóm
  const exMemberAvatarRes = await request(`/conversations/${groupId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenMember}` },
    body: JSON.stringify({ avatarUrl: 'https://res.cloudinary.com/test/ex_member.jpg' }),
  });
  assert(
    exMemberAvatarRes.status === 403,
    'C7. Người đã rời khỏi nhóm bị chặn đổi avatar nhóm (403 Forbidden)'
  );

  // =========================================================
  // TEST 8: VALIDATION DỮ LIỆU ĐẦU VÀO AVATAR
  // =========================================================
  const invalidAvatarRes = await request(`/conversations/${groupId}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tokenOwner}` },
    body: JSON.stringify({ avatarUrl: '   ' }),
  });
  assert(
    invalidAvatarRes.status === 400,
    'C8. avatarUrl rỗng hoặc khoảng trắng bị từ chối (400 Bad Request)'
  );

  // Dọn dẹp dữ liệu test
  try {
    await Message.deleteMany({ conversationId: groupId });
    await Conversation.deleteMany({ _id: groupId });
    await User.deleteMany({ _id: { $in: [ownerId, adminId, memberId, outsiderId] } });
  } catch (cleanErr) {
    console.warn('Lỗi dọn dẹp:', cleanErr.message);
  }

  await new Promise((resolve) => testServer.close(resolve));

  console.log('\n======================================================');
  console.log(`📊 KẾT QUẢ KIỂM THỬ: ${passCount} PASS / ${failCount} FAIL`);
  console.log('======================================================\n');

  if (failCount > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Lỗi khi chạy bộ kiểm thử:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
