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


---

## 5. Kiến Trúc Tín Hiệu & Cuộc Gọi Thoại WebRTC 1-1 (WebRTC Voice Call Signaling)

Hệ thống sử dụng **Socket.IO làm kênh trao đổi tín hiệu (Signaling Plane)** và **WebRTC RTCPeerConnection làm kênh truyền tải âm thanh trực tiếp giữa hai máy khách (Peer-to-Peer Media Plane)**. Dữ liệu âm thanh không đi qua máy chủ Socket.IO.

### 5.1 Bảng sự kiện tín hiệu cuộc gọi (WebRTC Call Events)

| Sự kiện (Event) | Hướng truyền | Payload | Mô tả & Ràng buộc bảo mật |
| :--- | :--- | :--- | :--- |
| `call:start` | Client -> Server | `{ conversationId, targetUserId, callType: 'voice', offer }` | Khởi tạo cuộc gọi. Xác thực 1-1 private, cả hai là thành viên, không bị chặn, callee trực tuyến và không bận (`BUSY`). Sinh `callId` duy nhất và đặt hẹn giờ đổ chuông (35 giây). |
| `call:incoming` | Server -> Callee | `{ callId, conversationId, callType, caller, offer, isMutedConversation }` | Thông báo cuộc gọi đến cho người nhận kèm thông tin người gọi và SDP Offer. |
| `call:accept` | Callee -> Server | `{ callId, answer }` | Chấp nhận cuộc gọi kèm SDP Answer. Chuyển trạng thái phiên sang `connected` và hủy hẹn giờ timeout. |
| `call:accepted` | Server -> Caller | `{ callId, conversationId, calleeId, answer }` | Thông báo cho người gọi biết đối phương đã chấp nhận và chuyển tiếp SDP Answer. |
| `call:offer` | Client -> Server -> Peer | `{ callId, offer }` | Trao đổi SDP Offer độc lập khi cần thiết lập hoặc tái đàm phán phiên WebRTC. |
| `call:answer` | Client -> Server -> Peer | `{ callId, answer }` | Trao đổi SDP Answer phản hồi cho SDP Offer. |
| `call:ice-candidate` | Client -> Server -> Peer | `{ callId, candidate }` | Chuyển tiếp các ứng viên mạng ICE Candidate giữa 2 người dùng để thiết lập đường truyền P2P tối ưu. |
| `call:media-toggle` | Client -> Server -> Peer | `{ callId, isAudioMuted }` | Đồng bộ trạng thái bật/tắt micro trong cuộc gọi thời gian thực. |
| `call:reject` | Callee -> Server | `{ callId, reason }` | Từ chối cuộc gọi đến. Hủy phiên gọi và giải phóng người dùng khỏi `userActiveCall`. |
| `call:rejected` | Server -> Both | `{ callId, conversationId, rejectedBy, reason }` | Phát thông báo từ chối cuộc gọi tới cả hai bên. |
| `call:end` | Client -> Server | `{ callId, reason }` | Kết thúc cuộc gọi đang diễn ra hoặc đang đổ chuông. Dọn dẹp phiên và dừng tracks. |
| `call:ended` | Server -> Both | `{ callId, conversationId, endedBy, reason }` | Thông báo cuộc gọi đã kết thúc cho cả hai người dùng. |
| `call:timeout` | Server -> Both | `{ callId, conversationId, reason }` | Tự động kích hoạt khi hết 35 giây đổ chuông mà người nhận không phản hồi. |
| `call:answered-elsewhere` | Server -> Callee other tabs | `{ callId }` | Ẩn popup đổ chuông trên các tab trình duyệt khác của người nhận khi một tab đã chấp nhận. |

### 5.2 Sơ đồ luồng tín hiệu cuộc gọi thoại WebRTC 1-1

```mermaid
sequenceDiagram
    autonumber
    actor Alice as Alice (Caller)
    participant Socket as Socket.IO Server
    actor Bob as Bob (Callee)

    Note over Alice: Alice bấm "Gọi thoại" trong hội thoại 1-1
    Alice->>Alice: getUserMedia({ audio: true }) & tạo RTCPeerConnection
    Alice->>Alice: pc.createOffer() & pc.setLocalDescription(offer)
    Alice->>Socket: call:start { conversationId, targetUserId: BobId, callType: 'voice', offer }
    Socket->>Socket: Kiểm tra xác thực, 1-1, chặn 2 chiều, Bob Online & không bận
    Socket-->>Alice: Ack callback({ success: true, callId })
    Socket->>Bob: call:incoming { callId, caller: Alice, offer }

    Note over Bob: Bob nghe chuông và hiển thị popup cuộc gọi đến
    alt Bob từ chối cuộc gọi
        Bob->>Socket: call:reject { callId, reason }
        Socket->>Alice: call:rejected { callId, reason }
        Alice->>Alice: Dừng local tracks & đóng RTCPeerConnection
    else Bob chấp nhận cuộc gọi
        Bob->>Bob: getUserMedia({ audio: true }) & tạo RTCPeerConnection
        Bob->>Bob: pc.setRemoteDescription(offer)
        Bob->>Bob: pc.createAnswer() & pc.setLocalDescription(answer)
        Bob->>Socket: call:accept { callId, answer }
        Socket->>Alice: call:accepted { callId, answer }
        Alice->>Alice: pc.setRemoteDescription(answer)

        par Trao đổi ICE Candidates qua Socket.IO Signaling
            Alice->>Socket: call:ice-candidate { callId, candidate }
            Socket->>Bob: call:ice-candidate { candidate }
            Bob->>Bob: pc.addIceCandidate(candidate)
        and
            Bob->>Socket: call:ice-candidate { callId, candidate }
            Socket->>Alice: call:ice-candidate { candidate }
            Alice->>Alice: pc.addIceCandidate(candidate)
        end

        Note over Alice,Bob: KẾT NỐI P2P THÀNH CÔNG (Direct WebRTC Audio Stream)
        Alice-->>Bob: Trao đổi âm thanh trực tiếp (Không qua máy chủ)

        opt Bật / Tắt micro
            Alice->>Alice: track.enabled = false
            Alice->>Socket: call:media-toggle { callId, isAudioMuted: true }
            Socket->>Bob: call:media-toggle { isAudioMuted: true }
            Bob->>Bob: Hiển thị "Đối phương đang tắt micro"
        end

        opt Kết thúc cuộc gọi
            Bob->>Socket: call:end { callId }
            Socket->>Alice: call:ended { callId }
            Socket->>Bob: call:ended { callId }
            Alice->>Alice: Dừng audio tracks & giải phóng tài nguyên micro
            Bob->>Bob: Dừng audio tracks & giải phóng tài nguyên micro
        end
    end
```

