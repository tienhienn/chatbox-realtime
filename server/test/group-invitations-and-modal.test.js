/**
 * Kiểm thử tính năng Mời thành viên nhóm, Lời mời nhóm chờ duyệt (GroupInvitation) & Modal Tạo nhóm
 */
import fs from 'fs';
import path from 'path';
import http from 'http';
import { fileURLToPath } from 'url';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Friendship } = await import('../src/models/Friendship.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { GroupInvitation } = await import('../src/models/GroupInvitation.js');
const { signToken } = await import('../src/utils/token.js');

let BASE_URL = '';
let server;

async function request(method, urlPath, body = null, token = null) {
  const headers = {
    'Content-Type': 'application/json',
  };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${urlPath}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = await res.text();
  }
  return { status: res.status, data };
}

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`✔ PASS: ${message}`);
}

async function createFriendship(id1, id2) {
  const [a, b] = [String(id1), String(id2)].sort();
  return Friendship.create({
    userA: a,
    userB: b,
    pairKey: `${a}:${b}`,
    users: [a, b],
  });
}

async function run() {
  console.log('\n======================================================');
  console.log('🚀 BẮT ĐẦU KIỂM THỬ GROUP INVITATIONS & CREATE MODAL');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();
  server = http.createServer(app);
  const { port, baseUrl } = await listenTestServer(server, 'TEST_PORT_GROUP_INVITES');
  BASE_URL = baseUrl;
  console.log(`[Test Server] Đang lắng nghe tại cổng ${port}`);

  const stamp = Date.now();
  const [admin, member, friendOfMember, stranger, outsider, blockedUser] = await Promise.all([
    User.create({
      username: `gi_admin_${stamp}`,
      email: `gi_admin_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Admin GI',
    }),
    User.create({
      username: `gi_member_${stamp}`,
      email: `gi_member_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Member GI',
    }),
    User.create({
      username: `gi_friend_${stamp}`,
      email: `gi_friend_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Friend GI',
    }),
    User.create({
      username: `gi_stranger_${stamp}`,
      email: `gi_stranger_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Stranger GI',
    }),
    User.create({
      username: `gi_outsider_${stamp}`,
      email: `gi_outsider_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Outsider GI',
    }),
    User.create({
      username: `gi_blocked_${stamp}`,
      email: `gi_blocked_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Blocked GI',
      blockedUsers: [],
    }),
  ]);

  // Establish friendships: admin<->member, member<->friendOfMember
  await createFriendship(admin._id, member._id);
  await createFriendship(member._id, friendOfMember._id);

  // member blocks blockedUser
  await User.findByIdAndUpdate(member._id, { $addToSet: { blockedUsers: blockedUser._id } });

  const adminToken = signToken({ id: admin._id, username: admin.username });
  const memberToken = signToken({ id: member._id, username: member.username });
  const strangerToken = signToken({ id: stranger._id, username: stranger.username });
  const outsiderToken = signToken({ id: outsider._id, username: outsider.username });

  // 1. Tạo nhóm bởi admin với member
  const createRes = await request(
    'POST',
    '/api/conversations/group',
    { name: `Nhóm Test GI ${stamp}`, memberIds: [member._id] },
    adminToken
  );
  assert(createRes.status === 201 && createRes.data.conversation?._id, 'Tạo nhóm thành công');
  const groupId = createRes.data.conversation._id;
  assert(
    createRes.data.conversation.allowMemberInvite !== false,
    'allowMemberInvite mặc định cho phép thành viên mời'
  );

  // 2. Người ngoài nhóm không được mời
  const outsiderInvite = await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [outsider._id] },
    outsiderToken
  );
  assert(outsiderInvite.status === 403, 'Người ngoài nhóm không được phép mời thành viên (403)');

  // 3. Thành viên bình thường mời bạn bè -> thêm trực tiếp
  const inviteFriendRes = await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [friendOfMember._id] },
    memberToken
  );
  assert(
    inviteFriendRes.status === 200 &&
      inviteFriendRes.data.addedMemberIds?.includes(friendOfMember._id.toString()),
    'Thành viên bình thường mời bạn bè -> thêm trực tiếp vào nhóm'
  );

  // 4. Thành viên bình thường không được sửa allowMemberInvite
  const memberToggleRes = await request(
    'PATCH',
    `/api/conversations/${groupId}`,
    { allowMemberInvite: false },
    memberToken
  );
  assert(memberToggleRes.status === 403, 'Thành viên bình thường không được tắt quyền mời (403)');

  // 5. Admin tắt allowMemberInvite -> thành viên bình thường bị chặn mời (403)
  const adminDisableRes = await request(
    'PATCH',
    `/api/conversations/${groupId}`,
    { allowMemberInvite: false },
    adminToken
  );
  assert(
    adminDisableRes.status === 200 && adminDisableRes.data.conversation?.allowMemberInvite === false,
    'Admin tắt allowMemberInvite thành công'
  );

  const blockedInviteWhenDisabled = await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [stranger._id] },
    memberToken
  );
  assert(
    blockedInviteWhenDisabled.status === 403,
    'Khi allowMemberInvite=false, thành viên thường không thể mời (403)'
  );

  // Admin bật lại allowMemberInvite
  await request(
    'PATCH',
    `/api/conversations/${groupId}`,
    { allowMemberInvite: true },
    adminToken
  );

  // 6. Mời người đã block -> không thêm, không tạo lời mời
  const inviteBlockedRes = await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [blockedUser._id] },
    memberToken
  );
  assert(
    inviteBlockedRes.status === 400 || inviteBlockedRes.data.invitedUserIds?.length === 0,
    'Chặn mời người dùng đã block'
  );

  // 7. Thành viên mời người chưa kết bạn (stranger) -> tạo GroupInvitation pending
  const inviteStrangerRes = await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [stranger._id] },
    memberToken
  );
  assert(
    inviteStrangerRes.status === 200 &&
      inviteStrangerRes.data.invitedUserIds?.includes(stranger._id.toString()) &&
      (!inviteStrangerRes.data.addedMemberIds || inviteStrangerRes.data.addedMemberIds.length === 0),
    'Mời người chưa kết bạn tạo GroupInvitation pending và chưa thêm vào members'
  );

  // Mời lặp lại -> không tạo trùng pending invitation
  await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [stranger._id] },
    memberToken
  );
  const pendingCount = await GroupInvitation.countDocuments({
    conversationId: groupId,
    inviteeId: stranger._id,
    status: 'pending',
  });
  assert(pendingCount === 1, 'Không tạo trùng lời mời nhóm pending cho cùng (group, invitee)');

  // Stranger đang pending KHÔNG đọc được tin nhắn nhóm
  const strangerReadBeforeAccept = await request(
    'GET',
    `/api/conversations/${groupId}/messages`,
    null,
    strangerToken
  );
  assert(
    strangerReadBeforeAccept.status === 403,
    'Người có lời mời pending chưa phải thành viên nên bị chặn đọc tin nhắn nhóm (403)'
  );

  // Stranger lấy danh sách lời mời nhóm
  const listInvitesRes = await request(
    'GET',
    '/api/conversations/group-invitations',
    null,
    strangerToken
  );
  assert(
    listInvitesRes.status === 200 && listInvitesRes.data.invitations?.length === 1,
    'Stranger nhận được danh sách lời mời nhóm pending'
  );
  const inviteId = listInvitesRes.data.invitations[0]._id;

  // 8. Chấp nhận đồng thời 2 request -> chỉ 1 thành công, không duplicate member
  const [accept1, accept2] = await Promise.all([
    request('POST', `/api/conversations/group-invitations/${inviteId}/accept`, null, strangerToken),
    request('POST', `/api/conversations/group-invitations/${inviteId}/accept`, null, strangerToken),
  ]);
  const successCount = [accept1, accept2].filter((r) => r.status === 200).length;
  assert(successCount === 1, 'Chấp nhận lời mời đồng thời chỉ có đúng 1 request thành công');

  const convAfterAccept = await Conversation.findById(groupId);
  const strangerOccurrences = convAfterAccept.members.filter(
    (m) => m.toString() === stranger._id.toString()
  ).length;
  assert(strangerOccurrences === 1, 'Stranger được thêm vào members đúng 1 lần');

  // Stranger sau khi chấp nhận có thể đọc và gửi tin nhắn
  const strangerReadAfter = await request(
    'GET',
    `/api/conversations/${groupId}/messages`,
    null,
    strangerToken
  );
  assert(strangerReadAfter.status === 200, 'Thành viên mới đọc được tin nhắn nhóm sau khi chấp nhận');

  const strangerSendAfter = await request(
    'POST',
    `/api/conversations/${groupId}/messages`,
    { content: 'Xin chào cả nhóm!' },
    strangerToken
  );
  assert(strangerSendAfter.status === 201, 'Thành viên mới gửi được tin nhắn sau khi chấp nhận');

  // 9. Từ chối lời mời & chống spam khi từ chối >= 2 lần trong 24h
  const inviteOutsider1 = await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [outsider._id] },
    memberToken
  );
  assert(
    inviteOutsider1.data.invitedUserIds?.includes(outsider._id.toString()),
    'Tạo lời mời nhóm lần 1 cho outsider'
  );
  const outList1 = await request('GET', '/api/conversations/group-invitations', null, outsiderToken);
  const outInvId1 = outList1.data.invitations[0]._id;
  const reject1 = await request(
    'POST',
    `/api/conversations/group-invitations/${outInvId1}/reject`,
    null,
    outsiderToken
  );
  assert(reject1.status === 200, 'Từ chối lời mời lần 1 thành công');

  // Lần 2 mời lại và từ chối
  await request('POST', `/api/conversations/${groupId}/members`, { memberIds: [outsider._id] }, memberToken);
  const outList2 = await request('GET', '/api/conversations/group-invitations', null, outsiderToken);
  const outInvId2 = outList2.data.invitations[0]._id;
  const reject2 = await request(
    'POST',
    `/api/conversations/group-invitations/${outInvId2}/reject`,
    null,
    outsiderToken
  );
  assert(reject2.status === 200, 'Từ chối lời mời lần 2 thành công');

  const convAfterReject = await Conversation.findById(groupId);
  assert(
    !convAfterReject.members.some((m) => m.toString() === outsider._id.toString()),
    'Người từ chối lời mời KHÔNG bị thêm vào nhóm'
  );

  // Lần 3 bị chặn chống spam
  const inviteOutsider3 = await request(
    'POST',
    `/api/conversations/${groupId}/members`,
    { memberIds: [outsider._id] },
    memberToken
  );
  assert(
    !inviteOutsider3.data.invitedUserIds?.includes(outsider._id.toString()),
    'Chặn mời lại nếu người nhận đã từ chối >= 2 lần trong 24 giờ'
  );

  // 10. Kiểm tra hủy lời mời bởi người mời/admin
  const cancelTarget = await User.create({
    username: `gi_cancel_${stamp}`,
    email: `gi_cancel_${stamp}@test.com`,
    passwordHash: 'hash',
    displayName: 'Cancel GI',
  });
  await request('POST', `/api/conversations/${groupId}/members`, { memberIds: [cancelTarget._id] }, memberToken);
  const pendingForCancel = await GroupInvitation.findOne({
    conversationId: groupId,
    inviteeId: cancelTarget._id,
    status: 'pending',
  });
  assert(Boolean(pendingForCancel), 'Tạo lời mời cho cancelTarget thành công');
  const cancelRes = await request(
    'POST',
    `/api/conversations/group-invitations/${pendingForCancel._id}/cancel`,
    null,
    memberToken
  );
  assert(cancelRes.status === 200, 'Người mời hủy lời mời nhóm pending thành công');

  // 10b. Đồng bộ tạo nhóm mới: bạn bè vào thẳng, người chưa kết bạn gửi GroupInvitation chờ duyệt
  const syncCreateRes = await request(
    'POST',
    '/api/conversations/group',
    {
      name: `Sync Invite Group ${stamp}`,
      memberIds: [member._id, outsider._id],
    },
    adminToken
  );
  assert(syncCreateRes.status === 201, 'Tạo nhóm mới gồm bạn bè + người lạ thành công (201)');
  const syncGroupId = syncCreateRes.data.conversation._id;
  const syncMemberIds = (syncCreateRes.data.conversation.members || []).map((m) =>
    String(m._id || m)
  );
  assert(
    syncMemberIds.includes(String(member._id)),
    'Khi tạo nhóm mới: bạn bè (member) được thêm thẳng vào members'
  );
  assert(
    !syncMemberIds.includes(String(outsider._id)),
    'Khi tạo nhóm mới: người chưa kết bạn (outsider) KHÔNG bị ép vào members'
  );
  assert(
    (syncCreateRes.data.invitedUserIds || []).includes(String(outsider._id)),
    'Response tạo nhóm mới trả về invitedUserIds chứa outsider'
  );
  const syncPendingInv = await GroupInvitation.findOne({
    conversationId: syncGroupId,
    inviteeId: outsider._id,
    status: 'pending',
  });
  assert(
    Boolean(syncPendingInv),
    'Tạo nhóm mới với người chưa kết bạn sinh bản ghi GroupInvitation pending'
  );
  const outsiderReadSyncGroup = await request(
    'GET',
    `/api/conversations/${syncGroupId}/messages`,
    null,
    outsiderToken
  );
  assert(
    outsiderReadSyncGroup.status === 403,
    'Người chưa chấp nhận lời mời khi tạo nhóm mới không đọc được tin nhắn nhóm (403)'
  );

  // 11. Kiểm tra tĩnh Modal Tạo nhóm trong ChatApp.jsx
  const chatAppPath = path.resolve(__dirname, '../../client/src/pages/ChatApp.jsx');
  const chatAppSrc = fs.readFileSync(chatAppPath, 'utf8');
  const modalSectionStart = chatAppSrc.indexOf('{showNewGroupModal && (');
  assert(modalSectionStart !== -1, 'Tìm thấy modal Tạo nhóm trong ChatApp.jsx');
  const modalBackdropSnippet = chatAppSrc.slice(modalSectionStart, modalSectionStart + 350);
  assert(
    !modalBackdropSnippet.includes('onClick={handleCloseNewGroupModal}'),
    'Backdrop của modal Tạo nhóm KHÔNG đóng khi click ra ngoài'
  );
  assert(
    modalBackdropSnippet.includes('newGroupModalRef') &&
      modalBackdropSnippet.includes('aria-labelledby="new-group-modal-title"'),
    'Modal Tạo nhóm có ref focus trap và aria-labelledby'
  );
  assert(
    chatAppSrc.includes('forceCloseNewGroupModal()') &&
      chatAppSrc.includes('Đóng hộp thoại tạo nhóm'),
    'Modal Tạo nhóm có nút đóng X/Hủy và forceCloseNewGroupModal khi submit thành công'
  );

  console.log('\n🎉 TẤT CẢ KIỂM THỬ GROUP INVITATIONS & MODAL ĐÃ PASS!');
  await GroupInvitation.deleteMany({ conversationId: { $in: [groupId, syncGroupId] } });
  await Conversation.deleteMany({ _id: { $in: [groupId, syncGroupId] } });
  await Friendship.deleteMany({
    users: { $in: [admin._id, member._id, friendOfMember._id] },
  });
  await User.deleteMany({
    _id: {
      $in: [
        admin._id,
        member._id,
        friendOfMember._id,
        stranger._id,
        outsider._id,
        blockedUser._id,
        cancelTarget._id,
      ],
    },
  });
  await new Promise((resolve) => server.close(resolve));
  process.exit(0);
}

run().catch((err) => {
  console.error('❌ Lỗi khi chạy test:', err);
  process.exit(1);
});
