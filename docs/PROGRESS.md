# Nhật Ký Tiến Độ Dự Án (PROGRESS.md)

Dự án: **ChatWeb - Ứng dụng nhắn tin web thời gian thực**  
Môn học: Cơ sở dữ liệu phi quan hệ (NoSQL)  
Số lượng thành viên: 2 sinh viên  

---

## Giai đoạn 1: Khởi tạo kiến trúc & Kiểm tra hạ tầng (Đã Hoàn Thành)

- [x] **Kiểm tra môi trường thực tế**:
  - Hệ điều hành: Windows 11 Home 64-bit.
  - Node.js: `v22.12.0`, npm: `10.9.0`, Git: `2.44.0`.
  - Cổng mạng `27017`, `5000`, `5173` ban đầu đều trống.
- [x] **Cài đặt & Kích hoạt MongoDB Local**:
  - Cài đặt thành công MongoDB Community Server 9.0 dưới dạng Windows Service `MongoDB`.
  - Cài đặt công cụ giao diện đồ họa **MongoDB Compass**.
  - Cài đặt **MongoDB Shell (`mongosh`)**.
  - Kiểm tra lệnh ping: `mongosh --eval "db.adminCommand({ ping: 1 })"` trả về `{ ok: 1 }`.
- [x] **Cấu trúc Monorepo tối ưu**:
  - `client/`: React 19 + Vite 8 + Tailwind CSS 4 + React Router 7 + Axios + Socket.IO-client + Lucide Icons.
  - `server/`: Node.js + Express + Mongoose + Socket.IO + Helmet + CORS + Cookie-parser + Express-rate-limit + Nodemon.
  - `docs/`: Chứa `SETUP.md` và `PROGRESS.md`.
  - `.gitignore`: Bảo vệ toàn diện, không commit secret `.env` và thư mục `node_modules`.

---

## Giai đoạn 2: Database NoSQL, Authentication & REST API (Đã Hoàn Thành)

- [x] **Thiết kế Database NoSQL Mongoose Schemas**:
  - **`User` Schema**: `username` (unique), `email` (unique), `passwordHash` (`select: false`), `displayName`, `avatarUrl`, `bio`, `lastSeen`, `createdAt`, `updatedAt`.
  - **`Conversation` Schema**: `type` (`private`/`group`), `name`, `avatarUrl`, `members`, `admins`, `lastMessageId`, `lastMessageAt`, `createdBy`, `privateKey` (unique sparse index chống tạo trùng cặp user 1-1).
  - **`Message` Schema**: `conversationId`, `senderId`, `content`, `type`, `attachments` (metadata URL, size, mimeType - không lưu binary vào DB), `replyTo`, `reactions`, `readBy`, `editedAt`, `deletedForEveryoneAt`, `clientTempId` (Idempotency key chống lưu trùng khi retry).
  - **Indexes tối ưu**:
    - `{ conversationId: 1, createdAt: -1 }`: Cho Cursor Pagination siêu tốc.
    - `{ conversationId: 1, senderId: 1, clientTempId: 1 }`: Cho cơ chế chống gửi trùng lặp.
    - `{ privateKey: 1 }`: Chống trùng lặp đoạn chat 1-1 ở tầng Database.
    - `{ conversationId: 1, 'readBy.userId': 1 }`: Tối ưu hóa đếm tin chưa đọc và cập nhật đã xem.
- [x] **Authentication & Bảo Mật Hoàn Chỉnh**:
  - `POST /api/auth/register`: Validate dữ liệu, mã hóa mật khẩu bằng `bcryptjs`, kiểm tra trùng lặp email/username, phát hành HTTP-only cookie.
  - `POST /api/auth/login`: Hỗ trợ đăng nhập bằng username hoặc email, so khớp mật khẩu bcrypt, phát hành HTTP-only cookie.
  - `POST /api/auth/logout`: Xóa HTTP-only cookie.
  - `GET /api/auth/me`: Trả thông tin người dùng đang đăng nhập (tuyệt đối không lộ `passwordHash`).
  - Rate limiting riêng cho nhóm route Auth chống Brute-force.
  - Middleware bảo vệ `protect` xác thực qua HTTP-only cookie và Authorization Bearer.
