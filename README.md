# ChatWeb - Ứng Dụng Nhắn Tin Web Thời Gian Thực

> **Đồ án cuối kỳ môn học: Cơ sở dữ liệu phi quan hệ (NoSQL)**  
> **Số lượng thành viên:** 2 sinh viên  
> **Ngăn xếp công nghệ:** MongoDB 8.0 (Docker Compose) • Express.js • React.js • Node.js • Socket.IO • Tailwind CSS

---

## 1. Giới thiệu dự án

**ChatWeb** là hệ thống ứng dụng nhắn tin thời gian thực được thiết kế và xây dựng trên nền tảng cơ sở dữ liệu phi quan hệ **MongoDB**. Dự án khai thác ưu thế của NoSQL trong việc lưu trữ dữ liệu dạng Document (BSON/JSON) linh hoạt, hỗ trợ lưu trữ các luồng hội thoại không cấu trúc cố định, tin nhắn đa phương tiện và khả năng mở rộng dữ liệu thời gian thực thông qua Socket.IO.

Cơ sở dữ liệu MongoDB được đóng gói chuẩn hóa bằng **Docker Compose** với **Named Volume** (`chatweb_mongo_data`) nhằm đảm bảo tính bền vững dữ liệu, tránh xung đột cổng với các service máy chủ khác và hỗ trợ triển khai đồng bộ giữa các môi trường.

---

## 2. Ngăn xếp công nghệ & Phiên bản

| Thành phần | Công nghệ | Phiên bản | Mục đích sử dụng |
| :--- | :--- | :--- | :--- |
| **Container Engine** | Docker Compose | `v2.40.x / Engine 28.x` | Điều phối container MongoDB và quản lý Named Volume |
| **Database** | MongoDB Server | `8.0 (Docker)` | Cơ sở dữ liệu NoSQL containerized (ánh xạ cổng host `27018:27017`) |
| **Database Tool** | MongoDB Compass | `1.53.x` | Giao diện GUI xem và thao tác dữ liệu trực quan phục vụ báo cáo |
| **Database CLI** | MongoDB Shell (`mongosh`) | `2.14.x` | Công cụ dòng lệnh thực thi truy vấn NoSQL |
| **Backend Runtime** | Node.js | `v22.12.0` | Nền tảng thực thi JavaScript phía máy chủ |
| **Backend Framework** | Express.js | `^4.21.2` | Xây dựng RESTful API, Middleware bảo mật và định tuyến |
| **ODM** | Mongoose | `^8.9.5` | Quản lý schema, kết nối và ánh xạ dữ liệu MongoDB |
| **Real-time** | Socket.IO | `^4.8.1` | Truyền thông hai chiều thời gian thực qua WebSocket |
| **Uploads** | Multer | `^2.5.0` | Xử lý tải ảnh (5MB) và tài liệu/tệp tin (25MB) lên đĩa cứng cục bộ |
| **Bảo mật** | Helmet, bcryptjs, JWT | Tối tân | Mã hóa mật khẩu, tạo token xác thực, lọc extension nguy hiểm và bảo vệ HTTP headers |
| **Frontend Framework**| React.js + Vite | `React 19` / `Vite 8` | Xây dựng giao diện Single Page Application hiện đại |
| **CSS Framework** | Tailwind CSS | `v4.x` | Thiết kế giao diện responsive và trực quan |
| **Icon Set** | Lucide React | `^1.x` | Bộ icon SVG hiện đại, tối ưu hiệu năng |
| **HTTP Client** | Axios | `^1.7.x` | Giao tiếp với REST API từ Frontend |

---

## 3. Tính năng hệ thống hoàn chỉnh

### 3.1 Tính Năng Nhắn Tin Nâng Cao Mức 3 (Level 3 Messaging)
1. **Trả lời tin nhắn (Reply Message)**:
   - Thanh trích dẫn hiển thị trước khi gửi (Quote preview) kèm nút hủy.
   - Bấm vào trích dẫn sẽ tự động cuộn mượt mà (smooth scroll) và highlight tin nhắn gốc.
   - Nhận diện trực quan nếu tin nhắn gốc đã bị thu hồi.
   - Kiểm tra ràng buộc phía Backend: chỉ được reply tin nhắn trong cùng hội thoại và chưa bị thu hồi.
