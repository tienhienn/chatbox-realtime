import { v2 as cloudinary } from 'cloudinary';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';

// Cấu hình Cloudinary SDK nếu có đầy đủ thông tin xác thực
if (env.isCloudinaryConfigured) {
  cloudinary.config({
    cloud_name: env.CLOUDINARY_CLOUD_NAME,
    api_key: env.CLOUDINARY_API_KEY,
    api_secret: env.CLOUDINARY_API_SECRET,
    secure: true,
  });
}

class StorageService {
  /**
   * Kiểm tra xem hệ thống có đang sử dụng dịch vụ Cloudinary hay không
   */
  isCloudinaryActive() {
    return env.STORAGE_PROVIDER === 'cloudinary' && env.isCloudinaryConfigured;
  }

  /**
   * Tải ảnh đại diện (User Avatar hoặc Group Avatar) lên hệ thống
   * - Cloudinary: lưu trong thư mục chatweb/avatars với quyền truy cập public (type: 'upload')
   * - Local: lưu trong thư mục server/uploads/images/
   */
  async uploadAvatar(file) {
    if (this.isCloudinaryActive()) {
      try {
        const uploadResult = await cloudinary.uploader.upload(file.path, {
          folder: 'chatweb/avatars',
          resource_type: 'image',
          type: 'upload',
          transformation: [
            { width: 500, height: 500, crop: 'limit', quality: 'auto', fetch_format: 'auto' },
          ],
        });

        // Xóa tệp tạm trên ổ đĩa sau khi upload thành công lên đám mây
        try {
          fs.unlinkSync(file.path);
        } catch {
          // bỏ qua lỗi unlink
        }

        return {
          storage: 'cloudinary',
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id,
          resourceType: 'image',
          deliveryType: 'upload',
          name: file.originalname,
          size: uploadResult.bytes || file.size,
          mimeType: file.mimetype || 'image/jpeg',
        };
      } catch (err) {
        // Dọn dẹp tệp tạm khi gặp lỗi
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore
        }
        throw new Error(`[Cloudinary Error] Không thể tải ảnh đại diện lên: ${err.message}`);
      }
    }