- [x] **RESTful API Đầy Đủ**:
  - **Users API**: `GET /api/users/search`, `GET /api/users/:id`, `PATCH /api/users/me`.
  - **Conversations API**: `POST /api/conversations/private`, `POST /api/conversations/group`, `GET /api/conversations`, `GET /api/conversations/:id`, `PATCH /api/conversations/:id`, `POST /api/conversations/:id/members`, `DELETE /api/conversations/:id/members/:userId`, `POST /api/conversations/:id/read`.
  - **Messages API**: `GET /api/conversations/:id/messages` (Cursor Pagination), `POST /api/conversations/:id/messages`, `PATCH /api/messages/:id`, `DELETE /api/messages/:id`.
- [x] **Kiểm thử Tích hợp Tự động (Automated Test Suite)**:
  - `server/test/api.test.js`: **33/33 PASS**.

---

## Giai đoạn 3: Tính Năng Chat Real-Time Socket.IO (Đã Hoàn Thành)

- [x] **Socket.IO Server Khởi tạo & Bảo mật**:
  - Tích hợp Socket.IO dùng chung HTTP server với Express 4.
  - Middleware xác thực Socket Connection trích xuất JWT Token an toàn từ HTTP-only Cookie hoặc Authorization header.
  - Tự động từ chối kết nối không token (401 Reject).
  - Tự động join room cá nhân theo `user:${userId}`.
- [x] **Quản lý Room & Phân quyền**:
  - `conversation:join`: Kiểm tra authorization thành viên.
  - `conversation:leave`: Rời room khi chuyển cuộc trò chuyện.
  - Không tin tưởng `senderId` client gửi lên, luôn gán bằng `socket.user._id`.
- [x] **Hệ thống Sự Kiện Real-Time**:
  - `message:send`, `message:new`, `conversation:updated`, `message:edit`, `message:updated`, `message:delete`, `message:deleted`.
- [x] **Độ tin cậy (Reliability)**:
  - Idempotency key `clientTempId` chống lưu trùng khi retry.
  - Tự động đồng bộ tin nhắn sau khi Socket reconnect.
- [x] **Kiểm thử Socket.IO Tự động**:
  - `server/test/socket.test.js`: **24/24 PASS**.

---

## Giai đoạn 4: Thiết lập Docker Compose cho MongoDB (Đã Hoàn Thành)

- [x] **Kiểm tra Docker Desktop**: Docker Engine `28.3.3`, Compose `v2.40.3-desktop.1`.
- [x] **Sao lưu an toàn dữ liệu MongoDB Local**:
  - Lưu vào `backups/backup_local_2026-11-04_15-18-09/data_dump.json` (14 documents gồm Users, Conversations, Messages).
- [x] **Tạo file `compose.yaml`**:
  - Image `mongo:8.0`. Container: `chatweb-mongodb`.
  - Ánh xạ cổng host `27018:27017` (tránh xung đột với MongoDB local chạy trên port `27017`).
  - Named Volume `chatweb_mongo_data` đảm bảo lưu trữ dữ liệu bền vững.
- [x] **Phục hồi dữ liệu sang Docker MongoDB**:
  - Script tự động `server/scripts/restore-data.js` phục hồi đầy đủ 14 documents.
- [x] **Cập nhật tài liệu cấu hình**:
  - Cập nhật `compose.yaml`, `.env.example`, `server/.env`, `docs/SETUP.md`.

---

## Giai đoạn 5: Advanced Chat Features - Level 2 (Prompt 3A - Đã Hoàn Thành)

- [x] **1. Group Chat Hoàn Thiện**:
  - Tạo nhóm với tên và nhiều thành viên (`POST /api/conversations/group`).
  - Hiển thị danh sách thành viên trong nhóm, huy hiệu Quản trị viên (Admin) và Thành viên.
  - Admin có quyền thêm thành viên mới (`POST /api/conversations/:id/members`) và kick thành viên (`DELETE /api/conversations/:id/members/:userId`).
  - Thành viên thường bị từ chối quyền thêm/xóa người khác (403 Forbidden).
  - Thành viên tự do rời nhóm bất cứ lúc nào.
  - Phát sự kiện Socket real-time: `group:member-added`, `group:member-removed`, `group:removed-you`, `conversation:new`, `conversation:updated`.
