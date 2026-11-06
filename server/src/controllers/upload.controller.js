import fs from 'fs';
import path from 'path';
import { env } from '../config/env.js';
import { detectImageSignature, isDangerousBinarySignature } from '../middleware/upload.js';
import { storageService } from '../services/storage.service.js';
import { Message } from '../models/Message.js';
import { Conversation } from '../models/Conversation.js';
import { verifyToken } from '../utils/token.js';

/**
 * Tải ảnh lên hệ thống (Ảnh đại diện cá nhân, Ảnh đại diện nhóm hoặc Ảnh tin nhắn)
 * POST /api/upload/image
 * Query params: ?type=avatar (nếu tải ảnh đại diện public)
 */
export const uploadImage = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng chọn một tệp hình ảnh để tải lên.',
      });
    }

    const file = req.file;
    const detectedMime = detectImageSignature(file.path);

    if (!detectedMime) {
      try {
        fs.unlinkSync(file.path);
      } catch {
        // ignore unlink errors
      }
      return res.status(400).json({
        success: false,
        message: 'Nội dung tệp không phải là định dạng ảnh hợp lệ (JPG, PNG, WEBP, GIF).',
      });
    }

    const isAvatar = req.query.type === 'avatar' || req.body?.type === 'avatar';

    let storedResult;
    if (isAvatar) {
      storedResult = await storageService.uploadAvatar(file);
    } else {
      storedResult = await storageService.uploadAttachment(file, { isImage: true });
    }

    res.status(201).json({
      success: true,
      message: 'Tải ảnh lên thành công.',
      data: {
        url: storedResult.url,
        name: storedResult.name || file.originalname,
        size: storedResult.size || file.size,
        mimeType: detectedMime,
        storage: storedResult.storage,
        publicId: storedResult.publicId,
        resourceType: storedResult.resourceType,
        deliveryType: storedResult.deliveryType,
      },
    });
  } catch (error) {
    if (req.file?.path) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // ignore
      }
    }
    next(error);
  }
};

/**
 * Tải tệp tin tài liệu lên hệ thống (Tệp đính kèm tin nhắn)
 * POST /api/upload/file
 */
export const uploadFile = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng chọn một tệp đính kèm để tải lên.',
      });
    }

    const file = req.file;

    if (isDangerousBinarySignature(file.path)) {
      try {
        fs.unlinkSync(file.path);
      } catch {
        // ignore unlink errors
      }
      return res.status(400).json({
        success: false,
        message: 'Tệp tin chứa mã thực thi không an toàn và đã bị hệ thống từ chối.',
      });
    }

    const detectedImageMime = detectImageSignature(file.path);
    const isImage = Boolean(detectedImageMime);

    const storedResult = await storageService.uploadAttachment(file, { isImage });

    res.status(201).json({
      success: true,
      message: 'Tải tệp lên thành công.',
      data: {
        url: storedResult.url,
        name: storedResult.name || file.originalname,
        size: storedResult.size || file.size,
        mimeType: detectedImageMime || file.mimetype,
        storage: storedResult.storage,
        publicId: storedResult.publicId,
        resourceType: storedResult.resourceType,
        deliveryType: storedResult.deliveryType,
      },
    });
  } catch (error) {
    if (req.file?.path) {
      try {
        fs.unlinkSync(req.file.path);
      } catch {
        // ignore
      }
    }
    next(error);
  }
};

/**
 * Endpoint tải hoặc xem tệp đính kèm riêng tư có kiểm tra bảo mật nghiêm ngặt
 * GET /api/upload/secure/:publicId
 * Hỗ trợ ?download=1 để tải tệp đính kèm
 */
