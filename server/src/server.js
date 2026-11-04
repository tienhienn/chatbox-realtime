import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { Server } from 'socket.io';
import mongoose from 'mongoose';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';

// Import Routes
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import conversationRoutes from './routes/conversation.routes.js';
import messageRoutes from './routes/message.routes.js';
import uploadRoutes from './routes/upload.routes.js';
import { protectUploadedFiles } from './middleware/upload.js';
import { setupSocketIO } from './socket/socketHandler.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// 1. Tải biến môi trường
dotenv.config();

const PORT = process.env.PORT || 5000;
// Tách biệt hoàn toàn database test và database ứng dụng
const MONGODB_URI =
  process.env.NODE_ENV === 'test'
    ? process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27018/chatweb_test_db'
    : process.env.MONGODB_URI || 'mongodb://127.0.0.1:27018/chatweb_db';
const CLIENT_URL = process.env.CLIENT_URL || 'http://localhost:5173';

const app = express();
const server = http.createServer(app);

// 2. Cấu hình Socket.IO dùng chung HTTP server
const io = new Server(server, {
  cors: {
    origin: CLIENT_URL,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'DELETE'],
  },
});
app.set('io', io);

// 3. Middlewares bảo mật và parsing
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  })
);
app.use(
  cors({
    origin: CLIENT_URL,
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Phục vụ tệp tĩnh tải lên có kiểm tra phân quyền đối với tệp đính kèm riêng tư
app.use('/uploads', protectUploadedFiles, express.static(path.resolve(__dirname, '../uploads')));

// Rate limiter chung cho toàn bộ API (bỏ qua khi đang chạy test để không ảnh hưởng bài kiểm thử tải)
if (process.env.NODE_ENV !== 'test') {
  const generalLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      message: 'Quá nhiều yêu cầu từ IP này, vui lòng thử lại sau 15 phút.',
    },
  });
  app.use('/api/', generalLimiter);
}

// 4. Kết nối MongoDB qua Mongoose
let mongoStatus = 'disconnected';

mongoose
  .connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  })
  .then(() => {
    mongoStatus = 'connected';
    if (process.env.NODE_ENV !== 'test') {
      console.log(`[Database] Kết nối thành công tới MongoDB: ${MONGODB_URI}`);
    }
  })
  .catch((err) => {
    mongoStatus = 'error';
    if (process.env.NODE_ENV !== 'test') {
      console.error(`[Database Error] Không thể kết nối MongoDB:`, err.message);
    }
  });

mongoose.connection.on('disconnected', () => {
  mongoStatus = 'disconnected';
  if (process.env.NODE_ENV !== 'test') {
    console.warn('[Database] Mất kết nối tới MongoDB');
  }
});

mongoose.connection.on('reconnected', () => {
  mongoStatus = 'connected';
  if (process.env.NODE_ENV !== 'test') {
    console.log('[Database] Đã kết nối lại tới MongoDB');
  }
});

// 5. Route Health Check: GET /api/health
app.get('/api/health', (req, res) => {
  const isDbReady = mongoose.connection.readyState === 1;
  const status = isDbReady ? 'healthy' : 'degraded';

  res.status(isDbReady ? 200 : 503).json({
    status,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    server: 'ChatWeb Express Backend',
    database: {
      status: isDbReady ? 'connected' : mongoStatus,
      readyState: mongoose.connection.readyState,
      dbName: mongoose.connection.name || 'chatweb_db',
      host: mongoose.connection.host || '127.0.0.1',
      port: mongoose.connection.port || 27017,
    },
    clientAllowedOrigin: CLIENT_URL,
  });
});

// 6. Đăng ký các REST API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/upload', uploadRoutes);

// 7. Khởi tạo Socket.IO Handlers & Middleware xác thực
setupSocketIO(io);

// 8. Middleware xử lý 404 cho các route không tồn tại
app.use((req, res, next) => {
  res.status(404).json({
    success: false,
    message: `Đường dẫn không tồn tại: ${req.method} ${req.originalUrl}`,
  });
});

// 9. Middleware xử lý lỗi tập trung (Error Handler)
app.use((err, req, res, next) => {
  if (process.env.NODE_ENV !== 'test') {
    console.error('[Unhandled Error]', err.stack || err.message);
  }

  // Xử lý lỗi CastError (sai định dạng ObjectId của Mongoose)
  if (err.name === 'CastError') {
    return res.status(400).json({
      success: false,
      message: `Định dạng tham số '${err.path}' không hợp lệ.`,
    });
  }

  // Xử lý lỗi Duplicate Key (E11000)
  if (err.code === 11000) {
    const field = Object.keys(err.keyValue || {})[0] || 'Dữ liệu';
    return res.status(409).json({
      success: false,
      message: `${field} đã tồn tại trong hệ thống.`,
    });
  }

  // Xử lý lỗi Mongoose ValidationError
  if (err.name === 'ValidationError') {
    const messages = Object.values(err.errors).map((val) => val.message);
    return res.status(400).json({
      success: false,
      message: messages.join('. '),
    });
  }

  const statusCode = err.status || 500;
  res.status(statusCode).json({
    success: false,
    message: err.message || 'Lỗi máy chủ nội bộ',
    ...(process.env.NODE_ENV === 'development' && { stack: err.stack }),
  });
});

// 10. Khởi động server (chỉ lắng nghe khi không phải môi trường test)
if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    console.log(`[ChatWeb Server] Đang chạy tại http://localhost:${PORT}`);
    console.log(`[Socket.IO] Đã sẵn sàng lắng nghe kết nối`);
    console.log(`[CORS] Cho phép truy cập từ: ${CLIENT_URL}`);
  });
}

export { app, server, io };
