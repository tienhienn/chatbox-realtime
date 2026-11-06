import http from 'http';
import mongoose from 'mongoose';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { Server: SocketIOServer } = await import('socket.io');
const { signToken } = await import('../src/utils/token.js');

let BASE_URL = '';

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

async function run() {
  console.log('\n======================================================');
  console.log('📞 BẮT ĐẦU KIỂM THỬ WEBRTC 1-1 VOICE CALL SIGNALING');
  console.log('======================================================\n');

  try {
    testHttpServer = http.createServer(app);
    testIo = new SocketIOServer(testHttpServer, {
      cors: { origin: '*', credentials: true },
    });
    app.set('io', testIo);
    setupSocketIO(testIo);

    await ensureTestDatabaseConnected();
    const { port, baseUrl } = await listenTestServer(testHttpServer, 'TEST_PORT_WEBRTC');
    BASE_URL = baseUrl;
    console.log(`[Test Call Server] Đang lắng nghe tại cổng ${port}`);

    const ts = Date.now();
    const userA = await User.create({
      username: `call_alice_${ts}`,
      email: `alice_${ts}@chatweb.test`,
      passwordHash: 'hash',
      displayName: 'Alice WebRTC',
    });
    const userB = await User.create({
      username: `call_bob_${ts}`,
      email: `bob_${ts}@chatweb.test`,
      passwordHash: 'hash',
      displayName: 'Bob WebRTC',
    });
    const userC = await User.create({
      username: `call_charlie_${ts}`,
      email: `charlie_${ts}@chatweb.test`,
      passwordHash: 'hash',
      displayName: 'Charlie Outsider',
    });

    const tokenA = signToken({ id: userA._id, username: userA.username });
    const tokenB = signToken({ id: userB._id, username: userB.username });
    const tokenC = signToken({ id: userC._id, username: userC.username });

    const privateConv = await Conversation.create({
      type: 'private',
      members: [userA._id, userB._id],
      createdBy: userA._id,
      messageRequest: { status: 'accepted' },
    });

    const groupConv = await Conversation.create({
      type: 'group',
      name: 'Nhóm Test Không Gọi',
      members: [userA._id, userB._id, userC._id],
      admins: [userA._id],
      createdBy: userA._id,
    });

    // --- TEST 1: CHỐNG GỌI TRONG NHÓM & CUỘC GỌI VỚI NGƯỜI DÙNG OFFLINE ---
    const socketA = createClientSocket(tokenA);
    await new Promise((resolve) => socketA.on('connect', resolve));
    assert(socketA.connected, 'Alice kết nối Socket thành công');

    // Gọi trong group conversation -> Bị từ chối
    const groupCallRes = await new Promise((resolve) => {
      socketA.emit(
        'call:start',
        {
          conversationId: groupConv._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
        },
        resolve
      );
    });
    assert(groupCallRes.success === false, 'Từ chối gọi thoại trong group conversation');
    assert(groupCallRes.code === 'NOT_FOUND', 'Mã lỗi là NOT_FOUND đối với cuộc gọi nhóm');

    // Bob đang offline -> Gọi Bob báo OFFLINE
    const offlineCallRes = await new Promise((resolve) => {
      socketA.emit(
        'call:start',
        {
          conversationId: privateConv._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
        },
        resolve
      );
    });
    assert(offlineCallRes.success === false, 'Gọi người dùng đang offline bị từ chối');
    assert(offlineCallRes.code === 'OFFLINE', 'Mã lỗi chính xác là OFFLINE');

    // --- TEST 2: CHỐNG GỌI KHI ĐANG BỊ CHẶN (BLOCK RULES) ---
    const socketB = createClientSocket(tokenB);
    await new Promise((resolve) => socketB.on('connect', resolve));
    assert(socketB.connected, 'Bob kết nối Socket thành công');

    // Alice chặn Bob trong DB
    await User.findByIdAndUpdate(userA._id, { $addToSet: { blockedUsers: userB._id } });

    const blockedCallRes = await new Promise((resolve) => {
      socketA.emit(
        'call:start',
        {
          conversationId: privateConv._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
        },
        resolve
      );
    });
    assert(blockedCallRes.success === false, 'Gọi người dùng khi có chặn bị từ chối');
    assert(blockedCallRes.code === 'BLOCKED', 'Mã lỗi chính xác là BLOCKED');

    // Gỡ chặn
    await User.findByIdAndUpdate(userA._id, { $pull: { blockedUsers: userB._id } });

    // --- TEST 3: TỪ CHỐI CUỘC GỌI (CALL REJECT FLOW) ---
    const mockOfferSdp = { type: 'offer', sdp: 'v=0\r\no=- 12345 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n' };
    const incomingPromise1 = new Promise((resolve) => {
      socketB.once('call:incoming', resolve);
    });

    const startCall1 = await new Promise((resolve) => {
      socketA.emit(
        'call:start',
        {
          conversationId: privateConv._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
          offer: mockOfferSdp,
        },
        resolve
      );
    });
    assert(startCall1.success === true, 'Alice khởi tạo cuộc gọi thoại thành công');
    assert(Boolean(startCall1.callId), 'Nhận callId duy nhất');

    const incomingData1 = await incomingPromise1;
    assert(incomingData1.callId === startCall1.callId, 'Bob nhận đúng callId trong call:incoming');
    assert(incomingData1.caller.displayName === 'Alice WebRTC', 'Bob nhận đúng thông tin người gọi Alice');
    assert(incomingData1.offer.type === 'offer', 'Bob nhận được SDP Offer từ Alice');

    // Bob từ chối cuộc gọi
    const rejectNoticePromise = new Promise((resolve) => {
      socketA.once('call:rejected', resolve);
    });

    const rejectRes = await new Promise((resolve) => {
      socketB.emit('call:reject', { callId: startCall1.callId, reason: 'Đang bận học bài.' }, resolve);
    });
    assert(rejectRes.success === true, 'Bob gửi lệnh từ chối thành công');

    const rejectNotice = await rejectNoticePromise;
    assert(rejectNotice.callId === startCall1.callId, 'Alice nhận sự kiện call:rejected đồng bộ tức thì');
    assert(rejectNotice.reason === 'Đang bận học bài.', 'Lý do từ chối chính xác');

    // --- TEST 4: CHU TRÌNH WEBRTC HOÀN CHỈNH: GỌI, CHẤP NHẬN, TRAO ĐỔI SDP/ICE, MUTE & KẾT THÚC ---
    const incomingPromise2 = new Promise((resolve) => {
      socketB.once('call:incoming', resolve);
    });

    const startCall2 = await new Promise((resolve) => {
      socketA.emit(
        'call:start',
        {
          conversationId: privateConv._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
          offer: mockOfferSdp,
        },
        resolve
      );
    });
    const incomingData2 = await incomingPromise2;
    const activeCallId = startCall2.callId;

    // Khi cuộc gọi đang đổ chuông, nếu Charlie thử gọi Alice -> Báo bận
    const socketC = createClientSocket(tokenC);
    await new Promise((resolve) => socketC.on('connect', resolve));
    const privateConvAC = await Conversation.create({
      type: 'private',
      members: [userA._id, userC._id],
      createdBy: userC._id,
      messageRequest: { status: 'accepted' },
    });

    const busyCallRes = await new Promise((resolve) => {
      socketC.emit(
        'call:start',
        {
          conversationId: privateConvAC._id.toString(),
          targetUserId: userA._id.toString(),
          callType: 'voice',
        },
        resolve
      );
    });
    assert(busyCallRes.success === false, 'Gọi người đang trong phiên gọi bị từ chối (BUSY)');
    assert(busyCallRes.code === 'BUSY', 'Mã lỗi chính xác là BUSY');

    // Bob chấp nhận cuộc gọi với SDP Answer
    const mockAnswerSdp = { type: 'answer', sdp: 'v=0\r\no=- 54321 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\n' };
    const acceptedPromise = new Promise((resolve) => {
      socketA.once('call:accepted', resolve);
    });

    const acceptRes = await new Promise((resolve) => {
      socketB.emit(
        'call:accept',
        {
          callId: activeCallId,
          answer: mockAnswerSdp,
        },
        resolve
      );
    });
    assert(acceptRes.success === true, 'Bob chấp nhận cuộc gọi thành công');
    assert(acceptRes.status === 'connected', 'Trạng thái phiên gọi chuyển sang connected');

    const acceptedData = await acceptedPromise;
    assert(acceptedData.callId === activeCallId, 'Alice nhận được sự kiện call:accepted');
    assert(acceptedData.answer.type === 'answer', 'Alice nhận đúng SDP Answer từ Bob');

    // Trao đổi ICE Candidate hai chiều
    const iceCandidatePromiseB = new Promise((resolve) => {
      socketB.once('call:ice-candidate', resolve);
    });

    socketA.emit('call:ice-candidate', {
      callId: activeCallId,
      candidate: { candidate: 'candidate:1 1 UDP 2122260223 192.168.1.100 54321 typ host', sdpMid: '0', sdpMLineIndex: 0 },
    });

    const candidateReceivedByB = await iceCandidatePromiseB;
    assert(candidateReceivedByB.callId === activeCallId, 'Bob nhận được ICE candidate từ Alice');
    assert(candidateReceivedByB.candidate.sdpMid === '0', 'Nội dung candidate chính xác');

    // Trao đổi SDP Offer/Answer bổ sung độc lập (call:offer & call:answer)
    const offerPromiseB = new Promise((resolve) => {
      socketB.once('call:offer', resolve);
    });
    socketA.emit('call:offer', { callId: activeCallId, offer: mockOfferSdp });
    const offerReceivedByB = await offerPromiseB;
    assert(offerReceivedByB.callId === activeCallId, 'Bob nhận sự kiện call:offer độc lập');

    const answerPromiseA = new Promise((resolve) => {
      socketA.once('call:answer', resolve);
    });
    socketB.emit('call:answer', { callId: activeCallId, answer: mockAnswerSdp });
    const answerReceivedByA = await answerPromiseA;
    assert(answerReceivedByA.callId === activeCallId, 'Alice nhận sự kiện call:answer độc lập');

    // Bật/tắt Micro (call:media-toggle)
    const mediaTogglePromiseB = new Promise((resolve) => {
      socketB.once('call:media-toggle', resolve);
    });
    socketA.emit('call:media-toggle', { callId: activeCallId, isAudioMuted: true });
    const mediaToggleData = await mediaTogglePromiseB;
    assert(mediaToggleData.isAudioMuted === true, 'Bob nhận được trạng thái Alice tắt Micro');

    // Alice kết thúc cuộc gọi
    const callEndedPromiseB = new Promise((resolve) => {
      socketB.once('call:ended', resolve);
    });

    const endRes = await new Promise((resolve) => {
      socketA.emit('call:end', { callId: activeCallId, reason: 'Nói chuyện xong.' }, resolve);
    });
    assert(endRes.success === true, 'Alice gửi lệnh call:end thành công');

    const endNoticeB = await callEndedPromiseB;
    assert(endNoticeB.callId === activeCallId, 'Bob nhận được sự kiện call:ended');
    assert(endNoticeB.reason === 'Nói chuyện xong.', 'Lý do kết thúc cuộc gọi chính xác');

    // --- TEST 5: TỰ ĐỘNG KẾT THÚC KHI SOCKET NGẮT KẾT NỐI (DISCONNECT CLEANUP) ---
    const incomingPromise3 = new Promise((resolve) => {
      socketB.once('call:incoming', resolve);
    });

    const startCall3 = await new Promise((resolve) => {
      socketA.emit(
        'call:start',
        {
          conversationId: privateConv._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'voice',
          offer: mockOfferSdp,
        },
        resolve
      );
    });
    await incomingPromise3;
    await new Promise((resolve) => {
      socketB.emit('call:accept', { callId: startCall3.callId, answer: mockAnswerSdp }, resolve);
    });

    const disconnectEndPromise = new Promise((resolve) => {
      socketB.once('call:ended', resolve);
    });

    // Alice ngắt kết nối socket đột ngột
    socketA.disconnect();

    const disconnectNotice = await disconnectEndPromise;
    assert(disconnectNotice.callId === startCall3.callId, 'Bob nhận thông báo cuộc gọi kết thúc do Alice ngắt kết nối');

    // Dọn dẹp dữ liệu kiểm thử
    socketB.disconnect();
    socketC.disconnect();

    await Message.deleteMany({ conversationId: { $in: [privateConv._id, groupConv._id, privateConvAC._id] } });
    await Conversation.deleteMany({ _id: { $in: [privateConv._id, groupConv._id, privateConvAC._id] } });
    await User.deleteMany({ _id: { $in: [userA._id, userB._id, userC._id] } });
    console.log('✔ PASS: Đã dọn dẹp sạch dữ liệu kiểm thử cuộc gọi WebRTC');

    console.log('\n======================================================');
    console.log(`🎉 KẾT QUẢ TEST WEBRTC CALL: ${passCount} PASS | ${failCount} FAIL`);
    console.log('======================================================\n');

    await mongoose.disconnect();
    testHttpServer.close();
    process.exit(failCount === 0 ? 0 : 1);
  } catch (error) {
    console.error('Lỗi không mong muốn trong test WebRTC call:', error);
    process.exit(1);
  }
}

run();
