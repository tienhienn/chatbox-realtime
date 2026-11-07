import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import mongoose from 'mongoose';
import { v2 as cloudinary } from 'cloudinary';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

// Kiểm tra credentials Cloudinary
if (!process.env.CLOUDINARY_CLOUD_NAME || !process.env.CLOUDINARY_API_KEY || !process.env.CLOUDINARY_API_SECRET) {
  console.error('Thiếu cấu hình Cloudinary trong server/.env');
  process.exit(1);
}

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true,
});

/**
 * Thu thập tất cả assets từ Cloudinary
 */
async function fetchCloudinaryAssetsByPrefix(prefix, types = ['authenticated', 'upload'], resourceTypes = ['image', 'raw']) {
  const assets = [];

  for (const rType of resourceTypes) {
    for (const dType of types) {
      let nextCursor = null;
      do {
        try {
          const options = {
            resource_type: rType,
            type: dType,
            prefix: prefix,
            max_results: 500,
          };
          if (nextCursor) options.next_cursor = nextCursor;

          const res = await cloudinary.api.resources(options);
          for (const item of (res.resources || [])) {
            assets.push({
              publicId: item.public_id,
              resourceType: item.resource_type,
              deliveryType: item.type,
              format: item.format || '',
              bytes: item.bytes || 0,
              createdAt: item.created_at,
              folder: path.dirname(item.public_id),
              url: item.secure_url || item.url,
            });
          }
          nextCursor = res.next_cursor;
        } catch (err) {
          if (err.error?.http_code !== 404) {
            // bỏ qua 404 nếu không có tệp nào
          }
          break;
        }
      } while (nextCursor);
    }
  }

  return assets;
}

/**
 * Thu thập các tham chiếu từ một cơ sở dữ liệu MongoDB
 */
async function fetchDbReferences(mongoUri, dbLabel) {
  const result = {
    dbLabel,
    connected: false,
    publicIds: new Set(),
    urls: new Set(),
    userAvatars: [],
    conversationAvatars: [],
    messageAttachments: [],
  };

  if (!mongoUri) return result;

  let conn = null;
  try {
    conn = await mongoose.createConnection(mongoUri, { serverSelectionTimeoutMS: 5000 }).asPromise();
    result.connected = true;
    const db = conn.db;

    // 1. Quét users (avatarUrl)
    const users = await db.collection('users').find({}, { projection: { avatarUrl: 1, username: 1, displayName: 1 } }).toArray();
    for (const u of users) {
      if (u.avatarUrl) {
        result.urls.add(u.avatarUrl);
        result.urls.add(decodeURIComponent(u.avatarUrl));
        result.userAvatars.push({ username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl });
      }
    }

    // 2. Quét conversations (avatarUrl)
    const convs = await db.collection('conversations').find({}, { projection: { avatarUrl: 1, name: 1, type: 1 } }).toArray();
    for (const c of convs) {
      if (c.avatarUrl) {
        result.urls.add(c.avatarUrl);
        result.urls.add(decodeURIComponent(c.avatarUrl));
        result.conversationAvatars.push({ name: c.name || c.type, avatarUrl: c.avatarUrl });
      }
    }

    // 3. Quét messages (attachments và recalledAttachments)
    const messages = await db.collection('messages').find(
      { $or: [{ 'attachments.0': { $exists: true } }, { 'recalledAttachments.0': { $exists: true } }] },
      { projection: { attachments: 1, recalledAttachments: 1, conversationId: 1, senderId: 1, createdAt: 1, type: 1 } }
    ).toArray();

    for (const m of messages) {
      const allAtts = [...(m.attachments || []), ...(m.recalledAttachments || [])];
      for (const att of allAtts) {
        if (att.publicId) {
          result.publicIds.add(att.publicId);
          result.publicIds.add(decodeURIComponent(att.publicId));
        }
        if (att.url) {
          result.urls.add(att.url);
          result.urls.add(decodeURIComponent(att.url));
        }
        result.messageAttachments.push({
          messageId: m._id,
          type: m.type,
          name: att.name,
          publicId: att.publicId,
          url: att.url,
          isRecalled: !!m.deletedForEveryoneAt,
        });
      }
    }

    // 4. Quét toàn bộ các collections khác nếu có (đảm bảo không bỏ sót schema nào)
    const allCollections = await db.listCollections().toArray();
    for (const col of allCollections) {
      if (['users', 'conversations', 'messages', 'system.indexes'].includes(col.name)) continue;
      const docs = await db.collection(col.name).find({}).limit(500).toArray();
      for (const d of docs) {
        const jsonStr = JSON.stringify(d);
        if (jsonStr.includes('chatweb/')) {
          const matches = jsonStr.match(/chatweb\/[a-zA-Z0-9_\/-]+/g);
          if (matches) {
            for (const match of matches) {
              result.publicIds.add(match);
            }
          }
        }
      }
    }

  } catch (err) {
    result.error = err.message;
  } finally {
    if (conn) await conn.close();
  }

  return result;
}

