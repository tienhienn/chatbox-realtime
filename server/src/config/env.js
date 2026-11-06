import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const SERVER_ROOT = path.resolve(__dirname, '../..');

const currentNodeEnv = process.env.NODE_ENV || 'development';

// Nạp biến môi trường từ .env.test (nếu đang chạy test và có file .env.test) rồi đến .env
if (currentNodeEnv === 'test') {
  const testEnvPath = path.join(SERVER_ROOT, '.env.test');
  if (fs.existsSync(testEnvPath)) {
    dotenv.config({ path: testEnvPath });
  }
}
dotenv.config({ path: path.join(SERVER_ROOT, '.env') });

/**
 * Che dấu thông tin đăng nhập (username:password) trong chuỗi kết nối MongoDB trước khi ghi log
 */
export function maskMongoUri(uri = '') {
  if (!uri || typeof uri !== 'string') return '';
  return uri.replace(/\/\/([^:/@]+):([^@]+)@/, '//***:***@');
}

/**
 * Trích xuất tên cơ sở dữ liệu từ chuỗi kết nối MongoDB
 */
export function extractDatabaseNameFromUri(uri = '') {
  if (!uri || typeof uri !== 'string') return '';
  try {
    const withoutQuery = uri.split('?')[0];
    const parts = withoutQuery.split('/');
    return parts.length > 3 ? parts[parts.length - 1].trim() : '';
  } catch {
    return '';
  }
}

const NODE_ENV = process.env.NODE_ENV || 'development';
const isProduction = NODE_ENV === 'production';
const isTest = NODE_ENV === 'test';
const isDevelopment = NODE_ENV === 'development';

// 1. Kiểm tra và xác thực biến môi trường Cơ sở dữ liệu (Tuyệt đối không dùng fallback URI hardcode)
const rawMongoUri = isTest ? process.env.MONGODB_TEST_URI : process.env.MONGODB_URI;

if (!rawMongoUri || !rawMongoUri.trim()) {
  const missingVar = isTest ? 'MONGODB_TEST_URI' : 'MONGODB_URI';
  throw new Error(
    `[Config Error] Thiếu biến môi trường bắt buộc: ${missingVar}. Vui lòng kiểm tra file server/.env hoặc cấu hình môi trường.`
  );
}

const MONGODB_URI = rawMongoUri.trim();
const targetDbName = extractDatabaseNameFromUri(MONGODB_URI);

// Bảo vệ tuyệt đối: Môi trường test không bao giờ được phép kết nối vào database chính "chatweb_db"
if (isTest) {
  if (!targetDbName || targetDbName === 'chatweb_db' || !targetDbName.includes('test')) {
    throw new Error(
      `[Security Guard] Môi trường kiểm thử (NODE_ENV=test) bị từ chối kết nối tới cơ sở dữ liệu "${
        targetDbName || 'unknown'
      }". Bắt buộc sử dụng database kiểm thử riêng biệt (ví dụ: chatweb_test_db) trong MONGODB_TEST_URI.`
    );
  }
}

// Trong Production, chặn việc vô tình dùng địa chỉ máy cục bộ cho MongoDB
if (isProduction && /(localhost|127\.0\.0\.1)/i.test(MONGODB_URI)) {
  throw new Error(
    '[Config Error] Môi trường production không được phép sử dụng địa chỉ MongoDB cục bộ (localhost / 127.0.0.1).'
  );
}

// 2. Kiểm tra và xác thực PORT
const rawPort = process.env.PORT;
if (!isTest && (!rawPort || Number.isNaN(Number(rawPort)) || Number(rawPort) <= 0)) {
  throw new Error(
    '[Config Error] Thiếu hoặc sai định dạng biến môi trường bắt buộc: PORT. Vui lòng khai báo PORT trong server/.env.'
  );
}
const PORT = rawPort ? Number(rawPort) : 0;

// 3. Kiểm tra và xác thực CLIENT_URL (Hỗ trợ nhiều origin phân tách bằng dấu phẩy cho CORS)
const rawClientUrl = process.env.CLIENT_URL;
if (!isTest && (!rawClientUrl || !rawClientUrl.trim())) {
  throw new Error(
    '[Config Error] Thiếu biến môi trường bắt buộc: CLIENT_URL. Vui lòng khai báo CLIENT_URL trong server/.env.'
  );
}

if (isProduction && /(localhost|127\.0\.0\.1)/i.test(rawClientUrl || '')) {
  throw new Error(
    '[Config Error] Môi trường production không được phép cấu hình CLIENT_URL trỏ về localhost / 127.0.0.1.'
  );
}

const CLIENT_URL = (rawClientUrl || '').trim();
const CLIENT_ORIGINS = CLIENT_URL
  ? CLIENT_URL.split(',')
      .map((origin) => origin.trim())
      .filter(Boolean)
  : [];

// 4. Kiểm tra và xác thực JWT_SECRET (Không bao giờ dùng fallback secret cứng trong mã nguồn)
const rawJwtSecret = process.env.JWT_SECRET;
if (!rawJwtSecret || !rawJwtSecret.trim()) {
  throw new Error(
    '[Config Error] Thiếu biến môi trường bảo mật bắt buộc: JWT_SECRET. Vui lòng cấu hình trong server/.env.'
  );
}

