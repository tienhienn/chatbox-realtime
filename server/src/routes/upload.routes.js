import express from 'express';
import multer from 'multer';
import { protect } from '../middleware/auth.js';
import { uploadImageMiddleware } from '../middleware/upload.js';
import { uploadImage } from '../controllers/upload.controller.js';

const router = express.Router();

// Middleware bọc upload xử lý lỗi định dạng và kích thước tệp
const handleUpload = (req, res, next) => {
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

router.post('/image', protect, handleUpload, uploadImage);

export default router;

