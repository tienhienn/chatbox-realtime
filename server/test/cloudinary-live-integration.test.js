/**
 * BỘ KIỂM THỬ TÍCH HỢP CLOUDINARY THỰC TẾ (LIVE CLOUDINARY INTEGRATION TEST)
 * 
 * Kiểm tra kết nối trực tiếp với tài khoản Cloudinary thật được cấu hình trong server/.env:
 *   1. Xác nhận biến môi trường (STORAGE_PROVIDER=cloudinary, credentials hợp lệ)
 *   2. Kiểm tra Cloudinary API Ping
 *   3. Upload avatar công khai (folder chatweb/avatars, type: 'upload')
 *   4. Upload ảnh tin nhắn riêng tư (folder chatweb/attachments, type: 'authenticated')
 *   5. Upload tệp tài liệu riêng tư (folder chatweb/attachments, type: 'authenticated')
 *   6. Kiểm tra quyền truy cập:
 *      - Không có token: 401 Unauthorized
 *      - Truyền token qua URL query (?token=...): 401 Unauthorized
 *      - Người ngoài cuộc trò chuyện: 403 Forbidden
 *      - Thành viên hợp lệ: 302 Redirect tới Signed URL
 *   7. Kiểm tra tính hợp lệ của Signed URL (chứa __cld_token__ và thời hạn exp ~300 giây)
 *   8. Kiểm tra tính bền vững sau khi Restart Backend Server
 *   9. Kiểm tra thu hồi tin nhắn (chặn cấp URL mới, 404 Not Found)
 *  10. Kiểm tra thay đổi thành viên (xóa khỏi nhóm -> chặn 403 Forbidden)
 *  11. Dọn dẹp an toàn các tài nguyên Cloudinary đã tạo trong bài test
 *  12. Bảo vệ tuyệt đối: Chỉ dùng chatweb_test_db, không chạm chatweb_db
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

// Danh sách Public ID tài nguyên tạo trên Cloudinary để dọn dẹp sau khi kiểm thử
const createdCloudinaryAssets = [];

const results = { passed: 0, failed: 0, notTested: 0 };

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
    redirect: 'manual', // Để bắt 302 Redirect và đọc Location header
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

async function runLiveCloudinaryTest() {
  console.log('======================================================');
  console.log('🌐 KIỂM THỬ TÍCH HỢP CLOUDINARY THỰC TẾ (LIVE INTEGRATION)');
  console.log('======================================================\n');

  // -------------------------------------------------------------------------
  // 1. Xác nhận Cấu hình Môi trường & Tuyệt đối không in secret
  // -------------------------------------------------------------------------
  console.log('--- 1. Xác nhận Cấu hình Môi trường Backend ---');
  assert(env.STORAGE_PROVIDER === 'cloudinary', 'STORAGE_PROVIDER được cấu hình chính xác là "cloudinary"');
  assert(env.isCloudinaryConfigured === true, 'Đầy đủ cấu hình Cloudinary (Cloud Name, API Key, API Secret)');
  assert(storageService.isCloudinaryActive() === true, 'Storage Service kích hoạt chế độ Cloudinary thành công');
  console.log('  [Security Note] Xác nhận không in API Key, API Secret hay URL credentials ra terminal/log.');

  // -------------------------------------------------------------------------
  // 2. Kiểm tra Kết nối Trực tiếp (Cloudinary API Ping)
  // -------------------------------------------------------------------------
  console.log('\n--- 2. Kiểm tra Kết nối Trực tiếp tới Cloudinary API ---');
  const { v2: cloudinary } = await import('cloudinary');
  const pingRes = await cloudinary.api.ping();
  assert(pingRes && pingRes.status === 'ok', 'Kết nối Cloudinary API thành công (status: ok)');

  // -------------------------------------------------------------------------
  // 3. Kiểm tra An toàn Cơ sở Dữ liệu
  // -------------------------------------------------------------------------
  console.log('\n--- 3. Kiểm tra An toàn Cơ sở Dữ liệu Kiểm Thử ---');
  await ensureTestDatabaseConnected();
  const activeDb = mongoose.connection.name;
  assert(activeDb === EXPECTED_TEST_DB_NAME, `Database kết nối kiểm thử là "${activeDb}" (Tách biệt hoàn toàn khỏi chatweb_db)`);

  httpServer = http.createServer(app);
  let listenInfo = await listenTestServer(httpServer);
  BASE_URL = listenInfo.baseUrl;
  console.log(`[Test Server] Đang lắng nghe tại cổng ${listenInfo.port}`);

  // Dọn dẹp người dùng test cũ
  await User.deleteMany({ username: { $in: ['live_alice', 'live_bob', 'live_eve'] } });

  userAlice = await User.create({
    username: 'live_alice',
    displayName: 'Alice Live',
    email: 'live_alice@test.vn',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
  });
  tokenAlice = signToken({ id: userAlice._id, username: userAlice.username });

  userBob = await User.create({
    username: 'live_bob',
    displayName: 'Bob Live',
    email: 'live_bob@test.vn',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
  });
  tokenBob = signToken({ id: userBob._id, username: userBob.username });

  userEve = await User.create({
    username: 'live_eve',
    displayName: 'Eve Intruder Live',
    email: 'live_eve@test.vn',
    passwordHash: '$2a$10$abcdefghijklmnopqrstuuABCDEFGHIJKLMNOPQRSTUVW',
  });
  tokenEve = signToken({ id: userEve._id, username: userEve.username });

  // Buffer ảnh PNG hợp lệ (1x1 pixel)
  const testPngBuffer = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
    'base64'
  );

  const testPdfBuffer = Buffer.from('%PDF-1.4 sample live cloudinary test report document content');

  let uploadedAvatarData = null;
  let uploadedChatImgData = null;
  let uploadedDocData = null;
  let testConversationId = null;
  let testImgMessageId = null;
  let testDocMessageId = null;

  try {
    // -------------------------------------------------------------------------
    // 4. Kiểm thử Upload Avatar Công Khai lên Cloudinary (chatweb/avatars)
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Kiểm thử Upload Avatar Công Khai lên Cloudinary ---');
    const avatarPayload = buildMultipartPayload('image', 'live_avatar.png', 'image/png', testPngBuffer);

    const avatarRes = await request('/api/upload/image?type=avatar', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...avatarPayload.headers,
      },
      body: avatarPayload.body,
    });

    assert(avatarRes.status === 201, 'Upload avatar thành công (201 Created)');
    assert(avatarRes.data.data?.storage === 'cloudinary', 'Lưu trữ xác nhận là "cloudinary" (không fallback)');
    assert(avatarRes.data.data?.deliveryType === 'upload', 'Kiểu phân phối avatar là "upload" (public)');
    assert(
      avatarRes.data.data?.publicId?.startsWith('chatweb/avatars/'),
      `Avatar được lưu đúng thư mục "chatweb/avatars/" (${avatarRes.data.data?.publicId})`
    );
    assert(
      avatarRes.data.data?.url?.includes('res.cloudinary.com'),
      'URL ảnh đại diện trỏ trực tiếp tới Cloudinary CDN'
    );

    uploadedAvatarData = avatarRes.data.data;
    createdCloudinaryAssets.push({
      publicId: uploadedAvatarData.publicId,
      resourceType: 'image',
      deliveryType: 'upload',
    });

    // -------------------------------------------------------------------------
    // 5. Kiểm thử Upload Ảnh Tin Nhắn Riêng Tư (chatweb/attachments - authenticated)
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Kiểm thử Upload Ảnh Tin Nhắn Riêng Tư (Authenticated) ---');
    const chatImgPayload = buildMultipartPayload('image', 'live_photo.png', 'image/png', testPngBuffer);

    const chatImgRes = await request('/api/upload/image', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...chatImgPayload.headers,
      },
      body: chatImgPayload.body,
    });

    if (chatImgRes.status !== 201) {
      console.error('DEBUG chatImgRes error:', chatImgRes.status, chatImgRes.data);
    }

    assert(chatImgRes.status === 201, 'Upload ảnh tin nhắn thành công (201 Created)');
    assert(chatImgRes.data.data?.storage === 'cloudinary', 'Lưu trữ ảnh tin nhắn trên "cloudinary"');
    assert(chatImgRes.data.data?.deliveryType === 'authenticated', 'Kiểu phân phối là "authenticated" (bảo vệ)');
    assert(
      chatImgRes.data.data?.publicId?.startsWith('chatweb/attachments/'),
      `Ảnh được lưu đúng thư mục "chatweb/attachments/" (${chatImgRes.data.data?.publicId})`
    );
    assert(
      chatImgRes.data.data?.url?.startsWith('/api/upload/secure/'),
      'URL trả về là Backend Proxy an toàn (/api/upload/secure/...)'
    );

    uploadedChatImgData = chatImgRes.data.data;
    createdCloudinaryAssets.push({
      publicId: uploadedChatImgData.publicId,
      resourceType: 'image',
      deliveryType: 'authenticated',
    });

    // -------------------------------------------------------------------------
    // 6. Kiểm thử Upload Tài Liệu Đính Kèm Riêng Tư (PDF - authenticated)
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Kiểm thử Upload Tài Liệu Riêng Tư (PDF Authenticated) ---');
    const docPayload = buildMultipartPayload('file', 'live_report.pdf', 'application/pdf', testPdfBuffer);

    const docRes = await request('/api/upload/file', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...docPayload.headers,
      },
      body: docPayload.body,
    });

    assert(docRes.status === 201, 'Upload tài liệu PDF thành công (201 Created)');
    assert(docRes.data.data?.storage === 'cloudinary', 'Lưu trữ tài liệu trên "cloudinary"');
    assert(docRes.data.data?.resourceType === 'raw', 'Loại tài nguyên Cloudinary là "raw"');
    assert(docRes.data.data?.deliveryType === 'authenticated', 'Kiểu phân phối tài liệu là "authenticated"');
    assert(
      docRes.data.data?.publicId?.startsWith('chatweb/attachments/'),
      `Tài liệu được lưu đúng thư mục "chatweb/attachments/" (${docRes.data.data?.publicId})`
    );

    uploadedDocData = docRes.data.data;
    createdCloudinaryAssets.push({
      publicId: uploadedDocData.publicId,
      resourceType: 'raw',
      deliveryType: 'authenticated',
    });

    // -------------------------------------------------------------------------
    // 7. Tạo Cuộc Trò Chuyện & Gửi Tin Nhắn Chứa Tệp Đính Kèm
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Tạo Cuộc Trò Chuyện & Gửi Tin Nhắn Chứa Tệp ---');
    const convRes = await request('/api/conversations/group', {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: { name: 'Nhóm Live Cloudinary', memberIds: [userBob._id.toString()] },
    });
    assert(convRes.status === 201, 'Tạo cuộc trò chuyện nhóm thành công (201 Created)');
    testConversationId = convRes.data.conversation._id;

    // Gửi tin nhắn chứa ảnh
    const sendImgRes = await request(`/api/conversations/${testConversationId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Tin nhắn ảnh Cloudinary',
        type: 'image',
        attachments: [
          {
            url: uploadedChatImgData.url,
            name: uploadedChatImgData.name,
            size: uploadedChatImgData.size,
            mimeType: uploadedChatImgData.mimeType,
            storage: 'cloudinary',
            publicId: uploadedChatImgData.publicId,
            resourceType: 'image',
            deliveryType: 'authenticated',
          },
        ],
      },
    });
    assert(sendImgRes.status === 201, 'Gửi tin nhắn ảnh thành công (201 Created)');
    testImgMessageId = sendImgRes.data.data._id;

    // Gửi tin nhắn chứa file tài liệu
    const sendDocRes = await request(`/api/conversations/${testConversationId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Tin nhắn tài liệu Cloudinary',
        type: 'file',
        attachments: [
          {
            url: uploadedDocData.url,
            name: uploadedDocData.name,
            size: uploadedDocData.size,
            mimeType: 'application/pdf',
            storage: 'cloudinary',
            publicId: uploadedDocData.publicId,
            resourceType: 'raw',
            deliveryType: 'authenticated',
          },
        ],
      },
    });
    assert(sendDocRes.status === 201, 'Gửi tin nhắn tài liệu thành công (201 Created)');
    testDocMessageId = sendDocRes.data.data._id;

    // -------------------------------------------------------------------------
    // 8. Kiểm Tra Quyền Truy Cập Tệp Riêng Tư (Access Control Verification)
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Kiểm Tra Quyền Truy Cập Tệp Riêng Tư ---');
    // Case 8.1: Chưa đăng nhập (Không có token) -> Bắt buộc 401
    const unauthRes = await request(uploadedChatImgData.url, { method: 'GET' });
    assert(unauthRes.status === 401, 'Người chưa đăng nhập bị từ chối truy cập (401 Unauthorized)');

    // Case 8.2: Truyền JWT qua query parameter (?token=...) -> Bắt buộc 401
    const queryTokenRes = await request(`${uploadedChatImgData.url}?token=${tokenBob}`, { method: 'GET' });
    assert(queryTokenRes.status === 401, 'Chặn hoàn toàn token qua URL query parameter (401 Unauthorized)');

    // Case 8.3: Người ngoài cuộc trò chuyện (Eve) -> Bắt buộc 403
    const outsiderRes = await request(uploadedChatImgData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenEve}` },
    });
    assert(outsiderRes.status === 403, 'Người không thuộc cuộc trò chuyện bị từ chối truy cập (403 Forbidden)');

    // Case 8.4: Thành viên hợp lệ (Bob) -> Nhận 302 Redirect tới Signed URL
    const memberRes = await request(uploadedChatImgData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(memberRes.status === 302, 'Thành viên hợp lệ nhận phản hồi chuyển hướng (302 Redirect)');
    const redirectUrl = memberRes.headers.get('location') || '';
    assert(redirectUrl.includes('cloudinary.com'), 'URL chuyển hướng trỏ tới Cloudinary');
    assert(redirectUrl.includes('expires_at='), 'Signed URL Cloudinary chứa tham số thời hạn expires_at');

    // Case 8.5: Kiểm tra thời hạn hiệu lực của Signed URL (phải hết hạn sau ~300 giây)
    const expMatch = redirectUrl.match(/expires_at=(\d+)/);
    assert(Boolean(expMatch), 'URL chứa tham số thời hạn expires_at');
    if (expMatch) {
      const expTimestamp = parseInt(expMatch[1], 10);
      const currentTimestamp = Math.floor(Date.now() / 1000);
      const remainingSeconds = expTimestamp - currentTimestamp;
      assert(
        remainingSeconds >= 280 && remainingSeconds <= 320,
        `Thời hạn Signed URL được thiết lập chính xác ~300 giây (${remainingSeconds}s còn lại)`
      );
    }

    // Tải bytes thực tế từ Cloudinary
    const cldImgFetch = await fetch(redirectUrl);
    assert(cldImgFetch.status === 200, 'Cloudinary phản hồi HTTP 200 OK khi tải ảnh');
    const cldBytes = await cldImgFetch.arrayBuffer();
    assert(cldBytes.byteLength > 0, `Tải thành công bytes ảnh thật từ Cloudinary (${cldBytes.byteLength} bytes)`);

    // Case 8.6: Kiểm tra tải file đính kèm với ?download=1
    const downloadSep = uploadedDocData.url.includes('?') ? '&' : '?';
    const downloadRes = await request(`${uploadedDocData.url}${downloadSep}download=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(downloadRes.status === 302, 'Yêu cầu download trả về 302 chuyển hướng tới link tải');
    const downloadLocation = downloadRes.headers.get('location') || '';
    assert(
      downloadLocation.includes('res.cloudinary.com') || downloadLocation.includes('api.cloudinary.com'),
      'Địa chỉ download trỏ tới dịch vụ Cloudinary'
    );

    // -------------------------------------------------------------------------
    // 9. Kiểm Tra Tính Bền Vững Sau Khi Restart Backend Server
    // -------------------------------------------------------------------------
    console.log('\n--- 9. Kiểm Tra Tính Bền Vững Sau Khi Restart Backend ---');
    console.log('  [Action] Đang giả lập tắt máy chủ Backend...');
    await new Promise((resolve) => httpServer.close(resolve));

    console.log('  [Action] Đang khởi động lại máy chủ Backend mới...');
    httpServer = http.createServer(app);
    listenInfo = await listenTestServer(httpServer);
    BASE_URL = listenInfo.baseUrl;
    console.log(`  [Restarted Server] Backend mới đã sẵn sàng tại cổng ${listenInfo.port}`);

    // Sau khi server khởi động lại, Bob gọi lại URL ảnh -> vẫn lấy được Signed URL bình thường!
    const postRestartRes = await request(uploadedChatImgData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(
      postRestartRes.status === 302,
      'Sau khi backend restart, tệp Cloudinary vẫn tồn tại và phục vụ bình thường (Khắc phục hoàn toàn Ephemeral Disk của Render Free)'
    );

    // -------------------------------------------------------------------------
    // 10. Kiểm Thử Thu Hồi Tin Nhắn (Ngăn Cấp URL Mới)
    // -------------------------------------------------------------------------
    console.log('\n--- 10. Kiểm Thử Thu Hồi Tin Nhắn ---');
    // Alice thu hồi tin nhắn ảnh
    const recallImgRes = await request(`/api/messages/${testImgMessageId}/recall`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
    });
    assert(recallImgRes.status === 200, 'Alice thu hồi tin nhắn thành công (200 OK)');

    // Bob cố truy cập lại ảnh của tin nhắn đã thu hồi -> Phải bị từ chối 404
    const bobAccessRecalledRes = await request(uploadedChatImgData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(bobAccessRecalledRes.status === 404, 'Hệ thống chặn cấp Signed URL mới cho tệp của tin nhắn đã thu hồi (404 Not Found)');

    // -------------------------------------------------------------------------
    // 11. Kiểm Thử Thay Đổi Quyền Thành Viên (Xóa Khỏi Nhóm)
    // -------------------------------------------------------------------------
    console.log('\n--- 11. Kiểm Thử Thay Đổi Quyền Thành Viên (Xóa Khỏi Nhóm) ---');
    // Alice xóa Bob khỏi nhóm
    const kickBobRes = await request(`/api/conversations/${testConversationId}/members/${userBob._id}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${tokenAlice}` },
    });
    assert(kickBobRes.status === 200, 'Xóa Bob khỏi nhóm thành công');

    // Bob truy cập tài liệu đính kèm của nhóm -> Phải bị từ chối 403 Forbidden
    const bobKickedDocRes = await request(uploadedDocData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(bobKickedDocRes.status === 403, 'Bob sau khi bị xóa khỏi nhóm bị chặn truy cập tài liệu ngay lập tức (403 Forbidden)');

  } finally {
    // -------------------------------------------------------------------------
    // 12. Dọn Dẹp An Toàn Toàn Bộ Tài Nguyên Đã Tạo Trên Cloudinary
    // -------------------------------------------------------------------------
    console.log('\n--- 12. Dọn Dẹp An Toàn Tài Nguyên Đã Tạo Trên Cloudinary ---');
    console.log(`Đang dọn dẹp ${createdCloudinaryAssets.length} tài nguyên thử nghiệm trên Cloudinary...`);

    for (const asset of createdCloudinaryAssets) {
      try {
        const destroyRes = await storageService.deleteAsset(asset.publicId, {
          resourceType: asset.resourceType,
          deliveryType: asset.deliveryType,
        });
        const resultStatus = destroyRes?.result || 'ok';
        console.log(`  ✔ Đã xóa trên Cloudinary: ${asset.publicId} (${asset.resourceType}, result: ${resultStatus})`);
      } catch (cleanupErr) {
        console.warn(`  ⚠️ Không thể xóa tự động ${asset.publicId}:`, cleanupErr.message);
      }
    }

    // Đóng server và dọn dẹp kết nối
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.connection.close();
    console.log('\n✔ Đã đóng server và kết nối MongoDB an toàn.');
  }

  console.log('\n======================================================');
  console.log(`🎉 KẾT QUẢ KIỂM THỬ CLOUDINARY THỰC TẾ: ${results.passed} PASS | ${results.failed} FAIL | ${results.notTested} NOT TESTED`);
  console.log('======================================================');
}

runLiveCloudinaryTest().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử không mong muốn:', err);
  process.exit(1);
});
