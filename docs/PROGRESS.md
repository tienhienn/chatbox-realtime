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

---

## Giai đoạn 8: Quản lý nhóm, Khắc phục lỗi & Cuộc gọi WebRTC (Branch `feature/group-management-and-calls`)

- [x] **Trạng thái phục hồi sau phiên làm việc bị ngắt quãng (Interrupted Session Recovery)**:
  - Kiểm tra toàn vẹn Git branch `feature/group-management-and-calls`, bảo toàn 100% dữ liệu `chatweb_db`.
  - Kiểm tra cú pháp và khả năng đóng gói Frontend: `npm --prefix client run build` **PASS** (`1.00s`, `0 errors`).
  - Kiểm tra toàn bộ 4 bộ test tự động Backend: **131/131 PASS** (API: 33, Socket: 24, Level 2: 26, Level 3: 48).
- [x] **Các thành phần Backend & Database đã hoàn thiện**:
  - `User.js` & `user.controller.js`: Bổ sung `blockedUsers` schema, endpoint `GET /api/users/blocked`, `POST /api/users/:id/block`, `DELETE /api/users/:id/block`, hàm `checkBlockBetweenUsers` kiểm tra chặn hai chiều và sự kiện Socket `user:block-updated`.
  - `Conversation.js` & `conversation.controller.js`:
    - Bổ sung `mutedBy` và `clientRequestId` (Idempotency key) kèm index `{ createdBy: 1, clientRequestId: 1 }` chống tạo trùng nhóm khi double-click hoặc retry.
    - Endpoints `POST /api/conversations/:id/mute` và `DELETE /api/conversations/:id/mute`.
    - Endpoint `GET /api/conversations/:id/attachments?type=image|file&page=1&limit=12` phục vụ xem lại kho ảnh/tệp tin đã chia sẻ theo phân trang.
    - Cập nhật đổi tên nhóm và ảnh đại diện nhóm kèm broadcast tức thì.
  - `message.controller.js` & `socketHandler.js`:
    - Ngăn chặn gửi tin nhắn giữa các người dùng bị block trong hội thoại 1-1 (403 `BLOCKED_BY_ME` / `BLOCKED_BY_OTHER`).
    - Hoàn tất Socket.IO Signaling cho WebRTC 1-1: `call:start`, `call:accept`, `call:reject`, `call:ice-candidate`, `call:media-toggle`, `call:end` kèm cơ chế timeout (35s) và dọn dẹp phiên khi ngắt kết nối.
- [x] **Các component Frontend đã xây dựng**:
  - `client/src/components/GroupDetailsSidebar.jsx`: Thanh bên phải trượt ra hiển thị thông tin nhóm, quản lý thành viên (admin/member), đổi tên & avatar từ file máy tính, gallery ảnh với lightbox/download, danh sách tệp đính kèm và cài đặt thông báo/chặn.
  - `client/src/components/CallOverlay.jsx`: Giao diện cuộc gọi thoại/video WebRTC (popup cuộc gọi đến, toàn màn hình, cửa sổ thu nhỏ nổi, thời gian cuộc gọi, bật/tắt micro/camera, ngắt máy).
  - `chat.service.js` & `auth.service.js`: Bổ sung các hàm API cho mute, attachments, block/unblock, `clientRequestId`.
- [x] **Các hạng mục đã tích hợp hoàn tất vào `ChatApp.jsx`**:
  - **Checkpoint A: Khắc phục triệt để lỗi tạo nhóm trùng (Duplicate Group Creation)**:
    - Cơ chế Idempotency 3 lớp: Tạo `groupRequestIdRef.current` cho mỗi phiên mở modal, truyền `clientRequestId` sang REST API, backend kiểm tra và upsert/trả về nhóm hiện hữu nhờ unique index `{ createdBy: 1, clientRequestId: 1 }`.
    - Bảo vệ UI Form Submit: Chặn double-click với `if (creatingGroup) return;`, disable nút "Tạo nhóm" và hiển thị trạng thái đang xử lý.
    - Chống xung đột Race Condition: Lọc trùng `_id` trước khi chèn vào `setConversations` ở cả REST handler và Socket event `conversation:new`.
  - **Checkpoint B: Tinh chỉnh bố cục Thanh tiêu đề hội thoại (Chat Header Layout)**:
    - Bố cục flex 2 hàng/cột với `min-width: 0`, `truncate` tên nhóm/người dùng và `whitespace-nowrap` trạng thái online/offline, loại bỏ hoàn toàn tình trạng vỡ layout hoặc tràn màn hình trên mobile.
    - Nút bấm công cụ linh hoạt: Thu gọn văn bản trên màn hình nhỏ (`hidden sm:inline`), hiển thị huy hiệu `BellOff` khi cuộc trò chuyện bị tắt thông báo.
    - Hỗ trợ click vào avatar/tên hoặc nút "Thông tin" để mở bảng chi tiết cuộc trò chuyện.
  - **Checkpoint C: Tích hợp hoàn thiện Bảng chi tiết cuộc trò chuyện (`GroupDetailsSidebar.jsx`)**:
    - Hiển thị linh hoạt: Drawer trượt phủ mờ trên di động và Sidebar cố định cạnh phải (`lg:static lg:w-80 xl:w-96`) trên máy tính.
    - Đổi tên nhóm và thay đổi ảnh đại diện nhóm trực tiếp từ tệp máy tính (xem trước trước khi lưu).
    - Quản lý thành viên (chỉ định Admin, thêm bạn bè, xóa thành viên, rời khỏi nhóm).
    - Kho phương tiện & tệp tin đã chia sẻ: Xem ảnh thumbnail sắc nét, phóng to/thu nhỏ với Lightbox, tải xuống an toàn, phân trang tự động.
    - Bật/tắt thông báo cuộc trò chuyện (`conversation:mute-updated`).
    - Chặn/Bỏ chặn người dùng trong hội thoại 1-1 (`user:block-updated`), hiển thị banner cảnh báo và khóa khung soạn thảo khi bị chặn.
  - **Kiểm thử tự động hồi quy & tính năng mới**:
    - Frontend build: `npm --prefix client run build` **PASS** (`811ms`, `0 errors`).
    - Backend tests: **147/147 PASS (100%)**:
      - `api.test.js`: 33/33 PASS
      - `socket.test.js`: 24/24 PASS
      - `advanced-chat.test.js`: 26/26 PASS
      - `level3-messaging.test.js`: 48/48 PASS
      - `group-management.test.js`: 16/16 PASS (kiểm thử chống tạo nhóm trùng, mute/unmute, block/unblock, phân quyền và attachments).
    - Dữ liệu thực tế trên `chatweb_db`: 3 users, 5 conversations, 26 messages bảo toàn nguyên vẹn.
