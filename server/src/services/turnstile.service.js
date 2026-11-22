import { env } from '../config/env.js';

const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

export class TurnstileError extends Error {
  constructor(message, statusCode = 400, code = 'TURNSTILE_FAILED') {
    super(message);
    this.name = 'TurnstileError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function getAllowedTurnstileHostnames() {
  const allowed = new Set(['localhost', '127.0.0.1']);
  const rawOrigins = Array.isArray(env.CLIENT_ORIGINS) ? env.CLIENT_ORIGINS : [env.CLIENT_ORIGINS];
  for (const origin of rawOrigins) {
    if (!origin) continue;
    try {
      const host = new URL(origin).hostname.toLowerCase();
      if (host) allowed.add(host);
    } catch (_) {}
  }

  const extra = (process.env.TURNSTILE_ALLOWED_HOSTNAMES || '').trim();
  if (extra) {
    extra
      .split(',')
      .map((h) => h.trim().toLowerCase())
      .filter(Boolean)
      .forEach((h) => allowed.add(h));
  }

  return allowed;
}

/**
 * Xác minh Cloudflare Turnstile token qua Siteverify API.
 * Kiểm tra success === true và hostname hợp lệ (localhost hoặc production frontend).
 */
export async function verifyTurnstileToken(
  token,
  remoteIp = '',
  { customVerifier = null } = {}
) {
  const secretKey = (process.env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secretKey) {
    if (env.isProduction) {
      throw new TurnstileError(
        'Hệ thống xác minh chống bot chưa được cấu hình.',
        503,
        'TURNSTILE_NOT_CONFIGURED'
      );
    }
    return { verified: true, skippedInDev: true };
  }

  if (typeof token !== 'string' || token.trim().length < 10) {
    throw new TurnstileError(
      'Vui lòng hoàn thành xác minh bảo mật (Turnstile) trước khi gửi yêu cầu.',
      400,
      'TURNSTILE_TOKEN_MISSING'
    );
  }

  let data;
  try {
    if (typeof customVerifier === 'function') {
      data = await customVerifier(token.trim(), remoteIp);
    } else {
      const formBody = new URLSearchParams({
        secret: secretKey,
        response: token.trim(),
        ...(remoteIp ? { remoteip: remoteIp } : {}),
      });

      const res = await fetch(TURNSTILE_VERIFY_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: formBody.toString(),
        signal: AbortSignal.timeout(6000),
      });

      if (!res.ok) {
        throw new TurnstileError(
          'Không thể xác minh bảo mật lúc này. Vui lòng thử lại.',
          503,
          'TURNSTILE_SERVICE_ERROR'
        );
      }

      data = await res.json();
    }
  } catch (err) {
    if (err instanceof TurnstileError) throw err;
    throw new TurnstileError(
      'Không thể kết nối dịch vụ xác minh bảo mật. Vui lòng thử lại.',
      503,
      'TURNSTILE_NETWORK_ERROR'
    );
  }

  if (!data || data.success !== true) {
    throw new TurnstileError(
      'Mã xác minh bảo mật không hợp lệ hoặc đã hết hạn. Vui lòng thử lại.',
      400,
      'TURNSTILE_INVALID'
    );
  }

  if (data.hostname) {
    const allowedHosts = getAllowedTurnstileHostnames();
    const returnedHost = String(data.hostname).trim().toLowerCase();
    // Cloudflare test keys trả về 'example.com' trong môi trường test
    if (!allowedHosts.has(returnedHost) && !(env.isTest && returnedHost === 'example.com')) {
      throw new TurnstileError(
        'Tên miền xác minh bảo mật không hợp lệ.',
        400,
        'TURNSTILE_HOSTNAME_MISMATCH'
      );
    }
  }

  return { verified: true, hostname: data.hostname || '' };
}
