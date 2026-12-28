import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { env } from '../config/env.js';
import { Message } from '../models/Message.js';
import { Conversation } from '../models/Conversation.js';
import { verifyToken } from '../utils/token.js';

// 1. Thư mục lưu trữ hình ảnh
const IMAGE_UPLOAD_DIR = path.resolve(env.UPLOAD_DIR, 'images');
if (!fs.existsSync(IMAGE_UPLOAD_DIR)) {
  fs.mkdirSync(IMAGE_UPLOAD_DIR, { recursive: true });
}

// 2. Thư mục lưu trữ tệp tin tài liệu
const FILE_UPLOAD_DIR = path.resolve(env.UPLOAD_DIR, 'files');
if (!fs.existsSync(FILE_UPLOAD_DIR)) {
  fs.mkdirSync(FILE_UPLOAD_DIR, { recursive: true });
}

// 3. Thư mục lưu trữ tin nhắn thoại (Voice Messages)
const AUDIO_UPLOAD_DIR = path.resolve(env.UPLOAD_DIR, 'audio');
if (!fs.existsSync(AUDIO_UPLOAD_DIR)) {
  fs.mkdirSync(AUDIO_UPLOAD_DIR, { recursive: true });
}

/**
 * Kiểm tra chữ ký nhị phân thực tế (Magic Bytes) của tệp hình ảnh trên máy chủ
 * Không phụ thuộc hoàn toàn vào MIME type do trình duyệt gửi lên
 */
export function detectImageSignature(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);

    if (bytesRead < 4) return null;

    // JPEG: FF D8 FF
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
      return 'image/jpeg';
    }

    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (
      bytesRead >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a
    ) {
      return 'image/png';
    }

    // GIF87a hoặc GIF89a: 47 49 46 38 (37|39) 61
    if (
      bytesRead >= 6 &&
      buf[0] === 0x47 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x38 &&
      (buf[4] === 0x37 || buf[4] === 0x39) &&
      buf[5] === 0x61
    ) {
      return 'image/gif';
    }

    // WEBP: RIFF....WEBP (52 49 46 46 .... 57 45 42 50)
    if (
      bytesRead >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x45 &&
      buf[10] === 0x42 &&
      buf[11] === 0x50
    ) {
      return 'image/webp';
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Kiểm tra chữ ký nhị phân thực tế (Magic Bytes) của tệp âm thanh tin nhắn thoại
 */
export function detectAudioSignature(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);

    if (bytesRead < 4) return null;

    // WebM / Matroska (EBML): 1A 45 DF A3
    if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
      return 'audio/webm';
    }

    // OGG: OggS (4F 67 67 53)
    if (buf[0] === 0x4f && buf[1] === 0x67 && buf[2] === 0x67 && buf[3] === 0x53) {
      return 'audio/ogg';
    }

    // MP4 / M4A: ....ftyp (offset 4..7 = 66 74 79 70)
    if (
      bytesRead >= 8 &&
      buf[4] === 0x66 &&
      buf[5] === 0x74 &&
      buf[6] === 0x79 &&
      buf[7] === 0x70
    ) {
      return 'audio/mp4';
    }

    // WAV: RIFF....WAVE
    if (
      bytesRead >= 12 &&
      buf[0] === 0x52 &&
      buf[1] === 0x49 &&
      buf[2] === 0x46 &&
      buf[3] === 0x46 &&
      buf[8] === 0x57 &&
      buf[9] === 0x41 &&
      buf[10] === 0x56 &&
      buf[11] === 0x45
    ) {
      return 'audio/wav';
    }

    // MP3: ID3 (49 44 33) hoặc MPEG frame sync (FF FB / FF F3 / FF F2)
    if (
      (buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) ||
      (buf[0] === 0xff && (buf[1] === 0xfb || buf[1] === 0xf3 || buf[1] === 0xf2))
    ) {
      return 'audio/mpeg';
    }

    // AAC ADTS: FF F1 hoặc FF F9
    if (buf[0] === 0xff && (buf[1] === 0xf1 || buf[1] === 0xf9)) {
      return 'audio/aac';
    }

    return null;
  } catch {
    return null;
  }
}

/**
 * Kiểm tra xem tệp tải lên có chứa chữ ký nhị phân thực thi nguy hiểm hay không (MZ/PE, ELF, Mach-O, Shebang)
 */
export function isDangerousBinarySignature(filePath) {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(16);
    const bytesRead = fs.readSync(fd, buf, 0, 16, 0);
    fs.closeSync(fd);

    if (bytesRead < 2) return false;

    // Windows PE / DOS Executable: 'MZ' (4D 5A)
    if (buf[0] === 0x4d && buf[1] === 0x5a) return true;

    // Shell script shebang: '#!' (23 21)
    if (buf[0] === 0x23 && buf[1] === 0x21) return true;

    // Linux ELF binary: 7F 'E' 'L' 'F'
    if (
      bytesRead >= 4 &&
      buf[0] === 0x7f &&
      buf[1] === 0x45 &&
      buf[2] === 0x4c &&
      buf[3] === 0x46
    ) {
      return true;
    }

    return false;
  } catch {
    return false;
  }
}

