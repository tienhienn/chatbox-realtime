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
- [x] **Authentication & Bảo Mật Hoàn Chỉnh**:
  - `POST /api/auth/register`: Validate dữ liệu, mã hóa mật khẩu bằng `bcryptjs`, kiểm tra trùng lặp email/username, phát hành HTTP-only cookie.
  - `POST /api/auth/login`: Hỗ trợ đăng nhập bằng username hoặc email, so khớp mật khẩu bcrypt, phát hành HTTP-only cookie.
  - `POST /api/auth/logout`: Xóa HTTP-only cookie.
  - `GET /api/auth/me`: Trả thông tin người dùng đang đăng nhập (tuyệt đối không lộ `passwordHash`).
  - Rate limiting riêng cho nhóm route Auth chống Brute-force.
  - Middleware bảo vệ `protect` xác thực qua HTTP-only cookie và Authorization Bearer.
- [x] **RESTful API Đầy Đủ**:
  - **Users API**:
    - `GET /api/users/search`: Tìm kiếm người dùng theo từ khóa, loại trừ chính mình.
    - `GET /api/users/:id`: Lấy chi tiết thông tin hồ sơ người dùng.
    - `PATCH /api/users/me`: Cập nhật `displayName`, `bio`, `avatarUrl`.
  - **Conversations API**:
    - `POST /api/conversations/private`: Tạo chat 1-1 (hoặc trả về đoạn chat có sẵn nếu đã tồn tại).
    - `POST /api/conversations/group`: Tạo nhóm chat với nhiều thành viên và phân quyền admin.
    - `GET /api/conversations`: Lấy danh sách hội thoại của người dùng, sắp xếp theo tin nhắn mới nhất.
    - `GET /api/conversations/:id`: Kiểm tra quyền thành viên (403 nếu người ngoài cố tình truy cập).
    - `PATCH /api/conversations/:id`: Cập nhật tên nhóm, ảnh đại diện nhóm (kiểm tra quyền Admin).
    - `POST /api/conversations/:id/members`: Thêm thành viên vào nhóm.
    - `DELETE /api/conversations/:id/members/:userId`: Rời nhóm hoặc Admin xóa thành viên.
  - **Messages API**:
    - `GET /api/conversations/:id/messages`: Lấy tin nhắn theo **Cursor Pagination** (`limit`, `cursor`, `direction`), phân quyền chỉ thành viên mới được đọc.
    - `POST /api/conversations/:id/messages`: Gửi tin nhắn mới kèm trích dẫn trả lời `replyTo`, cơ chế chống gửi trùng `clientTempId`, cập nhật `lastMessageAt` cho Conversation.
    - `PATCH /api/messages/:id`: Chỉnh sửa tin nhắn (chỉ người gửi mới được sửa, đánh dấu `editedAt`).
    - `DELETE /api/messages/:id`: Thu hồi tin nhắn cho mọi người (Soft delete: `deletedForEveryoneAt`).
- [x] **Giao diện Frontend Toàn Diện**:
  - `AuthContext`: Quản lý phiên làm việc tự động qua HTTP-only cookie, không lưu token vào `localStorage`.
  - `ProtectedRoute` & `PublicOnlyRoute`: Bảo vệ các trang nhạy cảm và điều hướng thông minh.
  - Trang `/login`: Đăng nhập mượt mà với validation và hiển thị lỗi trực quan.
  - Trang `/register`: Đăng ký tài khoản đầy đủ trường.
  - Trang `/profile`: Xem và cập nhật thông tin hồ sơ cá nhân, đổi tên, avatar và bio.
  - Trang `/` (Chat Layout Hiện Đại):
    - Sidebar: Danh sách các đoạn chat, avatar, tin nhắn cuối, thời gian, menu quản trị.
    - Tìm kiếm bạn bè toàn hệ thống và tạo phòng chat 1-1 tức thời.
    - Modal tạo nhóm trò chuyện mới với tính năng chọn nhiều thành viên.
    - Chat Area: Xem lịch sử tin nhắn, nút "Tải tin nhắn cũ hơn" (Cursor Pagination), phân biệt bong bóng chat của mình/người khác, menu thao tác Reply, Sửa, Thu hồi tin nhắn.
- [x] **Kiểm thử Tích hợp Tự động (Automated Test Suite)**:
  - Viết bộ test `server/test/api.test.js` bao quát 33 ca kiểm thử:
    - Register, Login, Logout, Cookie, Token.
    - Duplicate email, Duplicate username, Invalid credentials.
    - Authorization checks (401 không token, 403 người ngoài xem chat/gửi tin).
    - Conversation CRUD, Group CRUD, Private Duplicate Prevention.
    - Message CRUD, Edit, Soft Delete, Idempotency retry với clientTempId.
    - Cursor Pagination (hasMore, nextCursor, tải trang tiếp theo).
  - Kết quả: **33/33 PASS (100% Thành công)**.
- [x] **Tài liệu Kỹ thuật**:
  - `docs/DATABASE.md`: Chi tiết 3 collections, sơ đồ Mermaid ERD, các indexes, lý giải vì sao dùng Reference thay vì Embedding, ví dụ truy vấn và Aggregation pipelines.

---

## Giai đoạn 3: Tính năng Tin nhắn & Phòng chat Real-time Socket.IO (Kế hoạch tiếp theo)

- [ ] Thiết lập Socket.IO Events: `join_room`, `send_message`, `receive_message`, `typing_indicator`.
- [ ] Đồng bộ hóa trạng thái Online/Offline theo thời gian thực của người dùng.
- [ ] Real-time updates: Hiển thị ngay tin nhắn mới tới các thành viên trong phòng chat mà không cần reload trang.
- [ ] Real-time typing status: Hiển thị hiệu ứng "... đang nhập tin nhắn".
- [ ] Real-time edit & recall: Đồng bộ sự kiện chỉnh sửa hoặc thu hồi tin nhắn tức thời tới tất cả người tham gia.

---

## Giai đoạn 4: Tối ưu hóa & Hoàn thiện Đồ án

- [ ] Upload tệp đính kèm / hình ảnh qua Cloud Storage (Cloudinary / S3) hoặc local static uploads.
- [ ] Trình diễn dữ liệu đồ thị trên MongoDB Compass để phục vụ báo cáo hội đồng.
- [ ] Soạn slide thuyết trình và hoàn thiện báo cáo môn học.
