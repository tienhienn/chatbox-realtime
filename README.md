# ChatWeb — Ứng Dụng Nhắn Tin & Gọi Thoại/Video Thời Gian Thực

> **Đồ án cuối kỳ môn học:** Cơ sở dữ liệu Phi quan hệ (NoSQL — MongoDB)
>
> **Nhóm thực hiện (2 sinh viên):**
> - **Huỳnh Lê Tiến Hiển** (Nhóm trưởng — 60%)
> - **Nguyễn Bảo Trung** (Thành viên — 40%)
>
> **Ngăn xếp công nghệ:** MongoDB (Atlas / Docker 8.0) • Node.js • Express.js • Mongoose • Socket.IO • WebRTC • Cloudflare TURN • React 19 • Vite 8 • Tailwind CSS v4 • Cloudinary

---

## 1. Giới thiệu dự án

**ChatWeb** là ứng dụng nhắn tin và gọi thoại/video thời gian thực xây dựng trên nền tảng cơ sở dữ liệu phi quan hệ **MongoDB**. Hệ thống khai thác các thế mạnh đặc trưng của NoSQL như mô hình Document linh hoạt (`Schema.Types.Mixed`, mảng nhúng `reactions`/`attachments`/`participants`), **Partial Unique Index**, **TTL Index** tự động dọn dữ liệu tạm, **Atomic Upsert (`$setOnInsert`)**, **Aggregation Pipeline** và **Pre-aggregation Pattern** cho thống kê thời gian thực.

Hệ thống hỗ trợ chạy cục bộ bằng **MongoDB Docker Compose** lẫn triển khai thực tế lên **MongoDB Atlas + Render (Backend) + Vercel (Frontend) + Cloudinary (Media) + Cloudflare Realtime TURN (WebRTC)**.

---

## 2. Ngăn xếp công nghệ

| Thành phần | Công nghệ | Mục đích sử dụng |
| :--- | :--- | :--- |
| **Database (NoSQL)** | MongoDB Atlas / Docker 8.0 | Lưu trữ 14 collection dữ liệu người dùng, hội thoại, tin nhắn, cuộc gọi, xác thực & thống kê |
| **ODM** | Mongoose (`^8.9.5`) | Định nghĩa Schema, Index, TTL Index, Validation và truy vấn MongoDB |
| **Backend Runtime** | Node.js + Express.js | Xây dựng RESTful API, phân quyền RBAC, chống spam và định tuyến |
| **Real-time** | Socket.IO (`^4.8.1`) | Nhắn tin tức thì, trạng thái online đa tab, đồng bộ kết bạn & WebRTC Signaling |
| **Voice / Video Call** | WebRTC + Cloudflare TURN | Gọi thoại/video 1-1 và gọi nhóm (WebRTC Mesh), tự động cấp và thu hồi TURN credentials |
| **Media & Uploads** | Cloudinary + Multer + Magic Bytes | Lưu ảnh đại diện, ảnh/tệp đính kèm bảo mật (kiểm tra chữ ký nhị phân) |
| **Auth & Email OTP** | JWT, bcryptjs, Google OAuth, Brevo API | Đăng nhập bảo mật, liên kết Google, gửi OTP qua Email HTTPS API (hỗ trợ Turnstile) |
| **Frontend** | React 19 + Vite 8 + Tailwind CSS v4 | Giao diện hiện đại Light/Dark/System, responsive Desktop & Mobile |
| **Icons & HTTP** | Lucide React + Axios | Hệ thống icon SVG tối ưu và giao tiếp REST API |

---

## 3. Tính năng hệ thống

### 3.1 Nhắn tin thời gian thực & Nhắn tin nâng cao
- **Nhắn tin 1-1 và Nhóm realtime** qua Socket.IO kèm chống gửi trùng (`clientTempId`), gom cụm tin nhắn, phân tách ngày, chỉ báo đang soạn tin (`typing`), biên lai `Đã gửi / Đã xem`, và đếm tin chưa đọc bằng **MongoDB Aggregation Pipeline**.
- **Trả lời tin nhắn (Reply):** Trích dẫn tin nhắn gốc, bấm vào cuộn mượt tới đúng tin nhắn gốc.
- **Thả biểu cảm (Reactions):** 6 biểu cảm (❤️, 👍, 😂, 😮, 😢, 😡) cập nhật nguyên tử bằng `$pull`/`$push`, đồng bộ realtime.
- **Thu hồi (Recall) & Xóa ở phía tôi (Delete for me):** Soft-delete `deletedForEveryoneAt` vs. ẩn cục bộ qua `deletedForUsers` không làm mất dữ liệu của người khác.
- **Đính kèm ảnh/tệp & Lightbox:** Tải ảnh (tối đa 5MB), tệp tin (tối đa 25MB), dán ảnh trực tiếp từ clipboard, kiểm tra chữ ký nhị phân (Magic Bytes) và chặn file thực thi nguy hiểm.
- **Tìm kiếm tin nhắn trong hội thoại:** Safe Regex Escape, tự loại trừ tin đã thu hồi/ẩn phía cá nhân.

