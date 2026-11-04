import mongoose from 'mongoose';
import fs from 'fs';
import path from 'path';

const LOCAL_URI = process.env.MONGODB_LOCAL_URI || 'mongodb://127.0.0.1:27017/chatweb_db';
const BACKUP_DIR = path.resolve('../backup');

async function backup() {
  console.log(`[Backup] Đang kết nối tới MongoDB Local: ${LOCAL_URI}`);
  await mongoose.connect(LOCAL_URI);

  const db = mongoose.connection.db;
  const collections = await db.listCollections().toArray();
  const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
  const targetDir = path.join(BACKUP_DIR, `chatweb_db_backup_${timestamp}`);

  if (!fs.existsSync(targetDir)) {
    fs.mkdirSync(targetDir, { recursive: true });
  }

  const manifest = {
    sourceUri: LOCAL_URI,
    database: 'chatweb_db',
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
    console.log(`[Backup] ✔ Collection '${colName}': Đã sao lưu ${docs.length} documents -> ${filePath}`);
  }

  const manifestPath = path.join(targetDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf-8');
  console.log(`[Backup] ✔ Đã tạo file manifest: ${manifestPath}`);

  await mongoose.disconnect();
  console.log('[Backup] Hoàn thành sao lưu thành công!');
}

backup().catch((err) => {
  console.error('[Backup Error]', err);
  process.exit(1);
});

