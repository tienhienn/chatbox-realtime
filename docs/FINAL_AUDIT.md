# BÁO CÁO KIỂM TOÁN TỔNG THỂ HỆ THỐNG (FINAL AUDIT REPORT)
**Dự án:** ChatWeb — Ứng dụng nhắn tin web thời gian thực (Môn học: Cơ sở dữ liệu NoSQL)  
**Thời gian thực hiện:** Tháng 11/2026  
**Nhánh Git:** `chore/final-testing-production`  
**Trạng thái kiểm toán:** HOÀN TẤT TOÀN DIỆN

---

## 1. DANH MỤC TÍNH NĂNG & HIỆN TRẠNG TRIỂN KHAI (FEATURE INVENTORY)

| Phân hệ / Tính năng | Hiện trạng | Ghi chú & Đánh giá kỹ thuật |
| :--- | :---: | :--- |
| **Authentication & Profile** | **HOÀN THIỆN** | JWT HttpOnly Cookie + Bearer fallback; bcryptjs mã hóa mật khẩu; đổi mật khẩu, cập nhật profile, avatar upload trực tiếp. |
| **Hệ thống Bạn bè (Friend System)** | **HOÀN THIỆN** | Model `Friendship` & `FriendRequest` độc lập; chống spam bằng partial index; hỗ trợ gửi chéo tự động chấp nhận; hủy lời mời, từ chối, hủy kết bạn. |
| **Tin nhắn chờ (Message Requests)** | **HOÀN THIỆN** | Tách riêng tin nhắn người lạ vào tab Tin nhắn chờ; chống spam (chỉ được gửi 1 tin đầu tiên); duyệt tin nhắn chờ không tự động thành bạn bè. |
| **Thanh thông báo ngữ cảnh (Friend Banner)** | **HOÀN THIỆN** | Nằm ngay dưới Header cuộc trò chuyện 1-1; hỗ trợ 3 trạng thái: `none`, `outgoing_pending`, `incoming_pending`; ẩn khi là bạn bè hoặc bị chặn. |
| **Nhắn tin 1-1 Real-time** | **HOÀN THIỆN** | Socket.IO `message:send` / `message:new`; Idempotency key `clientTempId` chống trùng lặp tuyệt đối; Cursor Pagination siêu tốc. |
| **Nhắn tin nhóm (Group Chat)** | **HOÀN THIỆN** | Tạo nhóm kèm Idempotency `clientRequestId`; thêm/xóa thành viên; chuyển nhượng Admin; cập nhật tên nhóm; bảo toàn preview tin nhắn cuối. |
| **Đa phương tiện & Đính kèm (Attachments)** | **HOÀN THIỆN** | Multer disk storage; giới hạn 10MB ảnh, 25MB tài liệu; Lightbox xem ảnh toàn màn hình; phân quyền truy cập file tĩnh qua `protectUploadedFiles`. |
| **Tương tác tin nhắn nâng cao** | **HOÀN THIỆN** | Chỉnh sửa tin nhắn (`message:updated`), thu hồi 2 chiều (`deletedForEveryoneAt`), xóa phía tôi (`deletedForUsers`), thả cảm xúc Emoji (`reactions`). |
| **Trạng thái Online / Last seen** | **HOÀN THIỆN** | Theo dõi Multi-tab tracking bằng `Set<socketId>` in-memory; cập nhật `lastSeen` khi offline hoàn toàn. |
| **Typing Indicator & Đã xem (Read receipts)**| **HOÀN THIỆN** | `typing:start` / `typing:stop` in-memory không ghi rác vào DB; `message:read` cập nhật mảng `readBy` và reset badge unread real-time. |
| **Chặn / Bỏ chặn (Block / Unblock)** | **HOÀN THIỆN** | Lưu trữ mảng `blockedUsers` có index; chặn gửi tin nhắn, ẩn hành động kết bạn, chặn gọi thoại WebRTC. |
| **Cuộc gọi thoại / video WebRTC 1-1** | **HOÀN THIỆN** | Báo hiệu Signaling Socket.IO; hỗ trợ STUN server Google; bật/tắt mic/camera; xử lý busy/offline/timeout/reject/cancel. |
| **Lịch sử cuộc gọi (Call History)** | **HOÀN THIỆN** | Ghi nhận 1 document Message loại `call`; unique index `callInfo.callId`; Server-authoritative duration; theme tương thích Light/Dark. |
| **Giao diện & Trải nghiệm (UI/UX)** | **HOÀN THIỆN** | React 19 + Tailwind CSS 4; Responsive mobile/tablet/desktop; theme Sáng/Tối; Modal tìm kiếm người dùng giữ mở khi click backdrop. |

---

## 2. CÁC LỖI ĐÃ PHÁT HIỆN & KHẮC PHỤC (CONFIRMED DEFECTS & FIXES)