2. **Thả biểu cảm tin nhắn (Message Reactions)**:
   - Bộ 6 biểu cảm: ❤️, 👍, 😂, 😮, 😢, 😡.
   - Mỗi người dùng chỉ có tối đa 1 biểu cảm duy nhất trên mỗi tin nhắn tại một thời điểm (chống duplicate).
   - Hỗ trợ đổi sang emoji khác hoặc bấm lại để hủy (toggle off).
   - Cập nhật nguyên tử (Atomic Update) trên MongoDB bằng `$pull` sau đó `$push`.
   - Đồng bộ real-time tức thời qua sự kiện `message:reaction`.
3. **Thu hồi tin nhắn & Xóa ở phía tôi (Recall vs. Delete for me)**:
   - **Thu hồi cho mọi người (Recall)**: Chỉ người gửi được thu hồi. Soft-delete gán `deletedForEveryoneAt`, nội dung đổi thành *"Tin nhắn đã được thu hồi"*, xóa attachments. Broadcast tới tất cả thành viên.
   - **Xóa chỉ ở phía tôi (Delete for me)**: Bất kỳ ai cũng có thể ẩn tin nhắn phía mình. Thêm user vào `deletedForUsers: [ObjectId]`. **Document không bị xóa trong MongoDB**, các thành viên khác vẫn xem bình thường. Đồng bộ tức thời trên mọi tab của người dùng qua `message:deleted-for-me`.
4. **Gửi tệp đính kèm (File Attachments)**:
   - Upload lưu tại `server/uploads/files/`, giới hạn 25MB.
   - Chặn toàn bộ tệp thực thi / script nguy hiểm (`.exe`, `.bat`, `.cmd`, `.sh`, `.php`, `.js`, v.v.).
   - Thẻ hiển thị tệp đính kèm với tên file, định dạng dung lượng thân thiện (KB, MB) và nút tải về trực tiếp.
5. **Tìm kiếm tin nhắn trong hội thoại (Search Messages)**:
   - API `GET /api/conversations/:id/messages/search?q=...&page=...&limit=...`.
   - Tìm kiếm từ khóa an toàn (Safe Regex Escape), tự động loại trừ tin đã thu hồi và tin đã bị ẩn phía cá nhân.
   - Ngăn kéo tìm kiếm (Search Drawer) trực quan, bấm kết quả tự động nhảy đến đúng vị trí tin nhắn trong đoạn chat.
6. **Đồng bộ huy hiệu tin chưa đọc (Unread Notifications)**:
   - Hiển thị badge số tin chưa đọc trên Sidebar cho từng cuộc trò chuyện.
   - Tự động xóa badge và đánh dấu đã đọc khi mở chat (`POST /api/conversations/:id/read`).
   - Đồng bộ đa tab thời gian thực qua Socket.IO.

### 3.2 Tính Năng Nền Tảng (Level 1 & Level 2)
- **Trò chuyện Nhóm (Group Chat & Roles)**: Tạo nhóm, thêm/xóa thành viên (phân quyền Admin/Member), tự rời nhóm.
- **Trạng thái Trực tuyến & Multi-Tab Tracking**: Nhận diện online/offline chính xác, chỉ ghi `lastSeen` vào MongoDB một lần duy nhất khi offline hoàn toàn.
- **Chỉ báo Đang Soạn Tin (Typing Indicator)**: Hiển thị thời gian thực, lưu in-memory không ghi rác vào DB.
- **Biên lai đã đọc (Read Receipts)**: Hiển thị dấu kiểm `✓` (Đã gửi) và `✓✓` (Đã xem).
- **Gửi hình ảnh & Emoji Picker**: Tải ảnh (5MB), xem trước thumbnail, Lightbox phóng to ảnh và bảng chọn Emoji tiện ích.
- **Hồ sơ cá nhân (User Profile Sync)**: Đổi tên hiển thị, avatar, bio và đồng bộ thời gian thực.
- **Bảo mật & Idempotency**: JWT Cookie HTTP-only, chống duplicate tin nhắn bằng `clientTempId`.