export const getSecureAsset = async (req, res, next) => {
  try {
    const rawPublicId = req.params.publicId || req.params[0];
    if (!rawPublicId) {
      return res.status(400).json({
        success: false,
        message: 'Mã định danh tệp (publicId) là bắt buộc.',
      });
    }

    const publicId = decodeURIComponent(rawPublicId);

    // Xác thực người dùng (Chỉ chấp nhận HttpOnly Cookie hoặc Authorization Header, tuyệt đối không dùng query param để chống rò rỉ token)
    let token = null;
    if (req.cookies && req.cookies.token) {
      token = req.cookies.token;
    } else if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Vui lòng đăng nhập để xem hoặc tải tệp đính kèm này.',
      });
    }

    let decoded;
    try {
      decoded = verifyToken(token);
    } catch {
      return res.status(401).json({
        success: false,
        message: 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn.',
      });
    }

    const userId = decoded.id;

    // Chuẩn bị các biến thể publicId để tìm kiếm chính xác
    const escapedPublicId = publicId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const encodedPublicId = encodeURIComponent(publicId);

    // Tìm kiếm tin nhắn liên kết với tệp đính kèm này (bao gồm cả tin nhắn chưa thu hồi hoặc đã thu hồi)
    const linkedMessage = await Message.findOne({
      $or: [
        { 'attachments.publicId': publicId },
        { 'attachments.url': `/api/upload/secure/${encodedPublicId}` },
        { 'attachments.url': { $regex: escapedPublicId } },
        { 'recalledAttachments.publicId': publicId },
        { 'recalledAttachments.url': `/api/upload/secure/${encodedPublicId}` },
        { 'recalledAttachments.url': { $regex: escapedPublicId } },
      ],
    })
      .select('conversationId deletedForEveryoneAt deletedForUsers attachments recalledAttachments')
      .lean();

    let downloadName = path.basename(publicId);
    let resourceType = 'image';
    let deliveryType = env.CLOUDINARY_DELIVERY_TYPE || 'authenticated';

    if (linkedMessage) {
      // 1. Kiểm tra xem tin nhắn đã bị thu hồi chưa
      if (linkedMessage.deletedForEveryoneAt) {
        return res.status(404).json({
          success: false,
          message: 'Tệp đính kèm thuộc tin nhắn đã được thu hồi.',
        });
      }

      // 2. Kiểm tra xem tin nhắn đã bị xóa ở phía người dùng này chưa
      if (linkedMessage.deletedForUsers?.some((id) => id.toString() === userId.toString())) {
        return res.status(404).json({
          success: false,
          message: 'Tin nhắn này đã bị xóa ở phía bạn.',
        });
      }

      // 3. Kiểm tra xem người dùng có phải là thành viên hợp lệ của cuộc trò chuyện không
      const isMember = await Conversation.exists({
        _id: linkedMessage.conversationId,
        members: userId,
      });

      if (!isMember) {
        return res.status(403).json({
          success: false,
          message: 'Bạn không có quyền truy cập tệp đính kèm của cuộc trò chuyện này.',
        });
      }

      const allAttachments = [
        ...(linkedMessage.attachments || []),
        ...(linkedMessage.recalledAttachments || []),
      ];
      const matchedAtt = allAttachments.find(
        (a) => a.publicId === publicId || a.url?.includes(publicId) || a.url?.includes(encodedPublicId)
      );
      if (matchedAtt) {
        downloadName = matchedAtt.name || downloadName;
        resourceType = matchedAtt.resourceType || resourceType;
        deliveryType = matchedAtt.deliveryType || deliveryType;
      }
    } else {
      // Nếu tệp thuộc nhóm tệp đính kèm riêng tư nhưng không tìm thấy tin nhắn liên kết
      if (publicId.startsWith('chatweb/attachments') || publicId.includes('attachments')) {
        return res.status(404).json({
          success: false,
          message: 'Không tìm thấy tệp đính kèm hoặc tin nhắn liên kết đã bị xóa.',
        });
      }
    }

    // Phục vụ tệp dựa trên phương thức lưu trữ
    if (storageService.isCloudinaryActive()) {
      const signedUrl = storageService.generateSignedUrl(publicId, {
        resourceType,
        deliveryType,
        expiresIn: 300, // 5 phút hiệu lực
        downloadName: req.query.download === '1' ? downloadName : null,
      });

      if (req.query.download === '1') {
        res.setHeader(
          'Content-Disposition',
          `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`
        );
      }

      return res.redirect(302, signedUrl);
    }

    // Nếu lưu cục bộ (Local fallback)
    const subFolder = resourceType === 'raw' ? 'files' : 'images';
    const candidatePaths = [
      path.resolve(env.UPLOAD_DIR, subFolder, path.basename(publicId)),
      path.resolve(env.UPLOAD_DIR, 'images', path.basename(publicId)),
      path.resolve(env.UPLOAD_DIR, 'files', path.basename(publicId)),
    ];

    for (const p of candidatePaths) {
      if (fs.existsSync(p)) {
        if (req.query.download === '1') {
          return res.download(p, downloadName);
        }
        return res.sendFile(p);
      }
    }

    return res.status(404).json({
      success: false,
      message: 'Không tìm thấy tệp đính kèm trên máy chủ.',
    });
  } catch (error) {
    next(error);
  }
};
