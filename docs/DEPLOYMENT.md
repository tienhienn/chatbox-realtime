# HƯỚNG DẪN TRIỂN KHAI HỆ THỐNG CHATWEB (DEPLOYMENT GUIDE)

Tài liệu này cung cấp quy trình chuẩn để đưa ứng dụng **ChatWeb** lên môi trường Production miễn phí, hiệu năng cao và ổn định cho đồ án môn học NoSQL.

---

## 1. MÔ HÌNH KIẾN TRÚC MỤC TIÊU (PRODUCTION ARCHITECTURE)

```
[Người dùng Web / Mobile]
        │
        ├─── HTTPS ───> [Frontend: Vercel] (React 19 + Vite + Tailwind CSS 4)
        │
        ├─── WSS/HTTPS ─> [Backend: Render Web Service] (Node.js + Express + Socket.IO)
                                  │
                                  ├─── MONGODB_URI ───> [Database: MongoDB Atlas (M0 Free Tier)]
                                  └─── STUN ──────────> [Google Public STUN (stun.l.google.com:19302)]
```

- **Frontend Client:** Triển khai trên **Vercel** (miễn phí, tích hợp CDN toàn cầu, tự động build từ Git, hỗ trợ HTTPS mặc định).
- **Backend API & Real-time Server:** Triển khai trên **Render (Web Service)** (hỗ trợ HTTP & WebSocket/WSS trên cùng một cổng, biến môi trường linh hoạt).
- **Cơ sở dữ liệu NoSQL:** **MongoDB Atlas (M0 Shared Tier)** (miễn phí 512MB, bảo mật IP whitelist, sao lưu đám mây).
- **Báo hiệu WebRTC:** Sử dụng máy chủ **Google Public STUN** (`stun:stun.l.google.com:19302`), không tốn phí bản quyền.

---

## 2. BƯỚC 1: THIẾT LẬP MONGODB ATLAS CLOUD

1. **Tạo tài khoản và Cluster:**
   - Truy cập [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) và tạo tài khoản.
   - Tạo một cluster mới: chọn **M0 (Shared)**, khu vực gần Việt Nam (ví dụ: `ap-southeast-1` Singapore).
2. **Tạo Database User:**
   - Vào mục **Database Access** -> **Add New Database User**.
   - Chọn phương thức xác thực: **Password**.
   - Điền Username (ví dụ: `chatweb_admin`) và tạo Password an toàn.
   - Gán quyền: **Read and write to any database**.
3. **Cấu hình Network Access:**
   - Vào mục **Network Access** -> **Add IP Address**.
   - Chọn **Allow Access from Anywhere (`0.0.0.0/0`)** để các server của Render có thể kết nối được mà không bị chặn IP động.
4. **Lấy chuỗi kết nối (Connection String):**
   - Vào mục **Database** -> nhấn nút **Connect** trên Cluster vừa tạo.
   - Chọn **Drivers** (Node.js version 5.5 or later).
   - Chuỗi kết nối có dạng:
     ```
     mongodb+srv://chatweb_admin:<password>@cluster0.xxxxx.mongodb.net/chatweb_db?retryWrites=true&w=majority&appName=Cluster0
     ```
   - Thay `<password>` bằng mật khẩu đã tạo ở trên.

---

## 3. BƯỚC 2: TRIỂN KHAI BACKEND TRÊN RENDER