- [ ] **Hạng mục tiếp theo (Giai đoạn tiếp theo)**:
  - Tích hợp cuộc gọi thoại & video WebRTC 1-1 vào `ChatApp.jsx` kết nối với `CallOverlay.jsx`.

- [x] **Giai đoạn 9: Tích hợp hoàn thiện Cuộc gọi thoại WebRTC 1-1 (Prompt B)**:
  - **Checkpoint A: Hoàn thiện Signaling Plane trên Socket.IO (`socketHandler.js`)**:
    - Bổ sung sự kiện trao đổi độc lập `call:offer` và `call:answer` bên cạnh `call:start` và `call:accept`.
    - Bảo vệ và xác thực chặt chẽ: Chỉ cho phép gọi 1-1 cá nhân, xác minh quyền thành viên, kiểm tra trạng thái Online, kiểm tra chặn hai chiều (Blocking rules), phát hiện bận (`BUSY` / `ALREADY_IN_CALL`).
    - Quản lý vòng đời phiên: Sinh `callId` duy nhất, hẹn giờ đổ chuông (35 giây), tự động giải phóng phiên khi ngắt kết nối (`disconnect`).
  - **Checkpoint B & C: Tích hợp WebRTC Client & Giao diện Gọi thoại (`ChatApp.jsx` + `CallOverlay.jsx`)**:
    - Máy trạng thái cuộc gọi hoàn chỉnh: `idle`, `ringing`, `connecting`, `connected`, `ended`.
    - Quản lý luồng âm thanh qua `getUserMedia({ audio: true, video: false })`, bắt lỗi từ chối quyền micro hoặc thiết bị không hỗ trợ.
    - Quản lý `RTCPeerConnection` với cấu hình máy chủ STUN mặc định (`stun.l.google.com:19302`) và cấu hình TURN an toàn qua biến môi trường `VITE_TURN_URL`.
    - Cơ chế hàng đợi ứng viên ICE Candidate (`iceCandidateQueueRef`) đảm bảo candidate không bị thất lạc khi đến trước `setRemoteDescription`.
    - Gắn `remoteStream` vào phần tử audio ẩn (`<audio autoPlay playsInline />`) kèm cơ chế xử lý lỗi chính sách Autoplay (`play().catch(...)`).
    - Nút "Gọi thoại" trên thanh tiêu đề hội thoại 1-1 và trong `GroupDetailsSidebar`.
    - Giao diện `CallOverlay`: Popup đổ chuông cuộc gọi đến, toàn màn hình và widget nổi thu nhỏ (`minimized`) ở góc màn hình khi di chuyển giữa các cuộc trò chuyện.
    - Bật/tắt micro (`call:media-toggle`), đồng hồ đếm thời gian cuộc gọi, hiển thị trạng thái đối phương tắt micro và kết thúc cuộc gọi sạch sẽ (dừng mọi media tracks, đóng peer connection).
  - **Checkpoint D: Kiểm thử tự động hồi quy & tính năng WebRTC**:
    - Frontend build: `npm --prefix client run build` **PASS** (`843ms`, `0 errors`).
    - Bộ kiểm thử tự động WebRTC: `npm --prefix server run test:call` **PASS (31/31)**:
      - Chặn gọi nhóm, chặn gọi người offline, chặn gọi khi bị block.
      - Quy trình đổ chuông, từ chối cuộc gọi, chấp nhận cuộc gọi.
      - Trao đổi SDP Offer, Answer, ICE Candidate hai chiều.
      - Bật/tắt micro trong cuộc gọi thời gian thực.
      - Chặn gọi đè khi một trong hai bên đang bận (`BUSY`).
      - Dọn dẹp phiên tự động khi một bên ngắt kết nối đột ngột.
    - Toàn bộ các bộ kiểm thử tự động: **178/178 PASS (100%)**:
      - `api.test.js`: 33/33 PASS
      - `socket.test.js`: 24/24 PASS
      - `advanced-chat.test.js`: 26/26 PASS
      - `level3-messaging.test.js`: 48/48 PASS
      - `group-management.test.js`: 16/16 PASS
      - `webrtc-call.test.js`: 31/31 PASS
    - Bảo toàn toàn vẹn cơ sở dữ liệu `chatweb_db`: 3 users, 5 conversations, 26 messages.