---

## 4. Cấu trúc thư mục

```text
chatweb/ (Thư mục gốc)
├── client/                     # Mã nguồn Frontend (React 19 + Vite 8)
│   ├── public/                 # Static assets
│   ├── src/
│   │   ├── components/         # Các React component (StatusCard.jsx, ...)
│   │   ├── pages/              # Các trang chính (ChatApp.jsx, Login.jsx, Profile.jsx, ...)
│   │   ├── services/           # Kết nối API Axios & Socket.IO client
│   │   ├── App.jsx             # React Router định tuyến
│   │   ├── main.jsx            # Điểm vào chính của React
│   │   └── index.css           # Cấu hình Tailwind CSS
│   ├── package.json            # Dependencies Frontend
│   └── vite.config.js          # Cấu hình Vite & Tailwind
│
├── server/                     # Mã nguồn Backend (Node.js + Express)
│   ├── uploads/                # Thư mục lưu trữ tệp tin tải lên cục bộ
│   │   ├── images/             # Ảnh đính kèm tin nhắn (tối đa 5MB)
│   │   └── files/              # Tệp tài liệu đính kèm (tối đa 25MB)
│   ├── scripts/                # Scripts sao lưu và phục hồi dữ liệu DB
│   │   ├── backup-local.js     # Trích xuất dữ liệu từ MongoDB Local
│   │   └── restore-data.js     # Nạp dữ liệu vào MongoDB Docker
│   ├── src/
│   │   ├── socket/             # Socket.IO handlers (events, reactions, recall, online tracking)
│   │   ├── controllers/        # Controllers REST API (auth, user, conversation, message, upload)
│   │   ├── middleware/         # Auth JWT, Multer upload, Validation, Security filter
│   │   ├── models/             # Mongoose Schemas (User, Conversation, Message)
│   │   └── server.js           # Express Server, Mongoose, Socket.IO, Static File Serving
│   ├── test/                   # Kiểm thử tự động (REST API, Socket.IO, Level 2, Level 3)
│   ├── .env                    # Biến môi trường Backend (kết nối cổng 27018)
│   ├── .env.example            # Bản mẫu biến môi trường Backend
│   └── package.json            # Dependencies Backend
│
├── backups/                    # Thư mục lưu các bản sao lưu JSON dữ liệu
├── docs/                       # Tài liệu kỹ thuật chi tiết
│   ├── SETUP.md                # Hướng dẫn cài đặt chi tiết (Docker + Local)
│   ├── DATABASE.md             # Thiết kế Schema NoSQL, Indexes, Search & Aggregations
│   ├── SOCKET_EVENTS.md        # Đặc tả các sự kiện Real-time Socket.IO
│   ├── TESTING.md              # Chiến lược cách ly DB kiểm thử & An toàn dữ liệu
│   └── PROGRESS.md             # Báo cáo tiến độ và kế hoạch các giai đoạn
│
├── compose.yaml                # Cấu hình Docker Compose cho MongoDB (Port 27018)
├── .gitignore                  # Cấu hình loại trừ file nhạy cảm và build
├── package.json                # Quản lý script khởi chạy toàn dự án (concurrently)
└── README.md                   # Tài liệu tổng quan dự án
```

---

## 5. Hướng dẫn khởi chạy nhanh

### Bước 1: Khởi động MongoDB Container bằng Docker Compose
Tại thư mục gốc, chạy lệnh:
```bash
npm run docker:up
# hoặc: docker compose up -d
```
MongoDB container `chatweb-mongodb` sẽ khởi chạy và lắng nghe tại cổng **`127.0.0.1:27018`** (tránh xung đột với cổng 27017 của MongoDB local).

### Bước 2: Cài đặt Dependencies cho toàn bộ dự án
```bash
npm run install:all
```

### Bước 3: Khởi động cả Frontend và Backend bằng một lệnh duy nhất
```bash
npm run dev
```

- **Backend Express & Socket.IO**: Chạy tại `http://localhost:5000`
- **Frontend React**: Chạy tại `http://localhost:5173`