const JWT_SECRET = rawJwtSecret.trim();
const WEAK_PLACEHOLDERS = new Set([
  'replace_with_strong_secret',
  'your_jwt_secret',
  'secret',
  'changeme',
  '123456',
]);

if (isProduction && (JWT_SECRET.length < 32 || WEAK_PLACEHOLDERS.has(JWT_SECRET.toLowerCase()))) {
  throw new Error(
    '[Security Error] JWT_SECRET trong môi trường production quá ngắn (dưới 32 ký tự) hoặc đang sử dụng giá trị mẫu không an toàn.'
  );
}

const JWT_EXPIRES_IN = (process.env.JWT_EXPIRES_IN || '7d').trim();

// 5. Các cấu hình vận hành tùy chọn có giá trị mặc định an toàn
const UPLOAD_DIR = process.env.UPLOAD_DIR
  ? path.resolve(SERVER_ROOT, process.env.UPLOAD_DIR)
  : path.resolve(SERVER_ROOT, 'uploads');

// 6. Cấu hình dịch vụ lưu trữ đám mây Cloudinary
const CLOUDINARY_CLOUD_NAME = (process.env.CLOUDINARY_CLOUD_NAME || '').trim();
const CLOUDINARY_API_KEY = (process.env.CLOUDINARY_API_KEY || '').trim();
const CLOUDINARY_API_SECRET = (process.env.CLOUDINARY_API_SECRET || '').trim();
const CLOUDINARY_DELIVERY_TYPE = (process.env.CLOUDINARY_DELIVERY_TYPE || 'authenticated').trim();

const isCloudinaryConfigured = Boolean(
  CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET
);

// Nếu khai báo một phần thông tin Cloudinary nhưng thiếu các trường còn lại
if ((CLOUDINARY_CLOUD_NAME || CLOUDINARY_API_KEY || CLOUDINARY_API_SECRET) && !isCloudinaryConfigured) {
  throw new Error(
    '[Config Error] Cấu hình Cloudinary chưa đầy đủ. Yêu cầu bắt buộc phải có đủ bộ 3 biến: CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET.'
  );
}

const STORAGE_PROVIDER = (
  process.env.STORAGE_PROVIDER || (isCloudinaryConfigured ? 'cloudinary' : 'local')
).toLowerCase();

if (isProduction && STORAGE_PROVIDER === 'cloudinary' && !isCloudinaryConfigured) {
  throw new Error(
    '[Config Error] STORAGE_PROVIDER được chỉ định là "cloudinary" trong môi trường production nhưng thiếu credentials cấu hình Cloudinary.'
  );
}

export function getCallRingTimeoutMs() {
  const val = Number(process.env.CALL_RING_TIMEOUT_MS);
  return Number.isFinite(val) && val > 0 ? val : 35000;
}

/**
 * Cấu hình Trust Proxy cho Express sau Reverse Proxy (Render / Cloud PaaS)
 * - Render sử dụng 1 reverse proxy hop ở tầng Ingress.
 * - Mặc định trong Production: 1 hop (app.set('trust proxy', 1)).
 * - Cho phép ghi đè qua biến môi trường TRUST_PROXY nếu cần.
 * - Bảo vệ: Không hỗ trợ 'true' tùy tiện để chặn lỗ hổng giả mạo IP client (IP Spoofing qua leftmost header).
 */
function resolveTrustProxy() {
  const raw = process.env.TRUST_PROXY;
  if (raw !== undefined && raw !== '') {
    const trimmed = raw.trim().toLowerCase();
    if (trimmed === 'false' || trimmed === '0') return false;
    if (trimmed === 'true') {
      // Bảo vệ: Tránh 'trust proxy': true vì cho phép kẻ tấn công giả mạo leftmost IP trong chuỗi X-Forwarded-For
      return 1;
    }
    const parsedNum = parseInt(trimmed, 10);
    if (!Number.isNaN(parsedNum) && parsedNum > 0) {
      return parsedNum;
    }
    return raw.trim(); // trường hợp subnet hoặc danh sách IP cụ thể
  }
  // Môi trường production (Render Ingress Proxy) mặc định tin cậy 1 proxy hop
  return isProduction ? 1 : false;
}

const TRUST_PROXY = resolveTrustProxy();

export const env = Object.freeze({
  NODE_ENV,
  isProduction,
  isTest,
  isDevelopment,
  PORT,
  MONGODB_URI,
  TARGET_DB_NAME: targetDbName,
  CLIENT_URL,
  CLIENT_ORIGINS: CLIENT_ORIGINS.length === 1 ? CLIENT_ORIGINS[0] : CLIENT_ORIGINS,
  JWT_SECRET,
  JWT_EXPIRES_IN,
  UPLOAD_DIR,
  STORAGE_PROVIDER,
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_API_KEY,
  CLOUDINARY_API_SECRET,
  CLOUDINARY_DELIVERY_TYPE,
  isCloudinaryConfigured,
  TRUST_PROXY,
  getCallRingTimeoutMs,
});

