/**
 * CHATWEB — SCRIPT DI CHUYỂN DỮ LIỆU TỆP TẢI LÊN SANG CLOUDINARY
 * 
 * Mặc định chạy ở chế độ DRY-RUN (an toàn tuyệt đối, không ghi đè dữ liệu).
 * 
 * Cách sử dụng:
 *   1. Chế độ thử nghiệm (Dry-Run):
 *      node scripts/migrate-uploads-to-cloudinary.js
 * 
 *   2. Chế độ thực thi di chuyển thật (Execute):
 *      node scripts/migrate-uploads-to-cloudinary.js --execute
 */

import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env, maskMongoUri } from '../src/config/env.js';
import { storageService } from '../src/services/storage.service.js';
import { User } from '../src/models/User.js';
import { Conversation } from '../src/models/Conversation.js';
import { Message } from '../src/models/Message.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

const isDryRun = !process.argv.includes('--execute');

async function runMigration() {
  console.log('======================================================');
  console.log('📦 CÔNG CỤ DI CHUYỂN TỆP TẢI LÊN SANG CLOUDINARY');
  console.log('======================================================');
  console.log(`Chế độ: ${isDryRun ? '🟡 DRY-RUN (Chỉ kiểm tra, không sửa dữ liệu)' : '🔴 EXECUTE (Thực thi ghi)'}`);
  console.log(`Cơ sở dữ liệu: ${maskMongoUri(env.MONGODB_URI)}`);
  console.log(`Dịch vụ lưu trữ: ${storageService.isCloudinaryActive() ? 'Cloudinary khả dụng' : '⚠️ Cloudinary CHƯA cấu hình'}\n`);

  if (!isDryRun && !storageService.isCloudinaryActive()) {
    console.error('❌ LỖI: Không thể thực thi di chuyển vì thiếu cấu hình Cloudinary trong server/.env');
    process.exit(1);
  }

  await mongoose.connect(env.MONGODB_URI);
  console.log('✔ Đã kết nối cơ sở dữ liệu MongoDB.\n');

  let stats = {
    userAvatarsFound: 0,
    groupAvatarsFound: 0,
    messageAttachmentsFound: 0,
    missingLocalFiles: 0,
    migrated: 0,
  };

  try {
    // 1. Quét Avatar Người dùng (User)
    console.log('--- 1. Quét Avatar Người dùng ---');
    const usersWithLocalAvatar = await User.find({
      avatarUrl: { $regex: '^/uploads/' },
    }).select('_id username avatarUrl');

    stats.userAvatarsFound = usersWithLocalAvatar.length;
    console.log(`Tìm thấy ${usersWithLocalAvatar.length} người dùng đang dùng avatar cục bộ.`);

    for (const u of usersWithLocalAvatar) {
      const diskPath = path.resolve(SERVER_ROOT, u.avatarUrl.replace(/^\//, ''));
      const exists = fs.existsSync(diskPath);
      if (!exists) {
        stats.missingLocalFiles++;
        console.warn(`  [User ${u.username}] Tệp không tồn tại trên đĩa: ${diskPath}`);
        continue;
      }

      console.log(`  [User ${u.username}] Tệp: ${u.avatarUrl} (Tồn tại: Có)`);
      if (!isDryRun) {
        const uploadRes = await storageService.uploadAvatar({
          path: diskPath,
          originalname: path.basename(diskPath),
          mimetype: 'image/jpeg',
          size: fs.statSync(diskPath).size,
        });
        await User.updateOne({ _id: u._id }, { $set: { avatarUrl: uploadRes.url } });
        stats.migrated++;
        console.log(`    ✔ Đã chuyển lên Cloudinary: ${uploadRes.url}`);
      }
    }

    // 2. Quét Avatar Cuộc trò chuyện / Nhóm (Conversation)
    console.log('\n--- 2. Quét Avatar Nhóm / Hội thoại ---');
    const convsWithLocalAvatar = await Conversation.find({
      avatarUrl: { $regex: '^/uploads/' },
    }).select('_id name avatarUrl');

    stats.groupAvatarsFound = convsWithLocalAvatar.length;
    console.log(`Tìm thấy ${convsWithLocalAvatar.length} cuộc trò chuyện đang dùng avatar cục bộ.`);

    for (const c of convsWithLocalAvatar) {
      const diskPath = path.resolve(SERVER_ROOT, c.avatarUrl.replace(/^\//, ''));
      const exists = fs.existsSync(diskPath);
      if (!exists) {
        stats.missingLocalFiles++;
        console.warn(`  [Group ${c.name || c._id}] Tệp không tồn tại trên đĩa: ${diskPath}`);
        continue;
      }

      console.log(`  [Group ${c.name || c._id}] Tệp: ${c.avatarUrl}`);
      if (!isDryRun) {
        const uploadRes = await storageService.uploadAvatar({
          path: diskPath,
          originalname: path.basename(diskPath),
          mimetype: 'image/jpeg',
          size: fs.statSync(diskPath).size,
        });
        await Conversation.updateOne({ _id: c._id }, { $set: { avatarUrl: uploadRes.url } });
        stats.migrated++;
        console.log(`    ✔ Đã chuyển lên Cloudinary: ${uploadRes.url}`);
      }
    }

    // 3. Quét Tệp đính kèm trong Tin nhắn (Message)
    console.log('\n--- 3. Quét Tệp đính kèm Tin nhắn ---');
    const messagesWithLocalAtts = await Message.find({
      'attachments.url': { $regex: '^/uploads/' },
    }).select('_id conversationId attachments');

    let totalMsgAtts = 0;
    for (const m of messagesWithLocalAtts) {
      totalMsgAtts += (m.attachments || []).filter((a) => (a.url || '').startsWith('/uploads/')).length;
    }
    stats.messageAttachmentsFound = totalMsgAtts;
    console.log(`Tìm thấy ${messagesWithLocalAtts.length} tin nhắn chứa ${totalMsgAtts} tệp đính kèm cục bộ.`);

    for (const m of messagesWithLocalAtts) {
      let messageUpdated = false;
      const updatedAttachments = [];

      for (const att of m.attachments || []) {
        if (!att.url || !att.url.startsWith('/uploads/')) {
          updatedAttachments.push(att);
          continue;
        }

        const diskPath = path.resolve(SERVER_ROOT, att.url.replace(/^\//, ''));
        const exists = fs.existsSync(diskPath);
        if (!exists) {
          stats.missingLocalFiles++;
          console.warn(`  [Message ${m._id}] Tệp không tồn tại: ${diskPath}`);
          updatedAttachments.push(att);
          continue;
        }

        console.log(`  [Message ${m._id}] Tệp đính kèm: ${att.name || att.url}`);
        if (!isDryRun) {
          const isImg = (att.mimeType || '').startsWith('image/') || att.url.includes('/images/');
          const uploadRes = await storageService.uploadAttachment(
            {
              path: diskPath,
              originalname: att.name || path.basename(diskPath),
              mimetype: att.mimeType || 'application/octet-stream',
              size: fs.statSync(diskPath).size,
            },
            { isImage: isImg }
          );

          updatedAttachments.push({
            url: uploadRes.url,
            name: att.name,
            size: uploadRes.size || att.size,
            mimeType: att.mimeType,
            storage: 'cloudinary',
            publicId: uploadRes.publicId,
            resourceType: uploadRes.resourceType,
            deliveryType: uploadRes.deliveryType,
          });
          messageUpdated = true;
          stats.migrated++;
          console.log(`    ✔ Đã chuyển lên Cloudinary: ${uploadRes.publicId}`);
        }
      }

      if (!isDryRun && messageUpdated) {
        await Message.updateOne({ _id: m._id }, { $set: { attachments: updatedAttachments } });
      }
    }

    console.log('\n======================================================');
    console.log('📊 TỔNG KẾT KẾT QUẢ QUÉT / DI CHUYỂN');
    console.log('======================================================');
    console.log(`- Avatar người dùng phát hiện:      ${stats.userAvatarsFound}`);
    console.log(`- Avatar nhóm phát hiện:            ${stats.groupAvatarsFound}`);
    console.log(`- Tệp đính kèm tin nhắn phát hiện:  ${stats.messageAttachmentsFound}`);
    console.log(`- Tệp không tìm thấy trên ổ đĩa:    ${stats.missingLocalFiles}`);
    if (isDryRun) {
      console.log('\n💡 Đây là chế độ DRY-RUN: Không có dữ liệu nào bị thay đổi.');
      console.log('Để thực thi di chuyển thật, chạy lệnh:');
      console.log('  node scripts/migrate-uploads-to-cloudinary.js --execute');
    } else {
      console.log(`\n🎉 Đã di chuyển thành công: ${stats.migrated} tệp lên Cloudinary!`);
    }
  } finally {
    await mongoose.connection.close();
    console.log('\n✔ Đã đóng kết nối MongoDB an toàn.');
  }
}

runMigration().catch((err) => {
  console.error('❌ Lỗi tiến trình migration:', err);
  process.exit(1);
});