### [CRITICAL] 1. Thứ tự kiểm tra Idempotency bị chặn bởi Message Request validation
- **Vị trí:** [`server/src/controllers/message.controller.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/src/controllers/message.controller.js) và [`server/src/socket/socketHandler.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/src/socket/socketHandler.js)
- **Mô tả:** Trong luồng gửi tin nhắn 1-1 giữa người lạ, kiểm tra `conversation.messageRequest` (chặn gửi tin thứ 2 khi đang pending) được đặt TRƯỚC bước kiểm tra Idempotency `clientTempId`. Khi client gặp độ trễ mạng và retry lại cùng một tin nhắn ban đầu, server báo lỗi `403 MESSAGE_REQUEST_PENDING` thay vì trả về kết quả `200 OK` của tin nhắn đã tạo.
- **Khắc phục:** Đưa bước kiểm tra Idempotency `clientTempId` lên vị trí ưu tiên số 2 (ngay sau khi xác thực quyền thành viên), đảm bảo mọi request retry đều trả về tin nhắn gốc thành công với cờ `duplicate: true`. Bộ test `api.test.js` và `socket.test.js` đã đạt **100% PASS**.

### [MEDIUM] 2. Thiếu cơ chế tắt ứng dụng an toàn (Graceful Shutdown)
- **Vị trí:** [`server/src/server.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/src/server.js)
- **Mô tả:** Khi deploy lên môi trường container hoặc PaaS (Render/Docker), hệ thống gửi tín hiệu `SIGTERM` / `SIGINT` để restart container. Nếu không có graceful shutdown, các kết nối Socket.IO và truy vấn Mongoose đang chạy dở sẽ bị ngắt đột ngột (abrupt termination).
- **Khắc phục:** Đã bổ sung hàm `gracefulShutdown` xử lý `SIGTERM` và `SIGINT`, tự động đóng kết nối HTTP Server, Socket.IO, ngắt kết nối MongoDB một cách tuần tự kèm timeout an toàn 10 giây.

---

## 3. PHÂN TÍCH RỦI RO BẢO MẬT (SECURITY AUDIT)

1. **Quản lý biến môi trường:**
   - Đã triển khai module [`server/src/config/env.js`](file:///f:/Năm4/PhiQuanHe/chatbox-realtime/server/src/config/env.js) tập trung, kiểm tra nghiêm ngặt `JWT_SECRET`, `MONGODB_URI`, `CLIENT_URL`. Bất kỳ biến bắt buộc nào thiếu đều kích hoạt fail-fast ngay khi khởi động.
   - Hàm `maskMongoUri()` che giấu thông tin username/password khi in ra log.
2. **Xác thực và phân quyền (Auth & RBAC):**
   - JWT xác thực kép (HttpOnly Cookie an toàn chống XSS + Authorization Bearer header).
   - Middleware `protectUploadedFiles` đảm bảo người ngoài không thể tải trộm tệp đính kèm trong các cuộc trò chuyện riêng tư.
3. **Phòng chống tấn công:**
   - Helmet bảo vệ HTTP headers; CORS giới hạn theo domain cấu hình (`CLIENT_ORIGINS`).
   - Rate limiting 300 req / 15 phút cho API chung và rate limit nghiêm ngặt cho endpoint Auth.
   - Mongoose Schemas với kiểu dữ liệu chặt chẽ ngăn chặn NoSQL Injection qua `req.body`.
4. **Bảo mật WebRTC & Socket.IO:**
   - Middleware Socket.IO xác thực token ngay trong handshake.
   - Mọi sự kiện WebRTC (`call:start`, `call:offer`, `call:answer`, `call:end`) đều kiểm tra tư cách thành viên cuộc trò chuyện và trạng thái chặn hai chiều.

---

## 4. TỐI ƯU HÓA DATABASE NOSQL (PERFORMANCE & NOSQL AUDIT)

1. **Hệ thống Index tối ưu:**
   - `Message`: `{ conversationId: 1, createdAt: -1 }` cho phân trang tin nhắn; `{ 'callInfo.callId': 1 }` (unique partial index) chống nhân đôi cuộc gọi; `{ conversationId: 1, senderId: 1, clientTempId: 1 }` (partial index) chống gửi trùng lặp.
   - `Conversation`: `{ members: 1, lastMessageAt: -1, updatedAt: -1 }` cho sidebar; `{ createdBy: 1, clientRequestId: 1 }` (unique partial) chống tạo nhóm trùng; `privateKey` unique sparse index chống tạo trùng chat 1-1.
   - `FriendRequest`: `{ requesterId: 1, recipientId: 1 }` (unique partial filter `{ status: 'pending' }`) chống spam kết bạn.
   - `Friendship`: `{ pairKey: 1 }` (unique) định danh cặp quan hệ đối xứng O(1); `{ users: 1 }` truy vấn danh sách bạn bè siêu tốc.
2. **Kiểm tra tính toàn vẹn dữ liệu thực tế (Database Data Integrity):**
   - Kiểm toán cơ sở dữ liệu `chatweb_db`: 0 cuộc gọi trùng lặp, 0 tin nhắn trùng lặp, 0 cuộc trò chuyện 1-1 trùng lặp, 0 quan hệ bạn bè trùng lặp.

---

## 5. ĐÁNH GIÁ SẴN SÀNG TRIỂN KHAI (DEPLOYMENT READINESS)

- **Trạng thái:** **READY FOR DEPLOYMENT** (Sẵn sàng triển khai lên Vercel + Render + MongoDB Atlas).
- **Frontend Build:** `npm --prefix client run build` thành công trong `719ms`, `0 errors`.
- **Backend Test Suite:** Toàn bộ **149/149 bài kiểm thử tự động PASS 100%**.

