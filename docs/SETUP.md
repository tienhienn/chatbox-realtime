# Hướng Dẫn Cài Đặt Hệ Thống (SETUP.md)

Tài liệu này hướng dẫn chi tiết cách thiết lập môi trường phát triển cho dự án **ChatWeb** từ một máy tính mới hoàn toàn, bao gồm cả hai phương án triển khai cơ sở dữ liệu: **Docker Compose (Khuyến nghị chuẩn DevOps)** và **MongoDB Local Windows Service**.

---

## 1. Yêu cầu tiên quyết (Prerequisites)

- **Hệ điều hành**: Windows 10/11 (64-bit)
- **Node.js**: Phiên bản 20.x hoặc 22.x LTS (Dự án đang dùng `v22.12.0`)
- **npm**: Phiên bản 10.x trở lên
- **Git**: Phiên bản 2.x
- **Docker Desktop**: Docker Engine 28.x/29.x + Docker Compose v5.x (Cho phương án Docker)
- **MongoDB Compass**: Giao diện trực quan xem dữ liệu NoSQL

---

## 2. Thiết Lập Cơ Sở Dữ Liệu MongoDB

### Phương án A: Triển khai MongoDB bằng Docker Compose (Khuyến nghị)

Dự án đã cấu hình sẵn file `compose.yaml` ở thư mục gốc:
- Sử dụng Docker image chính thức: `mongo:8.0`.
- Sử dụng **Named Volume** `chatweb_mongo_data` để lưu trữ dữ liệu bền vững (persistence) không lo mất dữ liệu khi restart container.
- **Ánh xạ cổng `27018:27017`**: Tránh hoàn toàn xung đột với cổng `27017` của MongoDB local nếu máy chủ đã cài đặt Windows Service.

#### Khởi chạy MongoDB container:
```bash
docker compose up -d
```

#### Kiểm tra container đang chạy:
```bash
docker compose ps
```
Kết quả hiển thị `chatweb-mongodb` với trạng thái `Up` và cổng `0.0.0.0:27018->27017/tcp`.

#### Dừng container khi không sử dụng:
```bash
docker compose down
```
*(Dữ liệu trong named volume `chatweb_mongo_data` vẫn được giữ nguyên an toàn)*.

---

### Phương án B: Cài đặt MongoDB Local Windows Service (Dự phòng)

Nếu máy tính không hỗ trợ ảo hóa hoặc không cài Docker Desktop:
```powershell
# Chạy PowerShell bằng quyền Administrator:
winget install MongoDB.Server --accept-package-agreements --accept-source-agreements
winget install MongoDB.Shell --accept-package-agreements --accept-source-agreements
winget install MongoDB.Compass.Full --accept-package-agreements --accept-source-agreements
```
MongoDB Service sẽ chạy ngầm tại cổng `127.0.0.1:27017`.

---

## 3. Sao Lưu & Phục Hồi Dữ Liệu Giữa Local và Docker

Dự án cung cấp sẵn hai công cụ tự động:

1. **Sao lưu dữ liệu từ MongoDB Local**:
   ```bash
   node server/scripts/backup-local.js
   ```
   Dữ liệu được xuất an toàn thành các file JSON kèm `manifest.json` trong thư mục `backup/`.

2. **Phục hồi dữ liệu vào MongoDB Docker**:
   ```bash
   node server/scripts/restore-data.js
   ```
   Tự động nạp toàn bộ các bản ghi người dùng, hội thoại và tin nhắn vào cơ sở dữ liệu Docker `mongodb://127.0.0.1:27018/chatweb_db`.

---

## 4. Cài đặt mã nguồn dự án

### Bước 4.1: Mở thư mục dự án
```powershell
cd /path/to/chatbox-realtime
```

### Bước 4.2: Cài đặt Dependencies cho toàn bộ dự án
Chạy lệnh cài đặt từ thư mục gốc:
```powershell
npm run install:all
```
*(Lệnh này tự động chạy `npm install` ở root, `server/` và `client/`)*.

---

## 5. Cấu hình Biến môi trường (.env)

### Backend (`server/.env`):
Tạo file `server/.env` (tham khảo `server/.env.example`):
```env
PORT=5000

# Kết nối Docker MongoDB (Cổng 27018):
MONGODB_URI=mongodb://127.0.0.1:27018/chatweb_db

# Hoặc kết nối Local Service (nếu không dùng Docker):
# MONGODB_URI=mongodb://127.0.0.1:27017/chatweb_db

CLIENT_URL=http://localhost:5173
JWT_SECRET=chatweb_development_secret_key_2026_nosql_project
```

### Frontend (`client/.env`):
Tạo file `client/.env` (tham khảo `client/.env.example`):
```env
VITE_API_URL=http://localhost:5000/api
VITE_SOCKET_URL=http://localhost:5000
```

---

## 6. Khởi động dự án

Tại thư mục gốc, chỉ cần một lệnh duy nhất:
```powershell
npm run dev
```

Hệ thống sẽ chạy song song:
- **Express Backend API & Socket.IO**: `http://localhost:5000`
- **React Frontend (Vite HMR)**: `http://localhost:5173`
- **MongoDB NoSQL Database**: Đang chạy trong Docker tại `127.0.0.1:27018`.

Mở trình duyệt truy cập: **`http://localhost:5173`**.

---

## 7. Xem và kiểm tra dữ liệu với MongoDB Compass

1. Mở phần mềm **MongoDB Compass** trên máy tính.
2. Dán chuỗi kết nối:
   - Với Docker: `mongodb://127.0.0.1:27018/chatweb_db`
   - Với Local Service: `mongodb://127.0.0.1:27017/chatweb_db`
3. Nhấn **Connect**.
4. Bạn sẽ thấy database `chatweb_db` với 3 collection: `users`, `conversations`, `messages` chứa toàn bộ dữ liệu JSON trực quan để thuyết trình với giảng viên.

---

## 8. Chạy kiểm thử tự động (Automated Test Suites)

```powershell
# Chạy toàn bộ 57 bài test kiểm thử tích hợp (REST API + Socket.IO):
npm run test:all

# Hoặc chạy kiểm thử riêng lẻ:
npm test              # 33 bài test REST API & Authentication
npm run test:socket   # 24 bài test Socket.IO Real-time & MongoDB
```
