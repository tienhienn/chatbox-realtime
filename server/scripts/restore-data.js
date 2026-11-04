import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

const TARGET_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27018/chatweb_db';
const BACKUP_ROOT = path.resolve('../backup');

async function restore() {
  console.log(`[Restore] Đang tìm kiếm thư mục sao lưu mới nhất trong: ${BACKUP_ROOT}`);

  if (!fs.existsSync(BACKUP_ROOT)) {
    throw new Error('Thư mục backup không tồn tại!');
  }

  const subdirs = fs
    .readdirSync(BACKUP_ROOT)
    .filter((d) => fs.statSync(path.join(BACKUP_ROOT, d)).isDirectory() && d.startsWith('chatweb_db_backup_'))
    .sort()
    .reverse();

  if (subdirs.length === 0) {
    throw new Error('Không tìm thấy thư mục backup nào trong ' + BACKUP_ROOT);
  }

  const latestDir = path.join(BACKUP_ROOT, subdirs[0]);
  console.log(`[Restore] Sử dụng bản sao lưu: ${latestDir}`);

  const manifestPath = path.join(latestDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Không tìm thấy manifest.json trong ${latestDir}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  console.log(`[Restore] Đang kết nối tới Target MongoDB: ${TARGET_URI}`);
  await mongoose.connect(TARGET_URI);
  const db = mongoose.connection.db;

  for (const [colName, colInfo] of Object.entries(manifest.collections)) {
    const filePath = path.join(latestDir, colInfo.file);
    if (!fs.existsSync(filePath)) {
      console.warn(`[Restore] Bỏ qua ${colName} do không tìm thấy file ${filePath}`);
      continue;
    }

    const rawData = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
    if (!Array.isArray(rawData) || rawData.length === 0) {
      console.log(`[Restore] Collection '${colName}' trống, bỏ qua`);
      continue;
    }

    // Chuyển đổi các trường dạng chuỗi ObjectId và Date về đúng kiểu BSON
    const docs = rawData.map((item) => {
      const doc = { ...item };
      if (doc._id && typeof doc._id === 'string') {
        doc._id = new mongoose.Types.ObjectId(doc._id);
      }
      if (doc.createdAt && typeof doc.createdAt === 'string') {
        doc.createdAt = new Date(doc.createdAt);
      }
      if (doc.updatedAt && typeof doc.updatedAt === 'string') {
        doc.updatedAt = new Date(doc.updatedAt);
      }
      if (doc.lastSeen && typeof doc.lastSeen === 'string') {
        doc.lastSeen = new Date(doc.lastSeen);
      }
      if (doc.lastMessageAt && typeof doc.lastMessageAt === 'string') {
        doc.lastMessageAt = new Date(doc.lastMessageAt);
      }
      if (doc.editedAt && typeof doc.editedAt === 'string') {
        doc.editedAt = new Date(doc.editedAt);
      }
      if (doc.deletedForEveryoneAt && typeof doc.deletedForEveryoneAt === 'string') {
        doc.deletedForEveryoneAt = new Date(doc.deletedForEveryoneAt);
      }
      if (doc.members && Array.isArray(doc.members)) {
        doc.members = doc.members.map((m) =>
          typeof m === 'string' ? new mongoose.Types.ObjectId(m) : m
        );
      }
      if (doc.admins && Array.isArray(doc.admins)) {
        doc.admins = doc.admins.map((a) =>
          typeof a === 'string' ? new mongoose.Types.ObjectId(a) : a
        );
      }
      if (doc.createdBy && typeof doc.createdBy === 'string') {
        doc.createdBy = new mongoose.Types.ObjectId(doc.createdBy);
      }
      if (doc.senderId && typeof doc.senderId === 'string') {
        doc.senderId = new mongoose.Types.ObjectId(doc.senderId);
      }
      if (doc.conversationId && typeof doc.conversationId === 'string') {
        doc.conversationId = new mongoose.Types.ObjectId(doc.conversationId);
      }
      if (doc.replyTo && typeof doc.replyTo === 'string') {
        doc.replyTo = new mongoose.Types.ObjectId(doc.replyTo);
      }
      return doc;
    });

    const targetCollection = db.collection(colName);
    for (const doc of docs) {
      await targetCollection.replaceOne({ _id: doc._id }, doc, { upsert: true });
    }

    console.log(`[Restore] ✔ Đã phục hồi ${docs.length} documents vào collection '${colName}'`);
  }

  await mongoose.disconnect();
  console.log('[Restore] Hoàn thành phục hồi dữ liệu vào MongoDB Docker thành công!');
}

restore().catch((err) => {
  console.error('[Restore Error]', err);
  process.exit(1);
});

