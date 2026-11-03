# Hướng Dẫn Cài Đặt Hệ Thống (SETUP.md)

Tài liệu này hướng dẫn chi tiết cách thiết lập môi trường phát triển cho dự án **ChatWeb** từ một máy tính Windows mới hoàn toàn.

---

## 1. Yêu cầu tiên quyết (Prerequisites)

- **Hệ điều hành**: Windows 10/11 (64-bit)
- **Node.js**: Phiên bản 20.x hoặc 22.x LTS (Dự án đang dùng `v22.12.0`)
- **npm**: Phiên bản 10.x trở lên
- **Git**: Phiên bản 2.x
- **MongoDB Community Server**: Phiên bản 7.x trở lên (Dự án đang dùng `9.0.x`)
- **MongoDB Compass**: Giao diện trực quan xem dữ liệu NoSQL

---

## 2. Cài đặt MongoDB Local & Tools

### Cách 1: Cài đặt tự động qua Winget (Khuyến nghị)
Mở **PowerShell với quyền Administrator** (Run as Administrator) và chạy:
```powershell
# Cài MongoDB Community Server (tự động chạy ngầm dưới dạng Windows Service tại port 27017)
winget install MongoDB.Server --accept-package-agreements --accept-source-agreements

# Cài MongoDB Shell (mongosh)
winget install MongoDB.Shell --accept-package-agreements --accept-source-agreements

# Cài MongoDB Compass (GUI)
winget install MongoDB.Compass.Full --accept-package-agreements --accept-source-agreements
```

### Cách 2: Cài đặt thủ công bằng MSI Installer
1. Truy cập [MongoDB Community Download](https://www.mongodb.com/try/download/community) và tải bản MSI cho Windows.
2. Khi cài đặt:
   - Chọn kiểu: **Complete**.
   - Màn hình Service: Giữ tùy chọn **"Install MongoD as a Service"**.
   - Tích chọn **"Install MongoDB Compass"**.
3. Hoàn tất cài đặt.

---

## 3. Kiểm tra kết nối MongoDB Local

Mở PowerShell thông thường và kiểm tra:
```powershell
# 1. Kiểm tra service MongoDB đang chạy
Get-Service -Name MongoDB

# 2. Kiểm tra port 27017 đang lắng nghe
Get-NetTCPConnection -LocalPort 27017

# 3. Ping database qua mongosh
mongosh --eval "db.adminCommand({ ping: 1 })"
```
Kết quả trả về `{ ok: 1 }` tức là MongoDB đã sẵn sàng.

---

## 4. Cài đặt mã nguồn dự án

### Bước 4.1: Clone hoặc mở thư mục dự án
```powershell
cd /path/to/chatbox-realtime
```

### Bước 4.2: Cài đặt Dependencies cho toàn bộ dự án
Chạy lệnh cài đặt từ thư mục gốc:
```powershell
# Cài đặt đồng thời root, backend và frontend
npm run install:all
```
Hoặc cài thủ công từng phần:
```powershell
npm install
npm --prefix server install
npm --prefix client install
```

---

## 5. Cấu hình Biến môi trường (.env)

### Backend (`server/.env`):
Tạo file `server/.env` (tham khảo `server/.env.example`):
```env
PORT=5000
MONGODB_URI=mongodb://127.0.0.1:27017/chatweb_db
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

Server sẽ tự động khởi chạy đồng thời:
- **Backend API**: `http://localhost:5000` (Nodemon tự reload khi sửa code)
- **Frontend Web**: `http://localhost:5173` (Vite HMR cực nhanh)

Mở trình duyệt truy cập `http://localhost:5173` để xem giao diện Dashboard kiểm tra kết nối hệ thống.

---

## 7. Xem và kiểm tra dữ liệu với MongoDB Compass

1. Mở app **MongoDB Compass** trên máy tính.
2. Nhập URI: `mongodb://127.0.0.1:27017`.
3. Nhấn **Connect**.
4. Database của đồ án là `chatweb_db`. Khi hệ thống tạo người dùng và tin nhắn, bạn sẽ thấy trực tiếp các Document JSON tại đây để thuyết trình cho giảng viên.

