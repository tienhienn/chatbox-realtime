/**
 * Kiểm thử: Đổi hình nền trò chuyện, Link/QR mời nhóm, và Gợi ý kết bạn
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Friendship } = await import('../src/models/Friendship.js');
const { FriendRequest } = await import('../src/models/FriendRequest.js');
const { signToken } = await import('../src/utils/token.js');

await ensureTestDatabaseConnected();

async function apiJson(baseUrl, method, path, body = null, token = '') {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  const server = http.createServer(app);
  const { baseUrl } = await listenTestServer(server, 'TEST_PORT_NEW_FEATURES');
  const stamp = Date.now();

  const [admin, member, mutualUser, friendUser, pendingUser, blockedUser, outsider] =
    await Promise.all([
      User.create({
        username: `nf_admin_${stamp}`,
        passwordHash: 'hash',
        displayName: 'Admin NF',
      }),
      User.create({
        username: `nf_member_${stamp}`,
        passwordHash: 'hash',
        displayName: 'Member NF',
      }),
      User.create({
        username: `nf_mutual_${stamp}`,
        passwordHash: 'hash',
        displayName: 'Mutual NF',
      }),
      User.create({
        username: `nf_friend_${stamp}`,
        passwordHash: 'hash',
        displayName: 'Friend NF',
      }),
      User.create({
        username: `nf_pending_${stamp}`,
        passwordHash: 'hash',
        displayName: 'Pending NF',
      }),
      User.create({
        username: `nf_blocked_${stamp}`,
        passwordHash: 'hash',
        displayName: 'Blocked NF',
      }),
      User.create({
        username: `nf_outsider_${stamp}`,
        passwordHash: 'hash',
        displayName: 'Outsider NF',
      }),
    ]);

  // Friendships & blocks & pending requests for suggestions test
  const [fa, fb] = [admin._id.toString(), friendUser._id.toString()].sort();
  await Friendship.create({ userA: fa, userB: fb, pairKey: `${fa}:${fb}`, users: [fa, fb] });
  await FriendRequest.create({ requesterId: admin._id, recipientId: pendingUser._id, status: 'pending' });
  await User.findByIdAndUpdate(admin._id, { $addToSet: { blockedUsers: blockedUser._id } });

  const adminToken = signToken({ id: admin._id, username: admin.username });
  const memberToken = signToken({ id: member._id, username: member.username });
  const outsiderToken = signToken({ id: outsider._id, username: outsider.username });

  const group = await Conversation.create({
    type: 'group',
    name: `Nhóm QR ${stamp}`,
    createdBy: admin._id,
    members: [admin._id, member._id, mutualUser._id],
    admins: [admin._id],
    allowMemberInvite: true,
  });

  try {
    // 1. Wallpaper tests
    const wpDefault = await apiJson(
      baseUrl,
      'PATCH',
      '/api/users/me/wallpaper',
      { scope: 'default', type: 'preset', value: 'aurora' },
      adminToken
    );
    assert.equal(wpDefault.status, 200, '1a. Lưu hình nền mặc định thành công');
    assert.equal(wpDefault.data.user.chatSettings.defaultWallpaper.value, 'aurora');

    const wpConv = await apiJson(
      baseUrl,
      'PATCH',
      '/api/users/me/wallpaper',
      {
        scope: 'conversation',
        conversationId: group._id.toString(),
        type: 'preset',
        value: 'ocean',
      },
      adminToken
    );
    assert.equal(wpConv.status, 200, '1b. Lưu hình nền riêng theo cuộc trò chuyện thành công');
    assert.equal(
      wpConv.data.user.chatSettings.conversationWallpapers[group._id.toString()].value,
      'ocean'
    );

    const wpBad = await apiJson(
      baseUrl,
      'PATCH',
      '/api/users/me/wallpaper',
      { scope: 'default', type: 'preset', value: 'invalid_preset' },
      adminToken
    );
    assert.equal(wpBad.status, 400, '1c. Từ chối preset hình nền không hợp lệ');

    // 2. Group Invite Link / QR tests
    const outsiderGen = await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/${group._id}/invite-link`,
      {},
      outsiderToken
    );
    assert.equal(outsiderGen.status, 403, '2a. Người ngoài nhóm không được tạo link mời (403)');

    const genRes = await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/${group._id}/invite-link`,
      {},
      memberToken
    );
    assert.equal(genRes.status, 200, '2b. Thành viên nhóm tạo link mời thành công');
    const code1 = genRes.data.inviteCode;
    assert.ok(code1 && code1 !== group._id.toString(), '2c. Mã mời không dùng raw ObjectId');

    const previewRes = await apiJson(
      baseUrl,
      'GET',
      `/api/conversations/invite/${code1}`,
      null,
      outsiderToken
    );
    assert.equal(previewRes.status, 200, '2d. Xem trước nhóm qua mã mời thành công');
    assert.equal(previewRes.data.group.members, undefined, '2e. Không lộ danh sách thành viên chi tiết');
    assert.equal(previewRes.data.group.isAlreadyMember, false);

    const joinRes = await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/invite/${code1}/join`,
      {},
      outsiderToken
    );
    assert.equal(joinRes.status, 200, '2f. Tham gia nhóm qua mã mời thành công');
    assert.equal(joinRes.data.alreadyMember, false);

    // Join again -> idempotent
    const joinAgain = await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/invite/${code1}/join`,
      {},
      outsiderToken
    );
    assert.equal(joinAgain.status, 200);
    assert.equal(joinAgain.data.alreadyMember, true, '2g. Tham gia lại trả alreadyMember=true');

    // Regenerate -> old code invalidated
    const regenRes = await apiJson(
      baseUrl,
      'POST',
      `/api/conversations/${group._id}/invite-link`,
      { regenerate: true },
      adminToken
    );
    assert.equal(regenRes.status, 200);
    assert.notEqual(regenRes.data.inviteCode, code1, '2h. Làm mới tạo mã mời mới khác mã cũ');

    const oldPreview = await apiJson(
      baseUrl,
      'GET',
      `/api/conversations/invite/${code1}`,
      null,
      outsiderToken
    );
    assert.equal(oldPreview.status, 404, '2i. Mã mời cũ bị vô hiệu hóa sau khi làm mới');

    // Non-admin cannot revoke
    const memberRevoke = await apiJson(
      baseUrl,
      'DELETE',
      `/api/conversations/${group._id}/invite-link`,
      null,
      memberToken
    );
    assert.equal(memberRevoke.status, 403, '2j. Thành viên thường không được thu hồi link mời');

    const adminRevoke = await apiJson(
      baseUrl,
      'DELETE',
      `/api/conversations/${group._id}/invite-link`,
      null,
      adminToken
    );
    assert.equal(adminRevoke.status, 200, '2k. Admin thu hồi link mời thành công');

    // 3. Friend suggestions tests
    const suggRes = await apiJson(baseUrl, 'GET', '/api/users/suggestions', null, adminToken);
    assert.equal(suggRes.status, 200, '3a. Lấy danh sách gợi ý kết bạn thành công');
    const suggIds = (suggRes.data.suggestions || []).map((u) => u._id.toString());
    assert.ok(!suggIds.includes(admin._id.toString()), '3b. Loại trừ chính mình');
    assert.ok(!suggIds.includes(friendUser._id.toString()), '3c. Loại trừ bạn bè hiện có');
    assert.ok(!suggIds.includes(pendingUser._id.toString()), '3d. Loại trừ lời mời pending');
    assert.ok(!suggIds.includes(blockedUser._id.toString()), '3e. Loại trừ người đã block');
    assert.ok(suggIds.includes(mutualUser._id.toString()), '3f. Gợi ý người dùng chung nhóm');

    console.log('\n🎉 TẤT CẢ KIỂM THỬ WALLPAPER, QR/LINK & FRIEND SUGGESTIONS ĐỀU PASS!');
  } finally {
    await Friendship.deleteMany({ users: admin._id });
    await FriendRequest.deleteMany({ requesterId: admin._id });
    await Conversation.deleteOne({ _id: group._id });
    await User.deleteMany({
      _id: {
        $in: [
          admin._id,
          member._id,
          mutualUser._id,
          friendUser._id,
          pendingUser._id,
          blockedUser._id,
          outsider._id,
        ],
      },
    });
    await new Promise((resolve) => server.close(resolve));
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('❌ FAIL:', err);
  process.exit(1);
});