1. **Đăng nhập Render:**
   - Truy cập [Render.com](https://render.com) và đăng nhập bằng tài khoản GitHub chứa repository `chatbox-realtime`.
2. **Tạo Web Service mới:**
   - Nhấn **New +** -> chọn **Web Service**.
   - Kết nối với repository GitHub của dự án.
3. **Cấu hình cơ bản:**
   - **Name:** `chatweb-backend` (hoặc tên tùy chọn).
   - **Region:** Singapore hoặc khu vực gần nhất.
   - **Root Directory:** `server` (rất quan trọng vì backend nằm trong thư mục con `server`).
   - **Runtime:** `Node`.
   - **Build Command:** `npm install`.
   - **Start Command:** `npm start`.
   - **Instance Type:** `Free`.
4. **Cấu hình biến môi trường (Environment Variables):**
   Thêm các biến môi trường sau trong tab **Environment**:
   - `NODE_ENV`: `production`
   - `MONGODB_URI`: Chuỗi kết nối MongoDB Atlas đã lấy ở Bước 1.
   - `JWT_SECRET`: Một chuỗi ngẫu nhiên, bí mật có độ dài tối thiểu 32 ký tự.
   - `CLIENT_URL`: URL frontend Vercel (ví dụ: `https://chatweb-client.vercel.app`).
   - `CLIENT_ORIGINS`: Giống `CLIENT_URL` (hoặc danh sách cách nhau bởi dấu phẩy nếu có nhiều domain).
   - `UPLOAD_DIR`: `./uploads`
5. **Kiểm tra Deployment:**
   - Render sẽ tự động build và chạy service.
   - Sau khi hoàn thành, Render cung cấp một domain HTTPS có dạng: `https://chatweb-backend.onrender.com`.
   - Kiểm tra endpoint sức khỏe hệ thống: `https://chatweb-backend.onrender.com/api/health`. Nếu trả về `{"status":"healthy", "database":{"status":"connected"}}` là backend đã hoạt động hoàn hảo.

---

## 4. BƯỚC 3: TRIỂN KHAI FRONTEND TRÊN VERCEL

1. **Đăng nhập Vercel:**
   - Truy cập [Vercel.com](https://vercel.com) và đăng nhập qua GitHub.
2. **Import Project:**
   - Nhấn **Add New...** -> **Project**.
   - Chọn repository `chatbox-realtime`.
3. **Cấu hình Build & Output Settings:**
   - **Framework Preset:** `Vite`.
   - **Root Directory:** Chọn `client` (rất quan trọng).
   - **Build Command:** `npm run build` (mặc định).
   - **Output Directory:** `dist` (mặc định).
4. **Cấu hình biến môi trường (Environment Variables):**
   Thêm biến môi trường cho client:
   - `VITE_API_URL`: URL backend Render kèm tiền tố `/api` (ví dụ: `https://chatweb-backend.onrender.com/api`).
   - `VITE_SOCKET_URL`: URL backend Render (ví dụ: `https://chatweb-backend.onrender.com`).
5. **Tạo file cấu hình chuyển hướng Vercel (SPA Routing):**
   Đảm bảo thư mục `client/` có file `vercel.json` để hỗ trợ React Router SPA reload trang không bị lỗi 404:
   ```json
   {
     "rewrites": [
       { "source": "/(.*)", "destination": "/index.html" }
     ]
   }
   ```
6. **Deploy:**
   - Nhấn **Deploy**. Vercel sẽ tự động build và xuất bản trang web.

---

## 5. BƯỚC 4: ĐỒNG BỘ HAI CHIỀU GIỮA FRONTEND & BACKEND

1. Sau khi Vercel deploy xong và cấp URL chính thức (ví dụ: `https://chatweb-xyz.vercel.app`):
2. Quay lại trang quản trị Render của backend -> mục **Environment**:
   - Cập nhật `CLIENT_URL` thành URL chính thức của Vercel: `https://chatweb-xyz.vercel.app`.
   - Cập nhật `CLIENT_ORIGINS` tương ứng.
3. Render sẽ tự động redeploy để áp dụng CORS chính xác cho domain Vercel.

---

## 6. QUY TRÌNH KIỂM CHỨNG SAU TRIỂN KHAI (VERIFICATION PROCEDURES)

Sau khi deploy xong, thực hiện kiểm tra tuần tự 8 bước:

1. **Health Check:** Truy cập `https://<backend-domain>/api/health` đảm bảo database `connected`.
2. **Đăng ký tài khoản mới:** Tạo 2 tài khoản thử nghiệm trên Vercel: User A và User B.
3. **Đăng nhập & Lưu phiên:** Đăng nhập thành công, F5 lại trang để xác minh HttpOnly Cookie/Session giữ nguyên.
4. **Tìm kiếm & Kết bạn:** Tìm kiếm User B, gửi lời mời kết bạn; User B nhận lời mời real-time và chấp nhận.
5. **Nhắn tin thời gian thực:** Mở 2 trình duyệt độc lập hoặc 1 máy tính + 1 điện thoại; gửi tin nhắn văn bản, emoji, hình ảnh; kiểm tra tin nhắn hiển thị tức thì không cần tải lại trang.
6. **Nhóm chat:** Tạo nhóm gồm cả User A và B; thêm thành viên, đổi tên nhóm; xác minh preview tin nhắn cuối cùng hoạt động chuẩn.
7. **Cuộc gọi WebRTC:** Thử nghiệm gọi thoại/video giữa 2 tài khoản; kiểm tra tín hiệu chuông, chấp nhận cuộc gọi, bật/tắt mic/camera và lưu lịch sử cuộc gọi chuẩn xác.
8. **Chặn người dùng:** Thử tính năng chặn; xác minh không thể nhắn tin hoặc gọi khi đang bị chặn.

---

## 7. CHIẾN LƯỢC DỰ PHÒNG & XỬ LÝ SỰ CỐ (TROUBLESHOOTING & ROLLBACK)

| Hiện tượng | Nguyên nhân có thể | Cách xử lý |
| :--- | :--- | :--- |
| **Lỗi CORS khi gọi API** | `CLIENT_URL` trên Render chưa khớp với domain trên Vercel. | Kiểm tra lại biến `CLIENT_URL` và `CLIENT_ORIGINS` trên Render, đảm bảo không thừa dấu gạch chéo `/` ở cuối. |
| **Backend không kết nối được MongoDB Atlas** | Sai mật khẩu hoặc chưa mở IP Whitelist. | Kiểm tra mục **Network Access** trên MongoDB Atlas, đảm bảo có `0.0.0.0/0`. Kiểm tra mật khẩu database user không bị mã hóa sai ký tự đặc biệt. |
| **Render Free Tier bị Sleep (Cold Start)** | Render gói miễn phí sẽ ngủ sau 15 phút không có request. | Lần đầu truy cập sau khi ngủ sẽ mất 30-50 giây để khởi động lại. Đây là đặc tính bình thường của Render Free. |
| **Vercel bị lỗi 404 khi F5 trên trang con** | Thiếu cấu hình rewrite SPA. | Đảm bảo file `client/vercel.json` đã được đẩy lên Git. |
| **Cuộc gọi WebRTC không kết nối được qua mạng 4G/khác mạng** | STUN không xuyên qua được Symmetric NAT. | Đây là giới hạn đã được tài liệu hóa của giải pháp STUN-only không dùng TURN server có phí. Cuộc gọi kết nối tốt trên cùng mạng Wi-Fi hoặc mạng NAT thông thường. |

