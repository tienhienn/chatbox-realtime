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
  - `docs/`: Chứa `SETUP.md`, `PROGRESS.md`, `DATABASE.md`, `SOCKET_EVENTS.md`, `TESTING.md`.
  - `.gitignore`: Bảo vệ toàn diện, không commit secret `.env` và thư mục `node_modules`.

---

## Giai đoạn 2: Database NoSQL, Authentication & REST API (Đã Hoàn Thành)

- [x] **Thiết kế Database NoSQL Mongoose Schemas**:
  - **`User` Schema**: `username` (unique), `email` (unique), `passwordHash` (`select: false`), `displayName`, `avatarUrl`, `bio`, `lastSeen`, `createdAt`, `updatedAt`.
  - **`Conversation` Schema**: `type` (`private`/`group`), `name`, `avatarUrl`, `members`, `admins`, `lastMessageId`, `lastMessageAt`, `createdBy`, `privateKey` (unique sparse index chống tạo trùng cặp user 1-1).
  - **`Message` Schema**: `conversationId`, `senderId`, `content`, `type`, `attachments` (metadata URL, size, mimeType - không lưu binary vào DB), `replyTo`, `reactions`, `readBy`, `editedAt`, `deletedForEveryoneAt`, `deletedForUsers`, `clientTempId` (Idempotency key chống lưu trùng khi retry).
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
- [x] **2. Online / Offline Status & Multi-Tab Tracking**:
  - Quản lý trạng thái trực tuyến đa tab qua in-memory `Map<userId, Set<socketId>>`.
  - Ghi nhận `lastSeen = new Date()` vào MongoDB đúng 1 lần duy nhất khi offline hoàn toàn.
  - Hiển thị chấm xanh trực tuyến và thời gian hoạt động gần nhất trên Sidebar và Header.
- [x] **3. Typing Indicator (Thời gian thực)**:
  - Sự kiện `typing:start` và `typing:stop`, phát tới các client khác qua `typing:update`.
  - Hoàn toàn xử lý in-memory, **không ghi dữ liệu vào MongoDB**.
- [x] **4. Read Receipts & Unread Badges**:
  - Endpoint `POST /api/conversations/:id/read` và sự kiện Socket `message:read`.
  - Cập nhật mảng `readBy: [{ userId, readAt }]` của các tin nhắn trong cuộc trò chuyện.
  - Hiển thị huy hiệu số tin chưa đọc (Unread badge) trên Sidebar bằng MongoDB Aggregation.
- [x] **5. User Profile Real-time Sync**:
  - `PATCH /api/users/me` cập nhật displayName, avatarUrl, bio.
  - Phát sóng sự kiện `user:profile-updated` tức thì.
- [x] **6. Image & Emoji Pickers (Local Uploads)**:
  - Cài đặt `multer` lưu trữ đĩa cứng cục bộ tại thư mục `server/uploads/images/`.
  - Giới hạn dung lượng tải lên tối đa 5MB.
- [x] **7. Kiểm thử Tự động Cấp độ 2 (Level 2 Test Suite)**:
  - `server/test/advanced-chat.test.js`: **26/26 PASS**.

---

## Giai đoạn 6: Advanced Messaging Features - Level 3 (Prompt 3B - Đã Hoàn Thành)

- [x] **1. Feature 1: Trả Lời Tin Nhắn (Reply Message)**:
  - Thanh xem trước trích dẫn (Quote preview) nổi bật phía trên khung nhập tin nhắn.
  - Bấm vào trích dẫn sẽ cuộn mượt mà (smooth scroll) và highlight tin nhắn gốc.
  - Xử lý trực quan khi tin nhắn gốc đã bị thu hồi: hiển thị "Tin nhắn đã được thu hồi".
  - Validation chặt chẽ ở Backend: tin nhắn reply phải thuộc cùng conversation, từ chối reply tin nhắn đã bị thu hồi.
  - Real-time broadcast sự kiện `message:new` kèm populated `replyTo` (nội dung, người gửi, attachments).
- [x] **2. Feature 2: Thả Biểu Cảm Tin Nhắn (Message Reactions)**:
  - Hỗ trợ 6 biểu cảm chuẩn: ❤️, 👍, 😂, 😮, 😢, 😡.
  - Mỗi người dùng chỉ có tối đa 1 biểu cảm duy nhất trên 1 tin nhắn tại một thời điểm.
  - Thả biểu cảm khác: tự động cập nhật biểu cảm mới. Bấm lại cùng biểu cảm: hủy/xóa biểu cảm (toggle off).
  - Không cho phép thả biểu cảm vào tin nhắn đã bị thu hồi.
  - Cập nhật nguyên tử (Atomic Update) trên MongoDB bằng `$pull` rồi `$push`.
  - Đồng bộ real-time tức thời qua sự kiện `message:reaction`.
