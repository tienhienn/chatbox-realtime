import { OAuth2Client } from 'google-auth-library';

const VALID_GOOGLE_ISSUERS = new Set(['https://accounts.google.com', 'accounts.google.com']);

let cachedClient = null;
let cachedClientId = '';

function getOAuthClient(clientId) {
  if (!cachedClient || cachedClientId !== clientId) {
    cachedClient = new OAuth2Client(clientId);
    cachedClientId = clientId;
  }
  return cachedClient;
}

export class GoogleAuthError extends Error {
  constructor(message, statusCode = 401, code = 'GOOGLE_AUTH_INVALID') {
    super(message);
    this.name = 'GoogleAuthError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Xác minh Google ID Token bằng thư viện chính thức google-auth-library.
 * Kiểm tra đầy đủ: chữ ký, issuer, audience, hạn token, sub hợp lệ và email_verified === true.
 */
export async function verifyGoogleIdToken(idToken, { customVerifier = null } = {}) {
  const clientId = (process.env.GOOGLE_CLIENT_ID || '').trim();
  if (!clientId) {
    throw new GoogleAuthError(
      'Chức năng đăng nhập Google chưa được cấu hình trên máy chủ.',
      503,
      'GOOGLE_NOT_CONFIGURED'
    );
  }

  if (typeof idToken !== 'string' || idToken.trim().length < 20) {
    throw new GoogleAuthError('Mã xác thực Google không hợp lệ.', 400, 'GOOGLE_TOKEN_INVALID');
  }

  let payload;
  try {
    if (typeof customVerifier === 'function') {
      payload = await customVerifier(idToken.trim(), clientId);
    } else {
      const client = getOAuthClient(clientId);
      const ticket = await client.verifyIdToken({
        idToken: idToken.trim(),
        audience: clientId,
      });
      payload = ticket.getPayload();
    }
  } catch (err) {
    if (err instanceof GoogleAuthError) throw err;
    throw new GoogleAuthError(
      'Xác thực Google thất bại hoặc phiên Google đã hết hạn. Vui lòng thử lại.',
      401,
      'GOOGLE_TOKEN_VERIFICATION_FAILED'
    );
  }

  if (!payload || typeof payload !== 'object') {
    throw new GoogleAuthError('Không đọc được thông tin xác thực từ Google.', 401, 'GOOGLE_TOKEN_INVALID');
  }

  if (!VALID_GOOGLE_ISSUERS.has(payload.iss)) {
    throw new GoogleAuthError('Nguồn phát hành Google token không hợp lệ.', 401, 'GOOGLE_INVALID_ISSUER');
  }

  if (payload.aud !== clientId) {
    throw new GoogleAuthError('Google token không khớp ứng dụng ChatWeb.', 401, 'GOOGLE_INVALID_AUDIENCE');
  }

  const nowSec = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || payload.exp <= nowSec) {
    throw new GoogleAuthError('Phiên xác thực Google đã hết hạn. Vui lòng thử lại.', 401, 'GOOGLE_TOKEN_EXPIRED');
  }

  const sub = typeof payload.sub === 'string' ? payload.sub.trim() : '';
  if (!sub || sub.length < 5) {
    throw new GoogleAuthError('Định danh Google (sub) không hợp lệ.', 401, 'GOOGLE_INVALID_SUB');
  }

  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  if (!email) {
    throw new GoogleAuthError('Tài khoản Google không cung cấp địa chỉ email.', 400, 'GOOGLE_EMAIL_MISSING');
  }

  if (payload.email_verified !== true) {
    throw new GoogleAuthError(
      'Email Google của bạn chưa được xác minh. Vui lòng xác minh email với Google trước.',
      403,
      'GOOGLE_EMAIL_NOT_VERIFIED'
    );
  }

  const safePicture =
    typeof payload.picture === 'string' && payload.picture.startsWith('https://')
      ? payload.picture.trim()
      : '';

  return {
    sub,
    email,
    emailVerified: true,
    name: typeof payload.name === 'string' ? payload.name.trim().slice(0, 50) : '',
    picture: safePicture,
  };
}
