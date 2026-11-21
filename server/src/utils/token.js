import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';

export const signToken = (payload) => {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  });
};

export const verifyToken = (token) => {
  return jwt.verify(token, env.JWT_SECRET);
};

export const getCookieOptions = () => {
  const { isProduction } = env;
  return {
    httpOnly: true,
    secure: isProduction,
    sameSite: isProduction ? 'none' : 'lax',
    maxAge: 7 * 24 * 60 * 60 * 1000, // 7 ngày
    path: '/',
  };
};

export const sendTokenCookie = (res, user) => {
  const token = signToken({
    id: user._id,
    username: user.username,
    tokenVersion: user.tokenVersion || 0,
  });
  res.cookie('token', token, getCookieOptions());
  return token;
};

export const clearTokenCookie = (res) => {
  const options = getCookieOptions();
  res.clearCookie('token', {
    httpOnly: options.httpOnly,
    secure: options.secure,
    sameSite: options.sameSite,
    path: options.path,
  });
};

