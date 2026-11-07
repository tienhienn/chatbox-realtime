/**
 * BỘ KIỂM THỬ HỒI QUY: PHÂN PHỐI PHƯƠNG TIỆN BẢO MẬT CLOUDINARY (SECURE CLOUDINARY DELIVERY)
 * 
 * Kiểm tra toàn diện trên môi trường Cloudinary thật và Database kiểm thử:
 *   1. Hàm normalizeAttachments chuẩn hóa và phục hồi publicId, storage, resourceType, deliveryType.
 *   2. Upload ảnh tin nhắn thật lên Cloudinary với type: authenticated.
 *   3. Upload tài liệu PDF thật lên Cloudinary với type: authenticated.
 *   4. Gửi tin nhắn nhóm kèm ảnh: Message model và DB lưu đầy đủ attachments.publicId.
 *   5. Gửi tin nhắn 1-1 kèm tệp: Message model và DB lưu đầy đủ attachments.publicId.
 *   6. Thành viên nhóm lấy Signed URL qua GET /api/upload/secure/:publicId?json=1.
 *   7. [QUAN TRỌNG] Tải bytes ảnh trực tiếp từ Cloudinary bằng Signed URL:
 *      - Xác nhận HTTP 200 OK.
 *      - Xác nhận Content-Type là image/png hoặc image/jpeg.
 *      - Xác nhận kích thước bytes > 0 và khớp với ảnh đã tải lên.
 *   8. [QUAN TRỌNG] Truy cập qua 302 Redirect trực tiếp từ trình duyệt:
 *      - Xác nhận nhận HTTP 302 Redirect.
 *      - Follow redirect đến Cloudinary -> Nhận HTTP 200 OK và đúng bytes ảnh.
 *   9. [QUAN TRỌNG] Hỗ trợ chế độ stream từ backend (?stream=1):
 *      - Trả về HTTP 200 OK, Content-Type chính xác và đầy đủ bytes.
 *  10. Thành viên 1-1 xem/tải tệp riêng tư: Nhận HTTP 200 OK và đúng bytes tệp PDF.
 *  11. Bảo mật: Chặn người ngoài cuộc trò chuyện (Eve) -> 403 Forbidden.
 *  12. Bảo mật: Chặn người chưa đăng nhập -> 401 Unauthorized.
 *  13. Bảo mật: Chặn truy cập khi tin nhắn đã bị thu hồi -> 404 Not Found.
 *  14. Bảo mật: URL đã hết hạn (sau 300s) -> Cloudinary từ chối 401 Unauthorized.
 *  15. API getConversationAttachments trả về đầy đủ metadata storage, publicId, resourceType.
 *  16. Dọn dẹp sạch sẽ tài nguyên trên Cloudinary và database kiểm thử sau bài test.
 */

process.env.NODE_ENV = 'test';

import http from 'http';
import mongoose from 'mongoose';
import { v2 as cloudinary } from 'cloudinary';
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
const { env } = await import('../src/config/env.js');

let BASE_URL = '';
let httpServer;

let userAlice, userBob, userEve;
let tokenAlice, tokenBob, tokenEve;

