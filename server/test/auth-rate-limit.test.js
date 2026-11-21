import assert from 'node:assert/strict';
import http from 'http';
import mongoose from 'mongoose';
import { ensureTestDatabaseConnected, listenTestServer } from './testEnv.js';

process.env.TEST_RATE_LIMIT = 'true';
process.env.LOGIN_ACCOUNT_MAX_FAILURES = '5';
process.env.LOGIN_IP_MAX_FAILURES = '15';

const { app } = await import('../src/server.js');
const { User } = await import('../src/models/User.js');
const { Conversation } = await import('../src/models/Conversation.js');

const suffix = `${Date.now()}_${Math.floor(Math.random() * 10000)}`;
const createdUserIds = [];
const createdConversationIds = [];

async function postJson(baseUrl, path, body, headers = {}) {
    const res = await fetch(`${baseUrl}${path}`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            ...headers,
        },
        body: JSON.stringify(body),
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

async function run() {
    await ensureTestDatabaseConnected();

    const httpServer = http.createServer(app);
    const { baseUrl } = await listenTestServer(httpServer, 'AUTH_RATE_LIMIT_TEST_PORT');
    const originalTrustProxy = app.get('trust proxy');

    try {
        const password = 'Password123!';
        const passwordHash = await User.hashPassword(password);

        const userSuccess = await User.create({
            username: `rl_ok_${suffix}`,
            email: `rl_ok_${suffix}@example.com`,
            passwordHash,
            displayName: 'RL OK User',
        });
        const userA = await User.create({
            username: `rl_a_${suffix}`,
            email: `rl_a_${suffix}@example.com`,
            passwordHash,
            displayName: 'RL User A',
        });
        const userB = await User.create({
            username: `rl_b_${suffix}`,
            email: `rl_b_${suffix}@example.com`,
            passwordHash,
            displayName: 'RL User B',
        });
        const adminTestUser = await User.create({
            username: `rl_admin_${suffix}`,
            email: `rl_admin_${suffix}@example.com`,
            passwordHash,
            displayName: 'RL Admin User',
            role: 'admin',
        });
        createdUserIds.push(userSuccess._id, userA._id, userB._id, adminTestUser._id);

        const conv = await Conversation.create({
            type: 'group',
            name: `RL Test Group ${suffix}`,
            members: [userSuccess._id, userB._id],
            admins: [userB._id],
            createdBy: userB._id,
        });
        createdConversationIds.push(conv._id);

        app.set('trust proxy', 1);

        // 1. Successful logins > LOGIN_ACCOUNT_MAX_FAILURES do NOT trigger 429 (both normal user & admin)
        for (let i = 0; i < 8; i++) {
            const res = await postJson(
                baseUrl,
                '/api/auth/login',
                { login: userSuccess.email, password },
                { 'X-Forwarded-For': '10.10.1.1' }
            );
            assert.equal(res.status, 200, `Expected 200 on successful login #${i + 1}, got ${res.status}`);
        }
        for (let i = 0; i < 8; i++) {
            const res = await postJson(
                baseUrl,
                '/api/auth/login',
                { login: adminTestUser.email, password },
                { 'X-Forwarded-For': '10.10.1.2' }
            );
            assert.equal(res.status, 200, `Expected 200 on successful admin login #${i + 1}, got ${res.status}`);
        }
        console.log('PASS 1: Successful logins (normal user & admin) > 5 times do not trigger 429');

        // 2 & 7. Wrong password > LOGIN_ACCOUNT_MAX_FAILURES triggers 429 with Retry-After & RATE_LIMITED
        for (let i = 0; i < 5; i++) {
            const res = await postJson(
                baseUrl,
                '/api/auth/login',
                { login: userA.email, password: 'WrongPassword!' },
                { 'X-Forwarded-For': '10.10.2.1' }
            );
            assert.equal(res.status, 401, `Expected 401 on failed attempt #${i + 1}, got ${res.status}`);
        }
        const blockedA = await postJson(
            baseUrl,
            '/api/auth/login',
            { login: userA.email, password: 'WrongPassword!' },
            { 'X-Forwarded-For': '10.10.2.1' }
        );
        assert.equal(blockedA.status, 429, `Expected 429 on 6th failed attempt, got ${blockedA.status}`);
        assert.equal(blockedA.data?.code, 'RATE_LIMITED');
        assert.ok(blockedA.data?.retryAfterSeconds > 0, 'Expected retryAfterSeconds > 0');
        const retryAfterHeader = blockedA.headers.get('retry-after');
        assert.ok(retryAfterHeader && /^\d+$/.test(retryAfterHeader) && Number(retryAfterHeader) > 0,
            `Expected positive integer Retry-After header, got ${retryAfterHeader}`);
        assert.match(blockedA.data?.message || '', /quá nhiều lần/i);
        console.log('PASS 2 & 7: Wrong password > 5 triggers 429 with Retry-After and generic Vietnamese message');

        // 4. User B on the exact same IP as blocked User A can still log in successfully
        const resB = await postJson(
            baseUrl,
            '/api/auth/login',
            { login: userB.email, password },
            { 'X-Forwarded-For': '10.10.2.1' }
        );
        assert.equal(resB.status, 200, `Expected User B on same IP to succeed (200), got ${resB.status}`);
        console.log('PASS 4: Another valid user sharing the same IP is not locked out');

        // 3. Admin account (role: 'admin' and username: 'admin') is NOT exempt from brute-force protection
        for (let i = 0; i < 5; i++) {
            const res = await postJson(
                baseUrl,
                '/api/auth/login',
                { login: adminTestUser.email, password: 'WrongPassword!' },
                { 'X-Forwarded-For': '10.10.3.1' }
            );
            assert.equal(res.status, 401, `Expected 401 on admin failed attempt #${i + 1}, got ${res.status}`);
        }
        const blockedAdmin = await postJson(
            baseUrl,
            '/api/auth/login',
            { login: adminTestUser.email, password: 'WrongPassword!' },
            { 'X-Forwarded-For': '10.10.3.1' }
        );
        assert.equal(blockedAdmin.status, 429, `Expected 429 on 6th admin failed attempt, got ${blockedAdmin.status}`);

        // Also ensure literal username "admin" cannot bypass limiter
        for (let i = 0; i < 5; i++) {
            await postJson(
                baseUrl,
                '/api/auth/login',
                { login: 'admin', password: 'WrongPassword!' },
                { 'X-Forwarded-For': '10.10.3.2' }
            );
        }
        const blockedLiteralAdmin = await postJson(
            baseUrl,
            '/api/auth/login',
            { login: 'admin', password: 'WrongPassword!' },
            { 'X-Forwarded-For': '10.10.3.2' }
        );
        assert.equal(blockedLiteralAdmin.status, 429, `Expected 429 for literal "admin" identifier, got ${blockedLiteralAdmin.status}`);
        console.log('PASS 3: Admin role and literal "admin" identifier are not exempt from brute-force protection');

        // 5. Spoofed leftmost X-Forwarded-For cannot bypass limiter when trust proxy = 1
        for (let i = 0; i < 5; i++) {
            const res = await postJson(
                baseUrl,
                '/api/auth/login',
                { login: `spoof_${suffix}@example.com`, password: 'WrongPassword!' },
                { 'X-Forwarded-For': `1.2.3.${i + 1}, 9.9.9.9` }
            );
            assert.equal(res.status, 401, `Expected 401 on spoof attempt #${i + 1}, got ${res.status}`);
        }
        const blockedSpoof = await postJson(
            baseUrl,
            '/api/auth/login',
            { login: `spoof_${suffix}@example.com`, password: 'WrongPassword!' },
            { 'X-Forwarded-For': '200.200.200.200, 9.9.9.9' }
        );
        assert.equal(blockedSpoof.status, 429, `Expected 429 when spoofing leftmost X-Forwarded-For, got ${blockedSpoof.status}`);
        console.log('PASS 5: Spoofed leftmost X-Forwarded-For cannot bypass limiter with trust proxy = 1');

        // 6. Sending messages does NOT increment /api/auth/login limiter counters
        const token = resB.data?.token;
        assert.ok(token, 'Expected JWT token for User B');
        const msgIp = '10.10.6.1';
        for (let i = 0; i < 12; i++) {
            const msgRes = await postJson(
                baseUrl,
                `/api/conversations/${conv._id}/messages`,
                { content: `Rate limit isolation msg ${i}` },
                {
                    Authorization: `Bearer ${token}`,
                    'X-Forwarded-For': msgIp,
                }
            );
            // Whether 201 or 429 from anti-spam, it must not burn login quota on msgIp
            assert.ok([201, 429].includes(msgRes.status), `Unexpected message status ${msgRes.status}`);
        }
        // User B should still have full login quota on msgIp (even 5 failed attempts allowed before 6th is 429)
        const loginAfterMsg = await postJson(
            baseUrl,
            '/api/auth/login',
            { login: userB.email, password },
            { 'X-Forwarded-For': msgIp }
        );
        assert.equal(loginAfterMsg.status, 200, `Expected 200 on login after messaging on same IP, got ${loginAfterMsg.status}`);
        console.log('PASS 6: Messaging traffic does not consume /api/auth/login limiter quota');

        console.log('ALL AUTH RATE LIMIT TESTS PASSED');
    } finally {
        app.set('trust proxy', originalTrustProxy);
        await new Promise((resolve) => httpServer.close(resolve));
        if (createdConversationIds.length > 0) {
            const { Message } = await import('../src/models/Message.js');
            await Message.deleteMany({ conversationId: { $in: createdConversationIds } });
            await Conversation.deleteMany({ _id: { $in: createdConversationIds } });
        }
        if (createdUserIds.length > 0) {
            await User.deleteMany({ _id: { $in: createdUserIds } });
        }
        await mongoose.disconnect();
    }
}

run().catch((err) => {
    console.error('AUTH RATE LIMIT TEST FAILED:', err);
    process.exit(1);
});
