# Tài Liệu Sự Kiện Real-time Socket.IO - Dự Án ChatWeb

Tài liệu này đặc tả chi tiết kiến trúc truyền thông hai chiều thời gian thực (Full-duplex Real-time Communication) giữa Client và Server thông qua **Socket.IO 4.x**, cơ chế bảo mật xác thực JWT, cơ chế phòng chống duplicate tin nhắn và quy trình đồng bộ dữ liệu với **MongoDB**.

---

## 1. Cơ Chế Xác Thực & Phân Quyền Kết Nối (Socket Authentication)

### 1.1 Luồng bắt tay kết nối (Connection Handshake)
Mọi kết nối Socket.IO đều bắt buộc phải đi qua Middleware xác thực:
1. Client gửi yêu cầu kết nối với tùy chọn `withCredentials: true`.
2. Server trích xuất JWT Token từ:
   - Header `Cookie: token=...` (Ưu tiên cao nhất trên trình duyệt).
   - Payload `socket.handshake.auth.token` hoặc `socket.handshake.headers.authorization` (Cho script test hoặc client di động).
3. Server giải mã Token bằng `verifyToken(token)` và truy vấn thông tin người dùng từ collection `users` trong MongoDB.
4. Nếu Token không hợp lệ hoặc thiếu: Server từ chối kết nối ngay lập tức với lỗi:
   `Authentication error: Không tìm thấy token xác thực` hoặc `Token không hợp lệ hoặc đã hết hạn`.
5. Khi kết nối thành công:
   - Server gắn thực thể người dùng đã xác minh vào `socket.user`.
   - **Tự động gia nhập room cá nhân**: `user:${socket.user._id}` (phục vụ nhận thông báo riêng hoặc đồng bộ giữa nhiều tab trình duyệt).

```mermaid
sequenceDiagram
    autonumber
    actor User as Client (Browser)
    participant Socket as Socket.IO Server
    participant DB as MongoDB

    User->>Socket: Kết nối WS/Polling (kèm HTTP-only Cookie / Token)
    Socket->>Socket: Socket Auth Middleware trích xuất token
    alt Token không hợp lệ hoặc thiếu
        Socket-->>User: Reject connection: "Authentication error"
    else Token hợp lệ
        Socket->>DB: User.findById(decoded.id)
        DB-->>Socket: User document
        Socket->>Socket: Gắn socket.user & join room "user:userId"
        Socket-->>User: server:welcome event (Kết nối thành công)
    end
```

---

## 2. Danh Sách Các Sự Kiện (Socket Events)

### 2.1 Client $\rightarrow$ Server (Lắng nghe từ phía máy chủ)

| Tên sự kiện | Dữ liệu đầu vào (Payload) | Acknowledgement (Callback) | Mô tả & Ràng buộc bảo mật |
| :--- | :--- | :--- | :--- |
| `conversation:join` | `{ conversationId }` | `({ success, error })` | Gia nhập room `conversation:${conversationId}`. **Chỉ thành viên** trong `members` mới được phép gia nhập (trả về lỗi 403 nếu cố tình can thiệp). |
| `conversation:leave` | `{ conversationId }` | `({ success })` | Rời khỏi room hội thoại khi người dùng đóng khung chat. |
| `message:send` | `{ conversationId, content, type, attachments, replyTo, clientTempId }` | `({ success, data, error, duplicate })` | Gửi tin nhắn mới. **Lưu kiên cố vào MongoDB trước**, cập nhật `lastMessageAt` của conversation, sau đó mới phát broadcast và gọi callback xác nhận. Hỗ trợ Idempotency qua `clientTempId`. |
| `message:edit` | `{ messageId, content }` | `({ success, data, error })` | Chỉnh sửa tin nhắn. **Chỉ chính chủ người gửi** mới có quyền sửa, đánh dấu `editedAt`. |
| `message:delete` | `{ messageId }` | `({ success, messageId, error })` | Thu hồi tin nhắn (Soft Delete). **Chỉ chính chủ người gửi** mới có quyền thu hồi, gán `deletedForEveryoneAt`. |
| `typing:start` | `{ conversationId }` | Không | Phát tín hiệu người dùng bắt đầu gõ phím tới các thành viên khác trong room. |
| `typing:stop` | `{ conversationId }` | Không | Phát tín hiệu người dùng đã ngừng gõ phím. |

---

### 2.2 Server $\rightarrow$ Client (Phát từ máy chủ tới trình duyệt)