- [x] **Giai đoạn 10: Call History, Duration & Call Again (Đã Hoàn Thành)**:
  - **Lưu trữ Lịch sử Cuộc gọi trong MongoDB (`Message` collection)**:
    - Bổ sung schema `callMetadataSchema` chứa các trường: `callId`, `callerId`, `receiverId`, `callType` (`audio`/`video`), `status` (`completed`/`missed`/`rejected`/`cancelled`/`failed`), `startedAt`, `answeredAt`, `endedAt`, `durationSeconds`.
    - Cập nhật enum loại tin nhắn: `['text', 'image', 'file', 'call']` và nhúng trường `callInfo`.
    - Tạo partial unique index `{ 'callInfo.callId': 1 }` với `{ unique: true, partialFilterExpression: { 'callInfo.callId': { $type: 'string' } } }` ngăn chặn triệt để bản ghi trùng lặp ở tầng MongoDB.
  - **Cơ chế tính thời lượng phía máy chủ & Chống trùng lặp (Server Authoritative & Idempotency)**:
    - Máy chủ tính toán chính xác thời lượng `durationSeconds` dựa trên chênh lệch giữa `endedAt` và `answeredAt`/`connectedAt`. Các trạng thái không kết nối (nhỡ, từ chối, hủy) có thời lượng là 0.
    - Bộ đệm `finalizedCalls = new Set()` phía Node.js cùng xử lý bắt lỗi trùng lặp `11000` của MongoDB đảm bảo mỗi phiên gọi chỉ tạo DUY NHẤT một tin nhắn lịch sử kể cả khi nhận tín hiệu kết thúc hoặc mất kết nối đồng thời.
  - **Tự động ghi nhận cho tất cả trạng thái kết thúc (Terminal States)**:
    - `completed`: Cuộc gọi được chấp nhận và kết thúc bình thường hoặc ngắt kết nối khi đang đàm thoại.
    - `missed`: Hết thời gian chờ đổ chuông (35 giây) mà người nhận không nghe máy.
    - `rejected`: Người nhận chủ động từ chối khi đang đổ chuông.
    - `cancelled`: Người gọi chủ động dập máy/hủy cuộc gọi trước khi đối phương trả lời.
  - **Đồng bộ thời gian thực & Cập nhật Hội thoại**:
    - Khi cuộc gọi kết thúc, máy chủ tự động phát sự kiện `message:new` và `conversation:updated` tới phòng trò chuyện cũng như các socket cá nhân của hai bên.
    - Cập nhật `lastMessageId` và `lastMessageAt` của `Conversation`.
    - Hiển thị preview trên thanh bên: `📞 Cuộc gọi thoại` hoặc `📞 Cuộc gọi nhỡ`.
  - **Giao diện thẻ lịch sử cuộc gọi `CallMessageCard`**:
    - Thẻ tin nhắn hiển thị biểu tượng điện thoại đổi màu theo trạng thái (xanh lá cây cho cuộc gọi thành công, đỏ/hồng cho cuộc gọi nhỡ/từ chối).
    - Hiển thị rõ ràng hướng cuộc gọi ("Cuộc gọi đi" / "Cuộc gọi đến"), trạng thái, thời lượng tiếng Việt và mốc thời gian.
    - Nút "Gọi lại" (Call again) tích hợp sẵn, khởi tạo cuộc gọi thoại mới tức thì khi bấm, tự động vô hiệu hóa khi đang có cuộc gọi khác hoặc đang bị chặn.
  - **Kiểm thử tự động & Tính toàn vẹn**:
    - Frontend build: `npm --prefix client run build` **PASS** (`710ms`, `0 errors`).
    - Bộ kiểm thử mới: `npm --prefix server run test:call-history` **PASS (32/32)**.
    - Toàn bộ các bộ kiểm thử backend: **210/210 PASS (100%)**:
      - `api.test.js`: 33/33 PASS
      - `socket.test.js`: 24/24 PASS
      - `advanced-chat.test.js`: 26/26 PASS
      - `level3-messaging.test.js`: 48/48 PASS
      - `group-management.test.js`: 19/19 PASS
      - `webrtc-call.test.js`: 31/31 PASS
      - `webrtc-call-history.test.js`: 32/32 PASS
    - Bảo toàn toàn vẹn cơ sở dữ liệu chính `chatweb_db`.

- [x] **Giai đoạn 11: Tích hợp hoàn thiện Cuộc gọi Video WebRTC 1-1 (Prompt C — Đã Hoàn Thành)**:
  - **Tái sử dụng Kiến trúc WebRTC & Signaling hiện có**:
    - Hợp nhất luồng khởi tạo cuộc gọi `handleStartCall(callType)` hỗ trợ cả `voice` và `video` trên cùng một hạ tầng `RTCPeerConnection` và Socket.IO.
    - Yêu cầu quyền truy cập cả Camera và Micro (`getUserMedia({ audio: true, video: { width: { ideal: 1280 }, height: { ideal: 720 }, facingMode: 'user' } })`) cho cuộc gọi video, xử lý thông báo lỗi tiếng Việt rõ ràng khi người dùng từ chối quyền hoặc thiếu thiết bị.
    - Lắng nghe sự kiện `track.onended` trên cả video và audio tracks để tự động cập nhật trạng thái nếu thiết bị phần cứng bị ngắt kết nối giữa chừng.
    - Đồng bộ độc lập trạng thái bật/tắt Micro (`isAudioMuted`) và bật/tắt Camera (`isVideoOff`) qua sự kiện `call:media-toggle`.
  - **Nâng cấp Giao diện Video Call (`CallOverlay.jsx`)**:
    - Khung hình video của đối phương hiển thị làm màn hình chính (`playsInline`, `autoPlay`), tự động chuyển sang giao diện dự phòng với Avatar và nhãn `"Người dùng đã tắt camera"` khi đối phương tắt camera.
    - Khung hình camera bản thân dạng Picture-in-Picture (PiP) tắt tiếng (`muted` chống vọng âm), hỗ trợ kéo thả tự do bằng chuột/cảm ứng (`Pointer Events`) hoặc bấm nút chuyển nhanh qua 4 góc màn hình.
    - Hiển thị chỉ báo trạng thái kết nối thực tế (`Đang kết nối...`, `Kết nối ổn định`, `Đang khôi phục kết nối...`) dựa trên `iceConnectionState`.
    - Hỗ trợ thu nhỏ thành widget nổi có video mini khi người dùng chuyển sang xem tin nhắn văn bản.
  - **Lịch sử Cuộc gọi Video & Gọi lại (`CallMessageCard.jsx`)**:
    - Lưu lịch sử cuộc gọi video với `callInfo.callType: 'video'`, hiển thị `"Cuộc gọi video"` hoặc `"Cuộc gọi video nhỡ"`, xem trước ở thanh bên với biểu tượng `📹`.
    - Nút **"Gọi lại"** trên thẻ cuộc gọi video tự động khởi tạo một **cuộc gọi video mới**, trong khi nút **"Gọi lại"** trên thẻ cuộc gọi thoại vẫn khởi tạo cuộc gọi thoại.
  - **Kiểm thử tự động & Build**:
    - Frontend build: `npm --prefix client run build` **PASS** (`649ms`, `0 errors`).
    - Bộ kiểm thử lịch sử cuộc gọi & video call: `npm --prefix server run test:call-history` **PASS (42/42)**.
    - Tổng số kiểm thử tự động toàn hệ thống: **220/220 PASS (100%)**.

