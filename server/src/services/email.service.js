/**
 * Dịch vụ gửi email giao dịch qua Brevo HTTPS API (v3/smtp/email).
 * Render Free chặn các cổng SMTP outbound (25/465/587), nên bắt buộc dùng HTTPS API.
 * Tuyệt đối không log API key, OTP gốc hoặc thông tin bí mật.
 */

const BREVO_API_URL = 'https://api.brevo.com/v3/smtp/email';

export class EmailDeliveryError extends Error {
  constructor(message, statusCode = 503, code = 'EMAIL_DELIVERY_FAILED') {
    super(message);
    this.name = 'EmailDeliveryError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

function escapeHtml(str = '') {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildOtpEmailHtml({ otpCode, displayName = 'bạn', purpose = 'password_reset' }) {
  const safeName = escapeHtml(displayName || 'bạn');
  const safeOtp = escapeHtml(otpCode);
  const titleText =
    purpose === 'set_password'
      ? 'Thiết lập mật khẩu tài khoản ChatWeb'
      : 'Khôi phục mật khẩu ChatWeb';
  const actionDesc =
    purpose === 'set_password'
      ? 'Bạn vừa yêu cầu thiết lập mật khẩu đăng nhập cục bộ cho tài khoản ChatWeb của mình.'
      : 'Chúng tôi nhận được yêu cầu đặt lại mật khẩu cho tài khoản ChatWeb của bạn.';

  return `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${titleText}</title>
</head>
<body style="margin:0;padding:0;background-color:#f1f5f9;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="padding:24px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:520px;background:#ffffff;border-radius:20px;overflow:hidden;border:1px solid #e2e8f0;box-shadow:0 10px 30px rgba(15,23,42,0.06);">
          <tr>
            <td style="background:linear-gradient(135deg,#2563EB,#4F46E5);padding:24px 28px;text-align:center;">
              <div style="font-size:22px;font-weight:800;color:#ffffff;letter-spacing:-0.3px;">ChatWeb</div>
              <div style="font-size:12px;color:#dbeafe;margin-top:4px;">Nhắn tin thời gian thực an toàn</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <h1 style="margin:0 0 12px;font-size:18px;font-weight:700;color:#0f172a;">${titleText}</h1>
              <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#334155;">
                Xin chào <strong>${safeName}</strong>,<br />
                ${actionDesc}
              </p>
              <div style="margin:22px 0;padding:18px;background:#eff6ff;border:1px solid #bfdbfe;border-radius:14px;text-align:center;">
                <div style="font-size:12px;color:#1d4ed8;font-weight:600;margin-bottom:8px;">MÃ XÁC MINH OTP CỦA BẠN</div>
                <div style="font-size:32px;font-weight:800;letter-spacing:8px;color:#1e3a8a;font-family:monospace;">${safeOtp}</div>
                <div style="font-size:12px;color:#475569;margin-top:8px;">Mã có hiệu lực trong <strong>5 phút</strong></div>
              </div>
              <div style="padding:12px 14px;background:#fff7ed;border:1px solid #fed7aa;border-radius:12px;font-size:12px;line-height:1.5;color:#9a3412;margin-bottom:16px;">
                <strong>Lưu ý bảo mật:</strong> Tuyệt đối không chia sẻ mã OTP này cho bất kỳ ai, kể cả người tự xưng là quản trị viên ChatWeb.
              </div>
              <p style="margin:0;font-size:12px;line-height:1.6;color:#64748b;">
                Nếu bạn không thực hiện yêu cầu này, vui lòng bỏ qua email này. Tài khoản của bạn vẫn an toàn.
              </p>
            </td>
          </tr>
          <tr>
            <td style="padding:14px 28px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;font-size:11px;color:#94a3b8;">
              © ${new Date().getFullYear()} ChatWeb • Email tự động, vui lòng không trả lời.
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

/**
 * Gửi email OTP qua Brevo HTTPS API.
 * Không trả về thành công giả nếu Brevo lỗi hoặc timeout.
 */
export async function sendOtpEmailViaBrevo(
  { toEmail, toName = '', otpCode, purpose = 'password_reset' },
  { customSender = null } = {}
) {
  if (typeof customSender === 'function') {
    await customSender({ toEmail, toName, otpCode, purpose });
    return { sent: true };
  }

  const apiKey = (process.env.BREVO_API_KEY || '').trim();
  const senderEmail = (process.env.MAIL_FROM_EMAIL || '').trim();
  const senderName = (process.env.MAIL_FROM_NAME || 'ChatWeb').trim();

  if (!apiKey || !senderEmail) {
    throw new EmailDeliveryError(
      'Dịch vụ gửi email OTP chưa được cấu hình trên máy chủ.',
      503,
      'EMAIL_NOT_CONFIGURED'
    );
  }

  const subject =
    purpose === 'set_password'
      ? '[ChatWeb] Mã OTP thiết lập mật khẩu của bạn'
      : '[ChatWeb] Mã OTP khôi phục mật khẩu của bạn';

  const htmlContent = buildOtpEmailHtml({
    otpCode,
    displayName: toName || toEmail,
    purpose,
  });

  try {
    const res = await fetch(BREVO_API_URL, {
      method: 'POST',
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'api-key': apiKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail, name: toName || toEmail }],
        subject,
        htmlContent,
      }),
      signal: AbortSignal.timeout(8000),
    });

    if (!res.ok) {
      console.warn(`[Email Brevo] Gửi email thất bại với HTTP ${res.status}`);
      throw new EmailDeliveryError(
        'Không thể gửi email xác minh vào lúc này. Vui lòng thử lại sau.',
        503,
        'BREVO_HTTP_ERROR'
      );
    }

    return { sent: true };
  } catch (err) {
    if (err instanceof EmailDeliveryError) {
      throw err;
    }
    console.warn('[Email Brevo] Lỗi kết nối Brevo API:', err?.name || 'NetworkError');
    throw new EmailDeliveryError(
      'Dịch vụ gửi email tạm thời không phản hồi. Vui lòng thử lại sau.',
      503,
      'BREVO_TIMEOUT_OR_NETWORK'
    );
  }
}