Mở trình duyệt truy cập: **`http://localhost:5173`** để trải nghiệm ứng dụng ChatWeb!

---

## 6. Danh sách các lệnh npm scripts hỗ trợ

| Lệnh | Ý nghĩa |
| :--- | :--- |
| `npm run dev` | Chạy đồng thời cả Backend và Frontend trong một Terminal |
| `npm run docker:up` | Khởi động MongoDB container ở chế độ chạy ngầm (`docker compose up -d`) |
| `npm run docker:down` | Dừng MongoDB container (`docker compose down`) |
| `npm run db:backup` | Sao lưu dữ liệu từ MongoDB local thành file JSON |
| `npm run db:restore` | Phục hồi dữ liệu sao lưu vào MongoDB Docker |
| `npm test` | Chạy bộ kiểm thử tự động REST API & Authentication (33 tests) |
| `npm run test:socket` | Chạy bộ kiểm thử tự động Real-time Socket.IO & MongoDB (24 tests) |
| `npm run test:advanced`| Chạy bộ kiểm thử tự động tính năng Level 2 (26 tests) |
| `npm run test:level3` | Chạy bộ kiểm thử tự động tính năng Level 3 (44 tests) |
| `npm run test:all` | Chạy toàn bộ **127 bài kiểm thử tự động** (API + Socket + Advanced + Level 3) |
| `npm run server:dev` | Chỉ chạy Backend ở chế độ tự động reload (`nodemon`) |
| `npm run client:dev` | Chỉ chạy Frontend với máy chủ phát triển Vite |
| `npm run build:client` | Kiểm tra đóng gói mã nguồn Frontend ra thư mục `dist` |
| `npm run install:all` | Tự động cài đặt dependencies ở cả root, server và client |

---

## 7. Trải nghiệm Chat Real-time trên hai trình duyệt độc lập

1. Đảm bảo Docker MongoDB đang chạy: `npm run docker:up`.
2. Khởi chạy dự án: `npm run dev`.
3. Mở trình duyệt thường vào [http://localhost:5173](http://localhost:5173) và đăng ký tài khoản `alice`.
4. Mở cửa sổ ẩn danh (Incognito) vào [http://localhost:5173](http://localhost:5173) và đăng ký tài khoản `bob`.
5. Tạo nhóm chat hoặc nhắn tin 1-1:
   - Thử gửi tin nhắn văn bản, emoji, hình ảnh hoặc file tài liệu (PDF, Word, Zip).
   - Thử di chuột vào tin nhắn và chọn biểu cảm (❤️, 👍, 😂, 😮, 😢, 😡) để thấy biểu cảm nhảy real-time.
   - Thử bấm **Trả lời** để xem trích dẫn, sau đó bấm vào trích dẫn để nhảy tới tin nhắn gốc.
   - Thử menu ba chấm: bấm **Thu hồi** để thu hồi tin nhắn cho mọi người, hoặc bấm **Xóa ở phía tôi** để ẩn tin nhắn cá nhân.
   - Thử bấm icon kính lúp ở Header để mở ngăn tìm kiếm tin nhắn.
   - Quan sát trạng thái Đã gửi `✓` chuyển sang Đã xem `✓✓` khi đối phương mở chat.
   - Quan sát chấm xanh Online bật/tắt chính xác khi đóng hoặc mở tab.
6. Mở **MongoDB Compass**, kết nối `mongodb://127.0.0.1:27018/chatweb_db` để quan sát trực tiếp các document trong Docker container.

---

## 8. Tài liệu kỹ thuật chi tiết

- [Hướng dẫn cài đặt chi tiết (SETUP.md)](docs/SETUP.md)
- [Thiết kế Cơ sở dữ liệu NoSQL, Indexes & Search Architecture (DATABASE.md)](docs/DATABASE.md)
- [Đặc tả sự kiện Real-time Socket.IO (SOCKET_EVENTS.md)](docs/SOCKET_EVENTS.md)
- [Chiến lược kiểm thử & An toàn dữ liệu (TESTING.md)](docs/TESTING.md)
- [Báo cáo tiến độ và lộ trình tính năng (PROGRESS.md)](docs/PROGRESS.md)