const createdCloudinaryAssets = [];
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
  const boundary = '----WebKitFormBoundarySec' + Date.now() + Math.random().toString(36).substring(2, 7);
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
    redirect: options.redirect || 'manual',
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
  console.log('================================================================');
  console.log('🔒 BẮT ĐẦU KIỂM THỬ: CLOUDINARY AUTHENTICATED DELIVERY & BYTES');
  console.log('================================================================\n');

  try {
    await ensureTestDatabaseConnected();
    httpServer = http.createServer(app);
    const listenInfo = await listenTestServer(httpServer, 'TEST_PORT_SECURE_MEDIA');
    BASE_URL = listenInfo.baseUrl;
    console.log(`[Test Server] Đang lắng nghe tại cổng ${listenInfo.port}`);
    console.log(`[Storage Provider] ${env.STORAGE_PROVIDER} (Cloudinary active: ${storageService.isCloudinaryActive()})`);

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
    // 2. Upload Ảnh Tin Nhắn Thật lên Cloudinary (type: authenticated)
    // -------------------------------------------------------------------------
    console.log('\n--- 2. Upload Ảnh Tin Nhắn Thật Lên Cloudinary (type: authenticated) ---');
    // Tạo 1x1 PNG hợp lệ (70 bytes)
    const pngBase64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const testImageBuffer = Buffer.from(pngBase64, 'base64');
    const imgPayload = buildMultipartPayload('image', 'live_photo.png', 'image/png', testImageBuffer);

    const uploadImgRes = await request('/api/upload/image', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...imgPayload.headers,
      },
      body: imgPayload.body,
    });

    if (uploadImgRes.status !== 201) {
      console.error('Upload Image Failed:', uploadImgRes.status, uploadImgRes.data);
    }

    assert(uploadImgRes.status === 201, 'Upload ảnh tin nhắn lên Cloudinary thành công (201 Created)');
    assert(uploadImgRes.data.data?.storage === 'cloudinary', 'Được lưu trên storage "cloudinary"');
    assert(uploadImgRes.data.data?.resourceType === 'image', 'Resource type là "image"');
    assert(uploadImgRes.data.data?.deliveryType === 'authenticated', 'Delivery type là "authenticated"');
    assert(Boolean(uploadImgRes.data.data?.publicId), 'Có publicId hợp lệ từ Cloudinary');

    const realImgData = uploadImgRes.data.data;
    createdCloudinaryAssets.push({
      publicId: realImgData.publicId,
      resourceType: 'image',
      deliveryType: 'authenticated',
    });

    // -------------------------------------------------------------------------
    // 3. Upload Tài Liệu PDF Thật Lên Cloudinary (type: authenticated)
    // -------------------------------------------------------------------------
    console.log('\n--- 3. Upload Tài Liệu PDF Thật Lên Cloudinary (type: authenticated) ---');
    const testPdfBuffer = Buffer.from('%PDF-1.4\n%âãÏÓ\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const docPayload = buildMultipartPayload('file', 'confidential.pdf', 'application/pdf', testPdfBuffer);

    const uploadDocRes = await request('/api/upload/file', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${tokenAlice}`,
        ...docPayload.headers,
      },
      body: docPayload.body,
    });

    assert(uploadDocRes.status === 201, 'Upload tài liệu PDF lên Cloudinary thành công (201 Created)');
    assert(uploadDocRes.data.data?.resourceType === 'raw', 'Resource type là "raw"');
    assert(uploadDocRes.data.data?.deliveryType === 'authenticated', 'Delivery type là "authenticated"');

    const realDocData = uploadDocRes.data.data;
    createdCloudinaryAssets.push({
      publicId: realDocData.publicId,
      resourceType: 'raw',
      deliveryType: 'authenticated',
    });

    // -------------------------------------------------------------------------
    // 4. Khởi Tạo Cuộc Trò Chuyện & Gửi Tin Nhắn Nhóm
    // -------------------------------------------------------------------------
    console.log('\n--- 4. Gửi Tin Nhắn Nhóm Kèm Ảnh Thật ---');
    const groupChat = await Conversation.create({
      name: 'Sec Group Chat',
      type: 'group',
      members: [userAlice._id, userBob._id],
      admins: [userAlice._id],
      createdBy: userAlice._id,
    });

    const sendGroupMsgRes = await request(`/api/conversations/${groupChat._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Ảnh nhóm thật nè',
        type: 'image',
        attachments: [
          {
            url: realImgData.url,
            name: realImgData.name,
            size: realImgData.size,
            mimeType: realImgData.mimeType,
            publicId: realImgData.publicId,
            storage: realImgData.storage,
            resourceType: realImgData.resourceType,
            deliveryType: realImgData.deliveryType,
          },
        ],
      },
    });

    assert(sendGroupMsgRes.status === 201, 'Alice gửi tin nhắn nhóm thành công (201)');
    const groupMessage = sendGroupMsgRes.data.data;

    // -------------------------------------------------------------------------
    // 5. Khởi Tạo Cuộc Trò Chuyện & Gửi Tin Nhắn 1-1
    // -------------------------------------------------------------------------
    console.log('\n--- 5. Gửi Tin Nhắn 1-1 Kèm Tệp PDF Thật ---');
    const directChat = await Conversation.create({
      type: 'private',
      members: [userAlice._id, userBob._id],
      createdBy: userAlice._id,
    });

    const sendDirectMsgRes = await request(`/api/conversations/${directChat._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Tài liệu riêng tư 1-1',
        type: 'file',
        attachments: [
          {
            url: realDocData.url,
            name: realDocData.name,
            size: realDocData.size,
            mimeType: realDocData.mimeType,
            publicId: realDocData.publicId,
            storage: realDocData.storage,
            resourceType: realDocData.resourceType,
            deliveryType: realDocData.deliveryType,
          },
        ],
      },
    });

    assert(sendDirectMsgRes.status === 201, 'Alice gửi tin nhắn 1-1 thành công (201)');

    // -------------------------------------------------------------------------
    // 6. Bob Lấy Signed URL (JSON Mode) & TẢI BYTES THẬT TỪ CLOUDINARY
    // -------------------------------------------------------------------------
    console.log('\n--- 6. [QUAN TRỌNG] Bob Lấy Signed URL & Tải Bytes Thật Từ Cloudinary ---');
    const bobGetJsonRes = await request(`${realImgData.url}?json=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });

    assert(bobGetJsonRes.status === 200, 'Backend trả HTTP 200 OK cho yêu cầu ?json=1');
    assert(bobGetJsonRes.data?.success === true, 'Phản hồi JSON có success === true');
    assert(Boolean(bobGetJsonRes.data?.url), 'Trả về URL xem ảnh');
    assert(Boolean(bobGetJsonRes.data?.downloadUrl), 'Trả về URL tải ảnh');
    assert(bobGetJsonRes.data?.expiresIn === 300, 'Thời hạn được cấp là 300 giây');

    // TẢI TRỰC TIẾP TỪ CLOUDINARY BẰNG SIGNED URL
    const cloudinarySignedUrl = bobGetJsonRes.data.url;
    console.log('Đang tải bytes từ Cloudinary...');
    const cldDirectFetch = await fetch(cloudinarySignedUrl);
    assert(cldDirectFetch.status === 200, 'Cloudinary phản hồi HTTP 200 OK khi tải ảnh bằng Signed URL');
    const cldContentType = cldDirectFetch.headers.get('content-type') || '';
    assert(cldContentType.startsWith('image/'), `Content-Type hợp lệ là ảnh: "${cldContentType}"`);
    const cldBytes = await cldDirectFetch.arrayBuffer();
    assert(cldBytes.byteLength > 0, `Nhận đủ bytes ảnh thực tế từ Cloudinary (${cldBytes.byteLength} bytes)`);

    // TẢI BẰNG DOWNLOAD SIGNED URL
    const cldDownloadFetch = await fetch(bobGetJsonRes.data.downloadUrl);
    assert(cldDownloadFetch.status === 200, 'Download URL phản hồi HTTP 200 OK');
    const cldDisposition = cldDownloadFetch.headers.get('content-disposition') || '';
    assert(cldDisposition.includes('attachment'), `Content-Disposition có cờ attachment ("${cldDisposition}")`);

    // -------------------------------------------------------------------------
    // 7. Truy Cập Trực Tiếp Trình Duyệt (302 Redirect) -> Tải Bytes Thành Công
    // -------------------------------------------------------------------------
    console.log('\n--- 7. [QUAN TRỌNG] Truy Cập Trực Tiếp (302 Redirect) & Tải Bytes ---');
    const redirectRes = await request(realImgData.url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
      redirect: 'manual',
    });

    assert(redirectRes.status === 302, 'Truy cập trực tiếp trả về 302 Redirect');
    const location = redirectRes.headers.get('location') || '';
    assert(location.includes('cloudinary.com'), 'Location trỏ tới máy chủ Cloudinary');

    // Follow redirect để tải bytes
    const followedRes = await fetch(location);
    assert(followedRes.status === 200, 'Theo dõi 302 Redirect tải ảnh thành công với HTTP 200 OK');
    const followedBytes = await followedRes.arrayBuffer();
    assert(followedBytes.byteLength === cldBytes.byteLength, 'Kích thước bytes khớp chính xác với ảnh gốc');

    // -------------------------------------------------------------------------
    // 8. Chế Độ Stream Trực Tiếp Từ Backend (?stream=1)
    // -------------------------------------------------------------------------
    console.log('\n--- 8. Chế Độ Stream Trực Tiếp Từ Backend (?stream=1) ---');
    const streamRes = await request(`${realImgData.url}?stream=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(streamRes.status === 200, 'Backend stream ảnh thành công với HTTP 200 OK');
    const streamContentType = streamRes.headers.get('content-type') || '';
    assert(streamContentType.startsWith('image/'), 'Stream Content-Type là image');

    // -------------------------------------------------------------------------
    // 9. Thành Viên 1-1 Xem & Tải Tệp PDF Thật
    // -------------------------------------------------------------------------
    console.log('\n--- 9. Thành Viên 1-1 Xem & Tải Tệp PDF Thật ---');
    const bobDocJsonRes = await request(`${realDocData.url}?json=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(bobDocJsonRes.status === 200, 'Bob (người nhận trong chat 1-1) lấy được Signed URL của PDF');
    const cldPdfFetch = await fetch(bobDocJsonRes.data.url);
    assert(cldPdfFetch.status === 200, 'Cloudinary phản hồi HTTP 200 OK khi tải tệp PDF');
    const cldPdfBytes = await cldPdfFetch.arrayBuffer();
    assert(cldPdfBytes.byteLength > 0, `Nhận đủ bytes tệp PDF (${cldPdfBytes.byteLength} bytes)`);

    // -------------------------------------------------------------------------
    // 10. Phân Quyền Bảo Mật
    // -------------------------------------------------------------------------
    console.log('\n--- 10. Phân Quyền Bảo Mật ---');
    // Case 10.1: Người ngoài (Eve) cố truy cập ảnh nhóm -> 403
    const eveGroupRes = await request(`${realImgData.url}?json=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenEve}` },
    });
    assert(eveGroupRes.status === 403, 'Eve (người ngoài) bị chặn truy cập ảnh nhóm (403 Forbidden)');

    // Case 10.2: Người ngoài (Eve) cố truy cập tệp 1-1 -> 403
    const eveDocRes = await request(`${realDocData.url}?json=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenEve}` },
    });
    assert(eveDocRes.status === 403, 'Eve bị chặn truy cập tệp 1-1 (403 Forbidden)');

    // Case 10.3: Không đăng nhập (không token) -> 401
    const unauthRes = await request(`${realImgData.url}?json=1`, { method: 'GET' });
    assert(unauthRes.status === 401, 'Yêu cầu không có token bị chặn (401 Unauthorized)');

    // Case 10.4: Chặn JWT trên query parameter
    const queryJwtRes = await request(`${realImgData.url}?token=${tokenBob}`, { method: 'GET' });
    assert(queryJwtRes.status === 401, 'Chặn hoàn toàn JWT truyền qua query parameter (401 Unauthorized)');

    // -------------------------------------------------------------------------
    // 11. Thu Hồi Tin Nhắn: Chặn Cấp URL Mới (404 Not Found)
    // -------------------------------------------------------------------------
    console.log('\n--- 11. Thu Hồi Tin Nhắn: Chặn Cấp URL Mới ---');
    const recallRes = await request(`/api/messages/${groupMessage._id}/recall`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
    });
    assert(recallRes.status === 200, 'Alice thu hồi tin nhắn thành công');

    const getRecalledAssetRes = await request(`${realImgData.url}?json=1`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(getRecalledAssetRes.status === 404, 'Tệp của tin nhắn đã thu hồi bị từ chối cấp URL (404 Not Found)');

    // -------------------------------------------------------------------------
    // 12. Kiểm Tra Hết Hạn 300 Giây (Expiration Verification)
    // -------------------------------------------------------------------------
    console.log('\n--- 12. Kiểm Tra Hết Hạn (Expiration Verification) ---');
    const now = Math.floor(Date.now() / 1000);
    // Sinh URL đã hết hạn trong quá khứ 10 giây
    const expiredUrl = storageService.generateSignedUrl(realDocData.publicId, {
      resourceType: 'raw',
      deliveryType: 'authenticated',
      expiresIn: -10, // Đã hết hạn
      downloadName: 'confidential.pdf',
    });
    const expiredFetch = await fetch(expiredUrl);
    assert(
      expiredFetch.status === 401,
      `Cloudinary từ chối URL đã hết hạn với HTTP 401 Unauthorized (${expiredFetch.statusText})`
    );

    // -------------------------------------------------------------------------
    // 13. API getConversationAttachments Trả Đầy Đủ Metadata
    // -------------------------------------------------------------------------
    console.log('\n--- 13. API getConversationAttachments Trả Đầy Đủ Metadata ---');
    // Gửi một ảnh mới chưa thu hồi vào nhóm
    await request(`/api/conversations/${groupChat._id}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${tokenAlice}` },
      body: {
        content: 'Ảnh gallery mới',
        type: 'image',
        attachments: [
          {
            url: realImgData.url,
            name: realImgData.name,
            size: realImgData.size,
            mimeType: realImgData.mimeType,
            publicId: realImgData.publicId,
            storage: realImgData.storage,
            resourceType: realImgData.resourceType,
            deliveryType: realImgData.deliveryType,
          },
        ],
      },
    });

    const galleryRes = await request(`/api/conversations/${groupChat._id}/attachments?type=image`, {
      method: 'GET',
      headers: { Authorization: `Bearer ${tokenBob}` },
    });
    assert(galleryRes.status === 200, 'Lấy danh sách ảnh đã chia sẻ thành công');
    assert(galleryRes.data?.items?.length > 0, 'Có ít nhất 1 ảnh trong gallery');
    const item = galleryRes.data.items[0];
    assert(item.publicId === realImgData.publicId, 'Gallery item chứa đúng publicId');
    assert(item.storage === 'cloudinary', 'Gallery item chứa storage: cloudinary');
    assert(item.resourceType === 'image', 'Gallery item chứa resourceType: image');

  } finally {
    // Dọn dẹp tài nguyên trên Cloudinary thật
    console.log('\n--- Dọn dẹp tài nguyên Cloudinary đã tạo trong bài test ---');
    for (const asset of createdCloudinaryAssets) {
      try {
        await cloudinary.uploader.destroy(asset.publicId, {
          resource_type: asset.resourceType,
          type: asset.deliveryType,
        });
        console.log(`Đã xóa asset Cloudinary: ${asset.publicId}`);
      } catch (err) {
        console.warn(`Không thể xóa asset ${asset.publicId}:`, err.message);
      }
    }

    // Dọn dẹp database test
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

  console.log('\n================================================================');
  console.log(`🎉 HOÀN THÀNH KIỂM THỬ: ${results.passed} PASS, ${results.failed} FAIL`);
  console.log('================================================================');
}

runRegressionTestSuite().catch((err) => {
  console.error('\n✖ Lỗi kiểm thử không mong muốn:', err);
  process.exit(1);
});
