# Hướng Dẫn Cài Đặt & Cấu Hình Đa Môi Trường (SETUP.md)

Tài liệu này hướng dẫn chi tiết cách thiết lập và vận hành dự án **ChatWeb** trên 3 môi trường tách biệt hoàn toàn: **Development (Phát triển cục bộ)**, **Testing (Kiểm thử tự động cách ly)** và **Production (Triển khai thực tế với MongoDB Atlas + Render + Vercel)**.

---

## 1. Yêu cầu tiên quyết (Prerequisites)

- **Hệ điều hành**: Windows 10/11, macOS hoặc Linux (64-bit)
- **Node.js**: Phiên bản 20.x hoặc 22.x LTS
- **npm**: Phiên bản 10.x trở lên
- **Git**: Phiên bản 2.x
- **Docker Desktop**: Docker Engine + Docker Compose (Cho môi trường Development & Testing)
- **MongoDB Compass**: Giao diện trực quan xem dữ liệu NoSQL

---

## 2. Thiết Lập Cơ Sở Dữ Liệu MongoDB (Docker Compose)

Dự án đã cấu hình sẵn file [`compose.yaml`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/compose.yaml) ở thư mục gốc:
- Sử dụng Docker image chính thức: `mongo:8.0`.
- Sử dụng **Named Volume** `chatweb_mongo_data` để lưu trữ dữ liệu bền vững (persistence) không lo mất dữ liệu khi khởi động lại container.
- Hỗ trợ tùy biến cổng qua biến môi trường `${MONGO_HOST_PORT:-27018}:27017` và tên DB khởi tạo `${MONGO_INITDB_DATABASE:-chatweb_db}`.

### Khởi chạy MongoDB container:
```bash
docker compose up -d
```

### Kiểm tra container đang chạy:
```bash
docker compose ps
```

### Dừng container khi không sử dụng:
```bash
docker compose down
```
*(Tuyệt đối không dùng cờ `-v` để bảo toàn dữ liệu trong named volume `chatweb_mongo_data`)*.

---

## 3. Phân Tách Cấu Hình 3 Môi Trường (Environment Separation)

Dự án áp dụng cơ chế kiểm tra biến môi trường tập trung tại [`server/src/config/env.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/src/config/env.js) và [`client/src/config/env.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/client/src/config/env.js). Không có bất kỳ URI cơ sở dữ liệu hay khóa bí mật `JWT_SECRET` nào bị hardcode trong mã nguồn.

### 3.1. Môi trường Development (Cục bộ)

1. **Backend (`server/.env`)** — Sao chép từ [`server/.env.example`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/.env.example):
   ```env
   NODE_ENV=development
   PORT=5000
   MONGODB_URI=mongodb://127.0.0.1:27018/chatweb_db
   MONGODB_TEST_URI=mongodb://127.0.0.1:27018/chatweb_test_db
   CLIENT_URL=http://localhost:5173
   JWT_SECRET=<chuoi_bi_mat_ngau_nhien_manh>
   JWT_EXPIRES_IN=7d
   ```

2. **Frontend (`client/.env`)** — Sao chép từ [`client/.env.example`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/client/.env.example):
   ```env
   VITE_API_URL=http://localhost:5000/api
   VITE_SOCKET_URL=http://localhost:5000
   VITE_PORT=5173
   VITE_BACKEND_PROXY_TARGET=http://localhost:5000
   ```

### 3.2. Môi trường Testing (Kiểm thử tự động cách ly)

- Có thể cấu hình trực tiếp `MONGODB_TEST_URI` trong `server/.env` hoặc tạo file riêng `server/.env.test` từ mẫu [`server/.env.test.example`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/.env.test.example).
- Cơ chế bảo vệ tại [`server/src/config/env.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/src/config/env.js) và [`server/test/testEnv.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/test/testEnv.js) **từ chối tuyệt đối** mọi kết nối kiểm thử trỏ vào cơ sở dữ liệu chính `chatweb_db`.
- Các máy chủ kiểm thử tự động lắng nghe trên cổng trống động (`TEST_PORT=0`) hoặc cổng cấu hình qua biến môi trường.

### 3.3. Môi trường Production (MongoDB Atlas + Render + Vercel)

1. **Backend trên Render (Environment Variables)**:
   ```env
   NODE_ENV=production
   PORT=10000
   MONGODB_URI=mongodb+srv://<db_user>:<db_password>@<cluster>.mongodb.net/chatweb_db?retryWrites=true&w=majority
   CLIENT_URL=https://your-chatweb-app.vercel.app
   JWT_SECRET=<khoa_bi_mat_ngau_nhien_toi_thieu_32_ky_tu>
   JWT_EXPIRES_IN=7d
   ```
   - Lưu ý: Khi `NODE_ENV=production`, hệ thống tự động bật cờ cookie `Secure: true`, `SameSite: 'none'` (phục vụ xác thực chéo tên miền giữa Vercel và Render qua HTTPS) và chặn mọi cấu hình trỏ về `localhost` hoặc `JWT_SECRET` yếu.

2. **Frontend trên Vercel (Environment Variables)**:
   ```env
   VITE_API_URL=https://your-chatweb-backend.onrender.com/api
   VITE_SOCKET_URL=https://your-chatweb-backend.onrender.com
   # Tùy chọn cấu hình máy chủ TURN cho WebRTC xuyên NAT/Firewall:
   # VITE_TURN_URL=turn:your-turn-server.example.com:3478
   # VITE_TURN_USERNAME=your_turn_user
   # VITE_TURN_CREDENTIAL=your_turn_password
   ```

---

## 4. Sao Lưu & Phục Hồi Dữ Liệu An Toàn (Backup & Restore Safety)

1. **Sao lưu dữ liệu (`backup-local.js`)**:
   - Đọc chuỗi kết nối từ `MONGODB_BACKUP_URI` (hoặc `MONGODB_URI` trong `server/.env`).
   - Tự động che mật khẩu trong `manifest.json`.
   ```powershell
   npm run db:backup
   ```

2. **Phục hồi dữ liệu (`restore-data.js`)**:
   - **Bắt buộc** khai báo biến môi trường riêng `MONGODB_RESTORE_URI` (không tự động lấy `MONGODB_URI` để tránh ghi đè nhầm vào database đang chạy).
   - **Mặc định chạy ở chế độ Dry-Run (chỉ kiểm tra, không ghi dữ liệu)**:
     ```powershell
     $env:MONGODB_RESTORE_URI="mongodb://127.0.0.1:27018/chatweb_db"; node server/scripts/restore-data.js
     ```
   - Chỉ khi cần phục hồi thực sự, quản trị viên mới truyền đồng thời `CONFIRM_RESTORE=YES` và cờ `--execute`:
     ```powershell
     $env:MONGODB_RESTORE_URI="mongodb://127.0.0.1:27018/chatweb_db"; $env:CONFIRM_RESTORE="YES"; node server/scripts/restore-data.js --execute
     ```

---

## 5. Khởi Động & Kiểm Thử Dự Án

### Cài đặt toàn bộ gói phụ thuộc:
```powershell
npm run install:all
```

### Khởi chạy môi trường phát triển:
```powershell
npm run dev
```

### Chạy toàn bộ 7 bộ kiểm thử tự động trên `chatweb_test_db`:
```powershell
npm run test:all
```
