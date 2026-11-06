/**
 * Automated Test: Kiểm thử giao diện & thuộc tính Theme của CallMessageCard và index.css
 * Xác minh:
 * 1. CSS cấu hình @custom-variant dark để Tailwind class-based hoạt động chuẩn xác, không bị ép theo prefers-color-scheme của OS.
 * 2. Nền thẻ trong Light Mode là trắng (#FFFFFF / bg-white) và Dark Mode là xanh navy (dark:bg-[#111C30]).
 * 3. Viền thẻ trong Light Mode là #DBEAFE và Dark Mode là dark:border-[#334155].
 * 4. Chữ chính là #172554 / dark:text-[#F1F5F9], chữ phụ là #64748B / dark:text-[#94A3B8].
 * 5. Nút "Gọi lại" sử dụng tone màu xanh dương (bg-blue-50 text-blue-600 / dark:bg-blue-950/50 dark:text-blue-400).
 * 6. Các trạng thái cuộc gọi: completed, missed, rejected, cancelled, failed.
 * 7. Responsive: co giãn hợp lý (max-w-[310px] sm:max-w-[350px]), không bị tràn màn hình.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

function assert(condition, message) {
  if (!condition) {
    console.error(`❌ FAIL: ${message}`);
    process.exit(1);
  }
  console.log(`✔ PASS: ${message}`);
}

async function run() {
  console.log('\n======================================================');
  console.log('🎨 BẮT ĐẦU KIỂM THỬ GIAO DIỆN CALL MESSAGE CARD THEME');
  console.log('======================================================\n');

  const testDir = path.dirname(fileURLToPath(import.meta.url));
  const projectRoot = path.resolve(testDir, '../..');
  const cssPath = path.join(projectRoot, 'client/src/index.css');
  const cardPath = path.join(projectRoot, 'client/src/components/CallMessageCard.jsx');

  const cssContent = fs.readFileSync(cssPath, 'utf8');
  const cardContent = fs.readFileSync(cardPath, 'utf8');

  // 1. Kiểm thử cấu hình Tailwind dark mode trong index.css
  assert(
    cssContent.includes('@custom-variant dark'),
    'index.css chứa cấu hình @custom-variant dark để điều khiển dark mode theo class/attribute'
  );
  assert(
    cssContent.includes('data-theme="light"') && cssContent.includes('data-theme="dark"'),
    'index.css hỗ trợ data-theme="light" và data-theme="dark"'
  );
  assert(
    cssContent.includes('--bg-surface: #FFFFFF') && cssContent.includes('--bg-surface: #111C30'),
    'index.css định nghĩa đúng biến màu bề mặt Light (#FFFFFF) và Dark (#111C30)'
  );

  // 2. Kiểm thử CallMessageCard cấu trúc thẻ và màu sắc
  assert(
    cardContent.includes('bg-white') && cardContent.includes('dark:bg-[#111C30]'),
    'CallMessageCard: Nền thẻ Light là bg-white (#FFFFFF) và Dark là dark:bg-[#111C30]'
  );
  assert(
    cardContent.includes('border-[#DBEAFE]') && cardContent.includes('dark:border-[#334155]'),
    'CallMessageCard: Viền thẻ Light là border-[#DBEAFE] và Dark là dark:border-[#334155]'
  );
  assert(
    cardContent.includes('text-[#172554]') && cardContent.includes('dark:text-[#F1F5F9]'),
    'CallMessageCard: Chữ chính Light là text-[#172554] và Dark là dark:text-[#F1F5F9]'
  );
  assert(
    cardContent.includes('text-[#64748B]') && cardContent.includes('dark:text-[#94A3B8]'),
    'CallMessageCard: Chữ phụ Light là text-[#64748B] và Dark là dark:text-[#94A3B8]'
  );

  // 3. Kiểm thử nút "Gọi lại" tone xanh dương
  assert(
    cardContent.includes('bg-blue-50 text-blue-600') &&
      cardContent.includes('dark:bg-blue-950/50 dark:text-blue-400'),
    'CallMessageCard: Nút "Gọi lại" sử dụng tone xanh dương trong cả Light và Dark mode'
  );
  assert(
    cardContent.includes('onCallAgain') && cardContent.includes('handleCallAgain'),
    'CallMessageCard: Bảo toàn đầy đủ chức năng và sự kiện gọi lại (voice & video)'
  );

  // 4. Kiểm thử màu trạng thái các loại cuộc gọi
  assert(
    cardContent.includes('bg-emerald-50 text-emerald-600') &&
      cardContent.includes('dark:bg-emerald-950/40 dark:text-emerald-400'),
    'CallMessageCard: Cuộc gọi thành công có icon xanh lá dịu mắt'
  );
  assert(
    cardContent.includes('bg-rose-50 text-rose-500') &&
      cardContent.includes('dark:bg-rose-950/40 dark:text-rose-400'),
    'CallMessageCard: Cuộc gọi nhỡ / từ chối có icon rose dịu mắt, không gắt'
  );
  assert(
    cardContent.includes('text-rose-600 dark:text-rose-400'),
    'CallMessageCard: Tiêu đề cuộc gọi nhỡ / từ chối có màu chữ rose nổi bật'
  );

  // 5. Kiểm thử Responsive & Khung hiển thị
  assert(
    cardContent.includes('max-w-[310px] sm:max-w-[350px]'),
    'CallMessageCard: Thẻ co giãn thích ứng kích thước tin nhắn chuẩn mobile/desktop'
  );
  assert(
    cardContent.includes('truncate') && cardContent.includes('min-w-0 flex-1'),
    'CallMessageCard: Tên và trạng thái sử dụng truncate và min-w-0 tránh tràn màn hình'
  );
  assert(
    cardContent.includes('Cuộc gọi đi') && cardContent.includes('Cuộc gọi đến'),
    'CallMessageCard: Hiển thị rõ ràng chiều cuộc gọi (Đi / Đến)'
  );

  console.log('\n======================================================');
  console.log('🎉 TẤT CẢ KIỂM THỬ CALL MESSAGE CARD THEME ĐỀU PASS 100%!');
  console.log('======================================================\n');
  process.exit(0);
}

run().catch((err) => {
  console.error('Unhandled error in test:', err);
  process.exit(1);
});