- [x] **3. Feature 3: Thu Hồi Tin Nhắn & Xóa Ở Phía Tôi (Recall vs. Delete for me)**:
  - **Thu hồi cho mọi người (Recall)**:
    - Chỉ người gửi tin nhắn mới có quyền thu hồi.
    - Soft delete trên MongoDB: cập nhật `deletedForEveryoneAt = new Date()`, làm mờ nội dung thành "Tin nhắn đã được thu hồi", xóa danh sách attachments.
    - Broadcast tức thời sự kiện `message:recalled` và `message:deleted` tới toàn bộ thành viên trong phòng.
  - **Xóa chỉ ở phía tôi (Delete for me)**:
    - Bất kỳ thành viên nào cũng có quyền ẩn tin nhắn phía cá nhân mình.
    - Thêm `userId` vào mảng `deletedForUsers: [ObjectId]` trên MongoDB document.
    - **Document không bị xóa khỏi MongoDB**, các thành viên khác vẫn xem được bình thường.
    - Các truy vấn lấy tin nhắn (`getMessages`) và tìm kiếm (`searchMessages`) tự động lọc `{ deletedForUsers: { $ne: req.user._id } }`.
    - Phát sự kiện `message:deleted-for-me` tới room cá nhân `user:${userId}` để đồng bộ ẩn trên mọi tab của người đó.
- [x] **4. Feature 4: Gửi Tệp Đính Kèm (File Attachments)**:
  - Upload tệp lên đĩa cứng cục bộ tại `server/uploads/files/` qua `multer`.
  - Giới hạn dung lượng tối đa 25MB.
  - Bộ lọc bảo mật nghiêm ngặt chặn toàn bộ tệp thực thi / script nguy hiểm (`.exe`, `.bat`, `.cmd`, `.sh`, `.php`, `.js`, v.v.).
  - Phục vụ tệp tĩnh qua Express: `/uploads/files/:filename`.
  - Thẻ hiển thị tệp đính kèm với tên file, định dạng dung lượng thân thiện (KB, MB) và nút tải về trực tiếp.
- [x] **5. Feature 5: Tìm Kiếm Tin Nhắn Trong Hội Thoại (Search Messages)**:
  - Endpoint REST API: `GET /api/conversations/:id/messages/search?q=...&page=...&limit=...`.
  - Phân quyền: chỉ thành viên cuộc trò chuyện mới có quyền tìm kiếm.
  - Tự động loại trừ các tin nhắn đã thu hồi và các tin nhắn đã bị xóa ở phía người dùng đó.
  - Thoát ký tự đặc biệt an toàn (Safe Regex Escaping) chống tấn công NoSQL Injection / ReDoS.
  - Giao diện ngăn tìm kiếm (Search Drawer) trực quan với danh sách kết quả phân trang, nhấp chuột để cuộn ngay tới tin nhắn khớp từ khóa.
- [x] **6. Feature 6: Đồng Bộ Huy Hiệu Tin Chưa Đọc (Unread Notifications)**:
  - Hiển thị huy hiệu số tin chưa đọc trên Sidebar cho từng cuộc trò chuyện.
  - Tự động xóa huy hiệu và đánh dấu đã đọc khi người dùng mở cuộc trò chuyện (`POST /api/conversations/:id/read`).
  - Đồng bộ đa tab: khi đọc tin nhắn ở tab 1, tab 2 tự động xóa unread badge mà không cần tải lại trang.
- [x] **7. Cách Ly Test Database & Dọn Dẹp Tự Động (Data Isolation & Safe Cleanup)**:
  - Kiểm thử tự động chạy trên `chatweb_test_db`, cách ly 100% khỏi `chatweb_db`.
  - Kiểm tra điều kiện ngặt nghèo trước khi xóa: `NODE_ENV === 'test'` và `db === 'chatweb_test_db'`.
  - Tự động dọn dẹp toàn bộ dữ liệu test sau khi chạy xong.
- [x] **8. Kiểm Thử Toàn Diện Hệ Thống (Full Regression Test Suite)**:
  - `server/test/level3-messaging.test.js`: **44/44 PASS**.
  - **TỔNG KẾT KIỂM THỬ: 127/127 PASS (100% THÀNH CÔNG)**:
    - REST API Tests: 33 PASS
    - Socket.IO 1-1 Tests: 24 PASS
    - Advanced Level 2 Tests: 26 PASS
    - Advanced Level 3 Tests: 44 PASS


---

## Giai đoạn 7: Thiết kế lại UI/UX Cao Cấp & Khắc Phục Phương Tiện (Branch `feature/ui-refresh-vietnamese`)