// Cấu hình lưu trữ hình ảnh
const imageStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, IMAGE_UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase() || '.png';
    const safeExt = ['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(ext) ? ext : '.png';
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    cb(null, `img_${uniqueSuffix}${safeExt}`);
  },
});

const imageFileFilter = (req, file, cb) => {
  const allowedMimeTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp', 'image/gif'];
  const ext = path.extname(file.originalname || '').toLowerCase();
  const allowedExts = ['.jpg', '.jpeg', '.png', '.webp', '.gif'];

  if (allowedMimeTypes.includes(file.mimetype) || allowedExts.includes(ext)) {
    cb(null, true);
  } else {
    cb(
      new Error('Chỉ chấp nhận các tệp hình ảnh định dạng JPG, JPEG, PNG, WEBP hoặc GIF.'),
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
    fileSize: 10 * 1024 * 1024, // Giới hạn 10MB cho tệp tài liệu (Đồng bộ Cloudinary Free)
  },
});

// Cấu hình lưu trữ tin nhắn thoại (Voice Messages)
const audioStorage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, AUDIO_UPLOAD_DIR);
  },
  filename: function (req, file, cb) {
    const rawExt = path.extname(file.originalname || '').toLowerCase();
    const allowedExts = ['.webm', '.mp4', '.m4a', '.ogg', '.mp3', '.wav', '.aac'];
    const ext = allowedExts.includes(rawExt) ? rawExt : '.webm';
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
    cb(null, `voice_${uniqueSuffix}${ext}`);
  },
});

const audioFileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (BLOCKED_EXTENSIONS.includes(ext)) {
    return cb(
      new Error(`Định dạng tệp ${ext} không được phép tải lên vì lý do an toàn bảo mật.`),
      false
    );
  }
  const mime = (file.mimetype || '').toLowerCase();
  const allowedMimes = [
    'audio/webm',
    'video/webm',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac',
    'audio/ogg',
    'audio/mpeg',
    'audio/wav',
    'audio/x-wav',
  ];
  const baseMime = mime.split(';')[0].trim();
  if (!allowedMimes.includes(baseMime)) {
    return cb(
      new Error('Định dạng âm thanh không được hỗ trợ (chấp nhận WEBM, MP4/M4A, OGG, MP3, WAV).'),
      false
    );
  }
  cb(null, true);
};

export const uploadAudioMiddleware = multer({
  storage: audioStorage,
  fileFilter: audioFileFilter,
  limits: {
    fileSize: 10 * 1024 * 1024, // Giới hạn 10MB cho tin nhắn thoại
  },
});

/**
 * Middleware bảo vệ quyền truy cập tệp đính kèm riêng tư trong cuộc trò chuyện
 * - Nếu tệp gắn với một tin nhắn trong cuộc trò chuyện: kiểm tra xác thực người dùng và quyền thành viên
 * - Nếu tin nhắn đã bị thu hồi: chặn truy cập tệp
 * - Nếu là ảnh đại diện (avatar) hoặc tệp chưa gắn vào tin nhắn riêng tư: cho phép tải bình thường
 */
export const protectUploadedFiles = async (req, res, next) => {
  try {
    const cleanUrl = `/uploads${req.path}`;
    const linkedMessage = await Message.findOne({
      $or: [
        { 'attachments.url': cleanUrl },
        { 'recalledAttachments.url': cleanUrl },
      ],
    })
      .select('conversationId deletedForEveryoneAt attachments recalledAttachments')
      .lean();

    if (!linkedMessage) {
      // Ảnh đại diện hoặc tệp tĩnh chưa gắn vào tin nhắn hội thoại riêng tư
      return next();
    }

    if (linkedMessage.deletedForEveryoneAt) {
      return res.status(404).json({
        success: false,
        message: 'Tệp đính kèm thuộc tin nhắn đã được thu hồi.',
      });
    }

    // Chỉ chấp nhận xác thực qua HttpOnly Cookie hoặc Authorization Header (Chống rò rỉ token qua URL)
    let token = null;
    if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Vui lòng đăng nhập để xem hoặc tải tệp đính kèm này.',
      });
    }

    let decoded;
    try {
      decoded = verifyToken(token);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
      });
    }

    const isMember = await Conversation.exists({
      _id: linkedMessage.conversationId,
      members: decoded.id,
    });

    if (!isMember) {
      return res.status(403).json({
        success: false,
        message: 'Bạn không có quyền truy cập tệp đính kèm của cuộc trò chuyện này.',
      });
    }

    if (req.query.download === '1') {
      const matchedAtt = (linkedMessage.attachments || []).find((a) => a.url === cleanUrl);
      const downloadName = matchedAtt?.name || path.basename(cleanUrl);
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`
      );
    }

    return next();
  } catch (err) {
    return next(err);
  }
};
