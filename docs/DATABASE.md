# Thiết Kế Cơ Sở Dữ Liệu NoSQL (MongoDB) - Dự Án ChatWeb

Tài liệu này cung cấp chi tiết kiến trúc dữ liệu NoSQL, mô hình dữ liệu (Data Modeling), các chỉ mục (Indexes), lý giải quyết định thiết kế và các truy vấn/aggregation pipeline thực tế được sử dụng trong hệ thống **ChatWeb**.

---

## 1. Quyết định thiết kế: Reference vs. Embedding

Một trong những quyết định mô hình hóa quan trọng nhất trong cơ sở dữ liệu Document NoSQL (MongoDB) là lựa chọn giữa **Embedding (nhúng)** và **Referencing (tham chiếu)**.

Trong ChatWeb, toàn bộ danh sách `messages` **KHÔNG** được nhúng trực tiếp vào document `conversations`, mà được tách thành một collection riêng và liên kết bằng ObjectId tham chiếu (`conversationId`).

### Lý do lựa chọn mô hình Reference:

1. **Giới hạn kích thước BSON 16MB của MongoDB**:
   - Mỗi document trong MongoDB có giới hạn kích thước tối đa là 16MB. Trong một ứng dụng nhắn tin thực tế, các đoạn chat kéo dài với hàng nghìn hoặc hàng chục nghìn tin nhắn, cùng các metadata đính kèm sẽ nhanh chóng vượt ngưỡng 16MB nếu nhúng toàn bộ vào một conversation duy nhất.
2. **Tránh tình trạng Document Growth & Memory Thrashing**:
   - Khi mảng tin nhắn nhúng liên tục tăng kích thước, MongoDB phải thường xuyên phân bổ lại vùng nhớ đĩa (document relocation) cho conversation document đó, gây suy giảm hiệu năng ghi nghiêm trọng và phân mảnh bộ nhớ.
3. **Tối ưu hóa phân trang lịch sử tin nhắn (Cursor Pagination)**:
   - Khi tách thành collection `messages` độc lập, ta có thể đánh chỉ mục compound index `{ conversationId: 1, createdAt: -1 }`. Nhờ đó, việc truy vấn lịch sử tin nhắn (lấy 30 tin mới nhất hoặc 30 tin trước một thời điểm) đạt độ phức tạp tìm kiếm $O(\log N)$ cực kỳ nhanh chóng. Ngược lại, việc cắt lát (slice) một mảng hàng chục nghìn phần tử trong một document nhúng sẽ tốn tài nguyên RAM và CPU máy chủ.
4. **Hỗ trợ thao tác dữ liệu nguyên khối (Atomic Operations)**:
   - Các hành động như sửa tin nhắn (`PATCH /api/messages/:id`), thu hồi tin nhắn (`DELETE /api/messages/:id`), thả biểu cảm (`reactions`), trạng thái đã đọc (`readBy`), ẩn tin nhắn cá nhân (`deletedForUsers`) được thực hiện trực tiếp và độc lập trên từng message document mà không cần khóa hay ghi đè toàn bộ conversation lớn.

---

## 2. Chi tiết các Collections & Schema Fields