    // Môi trường Local / Fallback
    return {
      storage: 'local',
      url: `/uploads/images/${file.filename}`,
      publicId: file.filename,
      resourceType: 'image',
      deliveryType: 'upload',
      name: file.originalname,
      size: file.size,
      mimeType: file.mimetype,
    };
  }

  /**
   * Tải ảnh nền trò chuyện (Chat Wallpaper) lên hệ thống
   * - Cloudinary: lưu trong thư mục chatweb/wallpapers với quyền public (type: 'upload') để CSS background-image đọc trực tiếp
   * - Local: lưu trong thư mục server/uploads/images/
   */
  async uploadWallpaper(file) {
    if (this.isCloudinaryActive()) {
      try {
        const uploadResult = await cloudinary.uploader.upload(file.path, {
          folder: 'chatweb/wallpapers',
          resource_type: 'image',
          type: 'upload',
          transformation: [
            { width: 1920, height: 1920, crop: 'limit', quality: 'auto', fetch_format: 'auto' },
          ],
        });

        try {
          fs.unlinkSync(file.path);
        } catch {
          // bỏ qua lỗi unlink
        }

        return {
          storage: 'cloudinary',
          url: uploadResult.secure_url,
          publicId: uploadResult.public_id,
          resourceType: 'image',
          deliveryType: 'upload',
          name: file.originalname,
          size: uploadResult.bytes || file.size,
          mimeType: file.mimetype || 'image/jpeg',
        };
      } catch (err) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore
        }
        throw new Error(`[Cloudinary Error] Không thể tải ảnh nền lên: ${err.message}`);
      }
    }

    return {
      storage: 'local',
      url: `/uploads/images/${file.filename}`,
      publicId: file.filename,
      resourceType: 'image',
      deliveryType: 'upload',
      name: file.originalname,
      size: file.size,
      mimeType: file.mimetype,
    };
  }

  /**
   * Tải tệp đính kèm trong tin nhắn hội thoại (Hình ảnh hoặc Tệp tài liệu)
   * - Cloudinary: lưu trong thư mục chatweb/attachments với cơ chế bảo vệ (type: 'authenticated')
   * - Local: lưu trong thư mục server/uploads/images/ hoặc server/uploads/files/
   */
  async uploadAttachment(file, { isImage = false, isAudio = false } = {}) {
    if (this.isCloudinaryActive()) {
      const resourceType = isImage ? 'image' : isAudio ? 'video' : 'raw';
      const deliveryType = env.CLOUDINARY_DELIVERY_TYPE || 'authenticated';

      try {
        const uploadOptions = {
          folder: 'chatweb/attachments',
          resource_type: resourceType,
          type: deliveryType,
        };
        // Tối ưu dung lượng ảnh tĩnh ngay khi lưu trên Cloudinary (giữ nguyên GIF động)
        if (isImage && file.mimetype !== 'image/gif') {
          uploadOptions.transformation = [
            { width: 1920, height: 1920, crop: 'limit', quality: 'auto:good', fetch_format: 'auto' },
          ];
        }
        const uploadResult = await cloudinary.uploader.upload(file.path, uploadOptions);

        // Xóa tệp tạm sau khi hoàn tất
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore
        }

        // Tạo URL kiểm soát an toàn qua backend proxy để xác minh quyền thành viên
        const secureProxyUrl = `/api/upload/secure/${encodeURIComponent(uploadResult.public_id)}`;

        return {
          storage: 'cloudinary',
          url: secureProxyUrl,
          directSecureUrl: uploadResult.secure_url,
          publicId: uploadResult.public_id,
          resourceType,
          deliveryType,
          name: file.originalname,
          size: uploadResult.bytes || file.size,
          mimeType: file.mimetype,
        };
      } catch (err) {
        try {
          fs.unlinkSync(file.path);
        } catch {
          // ignore
        }
        throw new Error(`[Cloudinary Error] Không thể tải tệp đính kèm lên: ${err.message}`);
      }
    }

    // Môi trường Local / Fallback
    const folder = isImage ? 'images' : isAudio ? 'audio' : 'files';
    return {
      storage: 'local',
      url: `/uploads/${folder}/${file.filename}`,
      publicId: file.filename,
      resourceType: isImage ? 'image' : isAudio ? 'video' : 'raw',
      deliveryType: 'upload',
      name: file.originalname,
      size: file.size,
      mimeType: file.mimetype,
    };
  }

  /**
   * Tạo URL ký số có giới hạn thời gian (Signed URL có expiration 5 phút qua private_download_url)
   * Tương thích 100% với Cloudinary Free và mọi gói tài khoản (không phụ thuộc Edge Token Auth / __cld_token__)
   * Xác thực bằng HMAC SHA-1 signature và expires_at
   */
  generateSignedUrl(
    publicId,
    {
      resourceType = 'image',
      deliveryType = 'authenticated',
      expiresIn = 300,
      expiresAt: customExpiresAt,
      download = false,
      downloadName,
      format,
    } = {}
  ) {
    if (!this.isCloudinaryActive()) return null;

    // Nếu là public upload (như avatar), trả về secure URL thông thường
    if (deliveryType === 'upload') {
      return cloudinary.url(publicId, {
        resource_type: resourceType,
        type: 'upload',
        secure: true,
      });
    }

    // Thời gian hết hạn Unix timestamp (mặc định 300s = 5 phút)
    const now = Math.floor(Date.now() / 1000);
    // Nhóm theo time-bucket 120s để URL có tính ổn định (deterministic), cho phép Browser Disk Cache tái sử dụng
    const bucketStep = 120;
    const bucketTime = Math.floor(now / bucketStep) * bucketStep;
    const isNegativeExpire = Number.isFinite(expiresIn) && expiresIn <= 0;

    const expiresAt =
      typeof customExpiresAt === 'number'
        ? customExpiresAt
        : isNegativeExpire
        ? now + expiresIn
        : bucketTime + (Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 300);

    const timestamp =
      typeof customExpiresAt === 'number' || isNegativeExpire ? now : bucketTime;

    let cleanPublicId = publicId;
    let ext = (format || '').toLowerCase();

    if (resourceType === 'image') {
      const match = cleanPublicId.match(/\.([a-zA-Z0-9]+)$/);
      if (match) {
        if (!ext) ext = match[1].toLowerCase();
        cleanPublicId = cleanPublicId.slice(0, -match[0].length);
      }
      if (!ext && downloadName && downloadName.includes('.')) {
        const parts = downloadName.split('.');
        ext = parts[parts.length - 1].toLowerCase();
      }
      if (!ext) ext = 'png';
    } else {
      // Đối với tài nguyên raw, nếu publicId đã có phần mở rộng thì format nên để rỗng
      if (cleanPublicId.includes('.')) {
        ext = '';
      } else if (!ext && downloadName && downloadName.includes('.')) {
        const parts = downloadName.split('.');
        ext = parts[parts.length - 1].toLowerCase();
      }
    }

    const options = {
      resource_type: resourceType,
      type: deliveryType,
      expires_at: expiresAt,
      timestamp,
    };

    if (download) {
      options.attachment = true;
    }

    return cloudinary.utils.private_download_url(cleanPublicId, ext, options);
  }

  /**
   * Xóa tài nguyên trên Cloudinary hoặc ổ đĩa cục bộ
   */
  async deleteAsset(publicId, { resourceType = 'image', deliveryType = 'authenticated' } = {}) {
    if (this.isCloudinaryActive()) {
      try {
        return await cloudinary.uploader.destroy(publicId, {
          resource_type: resourceType,
          type: deliveryType,
        });
      } catch (err) {
        console.error('[Cloudinary Destroy Error]', err.message);
        return null;
      }
    }

    // Xóa file local nếu có
    try {
      const candidates = [
        path.resolve(env.UPLOAD_DIR, 'images', publicId),
        path.resolve(env.UPLOAD_DIR, 'files', publicId),
        path.resolve(env.UPLOAD_DIR, publicId),
      ];
      for (const p of candidates) {
        if (fs.existsSync(p)) {
          fs.unlinkSync(p);
          return true;
        }
      }
    } catch {
      // ignore
    }
    return false;
  }
}

export const storageService = new StorageService();

