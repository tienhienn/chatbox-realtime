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
| **Container Engine** | Docker Compose | `v5.5.x / v29.x` | Điều phối container MongoDB và quản lý Named Volume |
| **Database** | MongoDB Server | `8.0 (Docker)` | Cơ sở dữ liệu NoSQL containerized (ánh xạ cổng host `27018:27017`) |
| **Database Tool** | MongoDB Compass | `1.53.x` | Giao diện GUI xem và thao tác dữ liệu trực quan phục vụ báo cáo |
| **Database CLI** | MongoDB Shell (`mongosh`) | `2.14.x` | Công cụ dòng lệnh thực thi truy vấn NoSQL |
| **Backend Runtime** | Node.js | `v22.12.0` | Nền tảng thực thi JavaScript phía máy chủ |
| **Backend Framework** | Express.js | `^4.21.2` | Xây dựng RESTful API, Middleware bảo mật và định tuyến |
| **ODM** | Mongoose | `^8.9.5` | Quản lý schema, kết nối và ánh xạ dữ liệu MongoDB |
| **Real-time** | Socket.IO | `^4.8.1` | Truyền thông hai chiều thời gian thực qua WebSocket |
| **Bảo mật** | Helmet, bcryptjs, JWT | Tối tân | Mã hóa mật khẩu, tạo token xác thực và bảo vệ HTTP headers |
| **Frontend Framework**| React.js + Vite | `React 19` / `Vite 8` | Xây dựng giao diện Single Page Application hiện đại |
| **CSS Framework** | Tailwind CSS | `v4.x` | Thiết kế giao diện responsive và trực quan |
| **Icon Set** | Lucide React | `^1.x` | Bộ icon SVG hiện đại, tối ưu hiệu năng |
| **HTTP Client** | Axios | `^1.7.x` | Giao tiếp với REST API từ Frontend |

---

## 3. Cấu trúc thư mục

```text
chatweb/ (Thư mục gốc)
├── client/                     # Mã nguồn Frontend (React + Vite)
│   ├── public/                 # Static assets
│   ├── src/
│   │   ├── components/         # Các React component (StatusCard.jsx, ...)
│   │   ├── pages/              # Các trang chính (ChatApp.jsx, Login.jsx, ...)
│   │   ├── services/           # Kết nối API Axios & Socket.IO client
│   │   ├── App.jsx             # React Router định tuyến
│   │   ├── main.jsx            # Điểm vào chính của React
│   │   └── index.css           # Cấu hình Tailwind CSS
│   ├── .env                    # Biến môi trường Frontend (local)
│   ├── .env.example            # Bản mẫu biến môi trường Frontend
│   ├── package.json            # Dependencies Frontend
│   └── vite.config.js          # Cấu hình Vite & Tailwind
│
├── server/                     # Mã nguồn Backend (Node.js + Express)
│   ├── scripts/                # Scripts sao lưu và phục hồi dữ liệu DB
│   │   ├── backup-local.js     # Trích xuất dữ liệu từ MongoDB Local
│   │   └── restore-data.js     # Nạp dữ liệu vào MongoDB Docker
│   ├── src/
│   │   ├── socket/             # Bộ xử lý sự kiện Socket.IO real-time
│   │   ├── controllers/        # Các controller REST API
│   │   ├── models/             # Mongoose Schemas (User, Conversation, Message)
│   │   └── server.js           # Express Server, Mongoose, Socket.IO, Health Check
│   ├── test/                   # Thư mục kiểm thử tự động (REST API & Socket.IO)
│   ├── .env                    # Biến môi trường Backend (kết nối cổng 27018)
│   ├── .env.example            # Bản mẫu biến môi trường Backend
│   └── package.json            # Dependencies Backend
│
├── backup/                     # Thư mục lưu các bản sao lưu JSON dữ liệu
├── docs/                       # Tài liệu dự án
│   ├── SETUP.md                # Hướng dẫn cài đặt chi tiết (Docker + Local)
│   ├── DATABASE.md             # Thiết kế Schema NoSQL & Aggregations
│   ├── SOCKET_EVENTS.md        # Đặc tả các sự kiện Real-time Socket.IO
│   └── PROGRESS.md             # Báo cáo tiến độ và kế hoạch các giai đoạn
│
├── compose.yaml                # Cấu hình Docker Compose cho MongoDB
├── .gitignore                  # Cấu hình loại trừ file nhạy cảm và build
├── package.json                # Quản lý script khởi chạy toàn dự án (concurrently)
└── README.md                   # Tài liệu tổng quan dự án
```

---

## 4. Hướng dẫn khởi chạy nhanh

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

## 5. Danh sách các lệnh npm scripts hỗ trợ

| Lệnh | Ý nghĩa |
| :--- | :--- |
| `npm run dev` | Chạy đồng thời cả Backend và Frontend trong một Terminal |
| `npm run docker:up` | Khởi động MongoDB container ở chế độ chạy ngầm (`docker compose up -d`) |
| `npm run docker:down` | Dừng MongoDB container (`docker compose down`) |
| `npm run db:backup` | Sao lưu dữ liệu từ MongoDB local thành file JSON |
| `npm run db:restore` | Phục hồi dữ liệu sao lưu vào MongoDB Docker |
| `npm test` | Chạy bộ kiểm thử tự động REST API & Authentication (33 tests) |
| `npm run test:socket` | Chạy bộ kiểm thử tự động Real-time Socket.IO & MongoDB (24 tests) |
| `npm run test:all` | Chạy toàn bộ 57 bài kiểm thử hồi quy (REST API + Socket.IO) |
| `npm run server:dev` | Chỉ chạy Backend ở chế độ tự động reload (`nodemon`) |
| `npm run client:dev` | Chỉ chạy Frontend với máy chủ phát triển Vite |
| `npm run build:client` | Kiểm tra đóng gói mã nguồn Frontend ra thư mục `dist` |
| `npm run install:all` | Tự động cài đặt dependencies ở cả root, server và client |

---

## 6. Trải nghiệm Chat Real-time trên hai trình duyệt độc lập

1. Đảm bảo Docker MongoDB đang chạy: `npm run docker:up`.
2. Khởi chạy dự án: `npm run dev`.
3. Mở trình duyệt thường vào [http://localhost:5173](http://localhost:5173) và đăng ký tài khoản `alice`.
4. Mở cửa sổ ẩn danh (Incognito) vào [http://localhost:5173](http://localhost:5173) và đăng ký tài khoản `bob`.
5. Tìm kiếm nhau và bấm "Nhắn tin".
6. Thử nhắn tin, chỉnh sửa tin nhắn, thu hồi tin nhắn hoặc gõ chữ: Cả hai trình duyệt sẽ đồng bộ hóa tức thì theo thời gian thực mà không cần tải lại trang!
7. Mở **MongoDB Compass**, kết nối `mongodb://127.0.0.1:27018/chatweb_db` để quan sát trực tiếp các document trong Docker container.

---

## 7. Tài liệu kỹ thuật chi tiết

- [Hướng dẫn cài đặt chi tiết (SETUP.md)](docs/SETUP.md)
- [Thiết kế Cơ sở dữ liệu NoSQL & Schema (DATABASE.md)](docs/DATABASE.md)
- [Đặc tả sự kiện Real-time Socket.IO (SOCKET_EVENTS.md)](docs/SOCKET_EVENTS.md)
- [Báo cáo tiến độ và lộ trình tính năng (PROGRESS.md)](docs/PROGRESS.md)