### 3.2 Gọi thoại & Gọi video WebRTC (1-1 & Gọi nhóm Mesh)
- **Gọi thoại & Gọi video 1-1** và **Gọi nhóm WebRTC Mesh** (trần an toàn tối đa 4 người gọi video, 6 người gọi thoại).
- **Cloudflare Realtime TURN:** Tự động cấp credential tạm cho cuộc gọi vượt NAT/4G, giám sát ngưỡng ứng dụng (`CLOUDFLARE_TURN_MAX_GB=700`) và **thu hồi (revoke)** ngay khi cuộc gọi kết thúc/timeout.
- **Tự ngắt sau 30 giây:** Backend quản lý đồng hồ timeout 30 giây (có hỗ trợ partial timeout cho gọi nhóm — chỉ tắt chuông người chưa nghe máy, không ngắt những người đã vào phòng).
- **Tham gia muộn (Late Join):** Hiển thị banner cuộc gọi đang diễn ra trong nhóm để thành viên vào sau bất kỳ lúc nào.
- **Giao diện lưới thích ứng & Thẻ lịch sử cuộc gọi (Call Card):** Lưới video chuẩn điện thoại (2 khung trên–dưới nằm gọn trong `100dvh`, hỗ trợ 1–6 người), chống đứng hình trên iOS Safari/Android Chrome, đồng bộ thẻ `CallMessageCard` có nút **Gọi lại** cho cả 1-1 và nhóm.

### 3.3 Bạn bè, Tin nhắn chờ & Quản lý Nhóm
- **Hệ thống kết bạn:** Tìm kiếm người dùng, **Gợi ý kết bạn**, gửi/hủy/chấp nhận/từ chối lời mời kết bạn, gửi chéo tự động thành bạn bè, hủy kết bạn, chặn/bỏ chặn người dùng.
- **Tin nhắn chờ (Message Requests):** Tách riêng tin nhắn từ người chưa kết bạn để duyệt hoặc từ chối.
- **Quản lý nhóm nâng cao:** Tạo nhóm (bạn bè vào thẳng, người chưa kết bạn gửi lời mời `GroupInvitation` chờ chấp nhận), thêm/xóa thành viên, phân quyền Quản trị viên, tạo/thu hồi link mời vào nhóm, tắt thông báo (Mute).

### 3.4 Tài khoản, Bảo mật, Hồ sơ & Cá nhân hóa
- **Đăng ký / Đăng nhập:** JWT HTTP-only Cookie + Bearer Token, mã hóa mật khẩu `bcryptjs`, **Đăng nhập & Liên kết Google OAuth**.
- **Email OTP:** Xác minh liên kết/đổi email, quên mật khẩu, đặt mật khẩu cho tài khoản Google (mã hóa `otpHmac`, giới hạn số lần nhập sai và chống spam gửi mail qua `OtpQuotaCounter`).
- **Trang Hồ sơ & Cài đặt tài khoản (`Profile.jsx`):** Bố cục cố định toàn màn hình trên Desktop (`100dvh`), thanh điều hướng tối ưu trên Mobile; hỗ trợ tải ảnh đại diện trực tiếp.
- **Cá nhân hóa:**
  - Chế độ giao diện **Sáng / Tối / Theo hệ thống**.
  - **Hình nền trò chuyện:** Nhiều chủ đề màu sắc đồng bộ bảng màu bong bóng tin nhắn, khung nhập, header & hỗ trợ tải ảnh nền cá nhân (có xem trước trước khi áp dụng).
  - **Nhạc chuông cuộc gọi đến:** Danh sách nhiều bài nhạc chuông, tự động nghe thử khi chọn, điều chỉnh âm lượng, tách biệt chọn tạm và lưu chính thức vào tài khoản.

### 3.5 Admin Dashboard (RBAC) & Chống spam tự động
- **Phân quyền RBAC (`admin` / `user`):** Chỉ Admin được truy cập `/admin`.
- **Thống kê hoạt động người dùng:** Theo dõi phiên hoạt động (`UserActivitySession`) và tổng hợp theo ngày (`UserDailyActivity` — chống cộng trùng đa tab) để hiển thị biểu đồ trên Dashboard.
- **Quản lý người dùng & Chính sách gọi:** Khóa/mở khóa tài khoản (vô hiệu hóa JWT ngay qua `tokenVersion`), phân quyền gọi (`allowed` / `limited` / `blocked`), giới hạn mặc định **5 phút/cuộc** và **15 phút/ngày**, cấu hình động qua `SystemSetting`, ghi nhận đầy đủ **Nhật ký quản trị (`AdminAuditLog`)**.
- **Chống spam tin nhắn tự động:** Sliding window (`SpamRateWindow`) phát hiện gửi quá nhanh hoặc lặp nội dung spam.