- [x] **Giai đoạn 12: Khắc phục triệt để Lỗi Trùng lặp Lịch sử Cuộc gọi & Sai Trạng thái (Critical Fix — Đã Hoàn Thành)**:
  - **Xác định 4 nguyên nhân gốc rễ (Root Causes)**:
    1. **Lỗi so sánh `null === null` trong `handleNewMessage` (`client/src/pages/ChatApp.jsx`)**: Biểu thức `m.clientTempId === message.clientTempId || m._id === message._id` không kiểm tra `Boolean(message.clientTempId)`. Vì tin nhắn cuộc gọi (và tin nhắn tải từ DB) có `clientTempId: null`, phép so sánh `null === null` trả về `true` cho mọi phần tử trong `messages`, khiến sự kiện `message:new` thứ hai ghi đè toàn bộ các thẻ tin nhắn/cuộc gọi trước đó trong React state thành bản sao của cuộc gọi mới nhất (hoặc biến cuộc gọi `completed` trước đó thành `rejected` khi có cuộc gọi bị từ chối sau đó).
    2. **Phát sự kiện `message:new` 3 lần riêng biệt trong `recordCallHistoryMessage` (`server/src/socket/socketHandler.js`)**: Gọi rời rạc `io.to('conversation:...').emit(...)`, `io.to('user:callerId').emit(...)` và `io.to('user:calleeId').emit(...)` khiến mỗi người dùng đang mở cuộc trò chuyện nhận 2 sự kiện `message:new` liên tiếp cho cùng 1 bản ghi. Đã gộp thành chuỗi `io.to(...).to(...).to(...).emit('message:new', ...)` để Socket.IO tự động khử trùng lặp trên từng socket.
    3. **Khóa phần cứng Webcam khi thử nghiệm 2 trình duyệt trên cùng 1 máy tính (`client/src/pages/ChatApp.jsx`)**: Khi trình duyệt A giữ webcam, trình duyệt B bấm "Chấp nhận" gọi `getUserMedia({ audio: true, video: ... })` bị lỗi `NotReadableError` và tự động bắn `call:reject`, làm cuộc gọi video bị ghi nhận là `rejected`. Đã bổ sung cơ chế tự động chuyển tiếp (fallback) sang `{ audio: true, video: false }` kèm `isVideoOff: true` khi camera bận hoặc không khả dụng.
    4. **Đua sự kiện (Race Condition) khi cúp máy và tính bất biến của trạng thái kết thúc**: Bổ sung sự kiện `call:connected`, khóa `isEndingCallRef` ở client, và sử dụng truy vấn nguyên tử `Message.findOneAndUpdate({ 'callInfo.callId': session.callId }, { $setOnInsert: ... }, { upsert: true })` ở server để đảm bảo trạng thái cuối (`completed`, `rejected`, `missed`, `cancelled`, `failed`) chỉ được ghi 1 lần duy nhất và không bao giờ bị ghi đè.
  - **Kiểm thử tự động & Build**:
    - Frontend build: `npm --prefix client run build` **PASS** (`605ms`, `0 errors`).
    - Bộ kiểm thử lịch sử cuộc gọi mở rộng (11 kịch bản): `npm --prefix server run test:call-history` **PASS (58/58)**.
    - Toàn bộ 7 bộ kiểm thử tự động Backend: **239/239 PASS (100%)**.
    - Bảo toàn nguyên vẹn 100% dữ liệu lịch sử trong `chatweb_db` (không tự ý xóa hoặc sửa bất kỳ bản ghi nào).

- [x] **Giai đoạn 13: Refactor Header Actions sang Thanh Icon Điều Hướng Bên Trái (Left Navigation Rail)**:
  - **Cấu trúc bố cục 4 cột hiện đại trên Desktop (`ChatApp.jsx`)**:
    1. **Cột 1 — Thanh icon điều hướng dọc mép trái (`nav`, `md:w-16`)**: Chứa Avatar người dùng kèm chấm trạng thái kết nối, nút **Tin nhắn** (kèm badge tổng số tin chưa đọc), **Kết nối bạn bè** (`UserPlus`), **Nhóm trò chuyện** (`Users`), **Đổi giao diện Sáng/Tối** (`ThemeSwitcher` mở menu sang bên phải `placement="right-end"`), **Hồ sơ cá nhân** (`UserIcon`), **Trạng thái hệ thống** (`Activity`), và **Đăng xuất** (`LogOut`).
    2. **Cột 2 — Danh sách cuộc trò chuyện (`aside`, `md:w-80 lg:w-[340px] xl:w-96`)**:
       - Phần header người dùng được tinh gọn tối đa với `min-w-0 flex-1` và `truncate` ưu tiên không gian hiển thị rõ tên người dùng, `@username` và trạng thái hoạt động.
       - Chỉ giữ lại duy nhất nút **"Tạo nhóm"** (`handleOpenNewGroupModal`) bên cạnh tên người dùng; toàn bộ các icon phụ (Theme, Kết nối, Hồ sơ, Hoạt động, Đăng xuất) đã được chuyển sang thanh icon dọc bên trái.
       - Ô tìm kiếm cuộc trò chuyện được mở rộng toàn chiều ngang (`w-full`).
       - Trên màn hình di động (`md:hidden`), bổ sung thanh điều hướng đáy (Bottom Navigation Bar) gọn gàng để người dùng mobile vẫn truy cập đầy đủ các chức năng.
    3. **Cột 3 — Khung trò chuyện chính (`main`, `flex-1 min-w-0`)**: Phần tiêu đề cuộc trò chuyện ưu tiên không gian hiển thị tên cuộc trò chuyện/tên nhóm (`min-w-0 flex-1`, `truncate`), thu gọn nhãn chữ của các nút công cụ ở màn hình nhỏ/trung bình (`hidden xl:inline`) để tên không bao giờ bị chèn ép.
    4. **Cột 4 — Bảng thông tin chi tiết cuộc trò chuyện (`GroupDetailsSidebar`)**.
  - **Kiểm thử & Đóng gói**:
    - Frontend build (`npm --prefix client run build`): **PASS** (`672ms`, `0 errors`).