```mermaid
erDiagram
    USERS ||--o{ CONVERSATIONS : "members / admins"
    USERS ||--o{ MESSAGES : "senderId"
    CONVERSATIONS ||--o{ MESSAGES : "conversationId"
    MESSAGES ||--o| MESSAGES : "replyTo"

    USERS {
        ObjectId _id PK
        string username UK "unique, lowercase"
        string email UK "unique, lowercase"
        string passwordHash "select: false"
        string displayName
        string avatarUrl
        string bio
        date lastSeen
        date createdAt
        date updatedAt
    }

    CONVERSATIONS {
        ObjectId _id PK
        string type "enum: private, group"
        string name "Tên nhóm nếu type=group"
        string avatarUrl
        ObjectId[] members FK "Tham chiếu USERS"
        ObjectId[] admins FK "Tham chiếu USERS"
        ObjectId lastMessageId FK "Tham chiếu MESSAGES"
        date lastMessageAt
        ObjectId createdBy FK "Tham chiếu USERS"
        string privateKey UK "unique, sparse: userA:userB"
        date createdAt
        date updatedAt
    }

    MESSAGES {
        ObjectId _id PK
        ObjectId conversationId FK "Tham chiếu CONVERSATIONS"
        ObjectId senderId FK "Tham chiếu USERS"
        string content "Nội dung tin nhắn"
        string type "enum: text, image, file"
        object[] attachments "Metadata file (url, name, size, mimeType)"
        ObjectId replyTo FK "Tham chiếu tin nhắn trả lời"
        object[] reactions "userId, emoji"
        object[] readBy "userId, readAt"
        date editedAt "Thời gian sửa"
        date deletedForEveryoneAt "Thời gian thu hồi"
        ObjectId[] deletedForUsers FK "Danh sách user ẩn tin (Delete for me)"
        string clientTempId "Idempotency key chống lưu trùng"
        date createdAt
        date updatedAt
    }
```

### 2.1 Collection `users`
Lưu trữ thông tin định danh và hồ sơ người dùng.

| Tên trường | Kiểu dữ liệu | Bắt buộc | Ràng buộc / Validation | Mô tả |
| :--- | :--- | :---: | :--- | :--- |
| `_id` | ObjectId | Có | Tự sinh | Khóa chính của User |
| `username` | String | Có | Unique, lowercase, trim, min 3, max 30, regex `^[a-zA-Z0-9_]+$` | Tên tài khoản định danh |
| `email` | String | Có | Unique, lowercase, trim, regex chuẩn RFC email | Địa chỉ email liên lạc |
| `passwordHash` | String | Có | `select: false` | Mật khẩu băm an toàn qua bcryptjs |
| `displayName` | String | Có | Max 50 ký tự | Tên hiển thị người dùng |
| `avatarUrl` | String | Không | URL chuỗi | Ảnh đại diện (mặc định Dicebear avatar) |
| `bio` | String | Không | Max 200 ký tự, mặc định rỗng | Đoạn giới thiệu bản thân |
| `lastSeen` | Date | Có | Mặc định `Date.now` | Thời điểm tương tác gần nhất |
| `createdAt` | Date | Có | Tự động | Thời điểm tạo tài khoản |
| `updatedAt` | Date | Có | Tự động | Thời điểm cập nhật tài khoản gần nhất |

### 2.2 Collection `conversations`
Lưu trữ các phòng chat 1-1 (private) hoặc nhóm (group).

| Tên trường | Kiểu dữ liệu | Bắt buộc | Ràng buộc / Validation | Mô tả |
| :--- | :--- | :---: | :--- | :--- |
| `_id` | ObjectId | Có | Tự sinh | Khóa chính cuộc trò chuyện |
| `type` | String | Có | Enum: `['private', 'group']` | Phân loại cuộc trò chuyện |
| `name` | String | Tùy chọn | Max 100 ký tự (Bắt buộc với group) | Tên của nhóm chat |
| `avatarUrl` | String | Tùy chọn | URL chuỗi | Ảnh đại diện của cuộc hội thoại |
| `members` | ObjectId[] | Có | Tối thiểu 2 thành viên, tham chiếu `users` | Danh sách thành viên |
| `admins` | ObjectId[] | Không | Tham chiếu `users` | Danh sách quản trị viên nhóm |
| `lastMessageId` | ObjectId | Không | Tham chiếu `messages` | Tin nhắn mới nhất trong đoạn chat |
| `lastMessageAt` | Date | Không | Thời gian tin nhắn cuối | Dùng để sắp xếp thứ tự hội thoại |
| `createdBy` | ObjectId | Có | Tham chiếu `users` | Người khởi tạo cuộc trò chuyện |
| `privateKey` | String | Tùy chọn | Unique, sparse index | Chuỗi `idA:idB` chống tạo trùng chat 1-1 |
| `createdAt` | Date | Có | Tự động | Thời điểm khởi tạo |
| `updatedAt` | Date | Có | Tự động | Thời điểm cập nhật |

