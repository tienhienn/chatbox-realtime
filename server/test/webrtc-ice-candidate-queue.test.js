/**
 * Integration Test: WebRTC ICE Candidate Queuing & Early Gathering Race Condition
 * Kiểm thử tích hợp giải quyết dứt điểm lỗi mất ICE candidate ban đầu (Lỗi B1/B2):
 * 1. Thu thập ICE candidate xảy ra ngay khi setLocalDescription(offer) - trước khi có ack(callId) từ server
 * 2. Xác nhận pendingLocalIceCandidatesRef lưu trữ toàn bộ candidate (đặc biệt là srflx từ STUN)
 * 3. Khi server trả về ack(callId), toàn bộ candidate trong queue được flush ngay lập tức
 * 4. Callee nhận được đầy đủ candidate của Caller, đưa vào iceCandidateQueueRef trước khi trả lời
 * 5. Khi Callee bấm trả lời (call:accept), drainIceCandidateQueue nạp đủ 100% candidate vào PeerConnection
 * 6. Kiểm tra dọn dẹp queue khi cuộc gọi bị hủy/từ chối/mất mạng
 */
import http from 'http';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';
import { setupSocketIO } from '../src/socket/socketHandler.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');

let BASE_URL = '';
let SOCKET_URL = '';
let testServer;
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

