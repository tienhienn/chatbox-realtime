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

// Ưu tiên MONGODB_BACKUP_URI, nếu không có thì sử dụng MONGODB_URI trong .env (tuyệt đối không hardcode URI fallback)
const BACKUP_URI = (process.env.MONGODB_BACKUP_URI || process.env.MONGODB_URI || '').trim();
const BACKUP_DIR = process.env.BACKUP_DIR
  ? path.resolve(SERVER_ROOT, process.env.BACKUP_DIR)
  : path.resolve(SERVER_ROOT, '../backup');

async function backup() {
  if (!BACKUP_URI) {
    throw new Error(
      '[Backup Error] Thiếu biến môi trường MONGODB_BACKUP_URI hoặc MONGODB_URI. Vui lòng khai báo trong server/.env.'
    );
  }

  console.log(`[Backup] Đang kết nối tới MongoDB: ${maskMongoUri(BACKUP_URI)}`);
  await mongoose.connect(BACKUP_URI);

  const db = mongoose.connection.db;
  const dbName = db.databaseName || extractDatabaseNameFromUri(BACKUP_URI) || 'unknown_db';
  const collections = await db.listCollections().toArray();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const targetDir = path.join(BACKUP_DIR, `${dbName}_backup_${timestamp}`);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const manifest = {
    sourceUri: maskMongoUri(BACKUP_URI),
    database: dbName,
    timestamp: new Date().toISOString(),
    collections: {},
  };

  console.log(`[Backup] Thư mục lưu trữ: ${targetDir}`);

  for (const col of collections) {
    const colName = col.name;
    if (colName.startsWith('system.')) continue;

    const docs = await db.collection(colName).find({}).toArray();
    const filePath = path.join(targetDir, `${colName}.json`);

    fs.writeFileSync(filePath, JSON.stringify(docs, null, 2), 'utf-8');
    manifest.collections[colName] = {
      count: docs.length,
      file: `${colName}.json`,
    };
    console.log(
      `[Backup] ✔ Collection '${colName}': Đã sao lưu ${docs.length} documents -> ${filePath}`
    );
  }

  const manifestPath = path.join(targetDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
  console.log(`[Backup] ✔ Đã tạo file manifest: ${manifestPath}`);

  await mongoose.disconnect();
  console.log('[Backup] Hoàn thành sao lưu dữ liệu an toàn!');
}

backup().catch((err) => {
  console.error('[Backup Error]', err.message || err);
  process.exit(1);
});
