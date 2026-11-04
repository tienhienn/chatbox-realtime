export const uploadImage = async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        message: 'Vui lòng chọn một tệp hình ảnh để tải lên.',
      });
    }

    const file = req.file;
    // URL phục vụ tệp tĩnh qua Express
    const localUrl = `/uploads/images/${file.filename}`;

    res.status(201).json({
      success: true,
      message: 'Tải ảnh lên thành công',
      data: {
        url: localUrl,
        name: file.originalname,
        size: file.size,
        mimeType: file.mimetype,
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
        message: 'Vui lòng chọn một tệp tài liệu để tải lên.',
      });
    }

    const file = req.file;
    const localUrl = `/uploads/files/${file.filename}`;

    res.status(201).json({
      success: true,
      message: 'Tải tệp lên thành công',
      data: {
        url: localUrl,
        name: file.originalname,
        size: file.size,
        mimeType: file.mimetype,
      },
    });
  } catch (error) {
    next(error);
  }
};