| Tên sự kiện | Phạm vi phát (Room / Target) | Dữ liệu kèm theo (Payload) | Mô tả |
| :--- | :--- | :--- | :--- |
| `message:new` | `conversation:${conversationId}` | `{ conversationId, message }` | Tin nhắn mới được tạo. Các client trong room hiển thị tức thời lên khung chat mà không cần reload. |
| `message:updated` | `conversation:${conversationId}` | `{ conversationId, message }` | Cập nhật nội dung tin nhắn đã sửa cho tất cả thành viên trong room. |
| `message:deleted` | `conversation:${conversationId}` | `{ conversationId, messageId, deletedForEveryoneAt }` | Thông báo tin nhắn đã bị thu hồi để cập nhật UI sang trạng thái "Tin nhắn này đã bị xóa". |
| `message:error` | `socket` (Người gửi) | `{ success: false, error }` | Thông báo lỗi khi không vượt qua authorization hoặc validation. |
| `conversation:updated` | `user:${memberId}` (Tất cả thành viên) | `{ conversationId, lastMessageId, lastMessageAt }` | Đẩy tin nhắn mới nhất lên đầu danh sách hội thoại trong Sidebar của tất cả thành viên. |
| `typing:update` | `socket.to(conversation:${id})` | `{ conversationId, userId, displayName, username, isTyping }` | Cập nhật dòng trạng thái "Alice đang soạn tin nhắn..." tại thanh bên dưới. |

---

## 3. Quy Trình Gửi Tin Nhắn Real-time & Chống Trùng (Idempotency)

```mermaid
sequenceDiagram
    autonumber
    actor Alice as Alice (Client A)
    participant Socket as Socket.IO Server
    participant DB as MongoDB
    actor Bob as Bob (Client B)

    Alice->>Alice: Tạo optimistic message (status: 'sending', clientTempId)
    Alice->>Socket: message:send { conversationId, content, clientTempId }
    Socket->>DB: Conversation.findOne({ _id: conversationId, members: AliceId })
    alt Alice không phải thành viên
        Socket-->>Alice: message:error: "Bạn không có quyền..."
    else Hợp lệ
        Socket->>DB: Kiểm tra Message.findOne({ conversationId, senderId, clientTempId })
        alt Đã tồn tại (Client bấm gửi nhiều lần hoặc mạng retry)
            Socket-->>Alice: Ack callback({ success: true, data: existingMsg, duplicate: true })
        else Tin nhắn mới
            Socket->>DB: Message.create(...)
            Socket->>DB: Conversation.updateOne(lastMessageId, lastMessageAt)
            Socket->>Bob: Emit "message:new" tới room "conversation:id"
            Socket->>Bob: Emit "conversation:updated" tới room "user:BobId"
            Socket-->>Alice: Ack callback({ success: true, data: savedMsg })
            Alice->>Alice: Cập nhật status tin nhắn thành 'sent'
        end
    end
```

---

## 4. Độ Tin Cậy & Khả Năng Chịu Lỗi (Reliability & Resilience)

1. **MongoDB là nguồn dữ liệu chính thức (Single Source of Truth)**:
   - Mọi tin nhắn đều được lưu vào MongoDB trước khi phát sóng sự kiện. Socket.IO chỉ đóng vai trò là tầng chuyển phát nhanh (Event Transport Layer).
2. **Khử trùng lặp đa tầng (Multi-tier Deduplication)**:
   - **Tầng Client**: Khử trùng lặp trong state React bằng cách kiểm tra cả `_id` và `clientTempId`.
   - **Tầng Database**: Chỉ mục Unique Partial Index `{ conversationId: 1, senderId: 1, clientTempId: 1 }` đảm bảo tính toàn vẹn dữ liệu.
3. **Đồng bộ hóa sau khi Reconnect (Reconnect Synchronization)**:
   - Khi mạng bị gián đoạn và kết nối lại, client tự động gia nhập lại room cuộc trò chuyện và gọi API `chatService.getMessages(id, { limit: 30 })` để kéo toàn bộ tin nhắn đã gửi trong lúc offline.
4. **Hỗ trợ Đa tab (Multi-tab Support)**:
   - Nhờ room `user:${userId}`, khi người dùng mở nhiều tab hoặc nhiều thiết bị, sự kiện `conversation:updated` được gửi đồng thời tới tất cả các tab của người đó.

