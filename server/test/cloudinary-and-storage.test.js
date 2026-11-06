/**
 * BỘ KIỂM THỬ TÍCH HỢP LƯU TRỮ ĐÁM MÂY (CLOUDINARY & LOCAL STORAGE SERVICE)
 * 
 * Kiểm tra:
 *   1. Khởi tạo và trừu tượng hóa Storage Service
 *   2. Tải ảnh đại diện người dùng (Avatar - Public Delivery)
 *   3. Cập nhật ảnh đại diện nhóm (Group Avatar)
 *   4. Tải và gửi hình ảnh trong cuộc trò chuyện (Message Image - Private Security)
 *   5. Xem hình ảnh tin nhắn (Lightbox / View)
 *   6. Tải và gửi tệp tài liệu (Document Attachments)
 *   7. Tải xuống tệp đính kèm với Content-Disposition (?download=1)
 *   8. Phát hiện và từ chối ảnh giả mạo sai Magic Bytes (400 Bad Request)
 *   9. Phát hiện và chặn tệp thực thi nguy hiểm MZ/PE (400 Bad Request)
 *  10. Chặn người ngoài cuộc trò chuyện truy cập tệp riêng tư (403 Forbidden)
 *  11. Chặn truy cập tệp khi tin nhắn đã bị thu hồi (404 Not Found)
 *  12. Chặn truy cập tệp khi chưa đăng nhập (401 Unauthorized)
 *  13. Tương thích ngược toàn diện với dữ liệu tin nhắn cũ (/uploads/...)
 */

import http from 'http';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import {
  ensureTestDatabaseConnected,
  listenTestServer,
  EXPECTED_TEST_DB_NAME,
} from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message } = await import('../src/models/Message.js');
const { signToken } = await import('../src/utils/token.js');
const { storageService } = await import('../src/services/storage.service.js');
const { env } = await import('../src/config/env.js');

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let BASE_URL = '';
let httpServer;

let userAlice, userBob, userEve;
let tokenAlice, tokenBob, tokenEve;

const results = { passed: 0, failed: 0 };

function assert(condition, message) {
  if (condition) {
    console.log(`✔ PASS: ${message}`);
    results.passed++;
  } else {
    console.error(`✖ FAIL: ${message}`);
    results.failed++;
    throw new Error(`Assertion failed: ${message}`);
  }
}

function buildMultipartPayload(fieldName, fileName, mimeType, fileBuffer) {
  const boundary = '----WebKitFormBoundaryTest' + Date.now() + Math.random().toString(36).substring(2, 7);
  const header = Buffer.from(
    `--${boundary}\r\nContent-Disposition: form-data; name="${fieldName}"; filename="${fileName}"\r\nContent-Type: ${mimeType}\r\n\r\n`
  );
  const footer = Buffer.from(`\r\n--${boundary}--\r\n`);
  const body = Buffer.concat([header, fileBuffer, footer]);
  return {
    headers: {
      'Content-Type': `multipart/form-data; boundary=${boundary}`,
    },
    body,
  };
}

async function request(url, options = {}) {
  const fullUrl = url.startsWith('http') ? url : `${BASE_URL}${url}`;
  const headers = { ...(options.headers || {}) };

  const fetchOptions = {
    method: options.method || 'GET',
    headers,
    redirect: 'manual', // Để kiểm tra 302 redirect nếu có
  };

  if (options.body) {
    if (Buffer.isBuffer(options.body)) {
      fetchOptions.body = options.body;
    } else {
      headers['Content-Type'] = 'application/json';
      fetchOptions.body = JSON.stringify(options.body);
    }
  }

  const res = await fetch(fullUrl, fetchOptions);
  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    data = await res.json();
  } else {
    data = await res.text();
  }

  return {
    status: res.status,
    headers: res.headers,
    data,
  };
}

