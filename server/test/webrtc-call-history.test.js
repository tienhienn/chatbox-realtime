process.env.NODE_ENV = 'test';
import http from 'http';
import mongoose from 'mongoose';
import { io as ClientIO } from 'socket.io-client';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { Server: SocketIOServer } = await import('socket.io');
const { signToken } = await import('../src/utils/token.js');

const TEST_PORT = 5011;
const BASE_URL = `http://localhost:${TEST_PORT}`;

let testHttpServer;
let testIo;
let passCount = 0;
let failCount = 0;

function assert(condition, testName, extraInfo = '') {
  if (condition) {
    console.log(`\x1b[32m✔ PASS:\x1b[0m ${testName}`);
    passCount++;
  } else {
    console.error(`\x1b[31m✖ FAIL:\x1b[0m ${testName} ${extraInfo ? `- ${extraInfo}` : ''}`);
    failCount++;
  }
}

function createClientSocket(token) {
  return ClientIO(BASE_URL, {
    auth: { token },
    transports: ['websocket'],
    forceNew: true,
  });
}

function waitForSocketEvent(socket, eventName, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`Timeout waiting for event "${eventName}"`));
    }, timeoutMs);
    socket.once(eventName, (data) => {
      clearTimeout(timer);
      resolve(data);
    });
  });
}