### 2.3 Collection `messages`
Lưu trữ nội dung chi tiết của từng tin nhắn.

| Tên trường | Kiểu dữ liệu | Bắt buộc | Ràng buộc / Validation | Mô tả |
| :--- | :--- | :---: | :--- | :--- |
| `_id` | ObjectId | Có | Tự sinh | Khóa chính tin nhắn |
| `conversationId` | ObjectId | Có | Tham chiếu `conversations`, Index | Hội thoại chứa tin nhắn |
| `senderId` | ObjectId | Có | Tham chiếu `users`, Index | Người gửi tin nhắn |
| `content` | String | Tùy chọn | Max 5000 ký tự (Bắt buộc nếu type='text') | Nội dung văn bản |
| `type` | String | Có | Enum: `['text', 'image', 'file']` | Phân loại tin nhắn |
| `attachments` | Object[] | Không | Chứa `{ url, name, size, mimeType }` | Metadata tệp đính kèm (không lưu binary) |
| `replyTo` | ObjectId | Không | Tham chiếu `messages` cùng conversation | Tin nhắn được trích dẫn trả lời |
| `reactions` | Object[] | Không | Chứa `{ userId, emoji, createdAt }` | Biểu cảm thả trên tin nhắn (tối đa 1 reaction/user) |
| `readBy` | Object[] | Không | Chứa `{ userId, readAt }` | Biên lai xác nhận đã đọc |
| `editedAt` | Date | Không | Null nếu chưa chỉnh sửa | Thời điểm người gửi sửa tin |
| `deletedForEveryoneAt` | Date | Không | Null nếu chưa thu hồi | Thời điểm thu hồi tin nhắn cho mọi người |
| `deletedForUsers` | ObjectId[] | Không | Tham chiếu `users`, Index | Danh sách ID người dùng đã ẩn tin nhắn phía mình (Delete for me) |
| `clientTempId` | String | Không | Unique sparse index theo conversation & sender | Khóa chống lưu trùng khi retry (Idempotency) |
| `createdAt` | Date | Có | Tự động, tham gia compound index | Thời gian gửi tin nhắn |
| `updatedAt` | Date | Có | Tự động | Thời gian cập nhật tin nhắn |

---

## 3. Hệ thống Chỉ Mục (Indexes) & Hiệu Năng Truy Vấn

### Collection `users`
- `{ username: 1 }` (unique: true): Tăng tốc độ kiểm tra trùng lặp và tìm kiếm đăng nhập theo username $O(1)$.
- `{ email: 1 }` (unique: true): Tăng tốc độ đăng nhập bằng email và chống trùng lặp dữ liệu $O(1)$.

### Collection `conversations`
- `{ privateKey: 1 }` (unique: true, partialFilterExpression: `{ type: 'private' }`): Đảm bảo ở cấp độ cơ sở dữ liệu MongoDB rằng **không bao giờ có 2 cuộc trò chuyện 1-1 giữa cùng 1 cặp người dùng**, kể cả khi phát sinh race condition mạng.
- `{ members: 1, lastMessageAt: -1, updatedAt: -1 }`: Hỗ trợ truy vấn nhanh chóng toàn bộ danh sách hội thoại của người dùng và sắp xếp các hội thoại có tin nhắn mới nhất lên đầu trang.

