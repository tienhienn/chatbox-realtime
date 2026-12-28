/**
 * Kiểm thử tự động tính năng Tin nhắn thoại (Voice Messages):
 * - Upload tệp âm thanh hợp lệ (Magic Bytes WEBM)
 * - Chặn tệp giả mạo / thực thi đổi đuôi .webm
 * - Lưu tin nhắn type='audio' kèm durationSeconds & waveform trong MongoDB
 * - Chặn gửi type='audio' không có attachment
 */
import http from 'http';
import assert from 'node:assert/strict';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

process.env.STORAGE_PROVIDER = 'local';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Friendship } = await import('../src/models/Friendship.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { signToken } = await import('../src/utils/token.js');

async function run() {
  await ensureTestDatabaseConnected();
  const server = http.createServer(app);
  const { baseUrl } = await listenTestServer(server, 'TEST_PORT_VOICE_MSG');

  const stamp = Date.now();
  const [alice, bob] = await Promise.all([
    User.create({
      username: `vm_alice_${stamp}`,
      email: `vm_alice_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Alice Voice',
    }),
    User.create({
      username: `vm_bob_${stamp}`,
      email: `vm_bob_${stamp}@test.com`,
      passwordHash: 'hash',
      displayName: 'Bob Voice',
    }),
  ]);

  const [uA, uB] = [alice._id.toString(), bob._id.toString()].sort();
  await Friendship.create({
    userA: uA,
    userB: uB,
    pairKey: `${uA}:${uB}`,
    users: [uA, uB],
  });

  const conv = await Conversation.create({
    type: 'private',
    createdBy: alice._id,
    members: [alice._id, bob._id],
  });

  const aliceToken = signToken({ id: alice._id.toString() });

  try {
    // 1. Upload file WEBM hợp lệ (Magic Bytes EBML: 1A 45 DF A3)
    const validWebmBytes = Buffer.from([
      0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x86, 0x81, 0x01, 0x42, 0xf7, 0x81, 0x01, 0x42, 0xf2,
      0x81,
    ]);
    const formOk = new FormData();
    formOk.append('audio', new Blob([validWebmBytes], { type: 'audio/webm' }), 'voice_test.webm');

    const upRes = await fetch(`${baseUrl}/api/upload/audio`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: formOk,
    });
    const upJson = await upRes.json();
    assert.equal(upRes.status, 201, '1a. Upload tệp âm thanh WEBM hợp lệ trả về 201');
    assert.equal(upJson.success, true);
    assert.equal(upJson.data.mimeType, 'audio/webm', '1b. Nhận diện đúng Magic Bytes audio/webm');
    assert.ok(upJson.data.url, '1c. Trả về URL tệp âm thanh');

    // 2. Chặn tệp thực thi giả mạo đổi đuôi .webm (MZ header)
    const fakeExeBytes = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const formBad = new FormData();
    formBad.append('audio', new Blob([fakeExeBytes], { type: 'audio/webm' }), 'malware.webm');

    const badRes = await fetch(`${baseUrl}/api/upload/audio`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${aliceToken}` },
      body: formBad,
    });
    assert.equal(badRes.status, 400, '2. Chặn tệp thực thi giả mạo đuôi .webm (400)');

    // 3. Chặn gửi tin nhắn thoại không có attachments
    const emptyMsgRes = await fetch(`${baseUrl}/api/conversations/${conv._id}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({ type: 'audio', content: '', attachments: [] }),
    });
    assert.equal(emptyMsgRes.status, 400, '3. Chặn gửi type=audio không có attachments (400)');

    // 4. Gửi tin nhắn thoại hợp lệ kèm durationSeconds & waveform
    const sampleWave = [20, 45, 80, 60, 35, 90, 50, 30];
    const msgRes = await fetch(`${baseUrl}/api/conversations/${conv._id}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aliceToken}`,
      },
      body: JSON.stringify({
        type: 'audio',
        content: '',
        attachments: [
          {
            ...upJson.data,
            durationSeconds: 14,
            waveform: sampleWave,
          },
        ],
      }),
    });
    const msgJson = await msgRes.json();
    const savedMsg = msgJson.data || msgJson.message;
    assert.equal(msgRes.status, 201, '4a. Gửi tin nhắn thoại thành công (201)');
    assert.equal(savedMsg.type, 'audio', '4b. Lưu đúng type=audio');
    assert.equal(
      savedMsg.attachments[0].durationSeconds,
      14,
      '4c. Lưu đúng durationSeconds trong MongoDB'
    );
    assert.deepEqual(
      savedMsg.attachments[0].waveform,
      sampleWave,
      '4d. Lưu đúng waveform trong MongoDB'
    );

    console.log('\n🎉 TẤT CẢ KIỂM THỬ VOICE MESSAGES ĐỀU PASS 100%!');
  } finally {
    await Message.deleteMany({ conversationId: conv._id });
    await Conversation.deleteOne({ _id: conv._id });
    await Friendship.deleteMany({ pairKey: `${uA}:${uB}` });
    await User.deleteMany({ _id: { $in: [alice._id, bob._id] } });
    await new Promise((resolve) => server.close(resolve));
  }
}

run()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('❌ FAIL voice-message.test.js:', err);
    process.exit(1);
  });
