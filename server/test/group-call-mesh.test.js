/**
 * Kiểm thử cuộc gọi thoại/video nhóm (WebRTC Mesh Signaling, Late Join, Giới hạn trần 4/6, Leave vs End, Timeout 30s)
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as ioClient } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

process.env.CALL_RING_TIMEOUT_MS = '600';

const { app, io: serverIo } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { CallSession } = await import('../src/models/CallSession.js');
const { Message } = await import('../src/models/Message.js');
const { Friendship } = await import('../src/models/Friendship.js');
const { signToken } = await import('../src/utils/token.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');

await ensureTestDatabaseConnected();

async function connectUserSocket(baseUrl, user) {
  const token = signToken({ id: user._id, username: user.username });
  const client = ioClient(baseUrl, { auth: { token }, transports: ['websocket'] });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('Socket connect timeout')), 5000);
    client.once('connect', () => {
      clearTimeout(t);
      resolve();
    });
    client.once('connect_error', (err) => {
      clearTimeout(t);
      reject(err);
    });
  });
  return client;
}

async function run() {
  const server = http.createServer(app);
  serverIo.attach(server);
  setupSocketIO(serverIo);

  const { baseUrl } = await listenTestServer(server, 'TEST_PORT_GROUP_CALL_MESH');
  const stamp = Date.now();

  const users = await Promise.all(
    ['a', 'b', 'c', 'd', 'e', 'outsider'].map((tag) =>
      User.create({
        username: `gc_${tag}_${stamp}`,
        passwordHash: 'hash',
        displayName: `User ${tag.toUpperCase()}`,
        callPermission: 'allowed',
        voiceCallEnabled: true,
        videoCallEnabled: true,
      })
    )
  );
  const [userA, userB, userC, userD, userE, outsider] = users;

  const group = await Conversation.create({
    type: 'group',
    name: `Nhóm Mesh ${stamp}`,
    createdBy: userA._id,
    members: [userA._id, userB._id, userC._id, userD._id, userE._id],
    admins: [userA._id],
  });

  const sockets = await Promise.all(users.map((u) => connectUserSocket(baseUrl, u)));
  const [sA, sB, sC, sD, sE, sOut] = sockets;

  try {
    // 1. Người ngoài nhóm không được phép khởi tạo cuộc gọi nhóm
    const outsiderStart = await new Promise((r) =>
      sOut.emit('group-call:start', { conversationId: group._id.toString(), callType: 'video' }, r)
    );
    assert.equal(outsiderStart.success, false);
    assert.equal(outsiderStart.code, 'FORBIDDEN', '1. Chặn người ngoài nhóm khởi tạo cuộc gọi');

    // 2. A khởi tạo cuộc gọi video nhóm (max 4 người) -> B và C nhận incoming
    let bIncoming = null;
    let cIncoming = null;
    sB.once('group-call:incoming', (p) => {
      bIncoming = p;
    });
    sC.once('group-call:incoming', (p) => {
      cIncoming = p;
    });

    const startRes = await new Promise((r) =>
      sA.emit('group-call:start', { conversationId: group._id.toString(), callType: 'video' }, r)
    );
    assert.equal(startRes.success, true, '2a. A khởi tạo cuộc gọi video nhóm thành công');
    const callId = startRes.callState.callId;
    assert.equal(startRes.callState.maxParticipants, 4, '2b. Trần cuộc gọi video nhóm là 4 người');

    const msgsOnStart = await Message.find({ conversationId: group._id }).lean();
    assert.equal(msgsOnStart.length, 0, '2b2. Không tạo tin nhắn hệ thống hay Call Card khi bắt đầu gọi nhóm');

    // Chống tạo trùng cuộc gọi khi nhóm đang có cuộc gọi diễn ra
    const dupStart = await new Promise((r) =>
      sB.emit('group-call:start', { conversationId: group._id.toString(), callType: 'video' }, r)
    );
    assert.equal(dupStart.success, false);
    assert.equal(dupStart.code, 'GROUP_CALL_ALREADY_ACTIVE', '2c. Chặn tạo trùng cuộc gọi nhóm');

    await new Promise((r) => setTimeout(r, 80));
    assert.equal(bIncoming?.callId, callId, '2d. B nhận group-call:incoming');
    assert.equal(cIncoming?.callId, callId, '2e. C nhận group-call:incoming');

    // 3. B và C tham gia -> status chuyển connected, Offer/Answer/ICE relay đúng
    let aSawBJoin = null;
    sA.once('group-call:participant-joined', (p) => {
      aSawBJoin = p;
    });

    const bJoin = await new Promise((r) => sB.emit('group-call:join', { callId }, r));
    assert.equal(bJoin.success, true, '3a. B tham gia cuộc gọi nhóm thành công');
    assert.equal(bJoin.callState.status, 'connected', '3b. Trạng thái chuyển sang connected khi có >= 2 người');
    assert.equal(bJoin.existingPeers.length, 1, '3c. B nhận danh sách 1 peer đã có mặt (A)');

    await new Promise((r) => setTimeout(r, 60));
    assert.equal(aSawBJoin?.participant?.userId, userB._id.toString(), '3d. A nhận thông báo B tham gia để gửi Offer');

    // Kiểm tra relay SDP signal & ICE candidate giữa A và B
    let bReceivedOffer = null;
    sB.once('group-call:signal', (p) => {
      bReceivedOffer = p;
    });
    sA.emit('group-call:signal', {
      callId,
      targetUserId: userB._id.toString(),
      signalType: 'offer',
      sdp: { type: 'offer', sdp: 'v=0-mock-offer' },
    });
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(bReceivedOffer?.signalType, 'offer', '3e. Chuyển tiếp WebRTC Offer giữa cặp peer');

    const cJoin = await new Promise((r) => sC.emit('group-call:join', { callId }, r));
    assert.equal(cJoin.success, true, '3f. C tham gia cuộc gọi nhóm thành công');

    // 4. Late Join: D kiểm tra active call & tham gia muộn (người thứ 4)
    const activeRes = await new Promise((r) =>
      sD.emit('group-call:get-active', { conversationId: group._id.toString() }, r)
    );
    assert.equal(activeRes.success, true);
    assert.equal(activeRes.activeCall?.joinedCount, 3, '4a. Late Join Banner thấy 3/4 đang tham gia');

    const dJoin = await new Promise((r) => sD.emit('group-call:join', { callId }, r));
    assert.equal(dJoin.success, true, '4b. D tham gia muộn (người thứ 4) thành công');

    // 5. Người thứ 5 (E) bị chặn do chạm trần 4 người với gọi video
    const eJoin = await new Promise((r) => sE.emit('group-call:join', { callId }, r));
    assert.equal(eJoin.success, false);
    assert.equal(eJoin.code, 'GROUP_CALL_FULL', '5. Chặn người thứ 5 tham gia cuộc gọi video nhóm (max 4)');

    // 6. Rời phòng vs Kết thúc: B rời -> A, C, D vẫn gọi; D rời -> A, C vẫn gọi; C rời -> kết thúc hoàn toàn cho A
    let aEnded = null;
    sA.once('group-call:ended', (p) => {
      aEnded = p;
    });

    await new Promise((r) => sB.emit('group-call:leave', { callId }, r));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(aEnded, null, '6a. B rời phòng: cuộc gọi vẫn tiếp tục cho A, C, D');

    await new Promise((r) => sD.emit('group-call:leave', { callId }, r));
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(aEnded, null, '6b. D rời phòng: cuộc gọi vẫn tiếp tục cho A và C');

    await new Promise((r) => sC.emit('group-call:leave', { callId }, r));
    await new Promise((r) => setTimeout(r, 120));
    assert.equal(aEnded?.callId, callId, '6c. Khi tụt xuống < 2 người, cuộc gọi kết thúc hoàn toàn cho A');

    const sysMsgs = await Message.find({ conversationId: group._id, type: 'system' }).lean();
    assert.equal(sysMsgs.length, 0, '6d. Không tạo tin nhắn chữ xám type=system khi gọi nhóm');

    const completedCallMsgs = await Message.find({
      conversationId: group._id,
      type: 'call',
      'callInfo.callId': callId,
    }).lean();
    assert.equal(completedCallMsgs.length, 1, '6e. Tạo đúng 1 thẻ Call Card (type=call) khi kết thúc gọi nhóm');
    assert.equal(completedCallMsgs[0].callInfo.isGroupCall, true, '6f. Call Card đánh dấu isGroupCall=true');
    assert.equal(completedCallMsgs[0].callInfo.callMode, 'group', '6g. Call Card đánh dấu callMode=group');
    assert.equal(completedCallMsgs[0].callInfo.callType, 'video', '6h. Call Card lưu đúng callType=video');
    assert.equal(completedCallMsgs[0].callInfo.status, 'completed', '6i. Call Card lưu trạng thái completed');
    assert.equal(completedCallMsgs[0].content, 'Cuộc gọi video nhóm', '6j. Content preview sidebar chuẩn');

    const updatedGroupAfterEnd = await Conversation.findById(group._id).lean();
    assert.equal(
      updatedGroupAfterEnd.lastMessageId?.toString(),
      completedCallMsgs[0]._id.toString(),
      '6k. Conversation.lastMessageId trỏ tới Call Card mới tạo'
    );

    // 7. Kiểm tra timeout chờ khi không ai bắt máy (600ms trong test, 30s mặc định)
    let bRingTimeout = null;
    let aNoAnswerEnd = null;
    sB.once('group-call:ring-timeout', (p) => {
      bRingTimeout = p;
    });
    sA.once('group-call:ended', (p) => {
      aNoAnswerEnd = p;
    });

    const startVoice = await new Promise((r) =>
      sA.emit('group-call:start', { conversationId: group._id.toString(), callType: 'voice' }, r)
    );
    assert.equal(startVoice.success, true);
    assert.equal(startVoice.callState.maxParticipants, 6, '7a. Trần cuộc gọi thoại nhóm là 6 người');

    await new Promise((r) => setTimeout(r, 850));
    assert.equal(bRingTimeout?.callId, startVoice.callState.callId, '7b. B nhận group-call:ring-timeout sau timeout');
    assert.ok(
      aNoAnswerEnd?.reason?.includes('Không có thành viên nào bắt máy'),
      '7c. A nhận thông báo Không có thành viên nào bắt máy'
    );

    const missedDoc = await CallSession.findOne({ callId: startVoice.callState.callId });
    assert.equal(missedDoc.status, 'missed', '7d. CallSession lưu trạng thái missed');

    const failedCallMsgs = await Message.find({
      conversationId: group._id,
      type: 'call',
      'callInfo.callId': startVoice.callState.callId,
    }).lean();
    assert.equal(failedCallMsgs.length, 1, '7e. Tạo đúng 1 Call Card khi không ai bắt máy');
    assert.equal(failedCallMsgs[0].callInfo.status, 'failed', '7f. Call Card không ai bắt máy dùng status=failed');
    assert.equal(failedCallMsgs[0].callInfo.callType, 'audio', '7g. Call Card thoại nhóm lưu callType=audio');
    assert.equal(failedCallMsgs[0].callInfo.durationSeconds, 0, '7h. Thời lượng bằng 0 khi không ai bắt máy');
    assert.equal(
      failedCallMsgs[0].content,
      'Cuộc gọi không thành công',
      '7i. Content preview hiển thị Cuộc gọi không thành công'
    );

    // 8. Partial Ring Timeout: A gọi nhóm -> B bắt máy, C KHÔNG bắt máy -> hết 600ms chỉ C nhận ring-timeout, A & B vẫn gọi bình thường!
    let cPartialTimeout = null;
    let abUnexpectedEnd = null;
    sC.once('group-call:ring-timeout', (p) => {
      cPartialTimeout = p;
    });
    sA.once('group-call:ended', (p) => {
      abUnexpectedEnd = p;
    });

    const partialStart = await new Promise((r) =>
      sA.emit('group-call:start', { conversationId: group._id.toString(), callType: 'voice' }, r)
    );
    assert.equal(partialStart.success, true, '8a. Khởi tạo cuộc gọi kiểm tra partial timeout');
    const partialCallId = partialStart.callState.callId;

    const bJoinPartial = await new Promise((r) =>
      sB.emit('group-call:join', { callId: partialCallId }, r)
    );
    assert.equal(bJoinPartial.success, true, '8b. B bắt máy trước khi hết timeout');

    await new Promise((r) => setTimeout(r, 850));
    assert.equal(
      cPartialTimeout?.callId,
      partialCallId,
      '8c. C (không bắt máy) nhận group-call:ring-timeout đúng hạn'
    );
    assert.equal(
      abUnexpectedEnd,
      null,
      '8d. Cuộc gọi giữa A và B KHÔNG bị ngắt khi C bị ring-timeout'
    );

    const partialDoc = await CallSession.findOne({ callId: partialCallId }).lean();
    assert.equal(partialDoc.status, 'connected', '8e. CallSession vẫn connected sau partial timeout');
    const cPart = (partialDoc.participants || []).find(
      (p) => p.userId.toString() === userC._id.toString()
    );
    assert.equal(cPart?.status, 'missed', '8f. Riêng C được chuyển sang trạng thái missed');

    // 9. Call Busy Isolation: A đang trong cuộc gọi nhóm -> gọi 1-1 tới A bị báo BUSY, A gọi 1-1 bị báo ALREADY_IN_CALL
    const [fa, fb] = [userA._id.toString(), userE._id.toString()].sort();
    await Friendship.create({ userA: fa, userB: fb, pairKey: `${fa}:${fb}`, users: [fa, fb] });
    const privConv = await Conversation.create({
      type: 'private',
      createdBy: userA._id,
      members: [userA._id, userE._id],
    });

    const eCallsBusyA = await new Promise((r) =>
      sE.emit('call:start', { conversationId: privConv._id.toString(), callType: 'voice' }, r)
    );
    assert.equal(eCallsBusyA.success, false);
    assert.equal(eCallsBusyA.code, 'BUSY', '9a. Gọi 1-1 tới A đang trong cuộc gọi nhóm bị báo BUSY');

    const aCallsEWhileInGroup = await new Promise((r) =>
      sA.emit('call:start', { conversationId: privConv._id.toString(), callType: 'voice' }, r)
    );
    assert.equal(aCallsEWhileInGroup.success, false);
    assert.equal(
      aCallsEWhileInGroup.code,
      'ALREADY_IN_CALL',
      '9b. A đang trong cuộc gọi nhóm không thể khởi tạo cuộc gọi 1-1'
    );

    // Kết thúc cuộc gọi nhóm partial để kiểm tra chiều ngược lại (đang gọi 1-1 -> không thể gọi nhóm / không bị đổ chuông nhóm)
    await new Promise((r) => sB.emit('group-call:leave', { callId: partialCallId }, r));
    await new Promise((r) => setTimeout(r, 100));

    const directStart = await new Promise((r) =>
      sA.emit('call:start', { conversationId: privConv._id.toString(), callType: 'voice' }, r)
    );
    assert.equal(directStart.success, true, '9c. A khởi tạo cuộc gọi 1-1 với E thành công');

    const aStartGroupWhileDirect = await new Promise((r) =>
      sA.emit('group-call:start', { conversationId: group._id.toString(), callType: 'voice' }, r)
    );
    assert.equal(aStartGroupWhileDirect.success, false);
    assert.equal(
      aStartGroupWhileDirect.code,
      'USER_BUSY',
      '9d. A đang gọi 1-1 không thể khởi tạo cuộc gọi nhóm (USER_BUSY)'
    );

    let aGotGroupRingWhileDirect = false;
    sA.once('group-call:incoming', () => {
      aGotGroupRingWhileDirect = true;
    });
    const bStartsGroup = await new Promise((r) =>
      sB.emit('group-call:start', { conversationId: group._id.toString(), callType: 'voice' }, r)
    );
    assert.equal(bStartsGroup.success, true);
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(
      aGotGroupRingWhileDirect,
      false,
      '9e. A đang gọi 1-1 KHÔNG nhận group-call:incoming để tránh đổ chuông chồng'
    );

    await new Promise((r) => sB.emit('group-call:leave', { callId: bStartsGroup.callState.callId }, r));
    await new Promise((r) => sA.emit('call:end', { callId: directStart.callId }, r));

    await Conversation.deleteOne({ _id: privConv._id });
    await Friendship.deleteMany({ users: userA._id });

    console.log('\n🎉 TẤT CẢ KIỂM THỬ GROUP CALL WEBRTC MESH ĐỀU PASS!');
  } finally {
    sockets.forEach((s) => s.disconnect());
    await Message.deleteMany({ conversationId: group._id });
    await CallSession.deleteMany({ conversationId: group._id });
    await Conversation.deleteOne({ _id: group._id });
    await User.deleteMany({ _id: { $in: users.map((u) => u._id) } });
    await new Promise((resolve) => server.close(resolve));
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('❌ FAIL:', err);
  process.exit(1);
});
