import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import http from 'http';
import mongoose from 'mongoose';
import { Server as SocketIOServer } from 'socket.io';
import { io as ClientIO } from 'socket.io-client';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

process.env.GOOGLE_CLIENT_ID = 'test-google-client-id.apps.googleusercontent.com';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { verifyGoogleIdToken, GoogleAuthError } = await import('../src/services/googleAuth.service.js');
const { setupSocketIO } = await import('../src/socket/socketHandler.js');
const { UserActivitySession } = await import('../src/models/UserActivitySession.js');
const { UserDailyActivity } = await import('../src/models/UserDailyActivity.js');

const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const createdUserIds = [];

async function apiJson(baseUrl, method, path, body = null, token = '') {
  const headers = { 'Content-Type': 'application/json' };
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

function makeFakeGoogleVerifier(tokenMap) {
  return async (idToken) => {
    const entry = tokenMap.get(idToken);
    if (!entry) {
      throw new Error('Invalid token signature');
    }
    if (entry instanceof Error) {
      throw entry;
    }
    return entry;
  };
}

async function run() {
  console.log('\n======================================================');
  console.log('🔐 BẮT ĐẦU KIỂM THỬ GOOGLE AUTHENTICATION');
  console.log('======================================================\n');

  await ensureTestDatabaseConnected();
  const httpServer = http.createServer(app);
  const io = new SocketIOServer(httpServer, { cors: { origin: '*', credentials: true } });
  app.set('io', io);
  setupSocketIO(io);

  const { baseUrl } = await listenTestServer(httpServer, 'GOOGLE_AUTH_TEST_PORT');

  const futureExp = Math.floor(Date.now() / 1000) + 3600;
  const pastExp = Math.floor(Date.now() / 1000) - 60;
  const clientId = process.env.GOOGLE_CLIENT_ID;

  const tokenMap = new Map([
    [
      'valid_new_google_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: futureExp,
        sub: `google_sub_new_${suffix}`,
        email: `gnew_${suffix}@gmail.com`,
        email_verified: true,
        name: 'Google New User',
        picture: 'https://lh3.googleusercontent.com/a/test-avatar',
      },
    ],
    [
      'valid_race_google_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: futureExp,
        sub: `google_sub_race_${suffix}`,
        email: `grace_${suffix}@gmail.com`,
        email_verified: true,
        name: 'Google Race User',
      },
    ],
    [
      'valid_existing_email_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: futureExp,
        sub: `google_sub_existing_${suffix}`,
        email: `pwd_user_${suffix}@gmail.com`,
        email_verified: true,
        name: 'Existing Email User',
      },
    ],
    [
      'valid_second_google_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: futureExp,
        sub: `google_sub_other_${suffix}`,
        email: `other_${suffix}@gmail.com`,
        email_verified: true,
        name: 'Other Google User',
      },
    ],
    [
      'expired_google_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: pastExp,
        sub: `google_sub_exp_${suffix}`,
        email: `gexp_${suffix}@gmail.com`,
        email_verified: true,
      },
    ],
    [
      'wrong_aud_google_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: 'wrong-client-id.apps.googleusercontent.com',
        exp: futureExp,
        sub: `google_sub_aud_${suffix}`,
        email: `gaud_${suffix}@gmail.com`,
        email_verified: true,
      },
    ],
    [
      'unverified_email_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: futureExp,
        sub: `google_sub_unv_${suffix}`,
        email: `gunv_${suffix}@gmail.com`,
        email_verified: false,
      },
    ],
    [
      'invalid_sub_google_token_1234567890',
      {
        iss: 'https://accounts.google.com',
        aud: clientId,
        exp: futureExp,
        sub: '12',
        email: `gsub_${suffix}@gmail.com`,
        email_verified: true,
      },
    ],
  ]);

  const verifier = makeFakeGoogleVerifier(tokenMap);
  app.set('googleTokenVerifier', verifier);

  let socketGoogle = null;

  try {
    // 1-6. Kiểm tra verifyGoogleIdToken trực tiếp với các case hợp lệ & bất hợp lệ
    const verified = await verifyGoogleIdToken('valid_new_google_token_1234567890', { customVerifier: verifier });
    assert.equal(verified.sub, `google_sub_new_${suffix}`);
    assert.equal(verified.emailVerified, true);

    // 2. Token sai chữ ký (thử với OAuth2Client thật bằng JWT giả chữ ký)
    await assert.rejects(
      () => verifyGoogleIdToken('eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.invalid_sig_xyz'),
      (err) => err instanceof GoogleAuthError && err.statusCode === 401
    );

    // 3. Token hết hạn
    await assert.rejects(
      () => verifyGoogleIdToken('expired_google_token_1234567890', { customVerifier: verifier }),
      (err) => err instanceof GoogleAuthError && err.code === 'GOOGLE_TOKEN_EXPIRED'
    );

    // 4. Audience không hợp lệ
    await assert.rejects(
      () => verifyGoogleIdToken('wrong_aud_google_token_1234567890', { customVerifier: verifier }),
      (err) => err instanceof GoogleAuthError && err.code === 'GOOGLE_INVALID_AUDIENCE'
    );

    // 5. Email chưa verified
    await assert.rejects(
      () => verifyGoogleIdToken('unverified_email_token_1234567890', { customVerifier: verifier }),
      (err) => err instanceof GoogleAuthError && err.code === 'GOOGLE_EMAIL_NOT_VERIFIED'
    );

    // 6. Google sub không hợp lệ
    await assert.rejects(
      () => verifyGoogleIdToken('invalid_sub_google_token_1234567890', { customVerifier: verifier }),
      (err) => err instanceof GoogleAuthError && err.code === 'GOOGLE_INVALID_SUB'
    );
    console.log('✔ PASS 1-6: Xác minh chữ ký, hạn token, audience, email_verified và sub chuẩn xác');

    // 7, 10, 11. Tạo tài khoản Google mới, không thể tự nâng Admin hoặc trusted_tester
    const createRes = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'valid_new_google_token_1234567890',
      role: 'admin',
      messagingPermission: 'trusted_tester',
      callPermission: 'allowed',
    });
    assert.equal(createRes.status, 201, `Expected 201, got ${createRes.status}`);
    assert.equal(createRes.data.isNewUser, true);
    assert.ok(createRes.data.token, 'Phải trả về ChatWeb JWT');
    const gUser = createRes.data.user;
    createdUserIds.push(gUser._id);
    assert.equal(gUser.role, 'user', '10. Không được tự nâng quyền Admin');
    assert.equal(gUser.messagingPermission, 'normal', '11. Không được tự cấp trusted_tester');
    assert.equal(gUser.callPermission, 'limited', '11. Dùng callPermission mặc định');
    assert.equal(gUser.isGoogleLinked, true);
    assert.equal(gUser.hasPassword, false);
    assert.equal(gUser.googleSub, undefined, 'Không lộ googleSub ra API');
    assert.equal(gUser.passwordHash, undefined, 'Không lộ passwordHash');

    // Google-only user thử đăng nhập bằng password -> trả về 401 an toàn
    const gPwdAttempt = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: gUser.email,
      password: 'AnyPassword123!',
    });
    assert.equal(gPwdAttempt.status, 401, '20. Tài khoản Google chưa đặt mật khẩu không thể đăng nhập bằng password');
    console.log('✔ PASS 7, 10, 11: Tạo tài khoản Google mới an toàn, không tự nâng quyền');

    // 8. Đăng nhập lại bằng Google sub đã liên kết
    const reloginRes = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'valid_new_google_token_1234567890',
    });
    assert.equal(reloginRes.status, 200);
    assert.equal(reloginRes.data.isNewUser, false);
    assert.equal(reloginRes.data.user._id, gUser._id);
    console.log('✔ PASS 8: Đăng nhập lại bằng Google sub đã liên kết thành công');

    // 19. Socket.IO và Activity Tracking vẫn hoạt động với ChatWeb JWT từ Google Login
    socketGoogle = ClientIO(baseUrl, {
      auth: { token: reloginRes.data.token },
      transports: ['websocket'],
      forceNew: true,
    });
    await new Promise((resolve) => socketGoogle.on('connect', resolve));
    assert.equal(socketGoogle.connected, true, '19. Socket.IO kết nối thành công bằng JWT sau Google Login');
    const actRes = await apiJson(
      baseUrl,
      'POST',
      '/api/activity/session',
      { sessionKey: `g_sess_${suffix}`, isNewLogin: true },
      reloginRes.data.token
    );
    assert.equal(actRes.status, 200);
    assert.equal(actRes.data.isNewVisit, true, '19. Activity tracking ghi nhận visitCount +1 cho Google Login');
    console.log('✔ PASS 19: Socket.IO & Activity Tracking hoạt động chuẩn với Google Login');

    // 15 (phần 1). Hủy liên kết không được phép nếu đây là phương thức đăng nhập cuối cùng
    const failUnlinkLast = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/google/unlink',
      { currentPassword: 'anything' },
      reloginRes.data.token
    );
    assert.equal(failUnlinkLast.status, 400);
    assert.equal(failUnlinkLast.data.code, 'CANNOT_UNLINK_LAST_AUTH_METHOD');

    // 12. Tài khoản suspended không đăng nhập được bằng Google
    await User.findByIdAndUpdate(gUser._id, {
      $set: { accountStatus: 'suspended', suspendedReason: 'Vi phạm quy định' },
    });
    const suspendedRes = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'valid_new_google_token_1234567890',
    });
    assert.equal(suspendedRes.status, 403);
    assert.equal(suspendedRes.data.code, 'ACCOUNT_SUSPENDED');
    assert.equal(suspendedRes.data.token, undefined, '12. Tài khoản bị khóa không được cấp JWT');
    console.log('✔ PASS 12: Tài khoản suspended bị chặn đăng nhập Google');

    // 9 & 20. Tạo user đăng ký bằng password trùng email Google -> KHÔNG tự gộp khi chưa liên kết
    const pwdPassword = 'Password123!';
    const pwdReg = await apiJson(baseUrl, 'POST', '/api/auth/register', {
      username: `pwd_u_${suffix}`,
      email: `pwd_user_${suffix}@gmail.com`,
      password: pwdPassword,
      displayName: 'Password User',
    });
    assert.equal(pwdReg.status, 201);
    const pwdUser = pwdReg.data.user;
    const pwdToken = pwdReg.data.token;
    createdUserIds.push(pwdUser._id);

    const unlinkedConflict = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'valid_existing_email_token_1234567890',
    });
    assert.equal(unlinkedConflict.status, 409);
    assert.equal(unlinkedConflict.data.code, 'EMAIL_EXISTS_UNLINKED');

    // Đăng nhập mật khẩu cũ vẫn hoạt động bình thường
    const oldPwdLogin = await apiJson(baseUrl, 'POST', '/api/auth/login', {
      login: pwdUser.email,
      password: pwdPassword,
    });
    assert.equal(oldPwdLogin.status, 200);
    console.log('✔ PASS 9 & 20: Email trùng chưa liên kết bị chặn gộp tự động; login mật khẩu cũ vẫn hoạt động');

    // 13 & 14 & 15. Liên kết Google sau khi xác thực lại, chống liên kết 1 Google sub cho 2 User, và hủy liên kết an toàn
    const wrongLinkPwd = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/google/link',
      { idToken: 'valid_existing_email_token_1234567890', currentPassword: 'WrongPassword!' },
      pwdToken
    );
    assert.equal(wrongLinkPwd.status, 401, '13. Sai mật khẩu không thể liên kết Google');

    const linkOk = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/google/link',
      { idToken: 'valid_existing_email_token_1234567890', currentPassword: pwdPassword },
      pwdToken
    );
    assert.equal(linkOk.status, 200);
    assert.equal(linkOk.data.user.isGoogleLinked, true);
    assert.equal(linkOk.data.user.hasPassword, true);

    // Sau khi liên kết thành công, có thể đăng nhập bằng Google vào đúng user đó
    const linkedLogin = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'valid_existing_email_token_1234567890',
    });
    assert.equal(linkedLogin.status, 200);
    assert.equal(linkedLogin.data.user._id, pwdUser._id);

    // 14. Tạo user khác và thử liên kết cùng Google sub đã thuộc về pwdUser -> 409
    const otherReg = await apiJson(baseUrl, 'POST', '/api/auth/register', {
      username: `other_u_${suffix}`,
      email: `other_u_${suffix}@gmail.com`,
      password: pwdPassword,
      displayName: 'Other User',
    });
    createdUserIds.push(otherReg.data.user._id);
    const dupSubLink = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/google/link',
      { idToken: 'valid_existing_email_token_1234567890', currentPassword: pwdPassword },
      otherReg.data.token
    );
    assert.equal(dupSubLink.status, 409);
    assert.equal(dupSubLink.data.code, 'GOOGLE_ALREADY_LINKED');

    // 15 (phần 2). Hủy liên kết Google khi user vẫn còn mật khẩu cục bộ
    const unlinkOk = await apiJson(
      baseUrl,
      'POST',
      '/api/auth/google/unlink',
      { currentPassword: pwdPassword },
      pwdToken
    );
    assert.equal(unlinkOk.status, 200);
    assert.equal(unlinkOk.data.user.isGoogleLinked, false);
    assert.equal(unlinkOk.data.user.hasPassword, true);
    console.log('✔ PASS 13, 14, 15: Liên kết, chống 1 sub cho 2 user và hủy liên kết an toàn đều PASS');

    // 16. Chống race condition khi 2 Google Login xảy ra đồng thời cho cùng 1 user mới
    const [race1, race2] = await Promise.all([
      apiJson(baseUrl, 'POST', '/api/auth/google', { idToken: 'valid_race_google_token_1234567890' }),
      apiJson(baseUrl, 'POST', '/api/auth/google', { idToken: 'valid_race_google_token_1234567890' }),
    ]);
    assert.ok([200, 201].includes(race1.status), `Race 1 unexpected status ${race1.status}`);
    assert.ok([200, 201].includes(race2.status), `Race 2 unexpected status ${race2.status}`);
    assert.equal(race1.data.user._id, race2.data.user._id, '16. Hai request đồng thời phải trỏ về đúng 1 User duy nhất');
    createdUserIds.push(race1.data.user._id);
    console.log('✔ PASS 16: Chống race condition khi Google Login đồng thời');

    // 17 & 18. Xử lý lỗi Google token qua HTTP và kiểm tra AuthContext
    const badTokenRes = await apiJson(baseUrl, 'POST', '/api/auth/google', {
      idToken: 'non_existent_invalid_token_1234567890',
    });
    assert.equal(badTokenRes.status, 401);

    const authContextSource = fs.readFileSync(
      fileURLToPath(new URL('../../client/src/context/AuthContext.jsx', import.meta.url)),
      'utf8'
    );
    assert.ok(
      authContextSource.includes('loginWithGoogle') &&
        authContextSource.includes('activityTracker.markFreshLogin()') &&
        authContextSource.includes('setAuthToken(data.token)'),
      '18. AuthContext cập nhật đầy đủ token, user và activityTracker sau Google Login'
    );
    console.log('✔ PASS 17 & 18: Xử lý lỗi API Google & AuthContext đồng bộ chính xác');

    console.log('\n======================================================');
    console.log('🎉 ALL GOOGLE AUTHENTICATION TESTS PASSED');
    console.log('======================================================\n');
  } finally {
    app.set('googleTokenVerifier', null);
    if (socketGoogle) socketGoogle.disconnect();
    await new Promise((resolve) => httpServer.close(resolve));
    if (createdUserIds.length > 0) {
      await UserActivitySession.deleteMany({ userId: { $in: createdUserIds } });
      await UserDailyActivity.deleteMany({ userId: { $in: createdUserIds } });
      await User.deleteMany({ _id: { $in: createdUserIds } });
    }
    await mongoose.disconnect();
  }
}

run().catch((err) => {
  console.error('GOOGLE AUTH TEST FAILED:', err);
  process.exit(1);
});
