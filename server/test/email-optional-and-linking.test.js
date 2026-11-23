/**
 * Kiểm thử: Đăng ký không cần email, Liên kết/Đổi/Hủy liên kết Email bằng OTP,
 * và Bảo vệ Quên mật khẩu với tài khoản chưa liên kết/chưa xác minh email.
 */
import assert from 'node:assert/strict';
import http from 'node:http';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

const { app } = await import('../src/server.js');
const { User, ensureUserEmailPartialIndex } = await import('../src/models/User.js');
const { OtpChallenge } = await import('../src/models/OtpChallenge.js');
const { OtpQuotaCounter } = await import('../src/models/OtpQuotaCounter.js');

await ensureTestDatabaseConnected();
await ensureUserEmailPartialIndex();

async function apiJson(baseUrl, method, path, body = null, token = '', extraHeaders = {}) {
  const headers = { 'Content-Type': 'application/json', ...extraHeaders };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function run() {
  let sentEmails = [];
  app.set('turnstileVerifier', async (token) => {
    if (token !== 'valid_turnstile_token_12345') {
      const err = new Error('Turnstile invalid');
      err.statusCode = 400;
      throw err;
    }
    return true;
  });
  app.set('emailSender', async (payload) => {
    sentEmails.push(payload);
    return { sent: true };
  });

  const server = http.createServer(app);
  const { baseUrl } = await listenTestServer(server, 'TEST_PORT_EMAIL_LINKING');
  const suffix = Date.now();
  const createdIds = [];

  try {
    await OtpQuotaCounter.deleteMany({});

    // 1. Đăng ký 2 user local KHÔNG cần email -> đều thành công, không gán email giả
    const reg1 = await apiJson(baseUrl, 'POST', '/api/auth/register', {
      username: `noemail_1_${suffix}`,
      password: 'Password123',
    });
    assert.equal(reg1.status, 201, '1a. Đăng ký user 1 không cần email thành công');
    assert.equal(reg1.data.user.email, undefined, '1b. Không tự gán email giả');
    assert.equal(reg1.data.user.emailVerified, false);
    createdIds.push(reg1.data.user._id);

    const reg2 = await apiJson(baseUrl, 'POST', '/api/auth/register', {
      username: `noemail_2_${suffix}`,
      displayName: 'User Hai',
      password: 'Password123',
    });
    assert.equal(reg2.status, 201, '1c. Hai user không có email vẫn tạo được (partial index)');
    createdIds.push(reg2.data.user._id);

    const token1 = reg1.data.token;
    const token2 = reg2.data.token;

    // 2. Không thể đổi email bằng PATCH /api/users/me
    const patchEmail = await apiJson(
      baseUrl,
      'PATCH',
      '/api/users/me',
      { email: `hacker_${suffix}@gmail.com` },
      token1
    );
    assert.equal(patchEmail.status, 400, '2. Chặn đổi email trực tiếp qua PATCH /api/users/me');

    // 3. Liên kết email bằng OTP hợp lệ
    const email1 = `linked1_${suffix}@gmail.com`;
    const reqLinkWrongPwd = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/request-otp',
      {
        email: email1,
        currentPassword: 'WrongPassword',
        turnstileToken: 'valid_turnstile_token_12345',
      },
      token1,
      { 'X-Forwarded-For': '10.30.1.1' }
    );
    assert.equal(reqLinkWrongPwd.status, 401, '3a. Sai mật khẩu hiện tại bị từ chối khi liên kết email');

    sentEmails = [];
    const reqLinkOk = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/request-otp',
      {
        email: email1,
        currentPassword: 'Password123',
        turnstileToken: 'valid_turnstile_token_12345',
      },
      token1,
      { 'X-Forwarded-For': '10.30.1.2' }
    );
    assert.equal(reqLinkOk.status, 200, '3b. Gửi OTP liên kết email thành công');
    assert.equal(sentEmails.length, 1);
    const linkChId = reqLinkOk.data.challengeId;
    const linkOtp = sentEmails[0].otpCode;

    // OTP sai bị chặn
    const badOtpConfirm = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/confirm',
      { challengeId: linkChId, otp: '000000' },
      token1
    );
    assert.equal(badOtpConfirm.status, 400, '3c. OTP sai bị từ chối');

    // OTP đúng -> gắn email & emailVerified = true
    const confirmOk = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/confirm',
      { challengeId: linkChId, otp: linkOtp },
      token1
    );
    assert.equal(confirmOk.status, 200, '3d. Xác nhận OTP liên kết email thành công');
    assert.equal(confirmOk.data.user.email, email1);
    assert.equal(confirmOk.data.user.emailVerified, true);

    // Dùng lại OTP đã tiêu thụ -> bị chặn
    const reuseOtp = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/confirm',
      { challengeId: linkChId, otp: linkOtp },
      token1
    );
    assert.notEqual(reuseOtp.status, 200, '3e. Chặn dùng lại OTP đã xác minh');

    // User 2 cố lấy email đã thuộc về User 1 -> bị từ chối 409
    const stealEmailReq = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/request-otp',
      {
        email: email1,
        currentPassword: 'Password123',
        turnstileToken: 'valid_turnstile_token_12345',
      },
      token2,
      { 'X-Forwarded-For': '10.30.1.3' }
    );
    assert.equal(stealEmailReq.status, 409, '4. Không cho phép lấy email của tài khoản khác (409)');

    // 5. Hủy liên kết email bị chặn nếu chưa liên kết Google (phương án khôi phục duy nhất)
    const unlinkBlocked = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/unlink',
      { currentPassword: 'Password123' },
      token1
    );
    assert.equal(
      unlinkBlocked.status,
      400,
      '5. Không cho hủy liên kết email nếu chưa liên kết Google'
    );

    // 6. Đổi email đã liên kết -> gửi thông báo bảo mật tới email cũ & tăng tokenVersion
    const email1New = `linked1_new_${suffix}@gmail.com`;
    sentEmails = [];
    const reqChange = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/request-otp',
      {
        email: email1New,
        currentPassword: 'Password123',
        turnstileToken: 'valid_turnstile_token_12345',
      },
      token1,
      { 'X-Forwarded-For': '10.30.1.4' }
    );
    assert.equal(reqChange.status, 200, '6a. Gửi OTP đổi email mới thành công');
    const changeOtp = sentEmails[0].otpCode;

    sentEmails = [];
    const confirmChange = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/email/confirm',
      { challengeId: reqChange.data.challengeId, otp: changeOtp },
      token1
    );
    assert.equal(confirmChange.status, 200, '6b. Đổi email mới thành công');
    assert.equal(confirmChange.data.user.email, email1New);
    assert.ok(confirmChange.data.token, '6c. Cấp token mới sau khi đổi email');

    // Token cũ phải bị vô hiệu hóa
    const oldTokenCheck = await apiJson(baseUrl, 'GET', '/api/auth/me', null, token1);
    assert.equal(oldTokenCheck.status, 401, '6d. Token cũ bị vô hiệu hóa sau khi đổi email');

    // Chờ microtask gửi thông báo bảo mật tới email cũ
    await new Promise((r) => setTimeout(r, 30));
    assert.ok(
      sentEmails.some((m) => m.toEmail === email1 && m.purpose === 'security_notice'),
      '6e. Gửi thông báo bảo mật đến email cũ'
    );

    // 7. Quên mật khẩu: email chưa xác minh hoặc không tồn tại KHÔNG được gửi OTP
    const unverifiedEmail = `legacy_unverified_${suffix}@gmail.com`;
    const legacyUser = await User.create({
      username: `legacy_u_${suffix}`,
      email: unverifiedEmail,
      passwordHash: await User.hashPassword('Legacy123!'),
      displayName: 'Legacy User',
      authProviders: ['local'],
      emailVerified: false,
    });
    createdIds.push(legacyUser._id);

    sentEmails = [];
    const forgotUnverified = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: unverifiedEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.30.1.5' }
    );
    assert.equal(forgotUnverified.status, 200, '7a. Trả 200 trung tính chống dò tài khoản');
    assert.equal(sentEmails.length, 0, '7b. KHÔNG gửi OTP tới email chưa xác minh');

    const attackerEmail = `attacker_hijack_${suffix}@gmail.com`;
    const forgotUnknown = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: attackerEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.30.1.6' }
    );
    assert.equal(forgotUnknown.status, 200);
    assert.equal(sentEmails.length, 0, '7c. KHÔNG gửi OTP tới email lạ chưa liên kết');

    // Email đã xác minh mới nhận OTP reset password
    sentEmails = [];
    const forgotVerified = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: email1New, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.30.1.7' }
    );
    assert.equal(forgotVerified.status, 200);
    assert.equal(sentEmails.length, 1, '7d. Chỉ email đã xác minh mới nhận OTP reset password');

    console.log('\n🎉 TẤT CẢ KIỂM THỬ EMAIL OPTIONAL & EMAIL LINKING ĐỀU PASS!');
  } finally {
    await OtpChallenge.deleteMany({ userId: { $in: createdIds } });
    await User.deleteMany({ _id: { $in: createdIds } });
    await OtpQuotaCounter.deleteMany({});
    await new Promise((resolve) => server.close(resolve));
    process.exit(0);
  }
}

run().catch((err) => {
  console.error('❌ FAIL:', err);
  process.exit(1);
});