---

## 4. Kiến trúc Cơ sở dữ liệu MongoDB (14 Collections)

| Nhóm | Collection | Mục đích & Kỹ thuật NoSQL tiêu biểu |
| :--- | :--- | :--- |
| **Chat & Xã hội** | `users` | Tài khoản, quyền gọi, cài đặt giao diện, nhạc chuông, `tokenVersion` |
| | `conversations` | Hội thoại 1-1 (`privateKey` unique) & nhóm, hình nền chat, `messageRequest` |
| | `messages` | Tin nhắn văn bản, ảnh/file, `reactions`, `replyTo`, thẻ `callInfo` |
| | `friendrequests` | Lời mời kết bạn (Partial Unique Index theo `status: 'pending'`) |
| | `friendships` | Quan hệ bạn bè 2 chiều (`pairKey` duy nhất) |
| | `groupinvitations` | Lời mời vào nhóm chờ duyệt (Partial Unique Index + TTL 30 ngày) |
| **WebRTC** | `callsessions` | Vòng đời cuộc gọi 1-1 & nhóm (`participants[]`, `issuedTurnUsernames[]`) |
| **OTP & Anti-Spam** | `otpchallenges` | Phiên xác thực OTP (`otpHmac`, TTL 24 giờ) |
| | `otpquotacounters` | Giới hạn tần suất gửi mail OTP (TTL theo `expiresAt`) |
| | `spamratewindows` | Cửa sổ trượt chống spam tin nhắn (TTL 1 giờ) |
| **Quản trị & Thống kê** | `systemsettings` | Cấu hình động toàn hệ thống (`key: 'global'`) |
| | `adminauditlogs` | Nhật ký thao tác Admin (`before`/`after` kiểu `Mixed`) |
| | `useractivitysessions` | Theo dõi phiên/tab online (TTL 90 ngày) |
| | `userdailyactivities` | Tổng hợp hoạt động theo ngày — Pre-aggregation (TTL 180 ngày) |

---

## 5. Cấu trúc thư mục

```text
chatbox-realtime/
├── client/                         # Frontend (React 19 + Vite 8 + Tailwind CSS v4)
│   ├── public/sounds/ringtones/    # Các file âm thanh nhạc chuông cuộc gọi
│   ├── src/
│   │   ├── components/             # CallOverlay, GroupCallOverlay, CallMessageCard, FriendsModal, Avatar, ...
│   │   ├── config/                 # ringtones.js, chatWallpapers.js
│   │   ├── context/                # AuthContext.jsx, ThemeContext.jsx
│   │   ├── hooks/                  # useGroupCall.js, ...
│   │   ├── pages/                  # ChatApp.jsx, Profile.jsx, AdminDashboard.jsx, Login.jsx, Register.jsx, Home.jsx
│   │   ├── services/               # api.js, auth.service.js, chat.service.js, friend.service.js, admin.service.js, socket.js, sound.service.js
│   │   └── utils/                  # formatters.js
│   ├── .env.example                # Mẫu biến môi trường Frontend
│   └── vite.config.js
│
├── server/                         # Backend (Node.js + Express + Socket.IO + Mongoose)
│   ├── src/
│   │   ├── config/                 # env.js (nạp & kiểm tra biến môi trường)
│   │   ├── controllers/            # auth, user, conversation, message, friend, upload, admin
│   │   ├── middleware/             # auth.js, upload.js, validate.js
│   │   ├── models/                 # 14 Mongoose Models tương ứng 14 collections
│   │   ├── routes/                 # RESTful API routes
│   │   ├── services/               # callPolicy, antiSpam, activity, email, storage, ...
│   │   ├── socket/                 # socketHandler.js (Chat & 1-1 Call), groupCallHandler.js (WebRTC Mesh)
│   │   └── server.js               # Điểm vào máy chủ Express + Mongoose + Socket.IO
│   ├── scripts/                    # backup-local.js, restore-data.js
│   ├── test/                       # Bộ kiểm thử tự động API, Socket.IO, WebRTC, Admin, Group Call
│   └── .env.example                # Mẫu biến môi trường Backend
│
├── docs/                           # Tài liệu kỹ thuật (SETUP, DATABASE, SOCKET_EVENTS, DEPLOYMENT, ...)
├── compose.yaml                    # Docker Compose chạy MongoDB 8.0 cục bộ (cổng 27018)
├── package.json                    # Scripts khởi chạy toàn dự án
└── README.md
```