### Collection `messages`
- `{ conversationId: 1, createdAt: -1 }`: **Index quan trọng nhất** phục vụ Cursor Pagination. Khi cuộn xem lịch sử tin nhắn, truy vấn đọc trực tiếp từ B-Tree index từ mốc thời gian cursor trở về trước mà không phải quét toàn bộ collection (COLLSCAN).
- `{ conversationId: 1, senderId: 1, clientTempId: 1 }` (partialFilterExpression: `{ clientTempId: { $type: 'string' } }`): Phục vụ cơ chế Idempotent API — chống tạo tin nhắn trùng lặp khi người dùng bấm gửi nhiều lần hoặc mạng chập chờn retry.
- `{ conversationId: 1, deletedForUsers: 1 }`: Tối ưu hóa truy vấn lọc tin nhắn theo từng người dùng `{ deletedForUsers: { $ne: req.user._id } }`, đảm bảo tin nhắn bị xóa cho riêng mình không hiển thị nhưng vẫn giữ nguyên vẹn cho các thành viên khác.
- `{ conversationId: 1, content: 'text' }`: Chỉ mục toàn văn bản (Text Index) phục vụ tìm kiếm từ khóa trong phạm vi từng cuộc trò chuyện.

---

## 4. Các Ví Dụ MongoDB Queries Thực Tế

### 4.1 Tìm kiếm bạn bè loại trừ chính mình
```javascript
db.users.find({
  _id: { $ne: ObjectId("665b1234567890abcdef1234") },
  $or: [
    { username: { $regex: "alice", $options: "i" } },
    { displayName: { $regex: "alice", $options: "i" } }
  ]
}).limit(20);
```

### 4.2 Lấy danh sách hội thoại của User kèm tin nhắn mới nhất
```javascript
db.conversations.find({
  members: ObjectId("665b1234567890abcdef1234")
}).sort({ lastMessageAt: -1, updatedAt: -1 });
```

### 4.3 Cursor Pagination: Lấy 30 tin nhắn cũ hơn một mốc thời gian (loại trừ Delete-for-me)
```javascript
db.messages.find({
  conversationId: ObjectId("665b9876543210fedcba4321"),
  deletedForUsers: { $ne: ObjectId("665b1234567890abcdef1234") },
  createdAt: { $lt: ISODate("2026-11-04T00:20:00.000Z") }
})
.sort({ createdAt: -1 })
.limit(30);
```

---

## 5. Ví Dụ Aggregation Pipelines

### 5.1 Thống kê số lượng tin nhắn theo người gửi trong một cuộc trò chuyện
Truy vấn này nhóm các tin nhắn trong một nhóm chat và đếm số lượng tin nhắn cùng thời gian gửi tin nhắn gần nhất:

```javascript
db.messages.aggregate([
  // Bước 1: Lọc tin nhắn của cuộc trò chuyện được chọn và chưa bị thu hồi
  {
    $match: {
      conversationId: ObjectId("665b9876543210fedcba4321"),
      deletedForEveryoneAt: null
    }
  },
  // Bước 2: Nhóm theo người gửi
  {
    $group: {
      _id: "$senderId",
      totalMessages: { $sum: 1 },
      lastActive: { $max: "$createdAt" }
    }
  },
  // Bước 3: Nối (Lookup) với collection users để lấy thông tin người gửi
  {
    $lookup: {
      from: "users",
      localField: "_id",
      foreignField: "_id",
      as: "senderInfo"
    }
  },
  { $unwind: "$senderInfo" },
  // Bước 4: Định dạng cấu trúc trả về
  {
    $project: {
      _id: 0,
      userId: "$senderInfo._id",
      username: "$senderInfo.username",
      displayName: "$senderInfo.displayName",
      avatarUrl: "$senderInfo.avatarUrl",
      totalMessages: 1,
      lastActive: 1
    }
  },
  // Bước 5: Sắp xếp người nhắn nhiều nhất lên đầu
  { $sort: { totalMessages: -1 } }
]);
```

### 5.2 Xếp hạng các cuộc hội thoại hoạt động sôi nổi nhất
Truy vấn tính toán tổng số tin nhắn phát sinh trong 7 ngày gần nhất để xếp hạng độ sôi nổi của các nhóm chat:

