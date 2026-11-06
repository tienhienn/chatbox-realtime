/**
 * BỘ KIỂM THỬ HỒI QUY: PHÂN PHỐI PHƯƠNG TIỆN BẢO MẬT CLOUDINARY (SECURE MEDIA DELIVERY)
 * 
 * Kiểm tra:
 *   1. Hàm normalizeAttachments chuẩn hóa và phục hồi publicId, storage, resourceType, deliveryType.
 *   2. Gửi tin nhắn nhóm kèm ảnh: Message model và DB lưu đầy đủ attachments.publicId.
 *   3. Gửi tin nhắn 1-1 kèm ảnh: Message model và DB lưu đầy đủ attachments.publicId.
 *   4. Endpoint GET /api/upload/secure/:publicId?json=1 trả về JSON signed URL (Cloudinary) có thời hạn 300s.
 *   5. Hỗ trợ cả 2 chế độ: JSON API (?json=1) cho frontend AJAX và 302 Redirect cho truy cập trực tiếp.
 *   6. Phân quyền: Thành viên nhóm hợp lệ truy cập thành công (200 JSON).
 *   7. Phân quyền: Người không thuộc cuộc trò chuyện bị chặn (403 Forbidden).
 *   8. Phân quyền: Người chưa đăng nhập bị chặn (401 Unauthorized).
 *   9. Thu hồi tin nhắn: Tệp của tin nhắn đã thu hồi bị từ chối (404 Not Found).
 *  10. Endpoint GET /api/conversations/:id/attachments trả về đầy đủ metadata storage, publicId, resourceType.
 */

process.env.NODE_ENV = 'test';

import http from 'http';
import mongoose from 'mongoose';
import {
  ensureTestDatabaseConnected,
  listenTestServer,
} from './testEnv.js';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');
const { Message, normalizeAttachments } = await import('../src/models/Message.js');
const { signToken } = await import('../src/utils/token.js');
const { storageService } = await import('../src/services/storage.service.js');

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

async function request(url, options = {}) {
  const fullUrl = url.startsWith('http') ? url : `${BASE_URL}${url}`;
  const headers = { ...(options.headers || {}) };

  const fetchOptions = {
    method: options.method || 'GET',
    headers,
    redirect: 'manual',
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
    try {
      data = await res.text();
    } catch {
      data = null;
    }
  }

  return {
    status: res.status,
    headers: res.headers,
    data,
  };
}