/**
 * Đối chiếu asset với danh sách tham chiếu DB
 */
function checkAssetUsage(asset, dbList) {
  const pId = asset.publicId;
  const decodedPId = decodeURIComponent(pId);
  const baseName = path.basename(pId);

  const matchedDbs = [];

  for (const db of dbList) {
    if (!db.connected) continue;

    let matched = false;
    let detail = '';

    // Khớp avatar người dùng
    const userMatch = db.userAvatars.find(u => u.avatarUrl.includes(pId) || u.avatarUrl.includes(baseName));
    if (userMatch) {
      matched = true;
      detail = `Avatar người dùng @${userMatch.username}`;
    }

    // Khớp avatar nhóm
    if (!matched) {
      const convMatch = db.conversationAvatars.find(c => c.avatarUrl.includes(pId) || c.avatarUrl.includes(baseName));
      if (convMatch) {
        matched = true;
        detail = `Avatar nhóm/hội thoại "${convMatch.name}"`;
      }
    }

    // Khớp attachments tin nhắn
    if (!matched) {
      const msgMatch = db.messageAttachments.find(m =>
        m.publicId === pId ||
        m.publicId === decodedPId ||
        m.url?.includes(pId) ||
        m.url?.includes(decodedPId) ||
        (baseName && m.url?.includes(baseName))
      );
      if (msgMatch) {
        matched = true;
        detail = `Đính kèm tin nhắn (ID: ${msgMatch.messageId}, file: ${msgMatch.name || 'attachment'}${msgMatch.isRecalled ? ' [Đã thu hồi]' : ''})`;
      }
    }

    // Khớp qua URL set chung
    if (!matched) {
      for (const u of db.urls) {
        if (u.includes(pId) || (baseName && u.includes(baseName))) {
          matched = true;
          detail = `Khớp đường dẫn URL trong DB (${u})`;
          break;
        }
      }
    }

    if (matched) {
      matchedDbs.push({
        dbLabel: db.dbLabel,
        detail,
      });
    }
  }

  return matchedDbs;
}

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(2))} ${sizes[i]}`;
}

async function runComprehensiveAudit() {
  console.log('================================================================');
  console.log('🛡️  AUDIT & PHÂN LOẠI TÀI NGUYÊN CLOUDINARY (DRY-RUN AN TOÀN)');
  console.log('================================================================\n');

  console.log('--- BƯỚC 1: QUÉT TÀI NGUYÊN CLOUDINARY ---');
  const avatarsAssets = await fetchCloudinaryAssetsByPrefix('chatweb/avatars');
  const attachmentsAssets = await fetchCloudinaryAssetsByPrefix('chatweb/attachments');
  const testDiagAssets = await fetchCloudinaryAssetsByPrefix('test_diag');
  const otherTestAssets = await fetchCloudinaryAssetsByPrefix('chatweb/test');

  const assetMap = new Map();
  for (const a of [...avatarsAssets, ...attachmentsAssets, ...testDiagAssets, ...otherTestAssets]) {
    assetMap.set(`${a.resourceType}:${a.deliveryType}:${a.publicId}`, a);
  }
  const allAssets = Array.from(assetMap.values());
  console.log(`✓ chatweb/avatars      : ${avatarsAssets.length} asset(s)`);
  console.log(`✓ chatweb/attachments  : ${attachmentsAssets.length} asset(s)`);
  console.log(`✓ test_diag & khác     : ${testDiagAssets.length + otherTestAssets.length} asset(s)`);
  console.log(`=> TỔNG CỘNG           : ${allAssets.length} asset(s) trên Cloudinary\n`);

  console.log('--- BƯỚC 2: QUÉT THAM CHIẾU TỪ CÁC CƠ SỞ DỮ LIỆU MONGODB ---');
  const dbTargets = [
    { uri: process.env.MONGODB_URI, label: 'MongoDB Atlas Production (chatweb_db)' },
    { uri: 'mongodb://127.0.0.1:27018/chatweb_db', label: 'MongoDB Local Docker (chatweb_db)' },
    { uri: 'mongodb://127.0.0.1:27018/chatweb_test_db', label: 'MongoDB Local Docker Test (chatweb_test_db)' },
  ];

  const dbResults = [];
  for (const target of dbTargets) {
    const res = await fetchDbReferences(target.uri, target.label);
    if (res.connected) {
      console.log(`✓ Kết nối thành công: ${target.label}`);
      console.log(`  - Avatars người dùng: ${res.userAvatars.length}`);
      console.log(`  - Avatars hội thoại : ${res.conversationAvatars.length}`);
      console.log(`  - Tệp tin nhắn      : ${res.messageAttachments.length}`);
    } else {
      console.log(`⚠ Không thể kết nối tới: ${target.label} (${res.error})`);
    }
    dbResults.push(res);
  }

  console.log('\n--- BƯỚC 3: ĐỐI CHIẾU & PHÂN LOẠI 3 NHÓM (A / B / C) ---');
  const groupA = []; // Đang sử dụng — BẮT BUỘC GIỮ
  const groupB = []; // File test/rác đã xác minh chắc chắn — CÓ THỂ ĐỀ XUẤT XÓA
  const groupC = []; // Không xác định được nguồn gốc hoặc cần kiểm tra thêm — PHẢI GIỮ

  for (const asset of allAssets) {
    const matches = checkAssetUsage(asset, dbResults);

    // Kiểm tra xem có thuộc Production Atlas hay Local Docker chatweb_db không
    const prodMatch = matches.find(m => m.dbLabel.includes('chatweb_db'));
    const testMatch = matches.find(m => m.dbLabel.includes('chatweb_test_db'));

    if (prodMatch) {
      groupA.push({
        ...asset,
        group: 'A',
        groupName: 'Đang sử dụng (Production)',
        reason: `${prodMatch.detail} trên ${prodMatch.dbLabel}`,
      });
      continue;
    }

    // Nhận diện file test chắc chắn 100%:
    // Dấu hiệu 1: Nằm trong chatweb/test_diag hoặc test_diag
    const isTestFolder = asset.publicId.includes('test_diag');
    // Dấu hiệu 2: Là ảnh 1x1 test kích thước 70B, 82B, 95B sinh ra từ bộ test tự động (test:storage / test:secure-media)
    const isTestMicroImage =
      (asset.bytes === 70 || asset.bytes === 82 || asset.bytes === 95) &&
      (asset.publicId.includes('chatweb/attachments/') || asset.publicId.includes('chatweb/avatars/'));
    // Dấu hiệu 3: Là file raw test 44B (PDF test) hoặc 71B (TXT test)
    const isTestMicroDoc = (asset.bytes === 44 || asset.bytes === 71) && asset.publicId.includes('chatweb/attachments/');
    // Dấu hiệu 4: Được ghi nhận trong DB Test và không có trong DB Prod
    const isFromTestDbOnly = testMatch && !prodMatch;

    if (isTestFolder || isTestMicroImage || isTestMicroDoc || isFromTestDbOnly) {
      let testReason = '';
      if (isFromTestDbOnly) {
        testReason = `Tạo bởi bộ kiểm thử tự động, tham chiếu trong ${testMatch.dbLabel} [${testMatch.detail}]`;
      } else if (isTestFolder) {
        testReason = 'Nằm trong thư mục kiểm thử test_diag';
      } else if (isTestMicroImage) {
        testReason = `Ảnh kiểm thử tự động 1x1 (${asset.bytes} bytes) không tham chiếu trong production`;
      } else if (isTestMicroDoc) {
        testReason = `Tài liệu kiểm thử tự động (${asset.bytes} bytes) không tham chiếu trong production`;
      }

      groupB.push({
        ...asset,
        group: 'B',
        groupName: 'File test đã xác minh chắc chắn',
        reason: testReason,
      });
      continue;
    }

    // Các tệp còn lại không có trong DB nhưng không phải micro-test file (ví dụ ảnh avatar thật, ảnh 720KB...)
    // Tuân thủ nguyên tắc an toàn: Xếp vào Nhóm C — PHẢI GIỮ để người dùng kiểm duyệt
    let unknownReason = 'Tệp dung lượng thực không tìm thấy trong DB hiện tại. ';
    if (asset.publicId.startsWith('chatweb/avatars/')) {
      unknownReason += 'Là ảnh đại diện cũ hoặc ảnh tải lên chưa gán hồ sơ. Không xóa theo quy tắc bảo vệ avatar.';
    } else {
      unknownReason += 'Có thể là bản tải lên thử nghiệm UI (720KB/1.5MB) hoặc ảnh tin nhắn nháp. Cần người dùng xác nhận.';
    }

    groupC.push({
      ...asset,
      group: 'C',
      groupName: 'Không xác định / Cần kiểm tra thêm',
      reason: unknownReason,
    });
  }

  // Thống kê theo thư mục
  const folderStats = {};
  for (const a of allAssets) {
    const f = a.folder || 'root';
    folderStats[f] = (folderStats[f] || 0) + 1;
  }

  console.log('================================================================');
  console.log('📊 BÁO CÁO TỔNG HỢP KIỂM KÊ VÀ PHÂN LOẠI TÀI NGUYÊN');
  console.log('================================================================');
  console.log('1. THỐNG KÊ ASSET THEO THƯ MỤC:');
  for (const [f, count] of Object.entries(folderStats)) {
    console.log(`   • ${f.padEnd(28)}: ${count} asset(s)`);
  }

  console.log('\n2. TỔNG HỢP PHÂN LOẠI 3 NHÓM:');
  console.log(`   • NHÓM A (Đang sử dụng — BẮT BUỘC GIỮ)            : ${groupA.length} asset(s)`);
  console.log(`   • NHÓM B (File test đã xác minh — ĐỀ XUẤT XÓA)    : ${groupB.length} asset(s)`);
  console.log(`   • NHÓM C (Chưa xác định nguồn gốc — PHẢI GIỮ)    : ${groupC.length} asset(s)`);

  const bytesGroupB = groupB.reduce((sum, a) => sum + a.bytes, 0);
  const bytesGroupC = groupC.reduce((sum, a) => sum + a.bytes, 0);
  console.log(`   • Dung lượng giải phóng dự kiến từ Nhóm B         : ${formatBytes(bytesGroupB)}`);
  console.log(`   • Dung lượng Nhóm C (được giữ lại bảo vệ)         : ${formatBytes(bytesGroupC)}`);

  console.log('\n================================================================');
  console.log('🟢 NHÓM A — ĐANG SỬ DỤNG (BẮT BUỘC GIỮ: ' + groupA.length + ' TỆP)');
  console.log('================================================================');
  groupA.forEach((a, i) => {
    console.log(`[A${i + 1}] ${a.publicId}`);
    console.log(`    Loại: ${a.resourceType}/${a.deliveryType} | Dung lượng: ${formatBytes(a.bytes)} | Tạo: ${a.createdAt}`);
    console.log(`    Lý do giữ: ${a.reason}\n`);
  });

  console.log('================================================================');
  console.log('🔴 NHÓM B — ĐỀ XUẤT XÓA (FILE TEST ĐÃ XÁC MINH: ' + groupB.length + ' TỆP)');
  console.log('================================================================');
  groupB.forEach((a, i) => {
    console.log(`[B${i + 1}] ${a.publicId}`);
    console.log(`    Loại: ${a.resourceType}/${a.deliveryType} | Dung lượng: ${formatBytes(a.bytes)} (${a.bytes} B) | Tạo: ${a.createdAt}`);
    console.log(`    Lý do đề xuất: ${a.reason}\n`);
  });

  console.log('================================================================');
  console.log('🟡 NHÓM C — CHƯA XÁC ĐỊNH / CẦN DUYỆT THÊM (PHẢI GIỮ: ' + groupC.length + ' TỆP)');
  console.log('================================================================');
  groupC.forEach((a, i) => {
    console.log(`[C${i + 1}] ${a.publicId}`);
    console.log(`    Loại: ${a.resourceType}/${a.deliveryType} | Dung lượng: ${formatBytes(a.bytes)} | Tạo: ${a.createdAt}`);
    console.log(`    Lý do giữ: ${a.reason}\n`);
  });

  console.log('================================================================');
  console.log('🛡️  CHẾ ĐỘ AN TOÀN: ĐÂY LÀ BÁO CÁO DRY-RUN 100%.');
  console.log('    KHÔNG CÓ TÀI NGUYÊN NÀO BỊ XÓA TRÊN CLOUDINARY HOẶC MONGODB.');
  console.log('================================================================');
}

runComprehensiveAudit().catch((err) => {
  console.error('\n✖ Lỗi trong quá trình audit:', err.message);
  process.exit(1);
});
