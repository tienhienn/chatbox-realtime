/**
 * Kiểm thử: Lưu nhạc chuông cuộc gọi đến & Tự động kết thúc cuộc gọi sau timeout (30s default)
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { io as ioClient } from 'socket.io-client';

import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';
const { getCallRingTimeoutMs } = await import('../src/config/env.js');
if (!process.env.CALL_RING_TIMEOUT_MS) {
  assert.equal(getCallRingTimeoutMs(), 30000, 'CALL_RING_TIMEOUT_MS mặc định phải là 30000ms (30s)');
}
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
  serverIo.attach(server);
  setupSocketIO(serverIo);

  const { baseUrl } = await listenTestServer(server, 'TEST_PORT_RINGTONE_TIMEOUT');
  const stamp = Date.now();

  const [caller, callee] = await Promise.all([
    User.create({
      username: `rt_caller_${stamp}`,
      passwordHash: 'hash',
      displayName: 'Caller RT',
      callPermission: 'allowed',
      voiceCallEnabled: true,
      videoCallEnabled: true,
    }),
    User.create({
      username: `rt_callee_${stamp}`,
      passwordHash: 'hash',
      displayName: 'Callee RT',
      callPermission: 'allowed',
      voiceCallEnabled: true,
      videoCallEnabled: true,
    }),
  ]);

  const [fa, fb] = [caller._id.toString(), callee._id.toString()].sort();
  await Friendship.create({ userA: fa, userB: fb, pairKey: `${fa}:${fb}`, users: [fa, fb] });

  const conv = await Conversation.create({
    type: 'private',
    createdBy: caller._id,
    members: [caller._id, callee._id],
  });

  const callerToken = signToken({ id: caller._id, username: caller.username });
  const calleeToken = signToken({ id: callee._id, username: callee.username });

  const sCaller = ioClient(baseUrl, { auth: { token: callerToken }, transports: ['websocket'] });
  const sCallee = ioClient(baseUrl, { auth: { token: calleeToken }, transports: ['websocket'] });

  await Promise.all([
    new Promise((res) => sCaller.on('connect', res)),
    new Promise((res) => sCallee.on('connect', res)),
  ]);

  try {
    // 1. Lưu nhạc chuông hợp lệ & từ chối nhạc chuông sai
    assert.equal(
      callee.chatSettings?.incomingRingtone || 'e-la-khong-the',
      'e-la-khong-the',
      '1a. Nhạc chuông mặc định tương thích ngược là e-la-khong-the'
    );

    const saveOk = await apiJson(
      baseUrl,
      'PATCH',
      '/api/users/me/ringtone',
      { ringtoneId: 'tay-du-ky' },
      calleeToken
    );
    assert.equal(saveOk.status, 200, '1b. Lưu nhạc chuông hợp lệ thành công');
    assert.equal(saveOk.data.incomingRingtone, 'tay-du-ky');

    const meRes = await apiJson(baseUrl, 'GET', '/api/auth/me', null, calleeToken);
    assert.equal(
      meRes.data.user.chatSettings.incomingRingtone,
      'tay-du-ky',
      '1c. Lựa chọn nhạc chuông được lưu bền vững trong MongoDB'
    );

    const saveBad = await apiJson(
      baseUrl,
      'PATCH',
      '/api/users/me/ringtone',
      { ringtoneId: 'non_existent_ringtone' },
      calleeToken
    );
    assert.equal(saveBad.status, 400, '1d. Từ chối ringtoneId không hợp lệ');

    // 2. Gọi không bắt máy -> tự động timeout & báo "Người nhận không bắt máy."
    let callerTimeoutEvent = null;
    let calleeTimeoutEvent = null;
    sCaller.once('call:timeout', (p) => {
      callerTimeoutEvent = p;
    });
    sCallee.once('call:timeout', (p) => {
      calleeTimeoutEvent = p;
    });

    const startRes = await new Promise((resolve) => {
      sCaller.emit(
        'call:start',
        { conversationId: conv._id.toString(), callType: 'voice' },
        resolve
      );
    });
    assert.equal(startRes.success, true, '2a. Khởi tạo cuộc gọi thành công');
    const callId1 = startRes.callId;

    await new Promise((r) => setTimeout(r, 850));
    assert.ok(callerTimeoutEvent && callerTimeoutEvent.callId === callId1, '2b. Caller nhận call:timeout');
    assert.ok(calleeTimeoutEvent && calleeTimeoutEvent.callId === callId1, '2c. Callee nhận call:timeout');
    assert.ok(
      callerTimeoutEvent.reason.includes('Người nhận không bắt máy'),
      '2d. Caller thấy thông báo Người nhận không bắt máy'
    );

    const dbCall1 = await CallSession.findOne({ callId: callId1 });
    assert.equal(dbCall1.status, 'missed', '2e. CallSession chuyển trạng thái missed');
    assert.equal(dbCall1.durationSeconds, 0, '2f. Không tính thời lượng vào cuộc gọi nhỡ');

    // Bắt máy sau khi đã timeout -> bị từ chối
    const lateAccept = await new Promise((resolve) => {
      sCallee.emit('call:accept', { callId: callId1 }, resolve);
    });
    assert.equal(lateAccept.success, false, '2g. Không thể bắt máy sau khi đã timeout');

    // 3. Bắt máy trước timeout -> cuộc gọi kết nối và KHÔNG bị timeout bởi timer 30s
    let timeoutDuringConnected = false;
    sCaller.on('call:timeout', () => {
      timeoutDuringConnected = true;
    });

    const startRes2 = await new Promise((resolve) => {
      sCaller.emit(
        'call:start',
        { conversationId: conv._id.toString(), callType: 'video' },
        resolve
      );
    });
    assert.equal(startRes2.success, true, '3a. Khởi tạo cuộc gọi video thứ 2 thành công');
    const callId2 = startRes2.callId;

    const acceptOk = await new Promise((resolve) => {
      sCallee.emit('call:accept', { callId: callId2 }, resolve);
    });
    assert.equal(acceptOk.success, true, '3b. Bắt máy trước khi hết hạn thành công');

    await new Promise((r) => setTimeout(r, 800));
    assert.equal(
      timeoutDuringConnected,
      false,
      '3c. Cuộc gọi đã kết nối KHÔNG bị ring timeout ngắt'
    );

    await new Promise((resolve) => {
      sCaller.emit('call:end', { callId: callId2 }, resolve);
    });

    console.log('\n🎉 TẤT CẢ KIỂM THỬ RINGTONE & 30S CALL TIMEOUT ĐỀU PASS!');
  } finally {
    sCaller.disconnect();
    sCallee.disconnect();
    await Message.deleteMany({ conversationId: conv._id });
    await CallSession.deleteMany({ conversationId: conv._id });
    await Conversation.deleteOne({ _id: conv._id });
    await Friendship.deleteMany({ users: caller._id });
    await User.deleteMany({ _id: { $in: [caller._id, callee._id] } });
    await new Promise((resolve) => server.close(resolve));
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('❌ FAIL:', err);
  process.exit(1);
});
