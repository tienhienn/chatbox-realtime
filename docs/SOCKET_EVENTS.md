# Tài Liệu Sự Kiện Real-time Socket.IO - Dự Án ChatWeb

Tài liệu này đặc tả chi tiết kiến trúc truyền thông hai chiều thời gian thực (Full-duplex Real-time Communication) giữa Client và Server thông qua **Socket.IO 4.x**, cơ chế bảo mật xác thực JWT, cơ chế phòng chống duplicate tin nhắn, quản lý trạng thái trực tuyến đa tab, các tương tác nâng cao (Reply, Reaction, Recall, Delete for me) và quy trình đồng bộ dữ liệu với **MongoDB**.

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
   - **Tự động gia nhập room cá nhân**: `user:${socket.user._id}` (phục vụ nhận thông báo riêng, đồng bộ đa tab trình duyệt và xóa tin nhắn phía cá nhân).
   - **Quản lý danh sách trực tuyến**: Lưu socketId vào `Map<userId, Set<socketId>>`. Nếu là socket đầu tiên, broadcast `user:status` (`isOnline: true`) tới toàn bộ client.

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
        Socket->>Socket: Cập nhật Multi-tab Online Tracker
    end
```

---

## 2. Danh Sách Các Sự Kiện (Socket Events)

### 2.1 Client $\rightarrow$ Server (Lắng nghe từ phía máy chủ)

| Tên sự kiện | Dữ liệu đầu vào (Payload) | Acknowledgement (Callback) | Mô tả & Ràng buộc bảo mật |
| :--- | :--- | :--- | :--- |
| `conversation:join` | `{ conversationId }` | `({ success, error })` | Gia nhập room `conversation:${conversationId}`. **Chỉ thành viên** trong `members` mới được phép gia nhập (trả về lỗi 403 nếu cố tình can thiệp). |
| `conversation:leave` | `{ conversationId }` | `({ success })` | Rời khỏi room hội thoại khi người dùng đóng khung chat. |
| `message:send` | `{ conversationId, content, type, attachments, replyTo, clientTempId }` | `({ success, data, error, duplicate })` | Gửi tin nhắn mới (text, image, file). Kiểm tra `replyTo` phải thuộc cùng cuộc trò chuyện và chưa bị thu hồi. **Lưu kiên cố vào MongoDB trước**, cập nhật `lastMessageAt`, sau đó mới broadcast. Hỗ trợ Idempotency qua `clientTempId`. |
| `message:edit` | `{ messageId, content }` | `({ success, data, error })` | Chỉnh sửa tin nhắn. **Chỉ chính chủ người gửi** mới có quyền sửa, đánh dấu `editedAt`. |
| `message:recall` / `message:delete` | `{ messageId }` | `({ success, messageId, error })` | Thu hồi tin nhắn cho mọi người (Soft Delete). **Chỉ chính chủ người gửi** mới có quyền thu hồi, gán `deletedForEveryoneAt`, làm mờ nội dung và xóa attachments. |
| `message:delete-me` | `{ messageId }` | `({ success, messageId, error })` | Ẩn tin nhắn chỉ ở phía mình (Delete for me). Bất kỳ thành viên nào cũng có quyền ẩn tin nhắn phía mình. Thêm user vào `deletedForUsers`. |
| `message:reaction` | `{ messageId, emoji }` | `({ success, reactions, error })` | Thả biểu cảm vào tin nhắn (❤️, 👍, 😂, 😮, 😢, 😡). Nếu cùng emoji: hủy; nếu khác emoji: cập nhật; chỉ tối đa 1 reaction/user. Không áp dụng cho tin đã thu hồi. |
| `typing:start` | `{ conversationId }` | Không | Phát tín hiệu người dùng bắt đầu gõ phím tới các thành viên khác trong room. |
| `typing:stop` | `{ conversationId }` | Không | Phát tín hiệu người dùng đã ngừng gõ phím. |

---

### 2.2 Server $\rightarrow$ Client (Phát từ máy chủ tới trình duyệt)

| Tên sự kiện | Phạm vi phát (Room / Target) | Dữ liệu kèm theo (Payload) | Mô tả |
| :--- | :--- | :--- | :--- |
| `message:new` | `conversation:${conversationId}` | `{ conversationId, message }` | Tin nhắn mới được tạo. Các client trong room hiển thị tức thời lên khung chat kèm metadata trích dẫn (`replyTo`) và tệp. |
| `message:updated` | `conversation:${conversationId}` | `{ conversationId, message }` | Cập nhật nội dung tin nhắn đã sửa cho tất cả thành viên trong room. |
| `message:recalled` / `message:deleted` | `conversation:${conversationId}` | `{ conversationId, messageId, deletedForEveryoneAt }` | Thông báo tin nhắn đã bị thu hồi cho mọi người. Cập nhật UI sang trạng thái "Tin nhắn đã được thu hồi". |
| `message:deleted-for-me` | `user:${userId}` (Chỉ người xóa) | `{ messageId }` | Ẩn tin nhắn tức thì trên tất cả các tab trình duyệt của chính người dùng đã chọn "Xóa ở phía tôi". |
| `message:reaction` | `conversation:${conversationId}` | `{ conversationId, messageId, reactions }` | Đồng bộ danh sách biểu cảm thời gian thực tới tất cả các thành viên trong cuộc trò chuyện. |
| `message:read` | `conversation:${conversationId}` | `{ conversationId, userId, readAt }` | Thông báo thành viên đã đọc tin nhắn, chuyển trạng thái từ `✓` (Đã gửi) sang `✓✓` (Đã xem). |
| `user:status` | Toàn hệ thống (`io.emit`) | `{ userId, isOnline, lastSeen }` | Cập nhật trạng thái trực tuyến / ngoại tuyến khi người dùng kết nối tab đầu tiên hoặc đóng tab cuối cùng. |
| `typing:update` | `socket.to(conversation:${id})` | `{ conversationId, userId, displayName, username, isTyping }` | Cập nhật dòng trạng thái "Alice đang soạn tin nhắn..." tại thanh bên dưới. |
| `conversation:updated` | `user:${memberId}` (Tất cả thành viên) | `{ conversationId, lastMessageId, lastMessageAt }` | Đẩy tin nhắn mới nhất lên đầu danh sách hội thoại trong Sidebar của tất cả thành viên và đồng bộ unread badge. |
| `group:member-added` | `conversation:${conversationId}` | `{ conversationId, member, addedBy }` | Thông báo thành viên mới được thêm vào nhóm chat. |
| `group:member-removed` | `conversation:${conversationId}` | `{ conversationId, memberId, removedBy }` | Thông báo thành viên đã bị xóa hoặc tự rời khỏi nhóm. |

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
    Alice->>Socket: message:send { conversationId, content, replyTo, clientTempId }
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

## 4. Quản Lý Trạng Thái Trực Tuyến Đa Tab (Multi-Tab Online Tracking)

1. **In-Memory Tracking qua `Map<userId, Set<socketId>>`**:
   - Khi Alice mở tab thứ nhất: Server ghi nhận socket ID mới. Kích thước `Set === 1` $\rightarrow$ Server phát sự kiện `user:status` (`isOnline: true`).
   - Khi Alice mở thêm tab thứ hai: Server thêm socket ID mới vào Set. Kích thước `Set > 1` $\rightarrow$ Không phát lại sự kiện để tối ưu băng thông mạng.
   - Khi Alice đóng một tab: Server xóa socket ID đó khỏi Set. Nếu vẫn còn ít nhất 1 tab hoạt động (`Set.size > 0`), Alice vẫn được giữ nguyên trạng thái Online.
   - Khi Alice đóng toàn bộ các tab (`Set.size === 0`):
     - Xóa userId khỏi Map.
     - Cập nhật thời điểm `lastSeen = new Date()` vào MongoDB đúng một lần duy nhất.
     - Phát sự kiện `user:status` (`isOnline: false, lastSeen`) tới toàn bộ client.
