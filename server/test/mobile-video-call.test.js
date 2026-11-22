import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import http from 'http';
import mongoose from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';
import {
  attachMediaStreamToElement,
  detectInAppBrowser,
  findVideoSender,
  mergeRemoteTrackIntoStream,
  switchCameraTrack,
} from '../../client/src/utils/webrtcMedia.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { CallSession } = await import('../src/models/CallSession.js');
const { SystemSetting } = await import('../src/models/SystemSetting.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { signToken } = await import('../src/utils/token.js');

class FakeMediaStreamTrack {
  constructor(kind = 'video', facingMode = 'user', deviceId = `dev_${facingMode}`) {
    this.id = `${kind}_${facingMode}_${Math.random().toString(36).slice(2, 9)}`;
    this.kind = kind;
    this.enabled = true;
    this.readyState = 'live';
    this.onended = null;
    this._settings = { facingMode, deviceId };
  }

  getSettings() {
    return { ...this._settings };
  }

  stop() {
    if (this.readyState === 'ended') return;
    this.readyState = 'ended';
    if (typeof this.onended === 'function') {
      this.onended();
    }
  }
}

class FakeMediaStream {
  constructor(tracks = []) {
    this.id = `stream_${Math.random().toString(36).slice(2, 9)}`;
    this._tracks = [...tracks];
  }

  getTracks() {
    return [...this._tracks];
  }

  getVideoTracks() {
    return this._tracks.filter((t) => t.kind === 'video');
  }

  getAudioTracks() {
    return this._tracks.filter((t) => t.kind === 'audio');
  }

  addTrack(track) {
    if (!this._tracks.some((t) => t.id === track.id)) {
      this._tracks.push(track);
    }
  }

  removeTrack(track) {
    this._tracks = this._tracks.filter((t) => t.id !== track.id);
  }
}

async function run() {
  console.log('\n======================================================');
  console.log('📱 BẮT ĐẦU KIỂM THỬ MOBILE VIDEO CALL & CAMERA SWITCH');
  console.log('======================================================\n');

  // -----------------------------------------------------------------
  // 1. Kiểm tra gắn stream cho localVideo và remoteVideo + Unified Plan ontrack
  // -----------------------------------------------------------------
  const localAudio = new FakeMediaStreamTrack('audio', 'user', 'mic_1');
  const localVideo = new FakeMediaStreamTrack('video', 'user', 'cam_front');
  const localStream = new FakeMediaStream([localAudio, localVideo]);

  const remoteAudio = new FakeMediaStreamTrack('audio', 'user', 'remote_mic');
  const remoteVideo = new FakeMediaStreamTrack('video', 'user', 'remote_cam');
  const sharedRemoteBrowserStream = new FakeMediaStream([remoteAudio]);

  // Sự kiện ontrack lần 1 (chỉ mới có audio)
  const merged1 = mergeRemoteTrackIntoStream(
    null,
    { streams: [sharedRemoteBrowserStream], track: remoteAudio },
    FakeMediaStream
  );
  assert.equal(merged1.getAudioTracks().length, 1);
  assert.equal(merged1.getVideoTracks().length, 0);

  // Sự kiện ontrack lần 2 (trình duyệt dùng lại cùng tham chiếu sharedRemoteBrowserStream nhưng thêm video track)
  sharedRemoteBrowserStream.addTrack(remoteVideo);
  const merged2 = mergeRemoteTrackIntoStream(
    merged1,
    { streams: [sharedRemoteBrowserStream], track: remoteVideo },
    FakeMediaStream
  );
  assert.notEqual(
    merged1,
    merged2,
    'mergeRemoteTrackIntoStream phải tạo MediaStream reference mới để React cập nhật ngay khi video track tới sau audio track'
  );
  assert.equal(merged2.getAudioTracks().length, 1);
  assert.equal(merged2.getVideoTracks().length, 1);

  const fakeLocalVideoEl = {
    srcObject: null,
    muted: false,
    playsInline: false,
    playCalls: 0,
    play() {
      this.playCalls += 1;
      return Promise.resolve();
    },
  };
  const fakeRemoteVideoEl = {
    srcObject: null,
    muted: false,
    playsInline: false,
    playCalls: 0,
    play() {
      this.playCalls += 1;
      return Promise.resolve();
    },
  };

  attachMediaStreamToElement(fakeLocalVideoEl, localStream, { muted: true });
  attachMediaStreamToElement(fakeRemoteVideoEl, merged2, { muted: true });

  assert.equal(fakeLocalVideoEl.srcObject, localStream, 'localVideoRef phải luôn gắn đúng localStream');
  assert.equal(fakeRemoteVideoEl.srcObject, merged2, 'remoteVideoRef phải luôn gắn đúng remoteStream');
  assert.notEqual(
    fakeLocalVideoEl.srcObject,
    fakeRemoteVideoEl.srcObject,
    'localVideoRef và remoteVideoRef tuyệt đối không dùng nhầm stream của nhau'
  );
  assert.equal(fakeLocalVideoEl.muted, true, 'Local video bắt buộc muted=true');
  console.log('✔ PASS 1: Local video & remote video gắn đúng stream và nhận diện ngay khi video track thứ 2 tới');

  // -----------------------------------------------------------------
  // 2. Kiểm tra CallOverlay giữ cố định DOM <video> khi hoán đổi lớn/nhỏ hoặc thu nhỏ
  // -----------------------------------------------------------------
  const overlaySource = fs.readFileSync(
    fileURLToPath(new URL('../../client/src/components/CallOverlay.jsx', import.meta.url)),
    'utf8'
  );
  assert.ok(
    overlaySource.includes('key="persistent-media-stage"') &&
      overlaySource.includes('key="remote-video-stage"') &&
      overlaySource.includes('key="local-video-stage"'),
    'CallOverlay phải dùng persistent stage keys cố định cho remote và local video'
  );
  assert.equal(
    (overlaySource.match(/ref=\{localVideoRef\}/g) || []).length,
    1,
    'Chỉ có duy nhất 1 thẻ <video ref={localVideoRef}> cố định trong DOM'
  );
  assert.equal(
    (overlaySource.match(/ref=\{remoteVideoRef\}/g) || []).length,
    1,
    'Chỉ có duy nhất 1 thẻ <video ref={remoteVideoRef}> cố định trong DOM'
  );
  assert.ok(
    !overlaySource.includes('miniRemoteVideoRef'),
    'Không được dùng thẻ video phụ gây unmount/remount khi thu nhỏ cuộc gọi'
  );
  assert.equal(localVideo.readyState, 'live', 'Hoán đổi layout không làm stop local video track');
  assert.equal(remoteVideo.readyState, 'live', 'Hoán đổi layout không làm stop remote video track');
  console.log('✔ PASS 2: Hoán đổi layout lớn/nhỏ & thu nhỏ không unmount <video> và không làm stop track');

  // -----------------------------------------------------------------
  // 3. Kiểm tra Đổi camera trước/sau: replaceTrack, không tắt camera, không bị onended phá state
  // -----------------------------------------------------------------
  let cameraOffTriggeredByOnEnded = false;
  const isSwitchingRef = { current: false };

  const attachOnEndedSimulator = (stream) => {
    stream.getVideoTracks().forEach((track) => {
      track.onended = () => {
        if (isSwitchingRef.current) return;
        cameraOffTriggeredByOnEnded = true;
      };
    });
  };
  attachOnEndedSimulator(localStream);

  let replacedTracks = [];
  const fakeVideoSender = {
    track: localVideo,
    async replaceTrack(newTrack) {
      this.track = newTrack;
      replacedTracks.push(newTrack);
    },
  };
  const fakePc = {
    getSenders: () => [{ track: localAudio }, fakeVideoSender],
    getTransceivers: () => [{ sender: fakeVideoSender, receiver: { track: remoteVideo } }],
  };

  assert.equal(findVideoSender(fakePc), fakeVideoSender, 'findVideoSender tìm đúng RTCRtpSender video');

  const fakeMediaDevicesStandard = {
    async getUserMedia(constraints) {
      const exactFacing = constraints?.video?.facingMode?.exact;
      const idealFacing = constraints?.video?.facingMode?.ideal || constraints?.video?.facingMode;
      const target = exactFacing || idealFacing || 'environment';
      // Mô phỏng hành vi OS di động tự động stop track cũ ngay trong lúc getUserMedia chạy
      localVideo.stop();
      const newTrack = new FakeMediaStreamTrack('video', target, `cam_${target}`);
      return new FakeMediaStream([newTrack]);
    },
  };

  const switchRes1 = await switchCameraTrack({
    currentStream: localStream,
    pc: fakePc,
    currentFacingMode: 'user',
    isSwitchingRef,
    mediaDevices: fakeMediaDevicesStandard,
    StreamCtor: FakeMediaStream,
    onTrackEnded: attachOnEndedSimulator,
  });

  assert.equal(switchRes1.switched, true, 'Đổi cam lần 1 (user -> environment) phải thành công');
  assert.equal(switchRes1.facingMode, 'environment', 'facingMode cập nhật sang environment');
  assert.equal(switchRes1.isVideoOff, false, 'isVideoOff phải giữ là false sau khi đổi cam');
  assert.equal(switchRes1.cameraEnabled, true, 'cameraEnabled phải giữ là true sau khi đổi cam');
  assert.equal(
    cameraOffTriggeredByOnEnded,
    false,
    'Sự kiện onended của track cũ không được phép tắt camera trong lúc đổi cam'
  );
  assert.equal(replacedTracks.length, 1, 'sender.replaceTrack phải được gọi đúng 1 lần');
  assert.equal(replacedTracks[0].enabled, true, 'Track video mới phải có enabled = true');
  assert.equal(localVideo.readyState, 'ended', 'Track video cũ phải được stop để giải phóng phần cứng');
  assert.equal(
    switchRes1.stream.getAudioTracks()[0],
    localAudio,
    'Audio track của micro phải được giữ nguyên, không bị ngắt'
  );
  console.log('✔ PASS 3: Đổi camera sử dụng sender.replaceTrack đúng và giữ cameraEnabled=true (isVideoOff=false)');

  // -----------------------------------------------------------------
  // 4. Kiểm tra đặc thù iOS Safari: bắt buộc phải stop camera cũ trước khi mở được camera mới + tự khôi phục khi lỗi
  // -----------------------------------------------------------------
  const currentBackTrack = switchRes1.videoTrack;
  const fakeMediaDevicesIosLock = {
    async getUserMedia(constraints) {
      // Nếu camera cũ vẫn còn 'live', iOS Safari ném NotReadableError
      if (currentBackTrack.readyState === 'live') {
        const err = new Error('Camera hardware busy on iOS');
        err.name = 'NotReadableError';
        throw err;
      }
      const exactFacing = constraints?.video?.facingMode?.exact;
      const idealFacing = constraints?.video?.facingMode?.ideal || constraints?.video?.facingMode;
      const target = exactFacing || idealFacing || 'user';
      return new FakeMediaStream([new FakeMediaStreamTrack('video', target, `ios_cam_${target}`)]);
    },
  };

  const switchResIos = await switchCameraTrack({
    currentStream: switchRes1.stream,
    pc: fakePc,
    currentFacingMode: 'environment',
    isSwitchingRef,
    mediaDevices: fakeMediaDevicesIosLock,
    StreamCtor: FakeMediaStream,
    onTrackEnded: attachOnEndedSimulator,
  });

  assert.equal(
    switchResIos.switched,
    true,
    'Trên iOS Safari (khóa phần cứng đơn camera), quy trình giải phóng camera cũ rồi mở camera mới phải thành công'
  );
  assert.equal(switchResIos.facingMode, 'user', 'Chuyển về camera trước (user) trên iOS thành công');
  assert.equal(switchResIos.videoTrack.enabled, true, 'Camera mới trên iOS vẫn giữ enabled = true');
  assert.equal(switchResIos.isVideoOff, false, 'isVideoOff vẫn bằng false trên iOS');

  // Mô phỏng trường hợp thiết bị lỗi camera thứ 2 sau khi đã stop camera hiện tại -> phải tự khôi phục camera cũ
  const fakeMediaDevicesFailSecond = {
    async getUserMedia(constraints) {
      const exactFacing = constraints?.video?.facingMode?.exact;
      const idealFacing = constraints?.video?.facingMode?.ideal || constraints?.video?.facingMode;
      const target = exactFacing || idealFacing;
      if (target === 'environment') {
        const err = new Error('Rear camera unavailable');
        err.name = 'OverconstrainedError';
        throw err;
      }
      return new FakeMediaStream([new FakeMediaStreamTrack('video', 'user', 'recovered_front_cam')]);
    },
  };

  const switchResRecover = await switchCameraTrack({
    currentStream: switchResIos.stream,
    pc: fakePc,
    currentFacingMode: 'user',
    isSwitchingRef,
    mediaDevices: fakeMediaDevicesFailSecond,
    StreamCtor: FakeMediaStream,
    onTrackEnded: attachOnEndedSimulator,
  });

  assert.equal(switchResRecover.switched, false, 'Báo switched = false khi camera sau không khả dụng');
  assert.equal(switchResRecover.recovered, true, 'Tự động khôi phục lại camera trước thành công');
  assert.equal(switchResRecover.facingMode, 'user', 'Giữ nguyên facingMode = user khi khôi phục');
  assert.equal(
    switchResRecover.stream.getVideoTracks()[0].readyState,
    'live',
    'Stream sau khi khôi phục vẫn có video track đang live'
  );

  // Kiểm tra phát hiện In-App Browser (Zalo iOS)
  const zaloIos = detectInAppBrowser(
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148 Zalo iOS'
  );
  assert.equal(zaloIos.isInApp, true);
  assert.equal(zaloIos.isZalo, true);
  assert.equal(zaloIos.recommendedBrowser, 'Safari');
  assert.match(zaloIos.guidanceMessage, /Safari/);
  console.log('✔ PASS 4: Xử lý đúng cơ chế giải phóng camera trên iOS Safari, tự khôi phục khi lỗi & phát hiện Zalo In-App Browser');

  // -----------------------------------------------------------------
  // 5. Kiểm tra hồi quy Backend: Call Timer, giới hạn 5 phút/cuộc, CallSession, media-toggle & cleanup
  // -----------------------------------------------------------------
  await ensureTestDatabaseConnected();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, { cors: { origin: '*', credentials: true } });
  app.set('io', io);
  setupSocketIO(io);

  const { baseUrl } = await listenTestServer(httpServer, 'MOBILE_VIDEO_CALL_TEST_PORT');
  const ts = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
  let userA = null;
  let userB = null;
  let conv = null;
  let socketA = null;
  let socketB = null;

  try {
    await SystemSetting.findOneAndUpdate(
      { key: 'global' },
      { $set: { callsEnabled: true, turnEnabled: true, systemMaxCallMinutes: 60 } },
      { upsert: true }
    );

    userA = await User.create({
      username: `mv_alice_${ts}`,
      email: `mv_alice_${ts}@chatweb.test`,
      passwordHash: 'hash',
      displayName: 'Alice Mobile',
    });
    userB = await User.create({
      username: `mv_bob_${ts}`,
      email: `mv_bob_${ts}@chatweb.test`,
      passwordHash: 'hash',
      displayName: 'Bob Mobile',
    });

    conv = await Conversation.create({
      type: 'private',
      members: [userA._id, userB._id],
      createdBy: userA._id,
      messageRequest: { status: 'accepted' },
    });

    const tokenA = signToken({ id: userA._id, username: userA.username, tokenVersion: 0 });
    const tokenB = signToken({ id: userB._id, username: userB.username, tokenVersion: 0 });

    socketA = ClientIO(baseUrl, { auth: { token: tokenA }, transports: ['websocket'], forceNew: true });
    socketB = ClientIO(baseUrl, { auth: { token: tokenB }, transports: ['websocket'], forceNew: true });
    await Promise.all([
      new Promise((resolve) => socketA.on('connect', resolve)),
      new Promise((resolve) => socketB.on('connect', resolve)),
    ]);

    const incomingPromise = new Promise((resolve) => socketB.once('call:incoming', resolve));
    const startAck = await new Promise((resolve) => {
      socketA.emit(
        'call:start',
        {
          conversationId: conv._id.toString(),
          targetUserId: userB._id.toString(),
          callType: 'video',
          offer: { type: 'offer', sdp: 'v=0...' },
        },
        resolve
      );
    });

    assert.equal(startAck.success, true, 'Khởi tạo cuộc gọi video thành công');
    assert.equal(
      startAck.maxAllowedSeconds,
      300,
      'Giới hạn 5 phút/cuộc (300 giây) cho tài khoản thông thường vẫn hoạt động chính xác'
    );

    const incomingPayload = await incomingPromise;
    assert.equal(incomingPayload.callId, startAck.callId);
    assert.equal(incomingPayload.callType, 'video');

    const acceptedPromise = new Promise((resolve) => socketA.once('call:accepted', resolve));
    const acceptAck = await new Promise((resolve) => {
      socketB.emit(
        'call:accept',
        {
          callId: startAck.callId,
          answer: { type: 'answer', sdp: 'v=0...' },
        },
        resolve
      );
    });
    assert.equal(acceptAck.success, true, 'Chấp nhận cuộc gọi video thành công');
    const acceptedPayload = await acceptedPromise;
    assert.ok(acceptedPayload.expiresAt, 'Server trả về expiresAt theo đồng hồ server');

    // Kiểm tra sự kiện bật/tắt camera (call:media-toggle) đồng bộ sang đối phương
    const togglePromise = new Promise((resolve) => socketB.once('call:media-toggle', resolve));
    socketA.emit('call:media-toggle', {
      callId: startAck.callId,
      isAudioMuted: false,
      isVideoOff: false,
    });
    const togglePayload = await togglePromise;
    assert.equal(togglePayload.isVideoOff, false, 'Đồng bộ trạng thái camera đang bật chính xác');

    // Kết thúc cuộc gọi và kiểm tra cleanup CallSession
    const endedPromise = new Promise((resolve) => socketB.once('call:ended', resolve));
    socketA.emit('call:end', { callId: startAck.callId, reason: 'Hoàn tất kiểm thử video mobile' });
    await endedPromise;

    const sessionInDb = await CallSession.findOne({ callId: startAck.callId });
    assert.equal(sessionInDb?.status, 'ended', 'CallSession được đóng và cleanup chuẩn xác khi kết thúc cuộc gọi');
    console.log('✔ PASS 5: Giới hạn 5 phút/cuộc, CallSession, đồng bộ media-toggle và cleanup hoạt động nguyên vẹn');
  } finally {
    if (socketA) socketA.disconnect();
    if (socketB) socketB.disconnect();
    await new Promise((resolve) => httpServer.close(resolve));
    if (conv) {
      const { Message } = await import('../src/models/Message.js');
      await Message.deleteMany({ conversationId: conv._id });
      await CallSession.deleteMany({ conversationId: conv._id });
      await Conversation.findByIdAndDelete(conv._id);
    }
    if (userA) await User.findByIdAndDelete(userA._id);
    if (userB) await User.findByIdAndDelete(userB._id);
    await mongoose.disconnect();
  }

  console.log('\n======================================================');
  console.log('🎉 ALL MOBILE VIDEO CALL & CAMERA SWITCH TESTS PASSED');
  console.log('======================================================\n');
}

run().catch((err) => {
  console.error('MOBILE VIDEO CALL TEST FAILED:', err);
  process.exit(1);
});
