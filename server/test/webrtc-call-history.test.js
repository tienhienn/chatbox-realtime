process.env.NODE_ENV = 'test';
process.env.CALL_RING_TIMEOUT_MS = '600';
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

    // Cho phép socket nhận thông báo hội thoại (gửi đúng payload object { conversationId })
    socketA.emit('conversation:join', { conversationId: conversation._id.toString() });
    socketB.emit('conversation:join', { conversationId: conversation._id.toString() });
    await new Promise((r) => setTimeout(r, 200));

    // Đếm tổng số sự kiện message:new mà mỗi socket nhận được để chứng minh không bị bắn đúp
    let socketAMessageNewCount = 0;
    let socketBMessageNewCount = 0;
    socketA.on('message:new', () => {
      socketAMessageNewCount++;
    });
    socketB.on('message:new', () => {
      socketBMessageNewCount++;
    });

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
    assert(
      savedRejectMsg?.content === 'Cuộc gọi đã bị từ chối',
      'Nội dung hiển thị là "Cuộc gọi đã bị từ chối"'
    );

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
    // TEST 5: Cuộc gọi Video (callType: 'video'), Bật/Tắt Camera & Lịch sử Video
    // -------------------------------------------------------------
    console.log('\n--- 5. Kiểm thử cuộc gọi Video (callType: video), bật/tắt Camera & lưu lịch sử ---');

    const incomingVideoPromise = waitForSocketEvent(socketB, 'call:incoming');
    const startVideoRes = await new Promise((res) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conversation._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'video',
          offer: { type: 'offer', sdp: 'v=0\r\nm=video...' },
        },
        res
      );
    });
    assert(startVideoRes?.success === true, 'Bắt đầu cuộc gọi video thành công');
    assert(startVideoRes?.callType === 'video', 'Phản hồi call:start trả về callType = "video"');

    const incomingVideoData = await incomingVideoPromise;
    assert(incomingVideoData?.callType === 'video', 'Người nhận B nhận được sự kiện call:incoming với callType = "video"');

    const videoCallId = startVideoRes.callId;
    const acceptVideoRes = await new Promise((res) => {
      socketB.emit(
        'call:accept',
        { callId: videoCallId, answer: { type: 'answer', sdp: 'v=0\r\nm=video...' } },
        res
      );
    });
    assert(acceptVideoRes?.status === 'connected', 'Bob chấp nhận cuộc gọi video thành công');

    // Kiểm thử bật/tắt camera (isVideoOff)
    const mediaTogglePromise = waitForSocketEvent(socketB, 'call:media-toggle');
    socketA.emit('call:media-toggle', {
      callId: videoCallId,
      isVideoOff: true,
    });
    const mediaToggleData = await mediaTogglePromise;
    assert(mediaToggleData?.isVideoOff === true, 'Bob nhận được trạng thái Alice tắt camera (isVideoOff = true)');
    assert(
      typeof mediaToggleData?.isAudioMuted === 'undefined',
      'Trạng thái micro không bị ghi đè khi chỉ bật/tắt camera'
    );

    await new Promise((r) => setTimeout(r, 1200));

    const videoMsgPromiseA = waitForSocketEvent(socketA, 'message:new');
    const endVideoRes = await new Promise((res) => {
      socketB.emit('call:end', { callId: videoCallId, reason: 'Kết thúc cuộc gọi video' }, res);
    });
    assert(endVideoRes?.success === true, 'Kết thúc cuộc gọi video thành công');

    const videoMsgEvent = await videoMsgPromiseA;
    assert(
      videoMsgEvent?.message?.callInfo?.callType === 'video',
      'Tin nhắn lịch sử cuộc gọi có callInfo.callType === "video"'
    );
    assert(
      videoMsgEvent?.message?.content === 'Cuộc gọi video',
      'Nội dung tin nhắn lịch sử là "Cuộc gọi video"'
    );
    assert(
      videoMsgEvent?.message?.callInfo?.durationSeconds >= 1,
      `Thời lượng cuộc gọi video chính xác (${videoMsgEvent?.message?.callInfo?.durationSeconds}s)`
    );

    // -------------------------------------------------------------
    // TEST 6: REST API truy vấn lịch sử tin nhắn cuộc gọi
    // -------------------------------------------------------------
    console.log('\n--- 6. Kiểm thử REST API truy vấn lịch sử hội thoại có tin nhắn cuộc gọi ---');

    const apiRes = await fetch(`${BASE_URL}/api/conversations/${conversation._id}/messages`, {
      headers: {
        Authorization: `Bearer ${tokenA}`,
      },
    });
    const apiData = await apiRes.json();
    assert(apiData?.success === true, 'Gọi GET /api/conversations/:id/messages thành công');

    const callMessagesInApi = (apiData.messages || []).filter((m) => m.type === 'call');
    assert(
      callMessagesInApi.length >= 4,
      `REST API trả về đủ các tin nhắn cuộc gọi thoại & video (${callMessagesInApi.length} cuộc gọi)`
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

    // -------------------------------------------------------------
    // TEST 7: Cuộc gọi nhỡ khi hết thời gian đổ chuông (Status: missed)
    // -------------------------------------------------------------
    console.log('\n--- 7. Kiểm thử cuộc gọi nhỡ do hết thời gian chờ (missed / timeout) ---');

    const startMissedRes = await new Promise((res) => {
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
    assert(startMissedRes?.success === true, 'Bắt đầu cuộc gọi kiểm thử missed thành công');
    const missedCallId = startMissedRes.callId;

    const timeoutPromiseA = waitForSocketEvent(socketA, 'call:timeout', 2500);
    const missedMsgPromise = waitForSocketEvent(socketA, 'message:new', 2500);

    const [timeoutDataA, missedMsgEvent] = await Promise.all([timeoutPromiseA, missedMsgPromise]);
    assert(timeoutDataA?.callId === missedCallId, 'Nhận được sự kiện call:timeout đúng callId');
    assert(
      missedMsgEvent?.message?.callInfo?.status === 'missed',
      'Tin nhắn lịch sử cuộc gọi nhỡ có status = "missed"'
    );
    assert(
      missedMsgEvent?.message?.content === 'Cuộc gọi nhỡ',
      'Nội dung tin nhắn cuộc gọi nhỡ là "Cuộc gọi nhỡ"'
    );
    const missedCountInDb = await Message.countDocuments({ 'callInfo.callId': missedCallId });
    assert(missedCountInDb === 1, 'Chính xác 1 bản ghi MongoDB cho cuộc gọi nhỡ');

    // -------------------------------------------------------------
    // TEST 8: Cả hai bên cúp máy cùng lúc (Simultaneous hangup) & gửi đúp call:end
    // -------------------------------------------------------------
    console.log('\n--- 8. Kiểm thử cả hai bên cúp máy đồng thời & gửi lặp call:end ---');

    const startSimulRes = await new Promise((res) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conversation._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'video',
        },
        res
      );
    });
    const simulCallId = startSimulRes.callId;
    await new Promise((res) => {
      socketB.emit('call:accept', { callId: simulCallId }, res);
    });
    socketA.emit('call:connected', { callId: simulCallId });
    await new Promise((r) => setTimeout(r, 1100));

    // Cả hai bên gửi call:end đồng thời + gửi bồi thêm 2 sự kiện call:end trùng lặp
    await Promise.all([
      new Promise((res) => socketA.emit('call:end', { callId: simulCallId }, res)),
      new Promise((res) => socketB.emit('call:end', { callId: simulCallId }, res)),
      new Promise((res) => socketA.emit('call:end', { callId: simulCallId }, res)),
      new Promise((res) => socketB.emit('call:end', { callId: simulCallId, failed: true }, res)),
    ]);

    await new Promise((r) => setTimeout(r, 200));
    const simulDocs = await Message.find({ 'callInfo.callId': simulCallId });
    assert(simulDocs.length === 1, 'Cúp máy đồng thời chỉ tạo chính xác 1 bản ghi trong MongoDB');
    assert(
      simulDocs[0]?.callInfo?.status === 'completed',
      'Trạng thái cuộc gọi khi cúp máy đồng thời vẫn giữ nguyên "completed", không bị ghi đè thành failed'
    );

    // -------------------------------------------------------------
    // TEST 9: Gửi đúp call:reject & Tính bất biến của trạng thái cuối (Terminal State Immutability)
    // -------------------------------------------------------------
    console.log('\n--- 9. Kiểm thử gửi đúp call:reject & tính bất biến của trạng thái kết thúc ---');

    const startDupRejRes = await new Promise((res) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conversation._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'video',
        },
        res
      );
    });
    const dupRejCallId = startDupRejRes.callId;

    // Gửi liên tiếp nhiều sự kiện call:reject và call:end sau đó
    await Promise.all([
      new Promise((res) => socketB.emit('call:reject', { callId: dupRejCallId }, res)),
      new Promise((res) => socketB.emit('call:reject', { callId: dupRejCallId }, res)),
    ]);
    await new Promise((res) => socketA.emit('call:end', { callId: dupRejCallId }, res));

    const dupRejDocs = await Message.find({ 'callInfo.callId': dupRejCallId });
    assert(dupRejDocs.length === 1, 'Gửi đúp call:reject + call:end chỉ tạo đúng 1 bản ghi trong MongoDB');
    assert(
      dupRejDocs[0]?.callInfo?.status === 'rejected',
      'Trạng thái "rejected" là bất biến, không bị call:end đến sau ghi đè'
    );

    // -------------------------------------------------------------
    // TEST 10: Cuộc gọi không thành công khi WebRTC lỗi trước khi kết nối media (status: failed)
    // -------------------------------------------------------------
    console.log('\n--- 10. Kiểm thử cuộc gọi thất bại kỹ thuật WebRTC (failed) ---');

    const startFailRes = await new Promise((res) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conversation._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'video',
        },
        res
      );
    });
    const failedCallId = startFailRes.callId;

    // Bob bấm chấp nhận nhưng ICE/WebRTC thất bại trước khi call:connected
    await new Promise((res) => {
      socketB.emit('call:accept', { callId: failedCallId }, res);
    });
    await new Promise((res) => {
      socketA.emit(
        'call:end',
        { callId: failedCallId, reason: 'Kết nối ICE thất bại.', failed: true },
        res
      );
    });

    const failedDoc = await Message.findOne({ 'callInfo.callId': failedCallId });
    assert(!!failedDoc, 'Bản ghi cuộc gọi failed được lưu trong MongoDB');
    assert(failedDoc?.callInfo?.status === 'failed', 'Trạng thái bản ghi là "failed"');
    assert(
      failedDoc?.content === 'Cuộc gọi không thành công',
      'Nội dung bản ghi là "Cuộc gọi không thành công"'
    );
    assert(failedDoc?.callInfo?.durationSeconds === 0, 'Thời lượng cuộc gọi failed bằng 0s');

    // -------------------------------------------------------------
    // TEST 11: Ngắt kết nối Socket sau khi cuộc gọi đã hoàn tất không tạo bản ghi thứ 2
    // & kiểm chứng không bắn đúp message:new cho mỗi người dùng
    // -------------------------------------------------------------
    console.log('\n--- 11. Kiểm thử disconnect sau khi kết thúc & kiểm chứng không bắn đúp message:new ---');

    const totalCallsExecuted = 8; // Test 1, 2, 3, 5, 7, 8, 9, 10
    const totalCallMessagesInDb = await Message.countDocuments({
      conversationId: conversation._id,
      type: 'call',
    });
    assert(
      totalCallMessagesInDb === totalCallsExecuted,
      `Tổng số bản ghi call trong DB (${totalCallMessagesInDb}) khớp chính xác tổng số cuộc gọi (${totalCallsExecuted})`
    );
    assert(
      socketAMessageNewCount === totalCallsExecuted,
      `Socket A nhận chính xác 1 sự kiện message:new cho mỗi cuộc gọi (${socketAMessageNewCount}/${totalCallsExecuted})`
    );
    assert(
      socketBMessageNewCount === totalCallsExecuted,
      `Socket B nhận chính xác 1 sự kiện message:new cho mỗi cuộc gọi (${socketBMessageNewCount}/${totalCallsExecuted})`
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