async function run() {
  console.log('\n======================================================');
  console.log('📞 BẮT ĐẦU KIỂM THỬ CALL HISTORY, DURATION & CALL AGAIN');
  console.log('======================================================\n');

  try {
    testHttpServer = http.createServer(app);
    testIo = new SocketIOServer(testHttpServer, {
      cors: { origin: '*', credentials: true },
    });
    app.set('io', testIo);
    setupSocketIO(testIo);

    await new Promise((resolve) => testHttpServer.listen(TEST_PORT, resolve));
    console.log(`[Test Server] Đang lắng nghe tại cổng ${TEST_PORT}`);

    if (mongoose.connection.readyState !== 1) {
      await new Promise((resolve) => mongoose.connection.once('open', resolve));
    }

    const ts = Date.now();
    const userA = await User.create({
      username: `callhist_a_${ts}`,
      email: `callhist_a_${ts}@chatweb.test`,
      passwordHash: 'hash',
      displayName: 'Alice Voice',
    });
    const userB = await User.create({
      username: `callhist_b_${ts}`,
      email: `callhist_b_${ts}@chatweb.test`,
      passwordHash: 'hash',
      displayName: 'Bob Voice',
    });

    const tokenA = signToken({ id: userA._id, username: userA.username });
    const tokenB = signToken({ id: userB._id, username: userB.username });

    const sortedIds = [userA._id.toString(), userB._id.toString()].sort();
    const privateKey = `${sortedIds[0]}_${sortedIds[1]}`;

    const conversation = await Conversation.create({
      type: 'private',
      privateKey,
      members: [userA._id, userB._id],
      createdBy: userA._id,
    });

    const socketA = createClientSocket(tokenA);
    const socketB = createClientSocket(tokenB);

    await Promise.all([
      new Promise((res) => socketA.on('connect', res)),
      new Promise((res) => socketB.on('connect', res)),
    ]);

    // Cho phép socket nhận thông báo hội thoại
    socketA.emit('conversation:join', conversation._id.toString());
    socketB.emit('conversation:join', conversation._id.toString());
    await new Promise((r) => setTimeout(r, 200));

    // -------------------------------------------------------------
    // TEST 1: Cuộc gọi thành công (Status: completed, Duration > 0)
    // -------------------------------------------------------------
    console.log('\n--- 1. Kiểm thử cuộc gọi thành công (completed) & tính thời lượng ---');

    let completedCallId = null;
    const startRes1 = await new Promise((res) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conversation._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
        },
        res
      );
    });

    assert(startRes1?.success === true, 'Bắt đầu cuộc gọi 1 thành công', JSON.stringify(startRes1));
    completedCallId = startRes1.callId;

    // Bob chấp nhận cuộc gọi
    const acceptRes1 = await new Promise((res) => {
      socketB.emit('call:accept', { callId: completedCallId }, res);
    });
    assert(acceptRes1?.status === 'connected', 'Bob chấp nhận cuộc gọi thành công');

    // Chờ 1.5 giây để tích lũy thời lượng cuộc gọi
    await new Promise((r) => setTimeout(r, 1500));

    // Lắng nghe sự kiện message:new và conversation:updated trên cả socketA và socketB
    const msgPromiseA = waitForSocketEvent(socketA, 'message:new');
    const msgPromiseB = waitForSocketEvent(socketB, 'message:new');
    const convPromiseA = waitForSocketEvent(socketA, 'conversation:updated');

    // Alice kết thúc cuộc gọi
    const endRes1 = await new Promise((res) => {
      socketA.emit('call:end', { callId: completedCallId, reason: 'Kết thúc cuộc gọi bình thường' }, res);
    });
    assert(endRes1?.success === true, 'Alice kết thúc cuộc gọi thành công');

    const [receivedMsgA, receivedMsgB, updatedConvA] = await Promise.all([
      msgPromiseA,
      msgPromiseB,
      convPromiseA,
    ]);

    assert(receivedMsgA?.message?.type === 'call', 'Socket A nhận được sự kiện message:new loại call');
    assert(receivedMsgB?.message?.type === 'call', 'Socket B nhận được sự kiện message:new loại call');
    assert(
      receivedMsgA?.message?.callInfo?.status === 'completed',
      'Trạng thái cuộc gọi nhận qua socket là completed'
    );
    assert(
      receivedMsgA?.message?.callInfo?.durationSeconds >= 1,
      `Thời lượng cuộc gọi chính xác (server-authoritative: ${receivedMsgA?.message?.callInfo?.durationSeconds}s)`
    );

    // Kiểm tra trực tiếp trong MongoDB
    const savedMsg1 = await Message.findOne({ 'callInfo.callId': completedCallId });
    assert(!!savedMsg1, 'Bản ghi tin nhắn cuộc gọi được lưu thành công trong MongoDB');
    assert(savedMsg1?.type === 'call', 'Loại tin nhắn lưu trong MongoDB là "call"');
    assert(savedMsg1?.callInfo?.status === 'completed', 'Trạng thái lưu trong MongoDB là "completed"');
    assert(savedMsg1?.callInfo?.durationSeconds >= 1, 'Thời lượng lưu trong MongoDB >= 1s');
    assert(
      savedMsg1?.callInfo?.callerId?.toString() === userA._id.toString(),
      'CallerId trong MongoDB là userA'
    );
    assert(
      savedMsg1?.callInfo?.receiverId?.toString() === userB._id.toString(),
      'ReceiverId trong MongoDB là userB'
    );
    assert(!!savedMsg1?.callInfo?.answeredAt, 'Thời điểm trả lời answeredAt được ghi nhận chính xác');

    const checkConv1 = await Conversation.findById(conversation._id);
    assert(
      checkConv1?.lastMessageId?.toString() === savedMsg1._id.toString(),
      'lastMessageId của hội thoại được cập nhật tới tin nhắn cuộc gọi vừa xong'
    );

    // -------------------------------------------------------------
    // TEST 2: Cuộc gọi bị từ chối (Status: rejected, Duration = 0)
    // -------------------------------------------------------------
    console.log('\n--- 2. Kiểm thử cuộc gọi bị từ chối (rejected) ---');

    const startRes2 = await new Promise((res) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conversation._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
        },
        res
      );
    });
    assert(startRes2?.success === true, 'Bắt đầu cuộc gọi 2 thành công');
    const rejectCallId = startRes2.callId;

    const msgRejectPromise = waitForSocketEvent(socketA, 'message:new');
    const rejectRes = await new Promise((res) => {
      socketB.emit('call:reject', { callId: rejectCallId, reason: 'Bận họp' }, res);
    });
    assert(rejectRes?.success === true, 'Bob từ chối cuộc gọi thành công');

    const rejectMsgEvent = await msgRejectPromise;
    assert(
      rejectMsgEvent?.message?.callInfo?.status === 'rejected',
      'Sự kiện message:new có status là "rejected"'
    );
    assert(
      rejectMsgEvent?.message?.callInfo?.durationSeconds === 0,
      'Thời lượng cuộc gọi từ chối là 0s'
    );

    const savedRejectMsg = await Message.findOne({ 'callInfo.callId': rejectCallId });
    assert(savedRejectMsg?.callInfo?.status === 'rejected', 'Bản ghi MongoDB có status "rejected"');
    assert(savedRejectMsg?.content === 'Cuộc gọi bị từ chối', 'Nội dung hiển thị là "Cuộc gọi bị từ chối"');

    // -------------------------------------------------------------
    // TEST 3: Cuộc gọi đã hủy (Status: cancelled, Duration = 0)
    // -------------------------------------------------------------
    console.log('\n--- 3. Kiểm thử cuộc gọi người gọi tự hủy (cancelled) ---');

    const startRes3 = await new Promise((res) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conversation._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
        },
        res
      );
    });
    assert(startRes3?.success === true, 'Bắt đầu cuộc gọi 3 thành công');
    const cancelCallId = startRes3.callId;

    const msgCancelPromise = waitForSocketEvent(socketB, 'message:new');
    const cancelRes = await new Promise((res) => {
      socketA.emit('call:end', { callId: cancelCallId, reason: 'Hủy cuộc gọi' }, res);
    });
    assert(cancelRes?.success === true, 'Alice hủy cuộc gọi thành công');

    const cancelMsgEvent = await msgCancelPromise;
    assert(
      cancelMsgEvent?.message?.callInfo?.status === 'cancelled',
      'Sự kiện message:new có status là "cancelled"'
    );

    const savedCancelMsg = await Message.findOne({ 'callInfo.callId': cancelCallId });
    assert(savedCancelMsg?.callInfo?.status === 'cancelled', 'Bản ghi MongoDB có status "cancelled"');
    assert(savedCancelMsg?.content === 'Cuộc gọi đã hủy', 'Nội dung hiển thị là "Cuộc gọi đã hủy"');

    // -------------------------------------------------------------
    // TEST 4: Chống trùng lặp (Idempotency & Unique constraint trên callId)
    // -------------------------------------------------------------
    console.log('\n--- 4. Kiểm thử chống trùng lặp và Index duy nhất (Unique Index) ---');

    // Thử gửi lại lệnh call:end cùng callId đã kết thúc
    await new Promise((res) => {
      socketA.emit('call:end', { callId: cancelCallId }, res);
    });

    const callMsgCount = await Message.countDocuments({ 'callInfo.callId': cancelCallId });
    assert(callMsgCount === 1, `Chính xác 1 bản ghi lịch sử tồn tại cho callId ${cancelCallId}`);

    // Thử tạo trực tiếp bản ghi trùng callId vào MongoDB để kiểm chứng Unique Index
    let threwDuplicateError = false;
    try {
      await Message.create({
        conversationId: conversation._id,
        senderId: userA._id,
        content: 'Bản ghi lặp',
        type: 'call',
        callInfo: {
          callId: completedCallId, // Đã tồn tại ở test 1
          callerId: userA._id,
          receiverId: userB._id,
          status: 'completed',
          durationSeconds: 10,
        },
      });
    } catch (err) {
      if (err.code === 11000) {
        threwDuplicateError = true;
      }
    }
    assert(
      threwDuplicateError,
      'MongoDB kích hoạt lỗi mã 11000 (duplicate key) khi tạo tin nhắn trùng callInfo.callId'
    );

    // -------------------------------------------------------------
    // TEST 5: REST API truy vấn lịch sử tin nhắn cuộc gọi
    // -------------------------------------------------------------
    console.log('\n--- 5. Kiểm thử REST API truy vấn lịch sử hội thoại có tin nhắn cuộc gọi ---');

    const apiRes = await fetch(`${BASE_URL}/api/conversations/${conversation._id}/messages`, {
      headers: {
        Authorization: `Bearer ${tokenA}`,
      },
    });
    const apiData = await apiRes.json();
    assert(apiData?.success === true, 'Gọi GET /api/conversations/:id/messages thành công');

    const callMessagesInApi = (apiData.messages || []).filter((m) => m.type === 'call');
    assert(
      callMessagesInApi.length >= 3,
      `REST API trả về đủ các tin nhắn cuộc gọi (${callMessagesInApi.length} cuộc gọi)`
    );

    const firstApiCall = callMessagesInApi.find((m) => m.callInfo?.callId === completedCallId);
    assert(
      firstApiCall?.callInfo?.callerId?.username === userA.username,
      'callInfo.callerId được populate username đầy đủ trong REST API'
    );
    assert(
      firstApiCall?.callInfo?.receiverId?.username === userB.username,
      'callInfo.receiverId được populate username đầy đủ trong REST API'
    );

    // Dọn dẹp sockets
    socketA.disconnect();
    socketB.disconnect();

    // Dọn dẹp dữ liệu test trong database test
    await Message.deleteMany({ conversationId: conversation._id });
    await Conversation.deleteOne({ _id: conversation._id });
    await User.deleteMany({ _id: { $in: [userA._id, userB._id] } });

    console.log('\n======================================================');
    console.log(`KẾT QUẢ KIỂM THỬ: ${passCount} PASSED, ${failCount} FAILED`);
    console.log('======================================================\n');

    testHttpServer.close();
    process.exit(failCount === 0 ? 0 : 1);
  } catch (error) {
    console.error('Lỗi ngoại lệ trong quá trình kiểm thử:', error);
    if (testHttpServer) testHttpServer.close();
    process.exit(1);
  }
}

run();