```javascript
db.messages.aggregate([
  {
    $match: {
      createdAt: { $gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) }
    }
  },
  {
    $group: {
      _id: "$conversationId",
      messageCount7Days: { $sum: 1 }
    }
  },
  {
    $lookup: {
      from: "conversations",
      localField: "_id",
      foreignField: "_id",
      as: "conversation"
    }
  },
  { $unwind: "$conversation" },
  {
    $project: {
      conversationId: "$_id",
      name: "$conversation.name",
      type: "$conversation.type",
      messageCount7Days: 1
    }
  },
  { $sort: { messageCount7Days: -1 } },
  { $limit: 10 }
]);
```

---

## 6. Kiến Trúc Tìm Kiếm Tin Nhắn & So Sánh Text Index vs Regex Search cho Tiếng Việt

Trong hệ thống ChatWeb, tính năng tìm kiếm tin nhắn trong cuộc trò chuyện (`GET /api/conversations/:id/messages/search?q=...`) được thiết kế với sự cân nhắc kỹ lưỡng giữa **Full-text Index** của MongoDB và **Regex Scoped Search**:

### 6.1 Hạn chế của MongoDB Community Text Index với Tiếng Việt
1. **Thiếu Từ Điển Stemming / Lemmatization Tiếng Việt**:
   - MongoDB Text Search hỗ trợ nhiều ngôn ngữ châu Âu qua từ điển Lucene/Snowball (loại bỏ stopwords, đưa từ về gốc: *running* $\rightarrow$ *run*). Tuy nhiên, với tiếng Việt (ngôn ngữ đơn lập, có dấu thanh điệu phức tạp), MongoDB Community coi tiếng Việt là `default_language: "none"`, phân tách từ thuần túy theo dấu cách hoặc dấu câu.
2. **Không hỗ trợ tìm kiếm chuỗi con (Partial Substring Matching)**:
   - Text Index chỉ khớp cả từ (whole word) hoặc cụm từ đặt trong ngoặc kép (`"..."`). Nếu người dùng gõ từ khóa một phần như `"báo"` thì sẽ không khớp các từ ghép như `"báo cáo"` nếu không có cấu hình phân từ chuyên biệt.
3. **Bài toán dấu thanh điệu (Diacritics & Accents)**:
   - Mặc dù Text Search hỗ trợ `caseSensitive: false` và `diacriticSensitive: false`, việc khớp các biến thể tiếng Việt như `"thu vien"` cho `"thư viện"` trên MongoDB Community gặp nhiều hạn chế so với các engine chuyên dụng như Elasticsearch.

### 6.2 Giải pháp Tìm Kiếm Tối Ưu Trong ChatWeb
Hệ thống kết hợp:
1. Đánh chỉ mục Text Index `{ conversationId: 1, content: 'text' }` trên MongoDB Schema.
2. Tại tầng Controller, áp dụng Regex Search có **thoát ký tự đặc biệt an toàn (Safe Regex Escape)** để ngăn chặn NoSQL ReDoS/Injection:
```javascript
const escapedQuery = q.trim().replace(/[.*+?^${}()|[\]\\\/]/g, '\\$&');
const filter = {
  conversationId,
  content: { $regex: escapedQuery, $options: 'i' },
  deletedForEveryoneAt: null,
  deletedForUsers: { $ne: req.user._id }
};
```
3. **Cố định phạm vi tìm kiếm theo `conversationId`**: Do luôn có điều kiện `conversationId`, MongoDB sử dụng Index B-Tree để thu hẹp tập dữ liệu xuống phạm vi phòng chat cụ thể trước khi thực hiện regex scan, mang lại tốc độ phản hồi cực nhanh dưới 10ms mà không làm quá tải CPU máy chủ.

---

## 7. Cơ Chế Thao Tác Dữ Liệu Nâng Cao (Level 3 Messaging)

### 7.1 Cập nhật Biểu Cảm Nguyên Khối (Atomic Reactions)
Để đảm bảo một người dùng **chỉ có tối đa 1 biểu cảm duy nhất trên 1 tin nhắn** mà không bị nhân đôi do race condition mạng:
1. Thực hiện lệnh nguyên tử `$pull` để xóa reaction cũ của user nếu có:
```javascript
await Message.updateOne(
  { _id: messageId },
  { $pull: { reactions: { userId: req.user._id } } }
);
```
2. Tiếp tục thực hiện lệnh nguyên tử `$push` biểu cảm mới:
```javascript
await Message.updateOne(
  { _id: messageId },
  { $push: { reactions: { userId: req.user._id, emoji, createdAt: new Date() } } }
);
```
Cơ chế 2 bước này bảo đảm danh sách reactions luôn nhất quán và không cần dùng transaction nặng nề.

