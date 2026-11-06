import express from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth.js';
import { uploadImageMiddleware, uploadFileMiddleware } from '../middleware/upload.js';
import { uploadImage, uploadFile, getSecureAsset } from '../controllers/upload.controller.js';

const router = express.Router();

// Middleware bọc upload ảnh xử lý lỗi
const handleImageUpload = (req, res, next) => {
  uploadImageMiddleware.single('image')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          message: 'Dung lượng ảnh vượt quá giới hạn cho phép (tối đa 5MB).',
        });
      }
      return res.status(400).json({
        success: false,
        message: `Lỗi tải tệp: ${err.message}`,
      });
    } else if (err) {
      return res.status(400).json({
        success: false,
        message: err.message,
      });
    }
    next();
  });
};

// Middleware bọc upload tệp tài liệu xử lý lỗi
const handleFileUpload = (req, res, next) => {
  uploadFileMiddleware.single('file')(req, res, (err) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        return res.status(400).json({
          success: false,
          message: 'Dung lượng tệp vượt quá giới hạn cho phép (tối đa 10MB).',
        });
      }
      return res.status(400).json({
        success: false,
        message: `Lỗi tải tệp: ${err.message}`,
      });
    } else if (err) {
      return res.status(400).json({
        success: false,
        message: err.message,
      });
    }
    next();
  });
};

router.post('/image', protect, handleImageUpload, uploadImage);
router.post('/file', protect, handleFileUpload, uploadFile);

// Route phân phối tệp đính kèm an toàn có kiểm tra phân quyền hội thoại
router.get('/secure/*', (req, res, next) => {
  req.params.publicId = req.params[0];
  getSecureAsset(req, res, next);
});

export default router;