- [x] **Checkpoint A — Foundation (Nền tảng Thiết kế & Chủ đề)**:
  - Thiết lập hệ thống CSS Variables / Design Tokens chuẩn hóa cho chế độ Sáng (`#F5F9FF`, `#3B82F6`, `#2563EB`, `#DBEAFE`, `#FFFFFF`, `#172554`, `#64748B`, `#E2E8F0`) và chế độ Tối (`#0B1220`, `#111C30`, `#1E293B`, `#60A5FA`, `#F1F5F9`, `#94A3B8`).
  - Xây dựng `ThemeContext` và `ThemeSwitcher` hỗ trợ 3 chế độ: Sáng (`light`), Tối (`dark`) và Theo hệ thống (`system`), lưu trữ bền vững trong `localStorage` và chống nhấp nháy giao diện khi tải trang.
  - Xây dựng các component dùng chung: `Avatar`, `ConfirmDialog`, và bộ tiện ích `formatters.js` (`resolveMediaUrl`, `isImageAttachment`, định dạng ngày giờ tiếng Việt tự nhiên).
  - Bổ sung proxy `/uploads` trong `vite.config.js`.

- [x] **Checkpoint B — Main Chat Redesign (`ChatApp.jsx`)**:
  - Thiết kế lại toàn bộ bố cục 2 cột hiện đại (Sidebar 340px + Khung hội thoại chính) theo bảng màu **Premium Light Blue & White** và **Dark Mode**.
  - Bổ sung bộ lọc nhanh cuộc trò chuyện (`Tất cả`, `Chưa đọc`, `Nhóm`), thanh tìm kiếm hội thoại và trạng thái kết nối thời gian thực.
  - Nhóm các tin nhắn liên tiếp của cùng một người gửi trong khoảng 5 phút, hiển thị nhãn phân tách ngày (`Hôm nay`, `Hôm qua`, ngày tháng tiếng Việt).
  - Thiết kế lại thanh hành động tin nhắn (Reaction 6 biểu cảm, Trả lời, Chỉnh sửa, Thu hồi với mọi người, Xóa ở phía tôi) và hộp thoại xác nhận `ConfirmDialog` hỗ trợ phím `Escape`.
- [x] **Checkpoint C — Media Fixes (Khắc phục tải ảnh đại diện & Hiển thị ảnh/tệp tin)**:
  - **Trang Hồ sơ cá nhân (`Profile.jsx`)**: Thay thế hoàn toàn ô nhập URL thủ công bằng nút chọn tệp ảnh trực tiếp từ máy tính (`Chọn ảnh từ máy tính`), hỗ trợ xem trước ảnh (preview) ngay lập tức trước khi lưu, kiểm tra định dạng (`JPG`, `PNG`, `WEBP`, `GIF`) và dung lượng tối đa `5MB`, kèm thanh tiến trình tải lên và đồng bộ avatar thời gian thực.
  - **Hiển thị ảnh trong tin nhắn**: Tự động nhận diện tệp ảnh thông qua `isImageAttachment` và chuẩn hóa đường dẫn qua `resolveMediaUrl` + proxy `/uploads`, hiển thị ảnh thu nhỏ sắc nét ngay trong bong bóng chat kèm khung xem ảnh phóng to toàn màn hình (**Lightbox**) và nút tải xuống.
  - **Bảo mật Backend cho tệp tải lên (`server/src/middleware/upload.js`, `upload.controller.js`)**: Kiểm tra chữ ký nhị phân thực tế (**Magic Bytes**) cho `JPEG`, `PNG`, `GIF`, `WEBP`, chặn tệp thực thi giả mạo (`MZ`, `ELF`, `#!`) và bổ sung middleware `protectUploadedFiles` kiểm tra quyền thành viên cuộc trò chuyện đối với tệp đính kèm riêng tư.
- [x] **Checkpoint D — Secondary Screens & Polish (`Login.jsx`, `Register.jsx`, `Home.jsx`, `StatusCard.jsx`)**:
  - Đồng bộ thiết kế giao diện Đăng nhập, Đăng ký, Trang chủ & Trạng thái hệ thống với hệ thống Design Tokens và `ThemeSwitcher`.
  - Chuẩn hóa 100% văn bản giao diện sang tiếng Việt tự nhiên (Sentence case), hỗ trợ điều hướng bàn phím và `@media (prefers-reduced-motion: reduce)`.
- [x] **Checkpoint E — Validation & Automated Testing**:
  - Production build (`npm --prefix client run build`): **PASS** (`582ms`, `0 errors`).
  - Bộ kiểm thử tự động toàn diện (**131/131 PASS** trên `chatweb_test_db`, bảo toàn nguyên vẹn dữ liệu người dùng thật trên `chatweb_db`):
    - `server/test/api.test.js`: **33/33 PASS**
    - `server/test/socket.test.js`: **24/24 PASS**
    - `server/test/advanced-chat.test.js`: **26/26 PASS**
    - `server/test/level3-messaging.test.js`: **48/48 PASS** (bao gồm kiểm thử chặn ảnh giả mạo Magic Bytes và phân quyền truy cập tệp đính kèm riêng tư).
