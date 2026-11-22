import assert from 'node:assert/strict';
import http from 'http';
import mongoose from 'mongoose';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';
process.env.TURNSTILE_SECRET_KEY = 'test-turnstile-secret-key';
process.env.BREVO_API_KEY = 'test-brevo-api-key';
process.env.MAIL_FROM_EMAIL = 'noreply@chatweb.test';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { OtpChallenge } = await import('../src/models/OtpChallenge.js');
const { OtpQuotaCounter } = await import('../src/models/OtpQuotaCounter.js');

const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const createdUserIds = [];

async function apiJson(baseUrl, method, path, body = null, token = '', headersExtra = {}) {
  const headers = { 'Content-Type': 'application/json', ...headersExtra };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, headers: res.headers, data };
}

async function clearCooldownForEmail(email) {
  const { hashIdentifier } = await import('../src/services/otp.service.js');
  const key = `otp:cooldown:email:${hashIdentifier(email)}`;
  await OtpQuotaCounter.deleteOne({ key });
}

async function run() {
  console.log('\n======================================================');
  console.log('🔑 BẮT ĐẦU KIỂM THỬ ĐỔI MẬT KHẨU, QUÊN MK & GMAIL OTP');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();
  const httpServer = http.createServer(app);
  const { baseUrl } = await listenTestServer(httpServer, 'PASSWORD_OTP_TEST_PORT');
  const originalTrustProxy = app.get('trust proxy');
  app.set('trust proxy', 1);

  let sentEmails = [];
  let failBrevoMode = false;
  let usedTurnstileTokens = new Set();

  app.set('emailSender', async ({ toEmail, otpCode, purpose }) => {
    if (failBrevoMode) {
      const { EmailDeliveryError } = await import('../src/services/email.service.js');
      throw new EmailDeliveryError('Brevo timeout/error', 503, 'BREVO_HTTP_ERROR');
    }
    sentEmails.push({ toEmail, otpCode, purpose });
  });

  app.set('turnstileVerifier', async (token) => {
    if (token === 'invalid_or_expired_turnstile_token') {
      return { success: false, 'error-codes': ['invalid-input-response'] };
    }
    if (token === 'reused_turnstile_token') {
      if (usedTurnstileTokens.has(token)) {
        return { success: false, 'error-codes': ['timeout-or-duplicate'] };
      }
      usedTurnstileTokens.add(token);
    }
    return { success: true, hostname: 'localhost' };
  });

  app.set('googleTokenVerifier', async (idToken) => {
    if (idToken === 'google_only_valid_token_1234567890') {
      return {
        iss: 'https://accounts.google.com',
        aud: process.env.GOOGLE_CLIENT_ID,
        exp: Math.floor(Date.now() / 1000) + 3600,
        sub: `g_only_sub_${suffix}`,
        email: `gonly_${suffix}@gmail.com`,
        email_verified: true,
        name: 'Google Only User',
      };
    }
    throw new Error('Invalid Google token');
  });

  try {
    // Dọn counter test cũ (nếu có)
    await OtpQuotaCounter.deleteMany({});

    // Tạo user local + liên kết googleSub để kiểm tra giữ liên kết sau đổi/reset mật khẩu
    const initialPwd = 'OldPass123!';
    const localEmail = `pwd_reset_${suffix}@gmail.com`;
    const localUser = await User.create({
      username: `pwd_u_${suffix}`,
      email: localEmail,
      passwordHash: await User.hashPassword(initialPwd),
      displayName: 'Local Test User',
      authProviders: ['local'],
      emailVerified: false,
    });
    createdUserIds.push(localUser._id);

    const loginRes = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: localEmail,
      password: initialPwd,
    });
    assert.equal(loginRes.status, 200);
    let userToken = loginRes.data.token;

    // 1 & 2. Đổi mật khẩu: sai mật khẩu cũ, mật khẩu mới yếu, và đổi thành công
    const wrongOldPwd = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/change-password',
      { currentPassword: 'WrongOld123!', newPassword: 'NewStrong123!' },
      userToken
    );
    assert.equal(wrongOldPwd.status, 401, '1. Sai mật khẩu hiện tại phải bị từ chối 401');

    const weakPwd = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/change-password',
      { currentPassword: initialPwd, newPassword: 'weak' },
      userToken
    );
    assert.equal(weakPwd.status, 400);
    assert.equal(weakPwd.data.code, 'WEAK_PASSWORD', '2. Mật khẩu mới yếu phải bị từ chối');

    // User có mật khẩu không được gọi API set-password kể cả khi gửi hasPassword=false
    const spoofSetPwd = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/set-password/request-otp',
      { hasPassword: false, turnstileToken: 'valid_turnstile_token_12345' },
      userToken
    );
    assert.equal(spoofSetPwd.status, 400);
    assert.equal(spoofSetPwd.data.code, 'PASSWORD_ALREADY_SET', '3. Không tin hasPassword=false từ frontend');

    const changeOk = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/change-password',
      { currentPassword: initialPwd, newPassword: 'NewStrong123!' },
      userToken
    );
    assert.equal(changeOk.status, 200);
    assert.equal(changeOk.data.requireRelogin, true, '1. Đổi mật khẩu thành công yêu cầu đăng nhập lại');

    const oldJwtCheck = await apiJson(baseUrl, 'GET', '/api/auth/me', null, userToken);
    assert.equal(oldJwtCheck.status, 401, '14. JWT cũ bị vô hiệu hóa sau khi đổi mật khẩu');

    const reloginNewPwd = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: localEmail,
      password: 'NewStrong123!',
    });
    assert.equal(reloginNewPwd.status, 200);
    console.log('✔ PASS 1, 2, 14 (phần 1): Đổi mật khẩu đúng/sai, check mật khẩu yếu, vô hiệu hóa JWT cũ');

    // 3 & 15. Google-only thiết lập mật khẩu an toàn qua OTP và vẫn giữ Google Login
    const gReg = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'google_only_valid_token_1234567890',
    });
    assert.equal(gReg.status, 201);
    const gToken = gReg.data.token;
    const gUser = gReg.data.user;
    createdUserIds.push(gUser._id);
    assert.equal(gUser.hasPassword, false);

    sentEmails = [];
    const reqSetOtp = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/set-password/request-otp',
      { turnstileToken: 'valid_turnstile_token_12345' },
      gToken,
      { 'X-Forwarded-For': '10.20.1.1' }
    );
    assert.equal(reqSetOtp.status, 200);
    assert.equal(sentEmails.length, 1);
    const setOtpCode = sentEmails[0].otpCode;

    const confirmSet = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/set-password/confirm',
      {
        challengeId: reqSetOtp.data.challengeId,
        otp: setOtpCode,
        newPassword: 'GoogleSetPwd123!',
      },
      gToken
    );
    assert.equal(confirmSet.status, 200);

    // Sau khi thiết lập, đăng nhập được bằng cả mật khẩu mới lẫn Google!
    const gLoginPwd = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: gUser.email,
      password: 'GoogleSetPwd123!',
    });
    assert.equal(gLoginPwd.status, 200);
    assert.equal(gLoginPwd.data.user.hasPassword, true);
    assert.equal(gLoginPwd.data.user.isGoogleLinked, true);

    const gLoginGoogleAgain = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'google_only_valid_token_1234567890',
    });
    assert.equal(gLoginGoogleAgain.status, 200, '3 & 15. Google Login vẫn hoạt động sau khi thiết lập mật khẩu');
    console.log('✔ PASS 3 & 15: Google-only thiết lập mật khẩu an toàn và giữ nguyên Google Login');

    // 10. Turnstile token giả, hết hạn hoặc đã sử dụng
    const fakeTurnstile = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: localEmail, turnstileToken: 'invalid_or_expired_turnstile_token' },
      '',
      { 'X-Forwarded-For': '10.20.2.1' }
    );
    assert.equal(fakeTurnstile.status, 400);
    assert.equal(fakeTurnstile.data.code, 'TURNSTILE_INVALID');

    // Lần 1 dùng reused_turnstile_token thành công, lần 2 bị chặn
    const tsUse1 = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: `nonexistent_${suffix}@gmail.com`, turnstileToken: 'reused_turnstile_token' },
      '',
      { 'X-Forwarded-For': '10.20.2.2' }
    );
    assert.equal(tsUse1.status, 200);
    const tsUse2 = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: `nonexistent2_${suffix}@gmail.com`, turnstileToken: 'reused_turnstile_token' },
      '',
      { 'X-Forwarded-For': '10.20.2.3' }
    );
    assert.equal(tsUse2.status, 400, '10. Turnstile token dùng lại bị từ chối');
    console.log('✔ PASS 10: Chặn Turnstile token giả / hết hạn / tái sử dụng');

    // 11. Brevo API timeout / lỗi -> KHÔNG báo gửi thành công và hoàn lại quota
    failBrevoMode = true;
    await clearCooldownForEmail(localEmail);
    const brevoFailRes = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: localEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.3.1' }
    );
    assert.equal(brevoFailRes.status, 503, '11. Brevo lỗi phải trả 503, không báo thành công giả');
    failBrevoMode = false;
    console.log('✔ PASS 11: Brevo lỗi/timeout trả 503 và không báo gửi thành công giả');

    // 12. Email không tồn tại không bị lộ & không gửi email
    sentEmails = [];
    const unknownRes = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: `nobody_${suffix}@gmail.com`, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.4.1' }
    );
    assert.equal(unknownRes.status, 200, '12. Email không tồn tại vẫn trả 200 chung chung');
    assert.equal(sentEmails.length, 0, '12. Không gửi email cho tài khoản không tồn tại');
    console.log('✔ PASS 12: Không tiết lộ email tồn tại hay không');

    // 4, 5, 6, 7, 14. Quên mật khẩu OTP: cooldown 60s, sai 5 lần, hết hạn, dùng 1 lần đồng thời, và vô hiệu hóa JWT cũ
    await clearCooldownForEmail(localEmail);
    sentEmails = [];
    const reqForgot = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: localEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.5.1' }
    );
    assert.equal(reqForgot.status, 200);
    assert.equal(sentEmails.length, 1);
    const forgotChallengeId = reqForgot.data.challengeId;
    const forgotOtp = sentEmails[0].otpCode;

    // 7. Gửi lại quá sớm (< 60s) -> 429 OTP_COOLDOWN
    const tooSoonRes = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: localEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.5.2' }
    );
    assert.equal(tooSoonRes.status, 429);
    assert.equal(tooSoonRes.data.code, 'OTP_COOLDOWN');
    console.log('✔ PASS 7: Gửi lại OTP < 60s bị chặn bởi cooldown');

    // 6. Nhập sai OTP 5 lần -> khóa challenge
    for (let i = 0; i < 5; i++) {
      const wrongOtp = forgotOtp === '000000' ? '111111' : '000000';
      const tryRes = await apiJson(baseUrl, 'POST', '/api/auth/forgot-password/verify-otp', {
        challengeId: forgotChallengeId,
        otp: wrongOtp,
      });
      assert.equal(tryRes.status, i === 4 ? 429 : 400);
    }
    // Lần thứ 6 kể cả nhập ĐÚNG OTP cũng bị từ chối vì đã quá 5 lần sai
    const lockedVerify = await apiJson(baseUrl, 'POST', '/api/auth/forgot-password/verify-otp', {
      challengeId: forgotChallengeId,
      otp: forgotOtp,
    });
    assert.equal(lockedVerify.status, 429);
    assert.equal(lockedVerify.data.code, 'OTP_MAX_ATTEMPTS');
    console.log('✔ PASS 6: Sai OTP quá 5 lần khóa challenge');

    // Kiểm tra OTP hết hạn
    await clearCooldownForEmail(localEmail);
    sentEmails = [];
    const reqExp = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: localEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.5.3' }
    );
    assert.equal(reqExp.status, 200);
    const expChallengeId = reqExp.data.challengeId;
    const expOtp = sentEmails[0].otpCode;
    await OtpChallenge.updateOne(
      { challengeId: expChallengeId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } }
    );
    const verifyExpired = await apiJson(baseUrl, 'POST', '/api/auth/forgot-password/verify-otp', {
      challengeId: expChallengeId,
      otp: expOtp,
    });
    assert.equal(verifyExpired.status, 400);
    assert.equal(verifyExpired.data.code, 'OTP_EXPIRED');

    // Yêu cầu OTP mới, xác minh thành công, và kiểm tra dùng 1 lần trong 2 request reset ĐỒNG THỜI
    await OtpQuotaCounter.deleteMany({});
    sentEmails = [];
    const reqReset = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: localEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.5.4' }
    );
    assert.equal(reqReset.status, 200);
    const validChId = reqReset.data.challengeId;
    const validOtp = sentEmails[0].otpCode;

    const verifyOk = await apiJson(baseUrl, 'POST', '/api/auth/forgot-password/verify-otp', {
      challengeId: validChId,
      otp: validOtp,
    });
    assert.equal(verifyOk.status, 200);
    const resetToken = verifyOk.data.resetToken;

    const [resetRace1, resetRace2] = await Promise.all([
      apiJson(baseUrl, 'POST', '/api/auth/forgot-password/reset', {
        challengeId: validChId,
        resetToken,
        newPassword: 'ResetStrong999!',
      }),
      apiJson(baseUrl, 'POST', '/api/auth/forgot-password/reset', {
        challengeId: validChId,
        resetToken,
        newPassword: 'ResetStrong888!',
      }),
    ]);
    const statuses = [resetRace1.status, resetRace2.status].sort();
    assert.deepEqual(statuses, [200, 400], '5. Chỉ 1 request đồng thời được phép dùng resetToken/OTP');

    // Không tự động đánh dấu emailVerified = true cho tài khoản local cũ chưa xác minh
    const refreshedLocal = await User.findById(localUser._id);
    assert.equal(refreshedLocal.emailVerified, false, 'F. Không tự đặt emailVerified=true khi quên mật khẩu');

    // JWT cũ từ lần đăng nhập trước khi reset phải bị vô hiệu hóa
    const oldTokenBeforeReset = await apiJson(
      baseUrl,
      'GET',
      '/api/auth/me',
      null,
      reloginNewPwd.data.token
    );
    assert.equal(oldTokenBeforeReset.status, 401, '14. JWT cũ bị vô hiệu hóa sau khi reset mật khẩu');
    console.log('✔ PASS 4, 5, 14: OTP hợp lệ/hết hạn/1 lần đồng thời & vô hiệu hóa JWT cũ');

    // 8. Rate limit theo email (3/giờ) và theo IP (5/giờ)
    const rlEmail = `rl_email_${suffix}@gmail.com`;
    for (let i = 0; i < 3; i++) {
      await clearCooldownForEmail(rlEmail);
      const r = await apiJson(
        baseUrl,
        'POST',
        '/api/auth/forgot-password/request-otp',
        { email: rlEmail, turnstileToken: 'valid_turnstile_token_12345' },
        '',
        { 'X-Forwarded-For': `10.20.8.${i + 1}` }
      );
      assert.equal(r.status, 200);
    }
    await clearCooldownForEmail(rlEmail);
    const emailLimited = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: rlEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.8.99' }
    );
    assert.equal(emailLimited.status, 429);
    assert.equal(emailLimited.data.code, 'OTP_EMAIL_RATE_LIMIT');

    // IP limit (5/giờ)
    const sameIp = '10.20.9.1';
    for (let i = 0; i < 5; i++) {
      const r = await apiJson(
        baseUrl,
        'POST',
        '/api/auth/forgot-password/request-otp',
        { email: `ip_u_${i}_${suffix}@gmail.com`, turnstileToken: 'valid_turnstile_token_12345' },
        '',
        { 'X-Forwarded-For': sameIp }
      );
      assert.equal(r.status, 200);
    }
    const ipLimited = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: `ip_u_6_${suffix}@gmail.com`, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': sameIp }
    );
    assert.equal(ipLimited.status, 429);
    assert.equal(ipLimited.data.code, 'OTP_IP_RATE_LIMIT');
    console.log('✔ PASS 8: Rate limit 3/giờ theo email & 5/giờ theo IP');

    // 9. Giới hạn 30 email/ngày toàn hệ thống với request đồng thời
    await OtpQuotaCounter.deleteMany({});
    process.env.OTP_GLOBAL_DAILY_LIMIT = '3';
    const concurrentGlobal = await Promise.all(
      Array.from({ length: 6 }, (_, idx) =>
        apiJson(
          baseUrl,
          'POST',
          '/api/auth/forgot-password/request-otp',
          { email: `g_daily_${idx}_${suffix}@gmail.com`, turnstileToken: 'valid_turnstile_token_12345' },
          '',
          { 'X-Forwarded-For': `10.20.10.${idx + 1}` }
        )
      )
    );
    const okCount = concurrentGlobal.filter((r) => r.status === 200).length;
    const blockedCount = concurrentGlobal.filter(
      (r) => r.status === 429 && r.data?.code === 'OTP_GLOBAL_DAILY_LIMIT'
    ).length;
    assert.equal(okCount, 3, `9. Chỉ đúng 3 request đồng thời vượt qua hạn mức ngày, thực tế ${okCount}`);
    assert.equal(blockedCount, 3, `9. 3 request vượt hạn mức bị chặn nguyên tử`);
    delete process.env.OTP_GLOBAL_DAILY_LIMIT;
    console.log('✔ PASS 9: Giới hạn ngày toàn hệ thống chống vượt quota khi gửi đồng thời');

    // 13. Tài khoản bị khóa không được bypass chính sách & 16. Admin OTP stats không lộ bí mật
    await User.findByIdAndUpdate(localUser._id, {
      $set: { accountStatus: 'suspended', suspendedReason: 'Khóa test' },
    });
    sentEmails = [];
    await clearCooldownForEmail(localEmail);
    const suspForgot = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/forgot-password/request-otp',
      { email: localEmail, turnstileToken: 'valid_turnstile_token_12345' },
      '',
      { 'X-Forwarded-For': '10.20.11.1' }
    );
    assert.equal(suspForgot.status, 200, '13. Suspended trả 200 generic để tránh lộ trạng thái qua endpoint công khai');
    assert.equal(sentEmails.length, 0, '13. Không gửi OTP cho tài khoản đang bị khóa');

    const adminUser = await User.create({
      username: `otp_adm_${suffix}`,
      email: `otp_adm_${suffix}@chatweb.test`,
      passwordHash: await User.hashPassword('AdminPass123!'),
      displayName: 'OTP Admin',
      role: 'admin',
    });
    createdUserIds.push(adminUser._id);
    const admLogin = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: adminUser.email,
      password: 'AdminPass123!',
    });
    const ovRes = await apiJson(baseUrl, 'GET', '/api/admin/overview', null, admLogin.data.token);
    assert.equal(ovRes.status, 200);
    assert.ok(ovRes.data.overview.otpStats, '16. Admin overview có thống kê otpStats');
    assert.equal(ovRes.data.overview.otpStats.dailyLimit, 30);
    assert.ok(ovRes.data.overview.otpStats.totalBlocked >= 3);
    console.log('✔ PASS 13 & 16: Suspended không bypass & Admin nhận otpStats an toàn');

    console.log('\n======================================================');
    console.log('🎉 ALL PASSWORD & GMAIL OTP TESTS PASSED');
    console.log('======================================================\n');
  } finally {
    app.set('trust proxy', originalTrustProxy);
    app.set('emailSender', null);
    app.set('turnstileVerifier', null);
    app.set('googleTokenVerifier', null);
    delete process.env.OTP_GLOBAL_DAILY_LIMIT;
    await new Promise((resolve) => httpServer.close(resolve));
    await OtpChallenge.deleteMany({ userId: { $in: createdUserIds } });
    await OtpQuotaCounter.deleteMany({});
    if (createdUserIds.length > 0) {
      await User.deleteMany({ _id: { $in: createdUserIds } });
    }
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('PASSWORD & OTP TEST FAILED:', err);
  process.exit(1);
});