- [x] **Giai đoạn 14: Kiểm toán Cấu hình Môi trường & Bảo mật Toàn Dự án (Full Project Configuration & Security Audit)**:
  - **Phase A & B — Quét toàn diện Repository & Lập báo cáo `docs/ENV_AUDIT.md`**:
    - Phát hiện và lập danh mục đầy đủ 26 vị trí cấu hình môi trường bị hardcode hoặc dùng biểu thức fallback rủi ro trên toàn bộ `server/src/`, `server/scripts/`, `server/test/`, `client/src/`, `client/vite.config.js`, `compose.yaml` và `.gitignore`.
  - **Phase C & D — Tập trung hóa Cấu hình & Tách biệt 3 Môi trường (`Development` / `Testing` / `Production`)**:
    - **Backend (`server/src/config/env.js`)**: Kiểm tra nghiêm ngặt `MONGODB_URI`, `MONGODB_TEST_URI`, `PORT`, `CLIENT_URL`, `JWT_SECRET`, `JWT_EXPIRES_IN`, `UPLOAD_DIR`, `CALL_RING_TIMEOUT_MS`. Loại bỏ hoàn toàn fallback URI sang database chính và fallback `JWT_SECRET` yếu. Tự động ẩn mật khẩu (`maskMongoUri`) khi in log. Chặn sử dụng `localhost` hoặc `JWT_SECRET` yếu (< 32 ký tự) khi `NODE_ENV=production`.
    - **Frontend (`client/src/config/env.js`)**: Tập trung `API_BASE_URL`, `SOCKET_URL`, `BACKEND_ORIGIN`, và `getWebRTCIceServers()` (hỗ trợ `VITE_STUN_URLS`, `VITE_TURN_URL`, `VITE_TURN_USERNAME`, `VITE_TURN_CREDENTIAL`), không fallback sang `localhost` trong bản build production.
    - **Test Environment (`server/test/testEnv.js`)**: Chuẩn hóa toàn bộ 8 file kiểm thử trong `server/test/` sử dụng `ensureTestDatabaseConnected()` và `listenTestServer()` (cổng động `0` hoặc `TEST_PORT`), tuyệt đối từ chối chạy nếu DB đích là `chatweb_db`.
    - Cập nhật đầy đủ `server/.env.example`, `server/.env.test.example`, `client/.env.example`, `.gitignore`, `client/.gitignore` và `docs/SETUP.md`.
  - **Phase E — Bảo vệ an toàn cho Sao lưu & Phục hồi (`backup-local.js`, `restore-data.js`)**:
    - `restore-data.js` bắt buộc sử dụng biến riêng `MONGODB_RESTORE_URI`, mặc định chạy ở chế độ **Dry-Run (chỉ kiểm tra, không ghi dữ liệu)** trừ khi truyền đồng thời `CONFIRM_RESTORE=YES` và `--execute`.
  - **Phase G — Quét xác minh lần 2 & Chạy toàn bộ các bộ kiểm thử**:
    - Frontend build (`npm --prefix client run build`): **PASS** (`750ms`, `0 errors`).
    - Toàn bộ 8 bộ kiểm thử tự động Backend (`api`, `socket`, `advanced-chat`, `level3-messaging`, `group-management`, `webrtc-call`, `webrtc-call-history`, `docker-two-accounts`): **PASS 100%** trên `chatweb_test_db`.
    - Kiểm thử chế độ Dry-Run của `restore-data.js` và các chốt chặn bảo mật (`Security Guard`): **PASS 100%**.

- [x] **Giai đoạn 15: Khắc phục triệt để Lỗi Mất Preview Tin nhắn Cuối Cùng Sau Khi Thêm/Xóa Thành Viên Nhóm (Real-time State Synchronization Fix — Đã Hoàn Thành)**:
  - **Phân tích 3 Nguyên nhân gốc rễ (Root Causes)**:
    1. **Thiếu populate `lastMessageId` ở Backend trong `addMembers` và `removeMember` (`server/src/controllers/conversation.controller.js`)**:
       - Trong khi các hàm `getConversations`, `getConversationById` và `updateConversation` đều populate `lastMessageId` kèm `senderId` (`content`, `type`, `attachments`, `createdAt`, `readBy`, `callInfo`), thì `addMembers` (dòng 572) và `removeMember` (dòng 656) chỉ populate `members` và `admins`, hoàn toàn bỏ qua `lastMessageId`.
       - Hệ quả: Payload phản hồi REST API và dữ liệu phát qua sự kiện Socket.IO (`group:member-added`, `group:member-removed`) mang `lastMessageId` dưới dạng raw ID string hoặc unpopulated ObjectId thay vì đối tượng tin nhắn đầy đủ.
    2. **Ghi đè trắng toàn bộ trạng thái trong React (`client/src/pages/ChatApp.jsx`)**:
       - Các hàm `handleGroupMemberAdded` và `handleGroupMemberRemoved` nhận payload từ socket và thực thi `prev.map((c) => (c._id === conversationId ? conversation : c))`.
       - Hàm `handleConversationUpdatedFromSidebar` nhận `res.conversation` và thực thi `{ ...c, ...updatedConv }`.
       - Cả hai thao tác này ghi đè đối tượng `lastMessageId` đã populate bằng raw string ID từ backend.
    3. **Thanh bên render preview dựa vào `lastMsg.content` mà không kiểm tra tính chất populated**:
       - Tại dòng 2710 của `ChatApp.jsx`: `const lastMsg = conv.lastMessageId;`. Khi `lastMsg` là chuỗi ID, chuỗi ID là truthy trong JavaScript nhưng `lastMsg.content` là `undefined` (render ra chuỗi rỗng trong JSX), khiến dòng preview tin nhắn bên dưới tên nhóm biến mất hoàn toàn và chỉ hiện lại sau khi nhấn F5 tải lại danh sách hội thoại từ `getConversations`.
  - **Giải pháp xử lý triệt để & kiến trúc đồng bộ an toàn**:
    1. **Backend (`server/src/controllers/conversation.controller.js`)**:
       - Bổ sung chuỗi populate hoàn chỉnh cho cả `addMembers` và `removeMember`:
         ```javascript
         .populate({
           path: 'lastMessageId',
           select: 'content senderId type attachments createdAt deletedForEveryoneAt readBy callInfo',
           populate: { path: 'senderId', select: 'username displayName avatarUrl' }
         })
         ```
       - Đảm bảo cả REST response và Socket.IO events (`group:member-added`, `group:member-removed`) luôn cung cấp đối tượng tin nhắn đầy đủ.
    2. **Frontend State Reconciliation Helper (`client/src/utils/conversationUtils.js`)**:
       - Hiện thực hàm `reconcileConversation(existingConv, incomingConv)`:
         - Kiểm tra tính chất populated của `lastMessageId` trên cả state cũ và đối tượng mới.
         - Nếu `incoming` là unpopulated raw ID hoặc partial object, tự động bảo toàn đối tượng `lastMessageId` đã populated từ state cũ.
         - Nếu `incoming` mang tin nhắn mới đã populated, cập nhật lên tin nhắn mới.
         - Bảo toàn toàn vẹn `unreadCount`, `isMuted`, `blockStatus`, và `lastMessageAt`.
         - Hỗ trợ linh hoạt khi payload incoming sử dụng `conversationId` thay vì `_id`.
    3. **Tích hợp đồng bộ trong `ChatApp.jsx`**:
       - Áp dụng `reconcileConversation` trong `handleConversationUpdated`, `handleGroupMemberAdded`, `handleGroupMemberRemoved`, và `handleConversationUpdatedFromSidebar`.
       - Kiểm tra an toàn `isLastMsgPopulated` tại thanh bên danh sách hội thoại để không bao giờ bị render rỗng hoặc lỗi giao diện.
  - **Kiểm thử tự động & Đóng gói**:
    - Frontend build (`npm --prefix client run build`): **PASS** (`616ms`, `0 errors`).
    - Bộ kiểm thử Group Management mở rộng (`server/test/group-management.test.js`): Thêm kịch bản kiểm tra bảo toàn `lastMessageId` populated sau khi thêm/xóa thành viên: **PASS 100% (26/26)**.
    - Bộ kiểm thử đơn vị logic đồng bộ (`server/test/reconcile-conversation.test.js`): Kiểm thử toàn diện 7 kịch bản góc cạnh (raw ID, null, populated mới, unreadCount, isMuted, socket payload): **PASS 100% (15/15)**.
    - Toàn bộ 9 bộ kiểm thử tự động Backend: **PASS 100% (254/254 assertions)** trên cơ sở dữ liệu kiểm thử cách ly.
    - Cơ sở dữ liệu chính `chatweb_db` được bảo toàn nguyên vẹn 100%.