async function runRegressionTestSuite() {
  console.log('======================================================');
  console.log('🔒 BẮT ĐẦU KIỂM THỬ: SECURE CLOUDINARY MEDIA DELIVERY');
  console.log('======================================================\n');

  try {
    await ensureTestDatabaseConnected();
    httpServer = http.createServer(app);
    const listenInfo = await listenTestServer(httpServer, 'TEST_PORT_SECURE_MEDIA');
    BASE_URL = listenInfo.apiBaseUrl;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${listenInfo.port}`);

    // Dọn dẹp dữ liệu kiểm thử cũ nếu có
    await User.deleteMany({ username: { $in: ['sec_alice', 'sec_bob', 'sec_eve'] } });
    await Conversation.deleteMany({ name: { $in: ['Sec Group Chat', 'Sec 1-1 Chat'] } });

    // Tạo người dùng
    userAlice = await User.create({
      username: 'sec_alice',
      email: 'sec_alice@chatweb.test',
      passwordHash: 'hashed_password_123',
      displayName: 'Sec Alice',
    });
    userBob = await User.create({
      username: 'sec_bob',
      email: 'sec_bob@chatweb.test',
      passwordHash: 'hashed_password_123',
      displayName: 'Sec Bob',
    });
    userEve = await User.create({
      username: 'sec_eve',
      email: 'sec_eve@chatweb.test',
      passwordHash: 'hashed_password_123',
      displayName: 'Sec Eve',
    });

    tokenAlice = signToken({ id: userAlice._id.toString(), username: userAlice.username });
    tokenBob = signToken({ id: userBob._id.toString(), username: userBob.username });
    tokenEve = signToken({ id: userEve._id.toString(), username: userEve.username });

    // -------------------------------------------------------------------------
    // 1. Kiểm tra normalizeAttachments Helper
    // -------------------------------------------------------------------------
    console.log('\n--- 1. Kiểm tra normalizeAttachments ---');
    const rawAttWithoutMeta = [
      {
        url: '/api/upload/secure/chatweb%2Fattachments%2Fimage_test123',
        name: 'photo.jpg',
        size: 1024,
        mimeType: 'image/jpeg',
      },
      {
        url: 'https://chatweb-api.onrender.com/api/upload/secure/chatweb%2Fattachments%2Fdoc_test456',
        name: 'manual.pdf',
        size: 2048,
        mimeType: 'application/pdf',
      },
    ];

    const normalized = normalizeAttachments(rawAttWithoutMeta);
    assert(normalized.length === 2, 'normalizeAttachments trả về đúng số lượng item');
    assert(
      normalized[0].publicId === 'chatweb/attachments/image_test123',
      'Tự động bóc tách và giải mã publicId từ secure URL (image)'
    );
    assert(normalized[0].storage === 'cloudinary', 'Gán đúng storage: cloudinary');
    assert(normalized[0].resourceType === 'image', 'Nhận diện đúng resourceType: image');
    assert(normalized[0].deliveryType === 'authenticated', 'Gán đúng deliveryType: authenticated');

    assert(
      normalized[1].publicId === 'chatweb/attachments/doc_test456',
      'Tự động bóc tách publicId từ Render full URL (pdf)'
    );
    assert(normalized[1].resourceType === 'raw', 'Nhận diện đúng resourceType: raw cho PDF');

    // -------------------------------------------------------------------------
    // 2. Tạo Cuộc Trò Chuyện Nhóm và 1-1
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Khởi tạo Cuộc trò chuyện ---');
    const groupChat = await Conversation.create({
      name: 'Sec Group Chat',
      type: 'group',
      members: [userAlice._id, userBob._id],
      admins: [userAlice._id],
      createdBy: userAlice._id,
    });
    assert(!!groupChat._id, 'Tạo cuộc trò chuyện nhóm thành công');

    const directChat = await Conversation.create({
      type: 'private',
      members: [userAlice._id, userBob._id],
      createdBy: userAlice._id,
    });
    assert(!!directChat._id, 'Tạo cuộc trò chuyện trực tiếp 1-1 thành công');

    // -------------------------------------------------------------------------
    // 3. Gửi Tin Nhắn Nhóm Kèm Ảnh (REST API)
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Gửi Tin Nhắn Nhóm Kèm Ảnh ---');
    const groupImagePublicId = 'chatweb/attachments/test_group_photo_789';
    const groupImageUrl = `/api/upload/secure/${encodeURIComponent(groupImagePublicId)}`;

    const sendMsgRes = await request(`/conversations/${groupChat._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Ảnh nhóm nè',
        type: 'image',
        attachments: [
          {
            url: groupImageUrl,
            name: 'team.png',
            size: 4096,
            mimeType: 'image/png',
            // Cố tình không truyền publicId để kiểm tra tự phục hồi trên server
          },
        ],
      },
    });

    assert(sendMsgRes.status === 201, 'Alice gửi tin nhắn nhóm kèm ảnh thành công (201)');
    const createdMsg = sendMsgRes.data.data;
    assert(
      createdMsg.attachments[0].publicId === groupImagePublicId,
      'Backend đã tự động chuẩn hóa và lưu publicId vào Message Model'
    );
    assert(
      createdMsg.attachments[0].storage === 'cloudinary',
      'Backend đã lưu storage: cloudinary'
    );

    // -------------------------------------------------------------------------
    // 4. Bob (Thành viên nhóm) Lấy URL Đăng Ký Bảo Mật (JSON Endpoint)
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Bob Lấy Signed URL Bảo Mật (JSON Endpoint) ---');
    const secureGetJsonRes = await request(
      `/upload/secure/${encodeURIComponent(groupImagePublicId)}?json=1`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenBob}` },
      }
    );

    assert(secureGetJsonRes.status === 200, 'Bob nhận phản hồi 200 OK khi gọi ?json=1');
    assert(secureGetJsonRes.data.success === true, 'Phản hồi JSON có success === true');
    assert(typeof secureGetJsonRes.data.url === 'string' && secureGetJsonRes.data.url.length > 0, 'Trả về signed URL Cloudinary');
    assert(typeof secureGetJsonRes.data.downloadUrl === 'string', 'Trả về download signed URL');
    assert(secureGetJsonRes.data.expiresIn === 300, 'Signed URL có thời hạn đúng 300 giây (5 phút)');

    // -------------------------------------------------------------------------
    // 5. Kiểm Tra Chế Độ 302 Redirect Khi Không Dùng ?json=1
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Kiểm tra 302 Redirect khi truy cập trực tiếp ---');
    const secureRedirectRes = await request(
      `/upload/secure/${encodeURIComponent(groupImagePublicId)}`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenBob}` },
      }
    );
    assert(
      secureRedirectRes.status === 302 || secureRedirectRes.status === 200,
      'Truy cập trực tiếp trả về 302 Redirect (hoặc 200 nếu local stream)'
    );

    // -------------------------------------------------------------------------
    // 6. Phân Quyền Trong Cuộc Trò Chuyện 1-1
    // -------------------------------------------------------------------------
    console.log('\n--- 6. Phân Quyền Cuộc Trò Chuyện 1-1 ---');
    const directDocPublicId = 'chatweb/attachments/test_direct_doc_999';
    const directDocUrl = `/api/upload/secure/${encodeURIComponent(directDocPublicId)}`;

    await request(`/conversations/${directChat._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Tài liệu riêng',
        type: 'file',
        attachments: [
          {
            url: directDocUrl,
            name: 'secret.pdf',
            size: 5000,
            mimeType: 'application/pdf',
          },
        ],
      },
    });

    const bobDirectRes = await request(
      `/upload/secure/${encodeURIComponent(directDocPublicId)}?json=1`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenBob}` },
      }
    );
    assert(bobDirectRes.status === 200, 'Bob (người nhận trong chat 1-1) lấy được signed URL');

    // Eve (người ngoài) cố truy cập tệp 1-1 -> phải 403
    const eveDirectRes = await request(
      `/upload/secure/${encodeURIComponent(directDocPublicId)}?json=1`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenEve}` },
      }
    );
    assert(eveDirectRes.status === 403, 'Eve (người ngoài) bị chặn truy cập tệp 1-1 (403 Forbidden)');

    // -------------------------------------------------------------------------
    // 7. Bảo Mật: Người Chưa Đăng Nhập Bị Chặn
    // -------------------------------------------------------------------------
    console.log('\n--- 7. Người Chưa Đăng Nhập Bị Chặn ---');
    const unauthRes = await request(
      `/upload/secure/${encodeURIComponent(groupImagePublicId)}?json=1`,
      {
        method: 'GET',
        // Không truyền Authorization header
      }
    );
    assert(unauthRes.status === 401, 'Yêu cầu không có Authorization bị chặn (401 Unauthorized)');

    // -------------------------------------------------------------------------
    // 8. Thu Hồi Tin Nhắn: Tệp Bị Chặn Sau Khi Thu Hồi
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Thu Hồi Tin Nhắn ---');
    const recallRes = await request(`/messages/${createdMsg._id}/recall`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
    });
    assert(recallRes.status === 200, 'Alice thu hồi tin nhắn thành công');

    const getRecalledAssetRes = await request(
      `/upload/secure/${encodeURIComponent(groupImagePublicId)}?json=1`,
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${tokenBob}` },
      }
    );
    assert(getRecalledAssetRes.status === 404, 'Tệp của tin nhắn đã thu hồi bị từ chối (404 Not Found)');

    // -------------------------------------------------------------------------
    // 9. API getConversationAttachments Trả Đầy Đủ Metadata
    // -------------------------------------------------------------------------
    console.log('\n--- 9. API getConversationAttachments ---');
    // Gửi một ảnh mới chưa thu hồi
    const activePhotoPublicId = 'chatweb/attachments/active_photo_111';
    await request(`/conversations/${groupChat._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Ảnh hoạt động mới',
        type: 'image',
        attachments: [
          {
            url: `/api/upload/secure/${encodeURIComponent(activePhotoPublicId)}`,
            name: 'gallery.jpg',
            size: 3000,
            mimeType: 'image/jpeg',
          },
        ],
      },
    });

    const galleryRes = await request(`/conversations/${groupChat._id}/attachments?type=image`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(galleryRes.status === 200, 'Lấy danh sách ảnh đã chia sẻ thành công (200 OK)');
    assert(galleryRes.data.items && galleryRes.data.items.length > 0, 'Có ít nhất 1 ảnh trong gallery');
    const firstGalleryItem = galleryRes.data.items[0];
    assert(
      firstGalleryItem.publicId === activePhotoPublicId,
      'Gallery item chứa đầy đủ publicId'
    );
    assert(
      firstGalleryItem.storage === 'cloudinary',
      'Gallery item chứa storage: cloudinary'
    );
    assert(
      firstGalleryItem.resourceType === 'image',
      'Gallery item chứa resourceType: image'
    );

  } finally {
    // Dọn dẹp
    if (userAlice?._id) {
      await User.deleteMany({ username: { $in: ['sec_alice', 'sec_bob', 'sec_eve'] } });
      await Conversation.deleteMany({ name: { $in: ['Sec Group Chat', 'Sec 1-1 Chat'] } });
      await Message.deleteMany({ senderId: { $in: [userAlice?._id, userBob?._id, userEve?._id] } });
    }
    if (httpServer) {
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await mongoose.connection.close();
  }

  console.log('\n======================================================');
  console.log(`🎉 HOÀN THÀNH KIỂM THỬ: ${results.passed} PASS, ${results.failed} FAIL`);
  console.log('======================================================');
}

runRegressionTestSuite().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử hồi quy không mong muốn:', err);
  process.exit(1);
});