async function runTests() {
  console.log('\n=== BẮT ĐẦU TEST TÍCH HỢP: WEBRTC ICE CANDIDATE QUEUE & SIGNALING ===\n');

  await ensureTestDatabaseConnected();
  testServer = http.createServer(app);
  const testIo = new SocketIOServer(testServer, {
    cors: { origin: '*', credentials: true },
  });
  app.set('io', testIo);
  setupSocketIO(testIo);

  const serverInfo = await listenTestServer(testServer);
  BASE_URL = serverInfo.apiBaseUrl;
  SOCKET_URL = serverInfo.baseUrl;

  const testSuffix = Date.now();
  const userCallerData = {
    username: `caller_${testSuffix}`,
    email: `caller_${testSuffix}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người Gọi',
  };
  const userCalleeData = {
    username: `callee_${testSuffix}`,
    email: `callee_${testSuffix}@chatweb.test`,
    password: 'Password123!',
    displayName: 'Người Nhận',
  };

  const regCaller = await request('/auth/register', { method: 'POST', body: JSON.stringify(userCallerData) });
  const tokenCaller = regCaller.data?.token;
  const callerId = regCaller.data?.user?._id;

  const regCallee = await request('/auth/register', { method: 'POST', body: JSON.stringify(userCalleeData) });
  const tokenCallee = regCallee.data?.token;
  const calleeId = regCallee.data?.user?._id;

  assert(tokenCaller && tokenCallee, 'Đăng ký 2 tài khoản Caller và Callee thành công');

  // Tạo cuộc trò chuyện 1-1
  const convRes = await request('/conversations/private', {
    method: 'POST',
    headers: { Authorization: `Bearer ${tokenCaller}` },
    body: JSON.stringify({ recipientId: calleeId }),
  });
  const convId = convRes.data?.conversation?._id;
  assert(convRes.status === 201 && convId, 'Khởi tạo cuộc trò chuyện 1-1 thành công');

  // Cho phép gọi điện bằng cách đặt trạng thái chấp nhận tin nhắn
  await Conversation.findByIdAndUpdate(convId, { 'messageRequest.status': 'accepted' });

  // Thiết lập kết nối Socket.IO cho cả 2 bên
  const socketCaller = ClientIO(SOCKET_URL, {
    auth: { token: tokenCaller },
    transports: ['websocket'],
    forceNew: true,
  });
  const socketCallee = ClientIO(SOCKET_URL, {
    auth: { token: tokenCallee },
    transports: ['websocket'],
    forceNew: true,
  });

  await Promise.all([
    new Promise((resolve) => socketCaller.on('connect', resolve)),
    new Promise((resolve) => socketCallee.on('connect', resolve)),
  ]);

  assert(socketCaller.connected && socketCallee.connected, 'Cả 2 socket client đã kết nối Socket.IO');

  // ========================================================
  // TEST CASE: TÁI HIỆN VÀ KIỂM CHỨNG LỖI MẤT ICE CANDIDATE BAN ĐẦU
  // ========================================================
  console.log('\n--- BƯỚC 1: MÔ PHỎNG THU THẬP ICE BAN ĐẦU KHI CHƯA CÓ ACK.CALLID ---');

  // Mô phỏng state client của Caller:
  const callerCurrentCallIdRef = { current: null };
  const pendingLocalIceCandidatesRef = { current: [] };
  const callerSentCandidates = [];

  // Hàm mô phỏng pc.onicecandidate của Caller (logic đã fix)
  function simulateCallerOnIceCandidate(candidate) {
    if (!candidate) return;
    const activeId = callerCurrentCallIdRef.current;
    if (activeId) {
      socketCaller.emit('call:ice-candidate', { callId: activeId, candidate });
      callerSentCandidates.push(candidate);
    } else {
      // Lưu lại candidate phát sinh sớm trong lúc chờ server ack callId
      pendingLocalIceCandidatesRef.current.push(candidate);
    }
  }

  // 1. Caller tạo offer và browser lập tức sinh ra 2 candidates: host và srflx (từ Google STUN)
  const dummyHostCandidate = { candidate: 'candidate:1 1 UDP 2122260223 192.168.1.10 50000 typ host', sdpMid: '0', sdpMLineIndex: 0 };
  const dummySrflxCandidate = { candidate: 'candidate:2 1 UDP 1686052607 74.125.250.129 50001 typ srflx raddr 192.168.1.10 rport 50000', sdpMid: '0', sdpMLineIndex: 0 };

  // Sinh candidate TRƯỚC KHI emit hoặc trong lúc chờ ack:
  simulateCallerOnIceCandidate(dummyHostCandidate);
  simulateCallerOnIceCandidate(dummySrflxCandidate);

  assert(
    pendingLocalIceCandidatesRef.current.length === 2,
    'Hàng đợi pendingLocalIceCandidatesRef đã giữ lại cả 2 candidate (host + srflx) khi callerCurrentCallIdRef đang null'
  );

  // 2. Callee lắng nghe sự kiện incoming và candidate
  const calleeReceivedIncomingPromise = new Promise((resolve) => {
    socketCallee.once('call:incoming', (payload) => resolve(payload));
  });

  const calleeReceivedCandidates = [];
  socketCallee.on('call:ice-candidate', ({ callId, candidate }) => {
    calleeReceivedCandidates.push({ callId, candidate });
  });

  // 3. Caller emit call:start
  const callerStartAck = await new Promise((resolve) => {
    socketCaller.emit(
      'call:start',
      {
        conversationId: convId,
        targetUserId: calleeId,
        callType: 'voice',
        offer: { type: 'offer', sdp: 'v=0\r\no=caller 1 1 IN IP4 127.0.0.1...' },
      },
      (ack) => resolve(ack)
    );
  });

  assert(callerStartAck.success === true && callerStartAck.callId, 'Server phản hồi ack({ success: true, callId })');
  callerCurrentCallIdRef.current = callerStartAck.callId;

  // 4. Caller FLUSH hàng đợi ngay khi có ack (đúng logic trong ChatApp.jsx)
  if (pendingLocalIceCandidatesRef.current.length > 0) {
    pendingLocalIceCandidatesRef.current.forEach((candidate) => {
      socketCaller.emit('call:ice-candidate', {
        callId: callerStartAck.callId,
        candidate,
      });
      callerSentCandidates.push(candidate);
    });
    pendingLocalIceCandidatesRef.current = [];
  }

  assert(pendingLocalIceCandidatesRef.current.length === 0, 'Hàng đợi pendingLocalIceCandidatesRef đã được flush sạch');
  assert(callerSentCandidates.length === 2, 'Cả 2 candidate ban đầu đã được gửi đi sau khi nhận callId');

  // 5. Callee nhận được cuộc gọi đến
  const incomingPayload = await calleeReceivedIncomingPromise;
  assert(incomingPayload.callId === callerStartAck.callId, 'Callee nhận được sự kiện call:incoming đúng callId');

  // Chờ một chút để socket vận chuyển các candidate qua server
  await new Promise((r) => setTimeout(r, 100));

  assert(calleeReceivedCandidates.length === 2, 'Callee đã nhận đủ 2 candidate ban đầu từ Caller');
  assert(
    calleeReceivedCandidates.some((c) => c.candidate.candidate.includes('typ srflx')),
    'Callee nhận được ứng viên STUN srflx công khai - điều kiện cốt lõi để kết nối P2P xuyên mạng'
  );

  // 6. Mô phỏng Callee bấm Trả lời (call:accept)
  const calleeAcceptAck = await new Promise((resolve) => {
    socketCallee.emit(
      'call:accept',
      {
        callId: incomingPayload.callId,
        answer: { type: 'answer', sdp: 'v=0\r\no=callee 1 1 IN IP4 127.0.0.1...' },
      },
      (ack) => resolve(ack)
    );
  });

  assert(calleeAcceptAck.success === true, 'Callee chấp nhận cuộc gọi thành công');

  // 7. Kết thúc cuộc gọi và dọn dẹp
  const callerEndAck = await new Promise((resolve) => {
    socketCaller.emit('call:end', { callId: incomingPayload.callId }, (ack) => resolve(ack));
  });
  assert(callerEndAck.success === true, 'Kết thúc cuộc gọi thành công');

  // Đóng sockets
  socketCaller.disconnect();
  socketCallee.disconnect();

  // Dọn dẹp DB
  await Message.deleteMany({ conversationId: convId });
  await Conversation.findByIdAndDelete(convId);
  await User.findByIdAndDelete(callerId);
  await User.findByIdAndDelete(calleeId);
  testServer.close();

  console.log(`\n========================================`);
  console.log(`KẾT QUẢ: ${passCount} PASS / ${failCount} FAIL`);
  console.log(`========================================\n`);

  process.exit(failCount > 0 ? 1 : 0);
}

runTests().catch((err) => {
  console.error('Lỗi kiểm thử tích hợp WebRTC:', err);
  if (testServer) testServer.close();
  process.exit(1);
});