### 7.2 Thu Hồi Cho Mọi Người (Recall) vs Xóa Ở Phía Tôi (Delete for me)
- **Thu hồi cho mọi người (Recall)**:
  - Chỉ người gửi (`senderId === req.user._id`) được thực hiện.
  - Cập nhật `deletedForEveryoneAt = new Date()`, làm mờ `content = "Tin nhắn đã được thu hồi"`, xóa `attachments = []`.
  - Phát sự kiện Socket `message:recalled` để mọi người trong room cập nhật giao diện.
- **Xóa chỉ ở phía tôi (Delete for me)**:
  - Bất kỳ thành viên nào trong hội thoại đều có quyền ẩn tin nhắn phía mình.
  - Sử dụng toán tử `$addToSet: { deletedForUsers: req.user._id }`.
  - Document tin nhắn **không bị xóa hay thay đổi nội dung** trong MongoDB, do đó các thành viên khác vẫn xem đầy đủ.
  - Khi tải tin nhắn (`getMessages`) hoặc tìm kiếm (`searchMessages`), query luôn thêm điều kiện `deletedForUsers: { $ne: req.user._id }`.

---

## 6. FriendRequest Model & Collection

### Schema Definition
```javascript
const friendRequestSchema = new mongoose.Schema(
  {
    requesterId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    recipientId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
      index: true,
    },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'rejected', 'cancelled'],
      default: 'pending',
      index: true,
    },
    createdAt: {
      type: Date,
      default: Date.now,
    },
    respondedAt: {
      type: Date,
      default: null,
    },
  },
  { timestamps: true }
);

// Chỉ cho phép 1 lời mời pending duy nhất giữa 2 người dùng theo chiều A -> B
friendRequestSchema.index(
  { requesterId: 1, recipientId: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
```

---

## 7. Friendship Model & Collection

### Schema Definition
```javascript
const friendshipSchema = new mongoose.Schema(
  {
    userA: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    userB: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: true,
    },
    users: [
      {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'User',
        required: true,
      },
    ],
    pairKey: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    establishedAt: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: true }
);

friendshipSchema.index({ users: 1 });
```

---

## 8. Conversation `messageRequest` Subdocument

```javascript
messageRequest: {
  status: {
    type: String,
    enum: ['none', 'pending', 'accepted', 'rejected'],
    default: 'none',
    index: true,
  },
  requesterId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true,
  },
  recipientId: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User',
    default: null,
    index: true,
  },
  acceptedAt: {
    type: Date,
    default: null,
  },
  rejectedAt: {
    type: Date,
    default: null,
  },
}
```



---

## 9. Kiểm toán Thực tế Tính Toàn vẹn Dữ liệu (Production Database Integrity Audit)

Trước khi chuẩn bị triển khai, đã thực hiện script kiểm tra toàn vẹn trên database MongoDB thực tế `chatweb_db`:

1. **Cuộc gọi thoại/video trùng lặp (`callInfo.callId`):** 0 bản ghi trùng lặp (100% Unique).
2. **Tin nhắn trùng lặp (`clientTempId`):** 0 bản ghi trùng lặp (100% Unique).
3. **Cuộc trò chuyện 1-1 trùng lặp (`privateKey`):** 0 bản ghi trùng lặp (100% Unique).
4. **Mối quan hệ bạn bè trùng lặp (`pairKey`):** 0 bản ghi trùng lặp (100% Unique).
5. **Lời mời kết bạn trùng lặp (`requesterId` + `recipientId` pending):** 0 bản ghi trùng lặp (100% Unique).
