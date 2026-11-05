import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';
import dotenv from 'dotenv';
import { fileURLToPath } from 'url';
import { maskMongoUri, extractDatabaseNameFromUri } from '../src/config/env.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

/**
 * QUY TẮC AN TOÀN PHỤC HỒI DỮ LIỆU (DATABASE RESTORE SAFETY):
 * 1. Bắt buộc sử dụng biến môi trường riêng: MONGODB_RESTORE_URI (không tự động fallback sang MONGODB_URI hay URI hardcode).
 * 2. Mặc định chạy ở chế độ DRY-RUN (chỉ kiểm tra tính toàn vẹn của bản sao lưu và kết nối, KHÔNG ghi vào DB).
 * 3. Để thực sự ghi dữ liệu, người vận hành phải truyền đồng thời cờ `--execute` VÀ biến `CONFIRM_RESTORE=YES`.
 */
const TARGET_URI = (process.env.MONGODB_RESTORE_URI || '').trim();
const BACKUP_ROOT = process.env.BACKUP_DIR
  ? path.resolve(SERVER_ROOT, process.env.BACKUP_DIR)
  : path.resolve(SERVER_ROOT, '../backup');

const isExecuteMode =
  process.argv.includes('--execute') && process.env.CONFIRM_RESTORE === 'YES';

function convertBsonTypes(item) {
  const doc = { ...item };
  if (doc._id && typeof doc._id === 'string') {
    doc._id = new mongoose.Types.ObjectId(doc._id);
  }
  const dateFields = [
    'createdAt',
    'updatedAt',
    'lastSeen',
    'lastMessageAt',
    'editedAt',
    'deletedForEveryoneAt',
  ];
  for (const field of dateFields) {
    if (doc[field] && typeof doc[field] === 'string') {
      doc[field] = new Date(doc[field]);
    }
  }
  const objectIdArrayFields = ['members', 'admins', 'mutedBy', 'blockedUsers', 'deletedFor'];
  for (const field of objectIdArrayFields) {
    if (Array.isArray(doc[field])) {
      doc[field] = doc[field].map((id) =>
        typeof id === 'string' && mongoose.Types.ObjectId.isValid(id)
          ? new mongoose.Types.ObjectId(id)
          : id
      );
    }
  }
  const singleObjectIdFields = ['createdBy', 'senderId', 'conversationId', 'replyTo', 'lastMessageId'];
  for (const field of singleObjectIdFields) {
    if (doc[field] && typeof doc[field] === 'string' && mongoose.Types.ObjectId.isValid(doc[field])) {
      doc[field] = new mongoose.Types.ObjectId(doc[field]);
    }
  }
  return doc;
}

async function restore() {
  console.log('==============================================================');
  console.log(
    isExecuteMode
      ? '⚠️  CHẾ ĐỘ THỰC THI PHỤC HỒI DỮ LIỆU (EXECUTE MODE)'
      : '🔍 CHẾ ĐỘ KIỂM TRA AN TOÀN (DRY-RUN MODE — KHÔNG GHI DỮ LIỆU)'
  );
  console.log('==============================================================');

  if (!TARGET_URI) {
    throw new Error(
      '[Restore Security Guard] Thiếu biến môi trường bắt buộc MONGODB_RESTORE_URI. ' +
        'Vì lý do an toàn, script restore không tự động lấy MONGODB_URI của ứng dụng chính.'
    );
  }

  if (!fs.existsSync(BACKUP_ROOT)) {
    throw new Error(`Thư mục backup không tồn tại: ${BACKUP_ROOT}`);
  }

  const subdirs = fs
    .readdirSync(BACKUP_ROOT)
    .filter(
      (d) =>
        fs.statSync(path.join(BACKUP_ROOT, d)).isDirectory() &&
        d.includes('_backup_')
    )
    .sort()
    .reverse();

  if (subdirs.length === 0) {
    throw new Error(`Không tìm thấy thư mục backup nào trong ${BACKUP_ROOT}`);
  }

  const latestDir = path.join(BACKUP_ROOT, subdirs[0]);
  const manifestPath = path.join(latestDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Không tìm thấy manifest.json trong ${latestDir}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf-8'));
  const targetDbFromUri = extractDatabaseNameFromUri(TARGET_URI);

  console.log(`[Restore] Bản sao lưu được chọn : ${latestDir}`);
  console.log(`[Restore] URI đích (đã che)    : ${maskMongoUri(TARGET_URI)}`);
  console.log(`[Restore] Database đích dự kiến: ${targetDbFromUri || '(theo URI)'}`);

  if (!isExecuteMode) {
    console.log('\n[Dry-Run] Kiểm tra danh sách collections trong bản sao lưu:');
    for (const [colName, colInfo] of Object.entries(manifest.collections || {})) {
      const filePath = path.join(latestDir, colInfo.file);
      const exists = fs.existsSync(filePath);
      console.log(
        `  - Collection '${colName}': ${colInfo.count} bản ghi (File: ${colInfo.file}, Tồn tại: ${exists})`
      );
    }
    console.log(
      '\n[Dry-Run Hoàn Tất] Không có bất kỳ dữ liệu nào bị ghi đè. ' +
        'Nếu muốn thực sự phục hồi, hãy chạy vớiCONFIRM_RESTORE=YES và tham số --execute.'
    );
    return;
  }

  await mongoose.connect(TARGET_URI);
  const db = mongoose.connection.db;
  const actualDbName = db.databaseName;

  if (!actualDbName) {
    await mongoose.disconnect();
    throw new Error('[Restore Security Guard] Không xác định được tên cơ sở dữ liệu đích.');
  }

  const expectedRestoreDb = process.env.MONGODB_RESTORE_EXPECTED_DB;
  if (expectedRestoreDb && actualDbName !== expectedRestoreDb.trim()) {
    await mongoose.disconnect();
    throw new Error(
      `[Restore Security Guard] Tên DB đích thực tế (${actualDbName}) không khớp với MONGODB_RESTORE_EXPECTED_DB (${expectedRestoreDb}). Hủy bỏ phục hồi!`
    );
  }

  console.log(`[Restore] Đã kết nối xác thực tới Database đích: ${actualDbName}`);

  for (const [colName, colInfo] of Object.entries(manifest.collections || {})) {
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

    const docs = rawData.map(convertBsonTypes);
    const targetCollection = db.collection(colName);
    for (const doc of docs) {
      await targetCollection.replaceOne({ _id: doc._id }, doc, { upsert: true });
    }

    console.log(`[Restore] ✔ Đã phục hồi ${docs.length} documents vào collection '${colName}'`);
  }

  await mongoose.disconnect();
  console.log('[Restore] Hoàn thành phục hồi dữ liệu thành công!');
}

restore().catch((err) => {
  console.error('[Restore Error]', err.message || err);
  process.exit(1);
});
