/**
 * Module cấu hình và bảo vệ an toàn dữ liệu dành riêng cho môi trường Kiểm thử (Testing)
 * - Bắt buộc NODE_ENV === 'test' TRƯỚC KHI nạp server/src/config/env.js
 * - Bắt buộc nạp MONGODB_TEST_URI từ biến môi trường (.env.test hoặc .env), tuyệt đối không hardcode URI fallback
 * - Từ chối chạy kiểm thử nếu cơ sở dữ liệu đích là "chatweb_db" (database chính của người dùng)
 * - Cung cấp hàm khởi tạo HTTP Server trên cổng động (port 0) hoặc TEST_PORT từ env
 */
process.env.NODE_ENV = 'test';

import mongoose from 'mongoose';

const { env, extractDatabaseNameFromUri, maskMongoUri } = await import('../src/config/env.js');

export const EXPECTED_TEST_DB_NAME = env.TARGET_DB_NAME;
export const TEST_HOST = process.env.TEST_HOST || 'localhost';

/**
 * Xác minh kết nối Mongoose hiện tại đang trỏ đúng vào cơ sở dữ liệu kiểm thử (`chatweb_test_db`),
 * tuyệt đối không phải `chatweb_db`.
 */
export async function ensureTestDatabaseConnected() {
  if (mongoose.connection.readyState !== 1) {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(
        () => reject(new Error('[Test Env] Quá thời gian chờ kết nối MongoDB Test.')),
        8000
      );
      mongoose.connection.once('open', () => {
        clearTimeout(timer);
        resolve();
      });
      mongoose.connection.once('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
    });
  }

  const activeDbName = mongoose.connection.name || mongoose.connection.db?.databaseName || '';
  if (
    !activeDbName ||
    activeDbName === 'chatweb_db' ||
    !activeDbName.toLowerCase().includes('test')
  ) {
    throw new Error(
      `[CRITICAL TEST SAFETY GUARD] Phát hiện kết nối vào cơ sở dữ liệu không hợp lệ: "${activeDbName}". ` +
        `Tuyệt đối nghiêm cấm chạy bộ kiểm thử tự động trên cơ sở dữ liệu chính "chatweb_db"!`
    );
  }

  return activeDbName;
}

/**
 * Lắng nghe HTTP Server kiểm thử trên cổng lấy từ biến môi trường TEST_PORT (hoặc cổng động 0 do OS cấp phát)
 * và trả về { port, baseUrl, apiBaseUrl }
 */
export async function listenTestServer(httpServer, envPortVarName = 'TEST_PORT') {
  const configuredPort = Number(process.env[envPortVarName] || process.env.TEST_PORT || 0);
  const portToBind = Number.isFinite(configuredPort) && configuredPort > 0 ? configuredPort : 0;

  await new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(portToBind, () => resolve());
  });

  const address = httpServer.address();
  const boundPort = typeof address === 'object' && address ? address.port : portToBind;
  const baseUrl = `http://${TEST_HOST}:${boundPort}`;

  return {
    port: boundPort,
    baseUrl,
    apiBaseUrl: `${baseUrl}/api`,
  };
}

export { env, extractDatabaseNameFromUri, maskMongoUri };
