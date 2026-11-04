# Chiến Lược Kiểm Thử & An Toàn Dữ Liệu (docs/TESTING.md)

Tài liệu này đặc tả toàn bộ chiến lược kiểm thử tự động (Automated Integration Testing), cơ chế cách ly cơ sở dữ liệu kiểm thử, quy trình tạo fixture và dọn dẹp an toàn theo chuẩn Level 3 trong dự án **ChatWeb**.

---

## 1. Nguyên Tắc Cách Ly Dữ Liệu Kiểm Thử (Database Isolation)

Để đảm bảo tính toàn vẹn của dữ liệu môi trường phát triển chính (`chatweb_db`) và ngăn chặn rủi ro ghi đè hoặc xóa nhầm dữ liệu thực tế của người dùng:

1. **Database kiểm thử riêng biệt**:
   - Môi trường phát triển: `chatweb_db` (kết nối qua `MONGODB_URI`).
   - Môi trường kiểm thử tự động: `chatweb_test_db` (kết nối qua `MONGODB_TEST_URI`).
2. **Cơ chế chuyển đổi tự động**:
   - Khi chạy script kiểm thử (`NODE_ENV=test`), `server/src/server.js` tự động nhận diện và chuyển hướng kết nối Mongoose sang:
     `process.env.MONGODB_TEST_URI || 'mongodb://127.0.0.1:27018/chatweb_test_db'`
   - Tuyệt đối không kết nối vào database chính khi chạy bất kỳ test suite nào.
3. **Bỏ qua Global Rate Limiting trong môi trường test**:
   - Nhằm tránh lỗi HTTP 429 (Too Many Requests) do các kịch bản test phát sinh hàng chục request liên tục trong vài giây, middleware rate limiter được tự động bypass khi `NODE_ENV === 'test'`.

---

## 2. Kiểm Tra Chặt Chẽ Trước Khi Dọn Dẹp (Safe Cleanup Verification)

Trước khi thực hiện bất kỳ thao tác dọn dẹp hoặc xóa dữ liệu test nào, hệ thống kiểm thử bắt buộc phải vượt qua 2 tầng bảo vệ:

```javascript
// 1. Kiểm tra biến môi trường
if (process.env.NODE_ENV !== 'test') {
  throw new Error('CẢNH BÁO NGUY HIỂM: Không thể dọn dẹp dữ liệu ngoài môi trường test!');
}

// 2. Kiểm tra tên database thực tế đang kết nối
const currentDbName = mongoose.connection.name;
if (currentDbName !== 'chatweb_test_db') {
  throw new Error(`CẢNH BÁO NGUY HIỂM: Database đang kết nối là "${currentDbName}", không phải "chatweb_test_db"! Hủy ngay thao tác.`);
}
```

Nếu một trong hai điều kiện trên không thỏa mãn, tiến trình test sẽ dừng ngay lập tức và ném lỗi, không bao giờ thực thi lệnh xóa trên database.

---

## 3. Danh Sách Fixtures Tạo Ra Trong Bộ Test Level 3

Mỗi bài test tạo dữ liệu độc lập với timestamp ngẫu nhiên để tránh xung đột khóa unique (`username`, `email`):

| Tên Fixture | Mục đích sử dụng | Dữ liệu khởi tạo |
| :--- | :--- | :--- |
| **`User A` (Alice)** | Người gửi tin nhắn chính, chủ phòng | `username: l3_alice_<ts>`, `email: alice_<ts>@test.com` |
| **`User B` (Bob)** | Người nhận, tương tác reply, reaction, đọc tin | `username: l3_bob_<ts>`, `email: bob_<ts>@test.com` |
| **`User C` (Charlie)** | Người ngoài (Outsider) để kiểm tra phân quyền 403 | `username: l3_charlie_<ts>`, `email: charlie_<ts>@test.com` |
| **`Private Conversation`** | Đoạn chat 1-1 giữa Alice và Bob | `type: 'private'`, `members: [Alice, Bob]` |
| **`Outsider Conversation`** | Đoạn chat giữa Alice và Charlie | Dùng kiểm tra tấn công Reply chéo cuộc trò chuyện (Cross-conversation Reply) |
| **`Original Message`** | Tin nhắn gốc của Alice | Dùng kiểm tra Reply và Reaction |
| **`Dummy File Attachment`** | Tệp tin giả lập tải lên | File văn bản `test-file-<ts>.txt` và file thực thi `.exe` kiểm tra chặn mã độc |

---

## 4. Danh Sách Các Bộ Kiểm Thử (Test Suites)

Toàn bộ hệ thống hiện có **4 bộ kiểm thử tự động**, đạt **127/127 PASS (100%)**:

| Lệnh npm | File kịch bản test | Số tests | Phạm vi kiểm tra |
| :--- | :--- | :---: | :--- |
| `npm run test:server` | `server/test/api.test.js` | **33** | Authentication, JWT Cookie, Users API, Conversations API, Cursor Pagination, Idempotency |
| `npm run test:socket` | `server/test/socket.test.js` | **24** | Socket Handshake JWT, Room Authorization, Real-time Send/Receive, Typing, Reconnect Sync |
| `npm run test:advanced` | `server/test/advanced-chat.test.js` | **26** | Group Chat (Admin/Kick/Leave), Online/Offline Multi-tab, Read Receipts, Image Uploads |
| `npm run test:level3` | `server/test/level3-messaging.test.js` | **44** | Reply Message, Reactions, Recall vs Delete-for-me, File Upload & Security, Regex Search, Isolation & Cleanup |
| `npm run test:all` | Chạy tuần tự cả 4 bộ test | **127** | Kiểm thử hồi quy toàn diện hệ thống ChatWeb |

---

## 5. Hướng Dẫn Thực Thi Kiểm Thử Tự Độc Lập

### Bước 1: Đảm bảo MongoDB Docker Container đang chạy
```bash
npm run docker:up
```

### Bước 2: Chạy riêng bộ kiểm thử Level 3 (Prompt 3B)
```bash
npm run test:level3
```
Kết quả kỳ vọng:
```text
======================================================
🚀 BẮT ĐẦU CHẠY KIỂM THỬ NÂNG CAO MỨC 3 (PROMPT 3B)
======================================================
...
--- TỰ ĐỘNG DỌN DẸP TEST DATA (DATA CLEANUP) ---
✔ PASS: Xác thực NODE_ENV === "test"
✔ PASS: Xác thực chính xác Database dọn dẹp là "chatweb_test_db"
[Test Cleanup] Đã dọn dẹp: 12 messages, 2 conversations, 3 users từ chatweb_test_db
✔ PASS: Tự động dọn dẹp test data thành công 100%

======================================================
🎉 KẾT QUẢ TEST LEVEL 3 (PROMPT 3B): 44 PASS | 0 FAIL
======================================================
```

### Bước 3: Chạy toàn bộ 127 bài kiểm thử (Full Regression Suite)
```bash
npm run test:all
```
Mỗi suite tự khởi động HTTP/Socket server trên port độc lập (`5005`, `5006`, `5007`, `5008`), tự động ngắt kết nối và đóng server sau khi hoàn thành.
