import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import mongoose from 'mongoose';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';

// Import cấu hình môi trường tập trung (đã xác thực bắt buộc)
import { env, maskMongoUri } from './config/env.js';

// Import Routes
import authRoutes from './routes/auth.routes.js';
import userRoutes from './routes/user.routes.js';
import conversationRoutes from './routes/conversation.routes.js';
import messageRoutes from './routes/message.routes.js';
import uploadRoutes from './routes/upload.routes.js';
import friendRoutes from './routes/friend.routes.js';
import webrtcRoutes from './routes/webrtc.routes.js';
import adminRoutes from './routes/admin.routes.js';
import activityRoutes from './routes/activity.routes.js';
import { protectUploadedFiles } from './middleware/upload.js';
import { setupSocketIO } from './socket/socketHandler.js';
import { ensureUserEmailPartialIndex } from './models/User.js';

const { PORT, MONGODB_URI, CLIENT_URL, CLIENT_ORIGINS } = env;

const app = express();
const server = http.createServer(app);

// 1. Cấu hình Trust Proxy cho Reverse Proxy (Render / Cloud PaaS)
// Render sử dụng 1 reverse proxy hop ở tầng ingress. Cấu hình 1 hop giúp:
// - express-rate-limit nhận diện chính xác IP của người dùng qua X-Forwarded-For
// - Ngăn chặn triệt để lỗi ERR_ERL_UNEXPECTED_X_FORWARDED_FOR
// - Chống giả mạo IP (IP Spoofing): Express chỉ tin cậy hop cuối do Render ghi nhận
if (env.TRUST_PROXY !== false && env.TRUST_PROXY !== 0) {
  app.set('trust proxy', env.TRUST_PROXY);
}

// 2. Cấu hình Socket.IO dùng chung HTTP server (Tối ưu cho mobile/iOS Safari và mạng di động)
const io = new Server(server, {
  cors: {
    origin: CLIENT_ORIGINS,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  },
  pingTimeout: 20000,
  pingInterval: 10000,
  transports: ['polling', 'websocket'],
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
    origin: CLIENT_ORIGINS,
    credentials: true,
  })
);
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
app.use(cookieParser());

// Phục vụ tệp tĩnh tải lên có kiểm tra phân quyền đối với tệp đính kèm riêng tư
app.use('/uploads', protectUploadedFiles, express.static(env.UPLOAD_DIR));

// Rate limiter chung cho các API còn lại (tách biệt hoàn toàn khỏi auth, chống spam tin nhắn, activity heartbeat và TURN)
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 600,
  standardHeaders: true,
  legacyHeaders: false,
  skip: (req) => {
    if (env.isTest && process.env.TEST_RATE_LIMIT !== 'true') return true;
    const p = req.path || '';
    if (p.startsWith('/auth/')) return true;
    if (p.startsWith('/activity/')) return true;
    if (p.startsWith('/webrtc/ice-servers')) return true;
    if (req.method === 'POST' && /^\/conversations\/[^/]+\/messages$/.test(p)) return true;
    return false;
  },
  message: {
    success: false,
    message: 'Quá nhiều yêu cầu từ IP này, vui lòng thử lại sau 15 phút.',
  },
});
app.use('/api/', generalLimiter);

// 4. Kết nối MongoDB qua Mongoose
let mongoStatus = 'disconnected';

mongoose
  .connect(MONGODB_URI, {
    serverSelectionTimeoutMS: 5000,
  })
  .then(async () => {
    mongoStatus = 'connected';
    await ensureUserEmailPartialIndex();
    if (!env.isTest) {
      console.log(`[Database] Kết nối thành công tới MongoDB: ${maskMongoUri(MONGODB_URI)}`);
    }
  })
  .catch((err) => {
    mongoStatus = 'error';
    if (!env.isTest) {
      console.error(`[Database Error] Không thể kết nối MongoDB:`, err.message);
    }
  });

mongoose.connection.on('disconnected', () => {
  mongoStatus = 'disconnected';
  if (!env.isTest) {
    console.warn('[Database] Mất kết nối tới MongoDB');
  }
});

mongoose.connection.on('reconnected', () => {
  mongoStatus = 'connected';
  if (!env.isTest) {
    console.log('[Database] Đã kết nối lại tới MongoDB');
  }
});

// 5. Route Health Check: GET /api/health (kèm alias GET /health cho health check probes/reverse proxies)
const handleHealthCheck = (req, res) => {
  const isDbReady = mongoose.connection.readyState === 1;
  const status = isDbReady ? 'healthy' : 'degraded';

  res.status(isDbReady ? 200 : 503).json({
    status,
    timestamp: new Date().toISOString(),
    uptime: process.uptime(),
    server: 'ChatWeb Express Backend',
    environment: env.NODE_ENV,
    database: {
      status: isDbReady ? 'connected' : mongoStatus,
      readyState: mongoose.connection.readyState,
      dbName: mongoose.connection.name || null,
      provider: 'MongoDB Atlas',
    },
    clientAllowedOrigin: CLIENT_URL,
  });
};

app.get('/api/health', handleHealthCheck);
app.get('/health', handleHealthCheck);

// 6. Đăng ký các REST API Routes
app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/messages', messageRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/webrtc', webrtcRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/activity', activityRoutes);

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
  if (!env.isTest) {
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
    ...(env.isDevelopment && { stack: err.stack }),
  });
});

// 10. Khởi động server (chỉ lắng nghe khi không phải môi trường test)
if (!env.isTest) {
  server.listen(PORT, () => {
    console.log(`[ChatWeb Server] Đang chạy trên cổng ${PORT} (Môi trường: ${env.NODE_ENV})`);
    console.log(`[Socket.IO] Đã sẵn sàng lắng nghe kết nối`);
    console.log(`[CORS] Cho phép truy cập từ: ${CLIENT_URL}`);
  });

  // 11. Xử lý tắt ứng dụng an toàn (Graceful Shutdown)
  const gracefulShutdown = (signal) => {
    console.log(`\n[Server] Nhận tín hiệu ${signal}. Đang tiến hành đóng server an toàn...`);
    server.close(async () => {
      console.log('[Server] Đã đóng các kết nối HTTP và Socket.IO.');
      try {
        await mongoose.connection.close(false);
        console.log('[Database] Đã đóng kết nối MongoDB an toàn.');
        process.exit(0);
      } catch (err) {
        console.error('[Database Error] Lỗi khi đóng kết nối MongoDB:', err);
        process.exit(1);
      }
    });

    // Ép buộc thoát nếu quá 10 giây chưa đóng xong
    setTimeout(() => {
      console.error('[Server Error] Buộc thoát ứng dụng do đóng quá thời gian chờ (10s)');
      process.exit(1);
    }, 10000).unref();
  };

  process.on('SIGTERM', () => gracefulShutdown('SIGTERM'));
  process.on('SIGINT', () => gracefulShutdown('SIGINT'));
}

export { app, server, io };
