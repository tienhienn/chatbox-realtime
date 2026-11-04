import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. Thư mục lưu trữ hình ảnh
const IMAGE_UPLOAD_DIR = path.resolve(__dirname, '../../uploads/images');
if (!fs.existsSync(IMAGE_UPLOAD_DIR)) {
  fs.mkdirSync(IMAGE_UPLOAD_DIR, { recursive: true });
}

// 2. Thư mục lưu trữ tệp tin tài liệu
const FILE_UPLOAD_DIR = path.resolve(__dirname, '../../uploads/files');
if (!fs.existsSync(FILE_UPLOAD_DIR)) {
  fs.mkdirSync(FILE_UPLOAD_DIR, { recursive: true });
}

// Cấu hình lưu trữ hình ảnh
const imageStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, IMAGE_UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    cb(null, `img_${uniqueSuffix}${ext}`);
  },
});

const imageFileFilter = (req, file, cb) => {
  const allowedMimeTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
  if (allowedMimeTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(
      new Error('Chỉ chấp nhận các tệp hình ảnh định dạng JPEG, PNG, WEBP hoặc GIF.'),
      false
    );
  }
};

export const uploadImageMiddleware = multer({
  storage: imageStorage,
  fileFilter: imageFileFilter,
  limits: {
    fileSize: 5 * 1024 * 1024, // Giới hạn 5MB
  },
});

// Cấu hình lưu trữ tệp tài liệu (File Attachments)
const fileStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, FILE_UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    cb(null, `file_${uniqueSuffix}${ext}`);
  },
});

// Danh sách phần mở rộng nguy hiểm bị cấm tuyệt đối (Executable / Scripts)
const BLOCKED_EXTENSIONS = [
  '.exe', '.bat', '.cmd', '.sh', '.php', '.phtml', '.js', '.mjs', '.vbs',
  '.msi', '.dll', '.com', '.scr', '.jar', '.apk', '.iso', '.ps1', '.py',
];

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname).toLowerCase();
  if (BLOCKED_EXTENSIONS.includes(ext)) {
    return cb(
      new Error(`Định dạng tệp ${ext} không được phép tải lên vì lý do an toàn bảo mật.`),
      false
    );
  }
  cb(null, true);
};

export const uploadFileMiddleware = multer({
  storage: fileStorage,
  fileFilter: fileFilter,
  limits: {
    fileSize: 25 * 1024 * 1024, // Giới hạn 25MB cho tệp tài liệu
  },
});