### 5.3 Cấu hình STUN / TURN

- **Môi trường phát triển:** Mặc định sử dụng các máy chủ STUN công cộng của Google (`stun:stun.l.google.com:19302`, `stun:stun1.l.google.com:19302`).
- **Môi trường Production:** Hỗ trợ cấu hình máy chủ TURN qua các biến môi trường:
  - `VITE_TURN_URL`
  - `VITE_TURN_USERNAME`
  - `VITE_TURN_CREDENTIAL`
- **Lưu ý kỹ thuật:** Máy chủ STUN chỉ hỗ trợ tìm kiếm địa chỉ IP công khai phản hồi (Reflexive Candidate). Trong các môi trường mạng phức tạp (Symmetric NAT, Firewall công ty hoặc trường học chặn cổng UDP), cần có máy chủ TURN (Relay) để đảm bảo khả năng kết nối 100%.

### 5.4 Đồng bộ Lịch sử Cuộc gọi (Call History Synchronization)

Khi một phiên gọi kết thúc (bất kể lý do thành công, nhỡ, từ chối hay hủy), Socket Server tự động:
1. Ghi một bản ghi tin nhắn mới vào MongoDB với `type: 'call'` và subdocument `callInfo`.
2. Tính toán `durationSeconds` (Server-authoritative) từ mốc `answeredAt`/`connectedAt` và `endedAt`.
3. Phát sự kiện `message:new` tới phòng `conversation:${conversationId}` và tới từng socket cá nhân `user:${callerId}`, `user:${calleeId}`:
   ```json
   {
     "conversationId": "65b...",
     "message": {
       "_id": "67b...",
       "conversationId": "65b...",
       "senderId": { "_id": "65a...", "username": "alice", "displayName": "Alice" },
       "type": "call",
       "content": "Cuộc gọi thoại",
       "callInfo": {
         "callId": "call_1793813...",
         "callerId": { "_id": "65a...", "username": "alice" },
         "receiverId": { "_id": "65b...", "username": "bob" },
         "callType": "audio",
         "status": "completed",
         "startedAt": "2026-11-05T00:10:00.000Z",
         "answeredAt": "2026-11-05T00:10:05.000Z",
         "endedAt": "2026-11-05T00:15:37.000Z",
         "durationSeconds": 332
       },
       "createdAt": "2026-11-05T00:15:37.000Z"
     }
   }
   ```
4. Phát sự kiện `conversation:updated` để cập nhật preview thanh bên (`lastMessageId`, `lastMessageAt`).


---

## 6. Các Sự Kiện Hệ Thống Bạn Bè & Tin Nhắn Chờ (Friend & Message Request Events)

| Tên sự kiện | Chiều phát | Dữ liệu (Payload) | Ý nghĩa nghiệp vụ |
| :--- | :---: | :--- | :--- |
| `friend:request-received` | Server $\rightarrow$ Client | `{ request: populatedFriendRequest }` | Báo cho người nhận biết có lời mời kết bạn mới, tăng badge đếm. |
| `friend:request-sent` | Server $\rightarrow$ Client | `{ request: populatedFriendRequest }` | Đồng bộ đa tab cho người gửi biết lời mời kết bạn đã được gửi đi. |
| `friend:request-accepted` | Server $\rightarrow$ Client | `{ friendshipId, friend }` | Thông báo lời mời kết bạn được đồng ý, tự động ẩn banner kết bạn. |
| `friend:request-rejected` | Server $\rightarrow$ Client | `{ requestId, rejectedBy, requesterId }` | Thông báo lời mời kết bạn bị từ chối, đưa banner về trạng thái `none`. |
| `friend:request-cancelled` | Server $\rightarrow$ Client | `{ requestId, cancelledBy, recipientId }` | Thông báo người gửi đã hủy lời mời kết bạn, cập nhật badge. |
| `friend:removed` | Server $\rightarrow$ Client | `{ removedUserId }` | Thông báo bị hủy kết bạn, đưa quan hệ và banner về trạng thái `none`. |
| `message:request-received` | Server $\rightarrow$ Client | `{ conversationId, requesterId }` | Báo cho người nhận có tin nhắn chờ từ người lạ, tăng badge Tin nhắn chờ. |
| `message:request-accepted` | Server $\rightarrow$ Client | `{ conversation }` | Thông báo yêu cầu tin nhắn chờ đã được duyệt, chuyển hội thoại sang danh sách chính. |
| `message:request-rejected` | Server $\rightarrow$ Client | `{ conversationId }` | Thông báo yêu cầu tin nhắn chờ bị từ chối, khóa gửi tin nhắn tiếp theo. |
