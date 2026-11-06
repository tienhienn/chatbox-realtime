import fs from 'fs';
import { detectImageSignature, isDangerousBinarySignature } from '../middleware/upload.js';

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

    const localUrl = `/uploads/images/${file.filename}`;

    res.status(201).json({
      success: true,
      message: 'Tải ảnh lên thành công.',
      data: {
        url: localUrl,
        name: file.originalname,
        size: file.size,
        mimeType: detectedMime,
      },
    });
  } catch (error) {
    next(error);
  }
};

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
    const localUrl = `/uploads/files/${file.filename}`;

    res.status(201).json({
      success: true,
      message: 'Tải tệp lên thành công.',
      data: {
        url: localUrl,
        name: file.originalname,
        size: file.size,
        mimeType: detectedImageMime || file.mimetype,
      },
    });
  } catch (error) {
    next(error);
  }
};