async function runStorageTestSuite() {
  console.log('======================================================');
  console.log('☁️  BẮT ĐẦU KIỂM THỬ HỆ THỐNG LƯU TRỮ VÀ CLOUDINARY');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();
  console.log(`[Test Environment] Kết nối thành công cơ sở dữ liệu kiểm thử: ${EXPECTED_TEST_DB_NAME}`);

  httpServer = http.createServer(app);
  const listenInfo = await listenTestServer(httpServer);
  BASE_URL = listenInfo.baseUrl;
  console.log(`[Test Server] Đang lắng nghe tại cổng ${listenInfo.port}\n`);

  // Dọn dẹp dữ liệu kiểm thử cũ
  await User.deleteMany({ username: { $in: ['storage_alice', 'storage_bob', 'storage_eve'] } });

  // Khởi tạo người dùng mẫu
  userAlice = await User.create({
    username: 'storage_alice',
    displayName: 'Alice Cloud',
    email: 'alice_cloud@test.vn',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
  });
  tokenAlice = signToken({ id: userAlice._id, username: userAlice.username });

  userBob = await User.create({
    username: 'storage_bob',
    displayName: 'Bob Cloud',
    email: 'bob_cloud@test.vn',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
  });
  tokenBob = signToken({ id: userBob._id, username: userBob.username });

  userEve = await User.create({
    username: 'storage_eve',
    displayName: 'Eve Intruder',
    email: 'eve_intruder@test.vn',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
  });
  tokenEve = signToken({ id: userEve._id, username: userEve.username });

  // Buffer ảnh PNG hợp lệ (1x1 pixel)
  const validPngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );

  // Buffer ảnh hợp lệ cho test
  const validJpegBuffer = validPngBuffer;

  const validDocBuffer = Buffer.from('%PDF-1.4 sample test document report content');
  const fakeImageBuffer = Buffer.from('THIS IS PLAIN TEXT NOT REAL PNG');
  const dangerousExeBuffer = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]); // MZ PE header

  try {
    // -------------------------------------------------------------------------
    // 1. Kiểm tra Storage Service Abstraction
    // -------------------------------------------------------------------------
    console.log('--- 1. Kiểm tra Storage Service Abstraction ---');
    assert(typeof storageService.uploadAvatar === 'function', 'Hàm uploadAvatar tồn tại');
    assert(typeof storageService.uploadAttachment === 'function', 'Hàm uploadAttachment tồn tại');
    assert(typeof storageService.generateSignedUrl === 'function', 'Hàm generateSignedUrl tồn tại');
    assert(typeof storageService.deleteAsset === 'function', 'Hàm deleteAsset tồn tại');
    console.log(`Dịch vụ lưu trữ hiện thời: ${env.STORAGE_PROVIDER} (Cloudinary active: ${storageService.isCloudinaryActive()})`);

    // -------------------------------------------------------------------------
    // 2. Upload Avatar Người dùng (User Avatar - Public Delivery)
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Upload Avatar Người dùng (Public Delivery) ---');
    const avatarPayload = buildMultipartPayload('image', 'alice_avatar.png', 'image/png', validPngBuffer);

    const avatarUploadRes = await request('/api/upload/image?type=avatar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...avatarPayload.headers,
      },
      body: avatarPayload.body,
    });

    assert(avatarUploadRes.status === 201, 'Upload ảnh đại diện thành công (201 Created)');
    assert(avatarUploadRes.data.success === true, 'Phản hồi thành công (success === true)');
    assert(Boolean(avatarUploadRes.data.data?.url), 'Trả về URL ảnh đại diện hợp lệ');
    const uploadedAvatarUrl = avatarUploadRes.data.data.url;

    // Cập nhật profile người dùng bằng URL vừa upload
    const updateProfileRes = await request('/api/users/me', {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: { avatarUrl: uploadedAvatarUrl },
    });
    assert(updateProfileRes.status === 200, 'Cập nhật avatar hồ sơ cá nhân thành công (200 OK)');
    assert(updateProfileRes.data.user?.avatarUrl === uploadedAvatarUrl, 'Hồ sơ người dùng lưu đúng avatarUrl');

    // -------------------------------------------------------------------------
    // 3. Upload và Cập nhật Avatar Nhóm (Group Avatar)
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Upload và Cập nhật Avatar Nhóm ---');
    // Tạo nhóm chat với Alice và Bob
    const createGroupRes = await request('/api/conversations/group', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        name: 'Nhóm Cloud Test',
        memberIds: [userBob._id.toString()],
      },
    });
    assert(createGroupRes.status === 201, 'Tạo nhóm chat thành công (201 Created)');
    const groupId = createGroupRes.data.conversation._id;

    // Upload avatar nhóm
    const groupAvatarPayload = buildMultipartPayload('image', 'group_photo.jpg', 'image/jpeg', validJpegBuffer);

    const groupAvatarUploadRes = await request('/api/upload/image?type=avatar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...groupAvatarPayload.headers,
      },
      body: groupAvatarPayload.body,
    });
    assert(groupAvatarUploadRes.status === 201, 'Upload ảnh đại diện nhóm thành công (201 Created)');
    const uploadedGroupAvatarUrl = groupAvatarUploadRes.data.data.url;

    // Cập nhật avatar của nhóm
    const updateGroupRes = await request(`/api/conversations/${groupId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: { avatarUrl: uploadedGroupAvatarUrl },
    });
    assert(updateGroupRes.status === 200, 'Cập nhật ảnh đại diện nhóm thành công (200 OK)');
    assert(updateGroupRes.data.conversation?.avatarUrl === uploadedGroupAvatarUrl, 'Nhóm lưu đúng avatarUrl');

    // -------------------------------------------------------------------------
    // 4. Upload và Gửi Ảnh Tin Nhắn (Private Message Media)
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Upload và Gửi Ảnh Tin Nhắn (Private Security) ---');
    const msgImgPayload = buildMultipartPayload('image', 'chat_landscape.jpg', 'image/jpeg', validJpegBuffer);

    const msgImgUploadRes = await request('/api/upload/image', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...msgImgPayload.headers,
      },
      body: msgImgPayload.body,
    });
    assert(msgImgUploadRes.status === 201, 'Upload ảnh tin nhắn thành công (201 Created)');
    const chatImgData = msgImgUploadRes.data.data;
    assert(Boolean(chatImgData.url), 'Trả về URL ảnh tin nhắn hợp lệ');

    // Alice gửi tin nhắn kèm ảnh vào nhóm
    const sendImgMsgRes = await request(`/api/conversations/${groupId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Bức ảnh phong cảnh tuyệt đẹp',
        type: 'image',
        attachments: [
          {
            url: chatImgData.url,
            name: chatImgData.name || 'chat_landscape.jpg',
            size: chatImgData.size,
            mimeType: chatImgData.mimeType,
            storage: chatImgData.storage,
            publicId: chatImgData.publicId,
            resourceType: chatImgData.resourceType,
            deliveryType: chatImgData.deliveryType,
          },
        ],
      },
    });
    assert(sendImgMsgRes.status === 201, 'Gửi tin nhắn kèm ảnh thành công (201 Created)');
    const imgMessageId = sendImgMsgRes.data.data._id;

    // -------------------------------------------------------------------------
    // 5. Kiểm tra Xem Ảnh / Lightbox (Thành viên hợp lệ)
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Xem Ảnh / Lightbox (Thành viên hợp lệ) ---');
    // Bob (thành viên nhóm) xem ảnh
    const bobViewImgRes = await request(chatImgData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(
      bobViewImgRes.status === 200 || bobViewImgRes.status === 302,
      'Thành viên Bob xem được ảnh tin nhắn (200 OK hoặc 302 Redirect)'
    );

    // -------------------------------------------------------------------------
    // 6. Upload và Tải Tệp Tài Liệu Đính Kèm (Document Attachments)
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Upload và Tải Tệp Tài Liệu Đính Kèm ---');
    const docPayload = buildMultipartPayload('file', 'project_report.pdf', 'application/pdf', validDocBuffer);

    const docUploadRes = await request('/api/upload/file', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...docPayload.headers,
      },
      body: docPayload.body,
    });
    assert(docUploadRes.status === 201, 'Upload tệp tài liệu thành công (201 Created)');
    const docData = docUploadRes.data.data;

    // Gửi tin nhắn đính kèm file tài liệu
    const sendDocMsgRes = await request(`/api/conversations/${groupId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Gửi báo cáo đồ án NoSQL',
        type: 'file',
        attachments: [
          {
            url: docData.url,
            name: 'project_report.pdf',
            size: docData.size,
            mimeType: 'application/pdf',
            storage: docData.storage,
            publicId: docData.publicId,
            resourceType: docData.resourceType,
            deliveryType: docData.deliveryType,
          },
        ],
      },
    });
    assert(sendDocMsgRes.status === 201, 'Gửi tin nhắn kèm tài liệu thành công (201 Created)');
    const docMessageId = sendDocMsgRes.data.data._id;

    // Bob tải file có tham số download=1
    const downloadSep = docData.url.includes('?') ? '&' : '?';
    const bobDownloadRes = await request(`${docData.url}${downloadSep}download=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(
      bobDownloadRes.status === 200 || bobDownloadRes.status === 302,
      'Thành viên Bob tải được tệp tài liệu thành công'
    );
    if (bobDownloadRes.status === 200) {
      assert(
        (bobDownloadRes.headers.get('content-disposition') || '').includes('attachment'),
        'Phản hồi có tiêu đề Content-Disposition: attachment'
      );
    }

    // -------------------------------------------------------------------------
    // 7. Bảo mật: Chặn Ảnh Giả Mạo Sai Magic Bytes (400)
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Bảo mật: Chặn Ảnh Giả Mạo Sai Magic Bytes ---');
    const fakeImgPayload = buildMultipartPayload('image', 'fake_photo.png', 'image/png', fakeImageBuffer);

    const fakeImgRes = await request('/api/upload/image', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...fakeImgPayload.headers,
      },
      body: fakeImgPayload.body,
    });
    assert(fakeImgRes.status === 400, 'Chặn ảnh giả mạo sai Magic Bytes (400 Bad Request)');

    // -------------------------------------------------------------------------
    // 8. Bảo mật: Chặn Tệp Thực Thi Nguy Hiểm MZ/PE (400)
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Bảo mật: Chặn Tệp Thực Thi Nguy Hiểm MZ/PE ---');
    const exePayload = buildMultipartPayload('file', 'malware.exe', 'application/x-msdownload', dangerousExeBuffer);

    const exeRes = await request('/api/upload/file', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...exePayload.headers,
      },
      body: exePayload.body,
    });
    assert(exeRes.status === 400, 'Chặn tệp thực thi nguy hiểm .exe (400 Bad Request)');

    // -------------------------------------------------------------------------
    // 9. Phân quyền: Chặn Người Ngoài Cuộc Trò Chuyện (403 Forbidden)
    // -------------------------------------------------------------------------
    console.log('\n--- 9. Phân quyền: Chặn Người Ngoài Cuộc Trò Chuyện ---');
    // Eve không thuộc nhóm, cố truy cập tệp tài liệu của nhóm
    const eveAccessRes = await request(docData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenEve}` },
    });
    assert(eveAccessRes.status === 403, 'Chặn người ngoài Eve truy cập tệp riêng tư (403 Forbidden)');

    // -------------------------------------------------------------------------
    // 10. Thu hồi: Chặn Truy Cập Tệp Khi Tin Nhắn Bị Thu Hồi (404)
    // -------------------------------------------------------------------------
    console.log('\n--- 10. Thu hồi: Chặn Truy Cập Tệp Khi Tin Nhắn Bị Thu Hồi ---');
    // Alice thu hồi tin nhắn tài liệu
    const recallRes = await request(`/api/messages/${docMessageId}/recall`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
    });
    assert(recallRes.status === 200, 'Alice thu hồi tin nhắn thành công (200 OK)');

    // Bob cố truy cập lại tệp tài liệu của tin nhắn vừa thu hồi -> phải bị 404
    const bobAfterRecallRes = await request(docData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(bobAfterRecallRes.status === 404, 'Tệp của tin nhắn đã thu hồi bị từ chối truy cập (404 Not Found)');

    // -------------------------------------------------------------------------
    // 11. Chưa Đăng Nhập & Chặn Token Qua Query Parameter (401 Unauthorized)
    // -------------------------------------------------------------------------
    console.log('\n--- 11. Chưa Đăng Nhập & Chặn Token Qua Query Parameter ---');
    const unauthRes = await request(chatImgData.url, {
      method: 'GET',
    });
    assert(unauthRes.status === 401, 'Yêu cầu không có token bị từ chối truy cập (401 Unauthorized)');

    // Thử truyền JWT qua URL query parameter (?token=...) -> Bắt buộc bị từ chối 401 để chống lộ token
    const queryTokenRes = await request(`${chatImgData.url}?token=${tokenBob}`, {
      method: 'GET',
    });
    assert(queryTokenRes.status === 401, 'Chặn hoàn toàn việc truyền JWT qua URL query parameter (401 Unauthorized)');

    // -------------------------------------------------------------------------
    // 12. Thay Đổi Quyền Thành Viên: Rời Nhóm Bị Chặn Truy Cập Ngay Lập Tức (403)
    // -------------------------------------------------------------------------
    console.log('\n--- 12. Thay Đổi Quyền Thành Viên (403 Forbidden) ---');
    // Tạo nhóm mới và thêm Bob
    const group2Res = await request('/api/conversations/group', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: { name: 'Nhóm Quyền Hạn', memberIds: [userBob._id.toString()] },
    });
    const group2Id = group2Res.data.conversation._id;

    // Alice gửi 1 ảnh trong nhóm 2
    const g2ImgPayload = buildMultipartPayload('image', 'g2_photo.jpg', 'image/jpeg', validJpegBuffer);
    const g2UploadRes = await request('/api/upload/image', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}`, ...g2ImgPayload.headers },
      body: g2ImgPayload.body,
    });
    const g2MediaUrl = g2UploadRes.data.data.url;

    await request(`/api/conversations/${group2Id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Ảnh mật nhóm 2',
        type: 'image',
        attachments: [{ url: g2MediaUrl, name: 'g2_photo.jpg', size: 100, mimeType: 'image/jpeg' }],
      },
    });

    // Bob đang trong nhóm -> truy cập được
    const bobAccessG2Res = await request(g2MediaUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(bobAccessG2Res.status === 200 || bobAccessG2Res.status === 302, 'Bob ban đầu là thành viên nhóm 2 -> Xem được ảnh');

    // Alice xóa Bob khỏi nhóm 2
    const kickBobRes = await request(`/api/conversations/${group2Id}/members/${userBob._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenAlice}` },
    });
    assert(kickBobRes.status === 200, 'Xóa Bob khỏi nhóm thành công');

    // Bob truy cập lại tệp ảnh nhóm 2 -> Phải bị từ chối 403 Forbidden
    const bobKickedAccessRes = await request(g2MediaUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(bobKickedAccessRes.status === 403, 'Bob sau khi bị xóa khỏi nhóm bị chặn xem ảnh ngay lập tức (403 Forbidden)');

    // -------------------------------------------------------------------------
    // 13. Kiểm Tra Giới Hạn File 10MB (Cloudinary Free Sync)
    // -------------------------------------------------------------------------
    console.log('\n--- 13. Kiểm Tra Giới Hạn Tệp 10MB ---');
    // Buffer vượt quá 10MB (10MB + 10KB)
    const oversizedBuffer = Buffer.alloc(10 * 1024 * 1024 + 10240, 0x61);
    const oversizedPayload = buildMultipartPayload('file', 'too_large.pdf', 'application/pdf', oversizedBuffer);

    const oversizedRes = await request('/api/upload/file', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}`, ...oversizedPayload.headers },
      body: oversizedPayload.body,
    });
    assert(oversizedRes.status === 400, 'Chặn tệp vượt quá 10MB đồng bộ Cloudinary Free (400 Bad Request)');

    // -------------------------------------------------------------------------
    // 12. Tương Thích Ngược Dữ Liệu Cũ (/uploads/...)
    // -------------------------------------------------------------------------
    console.log('\n--- 12. Tương Thích Ngược Dữ Liệu Cũ (/uploads/...) ---');
    // Tạo một tệp cục bộ giả lập dữ liệu cũ
    const legacyFileName = `legacy_file_${Date.now()}.pdf`;
    const legacyDiskPath = path.resolve(env.UPLOAD_DIR, 'files', legacyFileName);
    fs.writeFileSync(legacyDiskPath, Buffer.from('Legacy file attachment content'));
    const legacyUrl = `/uploads/files/${legacyFileName}`;

    // Tạo tin nhắn cũ trong DB
    await Message.create({
      conversationId: groupId,
      senderId: userAlice._id,
      content: 'Tin nhắn cũ đính kèm tệp legacy',
      type: 'file',
      attachments: [
        {
          url: legacyUrl,
          name: legacyFileName,
          size: 32,
          mimeType: 'application/pdf',
          storage: 'local',
        },
      ],
    });

    // Bob truy cập tệp cũ -> phải thành công
    const bobLegacyRes = await request(legacyUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(bobLegacyRes.status === 200, 'Bob truy cập thành công tệp đính kèm cũ /uploads/... (200 OK)');

    // Eve (người ngoài) truy cập tệp cũ -> phải bị 403
    const eveLegacyRes = await request(legacyUrl, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenEve}` },
    });
    assert(eveLegacyRes.status === 403, 'Eve bị chặn truy cập tệp cũ của nhóm (403 Forbidden)');

    // Dọn dẹp tệp legacy
    if (fs.existsSync(legacyDiskPath)) {
      fs.unlinkSync(legacyDiskPath);
    }
  } finally {
    // Đóng server và kết nối MongoDB
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.connection.close();
  }

  console.log('\n======================================================');
  console.log(`🎉 HOÀN THÀNH KIỂM THỬ: ${results.passed} PASS, ${results.failed} FAIL`);
  console.log('======================================================');
}

runStorageTestSuite().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử không mong muốn:', err);
  process.exit(1);
});