- [x] **2. Online / Offline Status & Multi-Tab Tracking**:
  - Quản lý trạng thái trực tuyến đa tab qua in-memory `Map<userId, Set<socketId>>`.
  - Khi mở tab đầu tiên: broadcast `user:status` (`isOnline: true`).
  - Khi mở thêm nhiều tab: duy trì kết nối mượt mà, không phát lặp sự kiện thừa.
  - Khi đóng tab cuối cùng: chỉ khi toàn bộ socket của user đã ngắt kết nối thì mới chuyển sang Offline.
  - Ghi nhận `lastSeen = new Date()` vào MongoDB đúng 1 lần duy nhất khi offline hoàn toàn (tuyệt đối không ghi đĩa định kỳ gây quá tải).
  - Gửi danh sách toàn bộ người dùng đang online qua sự kiện `users:online`.
  - Hiển thị chấm xanh trực tuyến và thời gian hoạt động gần nhất trên Sidebar và Header.
- [x] **3. Typing Indicator (Thời gian thực)**:
  - Sự kiện `typing:start` và `typing:stop`, phát tới các client khác qua `typing:update`.
  - Hỗ trợ cho cả hội thoại cá nhân 1-1 và trò chuyện nhóm.
  - Tự động debounce và tắt sau 2.5 giây không gõ phím.
  - Trạng thái hoàn toàn lưu in-memory, **không ghi dữ liệu vào MongoDB**.
- [x] **4. Read Receipts & Unread Badges**:
  - Endpoint `POST /api/conversations/:id/read` và sự kiện Socket `message:read`.
  - Cập nhật mảng `readBy: [{ userId, readAt }]` của các tin nhắn trong cuộc trò chuyện.
  - Sử dụng MongoDB Aggregation tối ưu hóa truy vấn đếm số tin nhắn chưa đọc `unreadCount` cho mỗi cuộc trò chuyện.
  - Hiển thị huy hiệu số tin chưa đọc (Unread badge) trên Sidebar.
  - Đánh dấu đã đọc tức thì khi người dùng mở cuộc trò chuyện.
  - Hiển thị trạng thái tin nhắn trực quan: 1 dấu kiểm `✓` (Đã gửi) và 2 dấu kiểm xanh `✓✓` (Đã xem).
- [x] **5. User Profile Real-time Sync**:
  - `PATCH /api/users/me` cập nhật displayName, avatarUrl, bio.
  - Phát sóng sự kiện `user:profile-updated` tới tất cả các client đang kết nối để cập nhật tên và avatar hiển thị ngay lập tức mà không cần reload trang.
- [x] **6. Image & Emoji Pickers (Local Uploads)**:
  - Cài đặt `multer` lưu trữ đĩa cứng cục bộ tại thư mục `server/uploads/images/`.
  - Bộ lọc MIME Type an toàn: `image/jpeg`, `image/png`, `image/webp`, `image/gif`.
  - Giới hạn dung lượng tải lên tối đa 5MB.
  - Express phục vụ tệp tĩnh qua endpoint `/uploads/images/:filename`.
  - Không lưu binary vào MongoDB, chỉ lưu URL và metadata.
  - Preview thumbnail ảnh trước khi gửi kèm nút hủy.
  - Hộp thoại chọn Emoji nhẹ nhàng, trực quan với các danh mục cảm xúc phổ biến.
  - Tính năng Lightbox xem ảnh kích thước đầy đủ và nút tải ảnh về máy.
- [x] **7. UI/UX & Reliability**:
  - Giao diện Dark theme cao cấp, tinh chỉnh bằng Tailwind CSS 4.
  - Toast notifications nổi bật hiển thị các hành động thêm/xóa thành viên, gửi ảnh, lỗi mạng.
  - Hỗ trợ đầy đủ Desktop và Responsive Mobile navigation (Back button, drawer).
- [x] **8. Kiểm thử Tự động Cấp độ 2 (Level 2 Test Suite)**:
  - File test: `server/test/advanced-chat.test.js`.
  - Kết quả: **25/25 PASS (100% Thành công)**.
  - **Tổng kết kiểm thử toàn hệ thống: 82/82 PASS**.
    - REST API Tests: 33 PASS
    - Socket.IO 1-1 Tests: 24 PASS
    - Advanced Level 2 Tests: 25 PASS