---

## 6. Hướng dẫn cài đặt & khởi chạy nhanh

### Yêu cầu môi trường
- **Node.js** `>= 20` (khuyến nghị v22) và **npm**
- **MongoDB**: Dùng **Docker Desktop** (chạy container cổng `27018`) **hoặc** dùng chuỗi kết nối **MongoDB Atlas**

### Bước 1: Cài đặt thư viện
```bash
npm run install:all
```

### Bước 2: Cấu hình biến môi trường (`.env`)
Sao chép file mẫu cho Backend và Frontend:
```bash
# PowerShell (Windows)
Copy-Item server\.env.example server\.env
Copy-Item client\.env.example client\.env

# macOS / Linux
cp server/.env.example server/.env
cp client/.env.example client/.env
```
Mở `server/.env` và cập nhật tối thiểu các giá trị bắt buộc:
- `MONGODB_URI`:
  - Nếu chạy MongoDB Docker cục bộ: giữ `mongodb://127.0.0.1:27018/chatweb_db`
  - Nếu dùng MongoDB Atlas: dán chuỗi `mongodb+srv://...`
- `JWT_SECRET`: Chuỗi bí mật ngẫu nhiên tối thiểu 32 ký tự.
- `CLIENT_URL`: `http://localhost:5173`
- *(Tùy chọn cho tính năng mở rộng)*: `CLOUDINARY_*` (lưu ảnh/file lên cloud), `CLOUDFLARE_TURN_*` (gọi WebRTC xuyên mạng), `GOOGLE_CLIENT_ID` (Google Login), `BREVO_API_KEY` (gửi Email OTP).

### Bước 3: Khởi động MongoDB (chỉ cần nếu chạy Docker cục bộ)
```bash
npm run docker:up
```

### Bước 4: Khởi chạy cả Backend & Frontend
```bash
npm run dev
```
- **Backend API & Socket.IO:** `http://localhost:5000`
- **Frontend React (Vite):** `http://localhost:5173`

Truy cập **`http://localhost:5173`** trên trình duyệt để sử dụng ChatWeb.

---

## 7. Danh sách lệnh `npm scripts` hỗ trợ

| Lệnh | Ý nghĩa |
| :--- | :--- |
| `npm run install:all` | Cài đặt dependencies cho root, `server/` và `client/` |
| `npm run dev` | Chạy song song Backend (`nodemon`) và Frontend (`vite`) |
| `npm run server:dev` | Chỉ chạy Backend ở chế độ development |
| `npm run client:dev` | Chỉ chạy Frontend ở chế độ development |
| `npm run build:client` | Build mã nguồn Frontend ra `client/dist/` |
| `npm run docker:up` | Khởi động MongoDB 8.0 container bằng Docker Compose |
| `npm run docker:down` | Dừng MongoDB container |
| `npm run db:backup` | Sao lưu dữ liệu MongoDB thành JSON |
| `npm run db:restore` | Phục hồi dữ liệu (mặc định Dry-Run an toàn) |
| `npm test` | Chạy kiểm thử REST API & Authentication |
| `npm run test:socket` | Chạy kiểm thử Socket.IO realtime |
| `npm run test:advanced` | Chạy kiểm thử tính năng Chat nâng cao |
| `npm run test:level3` | Chạy kiểm thử Level 3 & bảo mật Media |
| `npm run test:group-mgmt` | Chạy kiểm thử Quản lý nhóm, Chặn & Tắt thông báo |
| `npm run test:call` | Chạy kiểm thử WebRTC Call Signaling |
| `npm run test:call-history` | Chạy kiểm thử Lịch sử cuộc gọi (Call Card) |
| `npm run test:all` | Chạy toàn bộ bộ kiểm thử tự động |

---

## 8. Tài liệu kỹ thuật chi tiết

- [Hướng dẫn cài đặt chi tiết (SETUP.md)](docs/SETUP.md)
- [Thiết kế Cơ sở dữ liệu NoSQL & Indexes (DATABASE.md)](docs/DATABASE.md)
- [Đặc tả sự kiện Real-time Socket.IO (SOCKET_EVENTS.md)](docs/SOCKET_EVENTS.md)
- [Chiến lược kiểm thử & An toàn dữ liệu (TESTING.md)](docs/TESTING.md)
- [Kiểm toán biến môi trường (ENV_AUDIT.md)](docs/ENV_AUDIT.md)
- [Báo cáo tiến độ dự án (PROGRESS.md)](docs/PROGRESS.md)
- [Báo cáo kiểm toán tổng thể (FINAL_AUDIT.md)](docs/FINAL_AUDIT.md)
- [Hướng dẫn triển khai Production lên Vercel & Render (DEPLOYMENT.md)](docs/DEPLOYMENT.md)
