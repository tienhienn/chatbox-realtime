# ChatWeb - Ứng Dụng Nhắn Tin Web Thời Gian Thực

> **Đồ án cuối kỳ môn học: Cơ sở dữ liệu phi quan hệ (NoSQL)**  
> **Số lượng thành viên:** 2 sinh viên  
> **Ngăn xếp công nghệ:** MongoDB (NoSQL) • Express.js • React.js • Node.js • Socket.IO • Tailwind CSS

---

## 1. Giới thiệu dự án

**ChatWeb** là hệ thống ứng dụng nhắn tin thời gian thực được thiết kế và xây dựng trên nền tảng cơ sở dữ liệu phi quan hệ **MongoDB**. Dự án khai thác ưu thế của NoSQL trong việc lưu trữ dữ liệu dạng Document (BSON/JSON) linh hoạt, hỗ trợ lưu trữ các luồng hội thoại không cấu trúc cố định, tin nhắn đa phương tiện và khả năng mở rộng dữ liệu thời gian thực thông qua Socket.IO.

---

## 2. Ngăn xếp công nghệ & Phiên bản

| Thành phần | Công nghệ | Phiên bản | Mục đích sử dụng |
| :--- | :--- | :--- | :--- |
| **Database** | MongoDB Community Server | `9.0.x` | Cơ sở dữ liệu NoSQL cục bộ (chạy dưới dạng Windows Service port 27017) |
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
│   │   ├── pages/              # Các trang chính (Home.jsx, ...)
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
│   ├── src/
│   │   └── server.js           # Express Server, Mongoose, Socket.IO, Health Check
│   ├── .env                    # Biến môi trường Backend (local)
│   ├── .env.example            # Bản mẫu biến môi trường Backend
│   └── package.json            # Dependencies Backend
│
├── docs/                       # Tài liệu dự án
│   ├── SETUP.md                # Hướng dẫn cài đặt chi tiết từ máy mới
│   └── PROGRESS.md             # Báo cáo tiến độ và kế hoạch các giai đoạn
│
├── .gitignore                  # Cấu hình loại trừ file nhạy cảm và build
├── package.json                # Quản lý script khởi chạy toàn dự án (concurrently)
└── README.md                   # Tài liệu tổng quan dự án
```

---

## 4. Hướng dẫn khởi chạy nhanh

### Bước 1: Cài đặt Dependencies cho toàn bộ dự án
Tại thư mục gốc, chạy lệnh:
```bash
npm run install:all
```

### Bước 2: Khởi động cả Frontend và Backend bằng một lệnh duy nhất
```bash
npm run dev
```

- **Backend Express & Socket.IO**: Chạy tại `http://localhost:5000`
- **Frontend React**: Chạy tại `http://localhost:5173`

Mở trình duyệt truy cập: **`http://localhost:5173`** để kiểm tra giao diện Dashboard hiển thị trạng thái kết nối tức thời của Backend, MongoDB và Socket.IO.

---

## 5. Danh sách các lệnh npm scripts hỗ trợ

| Lệnh | Ý nghĩa |
| :--- | :--- |
| `npm run dev` | Chạy đồng thời cả Backend và Frontend trong một Terminal |
| `npm run server:dev` | Chỉ chạy Backend ở chế độ tự động reload (`nodemon`) |
| `npm run client:dev` | Chỉ chạy Frontend với máy chủ phát triển Vite |
| `npm run build:client` | Kiểm tra đóng gói mã nguồn Frontend ra thư mục `dist` |
| `npm run install:all` | Tự động cài đặt dependencies ở cả root, server và client |

---

## 6. Kiểm tra kết nối MongoDB Local

Database của dự án: **`chatweb_db`**  
Chuỗi kết nối: **`mongodb://127.0.0.1:27017/chatweb_db`**

Bạn có thể mở **MongoDB Compass**, dán chuỗi kết nối trên và bấm **Connect** để theo dõi các collection và dữ liệu phục vụ cho buổi thuyết trình với giảng viên.

Xem thêm tài liệu chi tiết:
- [Hướng dẫn cài đặt chi tiết (SETUP.md)](docs/SETUP.md)
- [Báo cáo tiến độ và lộ trình tính năng (PROGRESS.md)](docs/PROGRESS.md)