- [x] **Giai đoạn 16: Chuẩn hóa Giao diện Thẻ Lịch sử Cuộc gọi Thoại/Video theo Light & Dark Mode Design System (Đã Hoàn Thành)**:
  - **Phân tích vấn đề & Nguyên nhân gốc rễ**:
    - Trong Tailwind CSS v4, theo mặc định `dark:` kích hoạt dựa trên `@media (prefers-color-scheme: dark)` của hệ điều hành/trình duyệt thay vì class `.dark` hoặc attribute `[data-theme]`, trừ khi được cấu hình rõ ràng. Do đó, khi máy tính của người dùng bật Windows Dark Theme nhưng ứng dụng ChatWeb chuyển sang Light Mode, class `dark:bg-slate-900` vẫn bị kích hoạt, khiến thẻ cuộc gọi bị ép nền xanh navy đen (#0f172a) không ăn khớp với tông màu sáng dịu và trắng của ứng dụng.
  - **Giải pháp xử lý & Thiết kế hoàn thiện**:
    1. **Tailwind CSS v4 Strategy (`client/src/index.css`)**:
       - Bổ sung `@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *, .dark, .dark *));`.
       - Đảm bảo toàn bộ các class `dark:` trong ứng dụng hoàn toàn tuân theo thuộc tính và class do `ThemeContext` điều khiển, không bao giờ bị ép buộc bởi OS media query khi đang ở Light Mode.
    2. **Tái thiết kế Thẻ Lịch sử Cuộc gọi (`client/src/components/CallMessageCard.jsx`)**:
       - **Light Mode**:
         - Nền thẻ: Trắng tinh tế `#FFFFFF` (`bg-white`).
         - Viền thẻ: Xanh nhạt `#DBEAFE` (`border-[#DBEAFE]`).
         - Chữ chính: `#172554` (`text-[#172554]`).
         - Chữ phụ: `#64748B` (`text-[#64748B]`).
         - Icon cuộc gọi thành công: Xanh lá dịu mắt `bg-emerald-50 text-emerald-600 border border-emerald-100`.
         - Icon cuộc gọi nhỡ / từ chối: Đỏ/rose nhẹ nhàng `bg-rose-50 text-rose-500 border border-rose-100`, tiêu đề `text-rose-600`.
         - Icon cuộc gọi hủy: `bg-slate-50 text-slate-500 border border-slate-200/60`.
         - Nút **"Gọi lại"**: Tone xanh dương sang trọng `bg-blue-50 text-blue-600 border-blue-200/80 hover:bg-blue-100 hover:text-blue-700 hover:border-blue-300`.
         - Shadow nhẹ: `shadow-[0_2px_8px_-2px_rgba(23,37,84,0.06)] hover:shadow-[0_4px_16px_-2px_rgba(23,37,84,0.12)]`.
       - **Dark Mode**:
         - Nền thẻ: Xanh navy sâu `#111C30` (`dark:bg-[#111C30]`).
         - Viền thẻ: `#334155` (`dark:border-[#334155]`).
         - Chữ chính: `#F1F5F9` (`dark:text-[#F1F5F9]`).
         - Chữ phụ: `#94A3B8` (`dark:text-[#94A3B8]`).
         - Icon cuộc gọi thành công: `dark:bg-emerald-950/40 dark:text-emerald-400 dark:border-emerald-800/40`.
         - Icon cuộc gọi nhỡ / từ chối: `dark:bg-rose-950/40 dark:text-rose-400 dark:border-rose-800/40`, tiêu đề `dark:text-rose-400`.
         - Nút **"Gọi lại"**: `dark:bg-blue-950/50 dark:text-blue-400 dark:border-blue-800/50 dark:hover:bg-blue-900/60 dark:hover:text-blue-300`.
         - Shadow: `dark:shadow-[0_4px_16px_rgba(0,0,0,0.3)] dark:hover:border-slate-600`.
       - **Responsive & Bố cục**:
         - Khung thẻ `max-w-[310px] sm:max-w-[350px]` co giãn tự nhiên trong bubble tin nhắn.
         - Tách chiều cuộc gọi (`Cuộc gọi đi` / `Cuộc gọi đến`) xuống hàng footer cùng thời gian và thời lượng, giúp phần tiêu đề và nút Gọi lại có khoảng trống thoáng đãng, không bao giờ bị đè hoặc tràn màn hình mobile.
  - **Kiểm thử tự động & Đóng gói**:
    - Frontend build (`npm --prefix client run build`): **PASS** (`592ms`, `0 errors`).
    - Linter (`npm --prefix client run lint`): **0 errors**.
    - Bộ kiểm thử tự động thuộc tính theme thẻ cuộc gọi (`server/test/call-message-card-theme.test.js`): **PASS 100% (15/15 assertions)**.
    - Bộ kiểm thử lịch sử cuộc gọi WebRTC (`server/test/webrtc-call-history.test.js`): **PASS 100% (58/58 assertions)**.
    - Cơ sở dữ liệu chính `chatweb_db` bảo toàn nguyên vẹn 100%. Nhánh Git: `feature/group-management-and-calls`.

---

# GIAI ĐOẠN: FRIEND SYSTEM & MESSAGE REQUESTS ("TIN NHẮN CHỜ")
- **Nhánh làm việc:** `feature/friends-message-requests`
- **Trạng thái:** Hoàn thành 100% | 13/13 Test Cases Pass | Zero Build Errors.

### 1. Kiến trúc Mô hình Dữ liệu (Backend)
1. **`FriendRequest`:**
   - Trường: `requesterId`, `recipientId`, `status` (`pending`, `accepted`, `rejected`, `cancelled`), `respondedAt`.
   - Index riêng biệt có điều kiện (partial filter expression): `{ requesterId: 1, recipientId: 1 }` với `status: 'pending'` giúp chống spam duplicate request hiệu quả và an toàn.
2. **`Friendship`:**
   - Trường: `userA`, `userB`, `users: [idA, idB]`, `pairKey: "min:max"`, `establishedAt`.
   - Lưu trữ khóa định danh đối xứng `pairKey` đảm bảo mỗi cặp người dùng chỉ tồn tại duy nhất 1 quan hệ bạn bè, truy vấn O(1).
3. **`Conversation.messageRequest`:**
   - Trường: `status` (`none`, `pending`, `accepted`, `rejected`), `requesterId`, `recipientId`, `acceptedAt`, `rejectedAt`.
   - Quản lý vòng đời tin nhắn chờ trực tiếp trên cuộc trò chuyện 1-1 mà không cần tạo thêm collection dư thừa.

### 2. Các Luồng Nghiệp vụ Hoàn thiện
1. **Hệ thống Bạn bè:**
   - Gửi lời mời, tự động ngăn chặn tự gửi cho chính mình, ngăn chặn gửi trùng lặp.
   - Xử lý kịch bản gửi chéo đồng thời (Crossed Simultaneous Request): tự động đồng ý và thiết lập Friendship.
   - Hủy lời mời gửi đi, từ chối lời mời nhận được, hủy kết bạn (xóa Friendship).
   - Kiểm tra trạng thái quan hệ: `none`, `outgoing_pending`, `incoming_pending`, `friends`, `blocked`.
2. **Tin nhắn chờ (Message Requests):**
   - Người lạ nhắn tin: tạo conversation với `messageRequest.status = 'none'`. Tin nhắn đầu tiên kích hoạt chuyển trạng thái sang `pending`.
   - Phân loại hộp thư: tin nhắn pending chỉ hiển thị trong tab "Tin nhắn chờ" (`GET /api/conversations/requests`), không xuất hiện ở danh sách hội thoại chính của người nhận.
   - Chống spam: người gửi bị từ chối gửi tin nhắn thứ 2 trở đi (`MESSAGE_REQUEST_PENDING`) cho đến khi người nhận duyệt.
   - Chấp nhận tin nhắn chờ: người nhận duyệt -> chuyển cuộc trò chuyện sang danh sách chính, mở khóa nhắn tin 2 chiều. Chấp nhận tin nhắn KHÔNG tự động biến họ thành bạn bè.
   - Từ chối tin nhắn chờ: khóa gửi tin nhắn, ẩn khỏi danh sách.
3. **Phân quyền Cuộc gọi WebRTC:**
   - Chỉ cho phép bạn bè chính thức hoặc người đã được chấp nhận yêu cầu tin nhắn gọi thoại/video.
4. **Giao diện Người dùng (Frontend):**
   - Cột điều hướng trái: thêm nút "Bạn bè" với badge đếm số lời mời kết bạn nhận được; mở modal `FriendsModal` gồm 3 tab: "Bạn bè", "Lời mời kết bạn", "Đã gửi".
   - Bộ lọc thanh bên: bổ sung tab "Tin nhắn chờ" có hiển thị số lượng badge.
   - Khung trò chuyện: hiển thị banner cảnh báo và nút "Chấp nhận", "Từ chối", "Chặn" cho người nhận; thông báo chờ đối phương duyệt cho người gửi.
   - Tìm kiếm người dùng: hiển thị badge trạng thái quan hệ và các nút hành động tương ứng ("Kết bạn", "Hủy lời mời", "Chấp nhận", "Từ chối", "Nhắn tin").
   - Socket.IO thời gian thực: đồng bộ tức thì các sự kiện lời mời kết bạn và tin nhắn chờ.



### 3. Thanh Thông Báo Kết Bạn Theo Ngữ Cảnh (Contextual Friendship Banner Below Conversation Header)
- **Vị trí hiển thị:** Nằm trực tiếp ngay dưới thanh tiêu đề (header) của cuộc trò chuyện 1-1 riêng tư. Không hiển thị trong nhóm trò chuyện hoặc bong bóng tin nhắn.
- **Các trạng thái quan hệ được hỗ trợ:**
  1. `none` (Chưa kết bạn):
     - Tiêu đề: "Hai bạn chưa kết bạn"
     - Phụ đề: "Kết bạn để dễ dàng liên lạc và trò chuyện."
     - Nút: "Kết bạn" (kèm icon `UserPlus`, gọi API `POST /api/friends/request/:targetUserId`).
  2. `outgoing_pending` (Đã gửi lời mời đi):
     - Tiêu đề: "Đã gửi lời mời kết bạn"
     - Phụ đề: "Đang chờ đối phương xác nhận lời mời."
     - Nút: "Hủy lời mời" (gọi API `POST /api/friends/request/:targetUserId/cancel`).
  3. `incoming_pending` (Nhận được lời mời từ đối phương):
     - Tiêu đề: "Người này đã gửi lời mời kết bạn"
     - Phụ đề: "Chấp nhận lời mời để trở thành bạn bè trên hệ thống."
     - Nút: "Chấp nhận" (gọi API `POST /api/friends/request/:targetUserId/accept`) và "Từ chối" (gọi API `POST /api/friends/request/:targetUserId/reject`).
  4. `friends` (Đã là bạn bè): Tự động ẩn hoàn toàn thanh banner.
  5. `blocked` (Bị chặn hoặc đã chặn): Ẩn hoàn toàn thanh banner và tuân thủ tuyệt đối quy tắc chặn hai chiều.
- **Đồng bộ thời gian thực (Real-time Socket.IO):**
  - Lắng nghe và xử lý đầy đủ các sự kiện: `friend:request-received`, `friend:request-sent`, `friend:request-accepted`, `friend:request-rejected`, `friend:request-cancelled`, `friend:removed`, `user:block-updated`.
  - Cập nhật banner tức thì cho cả 2 người tham gia mà không cần F5 làm mới trang.
  - Ngăn chặn thao tác trùng lặp bằng state `isProcessingFriendAction` và hiệu ứng loading spinner.
- **Kiểm thử tự động:**
  - `server/test/friend-and-message-requests.test.js`: **14/14 PASS (100%)**.
  - `npm --prefix client run build`: **PASS (0 errors, 643ms)**.


---

# GIAI ĐOẠN: FINAL TESTING, SECURITY AUDIT & PRODUCTION READINESS (PROMPT 4)
- **Nhánh Git:** `chore/final-testing-production`
- **Trạng thái:** Hoàn tất 100% 6 Checkpoints (A -> F) | 230/230 Assertions Pass (100%) | Deployment Readiness: **READY FOR DEPLOYMENT**.

### 1. Tổng Kết Các Checkpoint Hoàn Thành
- **CHECKPOINT A — FULL APPLICATION AUDIT:**
  - Hoàn tất kiểm toán toàn bộ repository (client, server, test, config, Docker, git).
  - Xuất bản tài liệu kiểm toán chi tiết [`docs/FINAL_AUDIT.md`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/docs/FINAL_AUDIT.md).
- **CHECKPOINT B — FUNCTIONAL & REAL-TIME TESTING:**
  - Xác minh toàn bộ các phân hệ Auth, Friend System, Message Requests, Private Chat, Group Chat, Attachments, User Settings, UI và Real-time Reliability.
  - Sửa lỗi thứ tự kiểm tra Idempotency `clientTempId` trong `createMessage` và `socketHandler.js` giúp request retry được xử lý ngay lập tức mà không bị chặn bởi bước kiểm tra Message Request.
- **CHECKPOINT C — WEBRTC & CALL HISTORY:**
  - Kiểm toán luồng gọi thoại/video 1-1 WebRTC, bắt tay signaling, IceCandidate, xử lý ngắt kết nối mạng.
  - Đảm bảo tính duy nhất tuyệt đối của mỗi cuộc gọi nhờ unique partial index `{ 'callInfo.callId': 1 }` trên MongoDB.
  - Server-authoritative duration; giao diện thẻ cuộc gọi hỗ trợ Light/Dark mode.
  - Tài liệu hóa đặc thù giải pháp STUN-only của Google.
- **CHECKPOINT D — MONGODB OPTIMIZATION & DATA SAFETY:**
  - Kiểm tra toàn bộ 5 collections trong MongoDB: `users`, `conversations`, `messages`, `friendships`, `friendrequests`.
  - Thực thi kiểm toán dữ liệu thực tế `chatweb_db`: 0 cuộc gọi trùng lặp, 0 tin nhắn trùng lặp, 0 cuộc trò chuyện trùng lặp, 0 bạn bè trùng lặp.
  - Cập nhật [`docs/DATABASE.md`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/docs/DATABASE.md) chi tiết về index, aggregation, Cursor Pagination và Reference vs. Embedding.
- **CHECKPOINT E — SECURITY & DEPLOYMENT READINESS:**
  - Bổ sung cơ chế Graceful Shutdown (`SIGTERM`/`SIGINT`) cho `server.js` đóng tuần tự kết nối HTTP, Socket.IO và MongoDB.
  - Tạo cấu hình `client/vercel.json` phục vụ SPA rewrite định tuyến React Router trên Vercel.
  - Soát lỗi bảo mật: JWT HttpOnly, bảo vệ file tĩnh `protectUploadedFiles`, rate limiting, helmet, CORS.
- **CHECKPOINT F — FINAL VALIDATION & DOCUMENTATION:**
  - Biên soạn hoàn chỉnh [`docs/DEPLOYMENT.md`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/docs/DEPLOYMENT.md).
  - Cập nhật [`docs/TESTING.md`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/docs/TESTING.md), [`docs/SOCKET_EVENTS.md`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/docs/SOCKET_EVENTS.md), [`README.md`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/README.md).
  - Chạy toàn bộ 9 bộ test suites: **230 assertions PASS 100%**.
  - Kiểm tra Frontend Production Build: **PASS (0 errors, 719ms)**.

---

# GIAI ĐOẠN: CLOUDINARY CLOUD STORAGE INTEGRATION & MIGRATION
- **Mục tiêu:** Chuyển đổi hệ thống lưu trữ tệp cục bộ (`server/uploads/`) sang dịch vụ đám mây Cloudinary để chuẩn bị deploy backend trên Render Free (khắc phục triệt để nhược điểm Ephemeral disk).
- **Trạng thái:** Hoàn thành 100% | 29/29 Assertions Pass (100%) | Tương thích ngược dữ liệu cũ.

### Các kết quả đạt được:
1. **Storage Service Abstraction (`server/src/services/storage.service.js`):**
   - Tách biệt hoàn toàn tầng lưu trữ khỏi controller/routes.
   - Hỗ trợ cả môi trường Local (fallback tự động khi chưa cấu hình credentials) và Cloudinary (khi có đủ `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`).
2. **Phân loại lưu trữ & Bảo vệ dữ liệu riêng tư:**
   - **Ảnh đại diện cá nhân & nhóm (Avatars):** Lưu vào `chatweb/avatars` với quyền truy cập public (`type: 'upload'`), trả về URL CDN tối ưu tự động kích thước 500x500.
   - **Tệp & hình ảnh trong hội thoại (Message Attachments):** Lưu vào `chatweb/attachments` với cơ chế bảo vệ (`type: 'authenticated'`).
   - **Backend Controlled Proxy Endpoint (`GET /api/upload/secure/:publicId`):** Kiểm tra JWT, xác minh quyền thành viên cuộc trò chuyện trong MongoDB trước khi phát hành Signed URL có thời hạn (5 phút). Chặn triệt để người ngoài (403), tin nhắn đã thu hồi (404) hoặc chưa đăng nhập (401).
3. **MongoDB Integration & Tương thích ngược:**
   - Bổ sung các trường metadata: `storage`, `publicId`, `resourceType`, `deliveryType`, `recalledAttachments` vào `Message` schema.
   - Tuyệt đối không lưu secret hay nhị phân vào Database.
   - Dữ liệu cũ với đường dẫn `/uploads/...` vẫn tiếp tục hoạt động bình thường qua middleware `protectUploadedFiles`.
4. **Script di chuyển an toàn (`server/scripts/migrate-uploads-to-cloudinary.js`):**
   - Chế độ mặc định `--dry-run` quét và hiển thị thông tin mà không ghi đè dữ liệu.
   - Chế độ `--execute` thực thi upload lên Cloudinary và cập nhật MongoDB (giữ nguyên tệp cục bộ, không tự ý xóa).
5. **Kiểm thử tự động:**
   - Bộ test `server/test/cloudinary-and-storage.test.js`: **29/29 PASS (100%)**.
