import mongoose from 'mongoose';

export const isValidObjectId = (id) => mongoose.Types.ObjectId.isValid(id);

export const validateRegister = (req, res, next) => {
  const { username, email, password, displayName } = req.body;

  if (!username || typeof username !== 'string' || username.trim().length < 3) {
    return res.status(400).json({
      success: false,
      message: 'Tên đăng nhập là bắt buộc và phải có ít nhất 3 ký tự.',
    });
  }

  if (!/^[a-zA-Z0-9_]+$/.test(username.trim())) {
    return res.status(400).json({
      success: false,
      message: 'Tên đăng nhập chỉ được chứa chữ cái, chữ số và dấu gạch dưới.',
    });
  }

  const trimmedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (trimmedEmail) {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      return res.status(400).json({
        success: false,
        message: 'Email không đúng định dạng.',
      });
    }
    req.body.email = trimmedEmail;
  } else {
    delete req.body.email;
  }

  const trimmedDisplayName = typeof displayName === 'string' ? displayName.trim() : '';
  if (trimmedDisplayName.length > 50) {
    return res.status(400).json({
      success: false,
      message: 'Tên hiển thị tối đa 50 ký tự.',
    });
  }

  if (!password || typeof password !== 'string' || password.length < 6) {
    return res.status(400).json({
      success: false,
      message: 'Mật khẩu phải có độ dài từ 6 ký tự trở lên.',
    });
  }

  req.body.username = username.trim().toLowerCase();
  req.body.displayName = trimmedDisplayName || username.trim();

  next();
};

export const validateLogin = (req, res, next) => {
  const { login, password } = req.body;

  if (!login || typeof login !== 'string' || login.trim().length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng cung cấp email hoặc tên đăng nhập.',
    });
  }

  if (!password || typeof password !== 'string' || password.length === 0) {
    return res.status(400).json({
      success: false,
      message: 'Vui lòng nhập mật khẩu.',
    });
  }

  req.body.login = login.trim().toLowerCase();
  next();
};

