import assert from 'node:assert/strict';
import { after, describe, it } from 'node:test';
import request from 'supertest';
import { createApp } from '../../app';
import { prisma } from '../../config/prisma';
import type { OtpDeliveryRequest, OtpProvider } from './otp.provider';

function extractCookies(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const list = Array.isArray(setCookieHeader)
    ? setCookieHeader
    : setCookieHeader
      ? [setCookieHeader]
      : [];
  const result: Record<string, string> = {};
  for (const raw of list) {
    const [pair] = raw.split(';');
    if (!pair) continue;
    const eqIndex = pair.indexOf('=');
    if (eqIndex > 0) {
      const name = pair.slice(0, eqIndex).trim();
      const val = pair.slice(eqIndex + 1).trim();
      result[name] = decodeURIComponent(val);
    }
  }
  return result;
}

class CapturingTestOtpProvider implements OtpProvider {
  public readonly providerName = 'test-capture';
  public deliveries: OtpDeliveryRequest[] = [];

  public isEnabled(): boolean {
    return true;
  }

  public async sendOtp(req: OtpDeliveryRequest): Promise<void> {
    this.deliveries.push(req);
  }
}

describe('Auth API Integration Tests (PostgreSQL)', () => {
  const runSuffix = `${Date.now()}-${Math.floor(Math.random() * 10000)}`;
  const emailUser = `cust-${runSuffix}@test-gm.local`;
  const phoneDigits = `98${String(Math.floor(10000000 + Math.random() * 89999999))}`;
  const createdUserIds: string[] = [];

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.otpVerification.deleteMany({
        where: { identifier: { in: [emailUser, `+91${phoneDigits}`] } },
      });
      await prisma.auditLog.deleteMany({
        where: { actorUserId: { in: createdUserIds } },
      });
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('registers customer securely without exposing passwordHash or tokenVersion and blocks role injection', async () => {
    const app = createApp();

    const roleRes = await request(app)
      .post('/api/v1/auth/register')
      .send({
        fullName: 'Hacker Attempt',
        email: `bad-${runSuffix}@test-gm.local`,
        password: 'Password123',
        role: 'ADMIN',
      });
    assert.equal(roleRes.status, 400);

    const res = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Priya Sundaram',
      email: emailUser,
      password: 'Password123',
      preferredLocale: 'ta',
    });

    assert.equal(res.status, 201);
    assert.equal(res.body.success, true);
    assert.equal(res.body.data.user.role, 'CUSTOMER');
    assert.equal(res.body.data.user.preferredLocale, 'ta');
    assert.equal(res.body.data.user.passwordHash, undefined);
    assert.equal(res.body.data.user.tokenVersion, undefined);
    assert.ok(typeof res.body.data.accessToken === 'string');

    createdUserIds.push(res.body.data.user.id);

    const cookies = extractCookies(res.headers['set-cookie']);
    assert.ok(cookies.gm_refresh_token);
    assert.ok(cookies.gm_csrf_token);

    // /auth/me also must never leak tokenVersion or passwordHash
    const meRes = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${res.body.data.accessToken}`);
    assert.equal(meRes.status, 200);
    assert.equal(meRes.body.data.user.tokenVersion, undefined);
    assert.equal(meRes.body.data.user.passwordHash, undefined);

    // Duplicate registration rejected
    const dupRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Priya Dup',
      email: emailUser,
      password: 'Password123',
    });
    assert.equal(dupRes.status, 409);
  });

  it('registers & logs in via normalized mobile number and blocks invalid credentials uniformly', async () => {
    const app = createApp();

    const regRes = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Karthik Raja',
      phone: phoneDigits,
      password: 'Password123',
    });
    assert.equal(regRes.status, 201);
    createdUserIds.push(regRes.body.data.user.id);

    // Login with +91 prefix should match the 10-digit registered mobile
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({
        identifier: `+91 ${phoneDigits}`,
        password: 'Password123',
      });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.body.data.user.phone, `+91${phoneDigits}`);
    assert.equal(loginRes.body.data.user.tokenVersion, undefined);

    // Wrong password and unknown user return identical 401
    const wrongPass = await request(app).post('/api/v1/auth/login').send({
      identifier: phoneDigits,
      password: 'WrongPassword1',
    });
    const unknownUser = await request(app).post('/api/v1/auth/login').send({
      identifier: 'missing@test-gm.local',
      password: 'WrongPassword1',
    });
    assert.equal(wrongPass.status, 401);
    assert.equal(unknownUser.status, 401);
    assert.equal(wrongPass.body.error.message, unknownUser.body.error.message);

    // Customer cannot log into POS or Admin portals
    const posAttempt = await request(app).post('/api/v1/auth/pos/login').send({
      identifier: phoneDigits,
      password: 'Password123',
    });
    const adminAttempt = await request(app).post('/api/v1/auth/admin/login').send({
      identifier: phoneDigits,
      password: 'Password123',
    });
    assert.equal(posAttempt.status, 403);
    assert.equal(adminAttempt.status, 403);
  });

  it('enforces CSRF, rotates refresh tokens, detects replay reuse, and keeps single-device logout isolated', async () => {
    const app = createApp();

    const sessionA = await request(app).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'Password123',
    });
    const sessionB = await request(app).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'Password123',
    });
    assert.equal(sessionA.status, 200);
    assert.equal(sessionB.status, 200);

    const cookiesA = extractCookies(sessionA.headers['set-cookie']);
    const cookiesB = extractCookies(sessionB.headers['set-cookie']);
    const cookieHeaderA = `gm_refresh_token=${cookiesA.gm_refresh_token}; gm_csrf_token=${cookiesA.gm_csrf_token}`;
    const cookieHeaderB = `gm_refresh_token=${cookiesB.gm_refresh_token}; gm_csrf_token=${cookiesB.gm_csrf_token}`;

    // Single-device logout on sessionA revokes sessionA refresh without invalidating sessionB
    const logoutA = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', cookieHeaderA)
      .set('X-CSRF-Token', cookiesA.gm_csrf_token!);
    assert.equal(logoutA.status, 200);

    // Session B access token AND refresh token must still work after sessionA logs out
    const meB = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${sessionB.body.data.accessToken}`);
    assert.equal(meB.status, 200);

    // Missing CSRF header rejected
    const noCsrfRes = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieHeaderB);
    assert.equal(noCsrfRes.status, 403);
    assert.equal(noCsrfRes.body.error.code, 'CSRF_TOKEN_INVALID');

    // Cross-origin rejected
    const badOriginRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', cookieHeaderB)
      .set('X-CSRF-Token', cookiesB.gm_csrf_token!);
    assert.equal(badOriginRes.status, 403);
    assert.equal(badOriginRes.body.error.code, 'CSRF_ORIGIN_MISMATCH');

    // Valid refresh rotates token on sessionB
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', cookieHeaderB)
      .set('X-CSRF-Token', cookiesB.gm_csrf_token!);
    assert.equal(refreshRes.status, 200);
    assert.equal(refreshRes.body.data.user.tokenVersion, undefined);
    const rotatedCookies = extractCookies(refreshRes.headers['set-cookie']);
    assert.notEqual(rotatedCookies.gm_refresh_token, cookiesB.gm_refresh_token);

    // SessionA's logged-out refresh token is rejected
    const refreshAAfterLogout = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', cookieHeaderA)
      .set('X-CSRF-Token', cookiesA.gm_csrf_token!);
    assert.equal(refreshAAfterLogout.status, 401);

    // Replay of pre-rotation refresh token triggers reuse detection & revokes rotated token too
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeaderB)
      .set('X-CSRF-Token', cookiesB.gm_csrf_token!);
    assert.equal(replayRes.status, 401);
    assert.equal(replayRes.body.error.code, 'REFRESH_TOKEN_REUSED');

    const rotatedCookieHeader = `gm_refresh_token=${rotatedCookies.gm_refresh_token}; gm_csrf_token=${rotatedCookies.gm_csrf_token}`;
    const postReplayCheck = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookieHeader)
      .set('X-CSRF-Token', rotatedCookies.gm_csrf_token!);
    assert.equal(postReplayCheck.status, 401);
  });

  it('immediately invalidates existing access JWTs and refresh sessions on change-password, reset-password, and logout-all', async () => {
    const disabledApp = createApp();

    const disabledForgot = await request(disabledApp)
      .post('/api/v1/auth/forgot-password')
      .send({ identifier: emailUser });
    assert.equal(disabledForgot.status, 503);
    assert.equal(disabledForgot.body.error.code, 'OTP_PROVIDER_NOT_CONFIGURED');

    // 1. Password Change invalidates old access JWT + refresh token immediately
    const loginBeforeChange = await request(disabledApp).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'Password123',
    });
    assert.equal(loginBeforeChange.status, 200);
    const oldAccessToken = loginBeforeChange.body.data.accessToken as string;
    const cookiesBeforeChange = extractCookies(loginBeforeChange.headers['set-cookie']);

    const meBeforeChange = await request(disabledApp)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    assert.equal(meBeforeChange.status, 200);

    const changeRes = await request(disabledApp)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${oldAccessToken}`)
      .send({
        currentPassword: 'Password123',
        newPassword: 'NewPassword456',
      });
    assert.equal(changeRes.status, 200);

    // Old access JWT must fail immediately with 401 TOKEN_REVOKED
    const meAfterChange = await request(disabledApp)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    assert.equal(meAfterChange.status, 401);
    assert.equal(meAfterChange.body.error.code, 'TOKEN_REVOKED');

    const profileAfterChange = await request(disabledApp)
      .get('/api/v1/customer/profile')
      .set('Authorization', `Bearer ${oldAccessToken}`);
    assert.equal(profileAfterChange.status, 401);
    assert.equal(profileAfterChange.body.error.code, 'TOKEN_REVOKED');

    // Prior refresh token must also be revoked
    const refreshAfterChange = await request(disabledApp)
      .post('/api/v1/auth/refresh')
      .set(
        'Cookie',
        `gm_refresh_token=${cookiesBeforeChange.gm_refresh_token}; gm_csrf_token=${cookiesBeforeChange.gm_csrf_token}`,
      )
      .set('X-CSRF-Token', cookiesBeforeChange.gm_csrf_token!);
    assert.equal(refreshAfterChange.status, 401);

    // 2. Password Reset invalidates pre-reset access JWT immediately
    const otpSpy = new CapturingTestOtpProvider();
    const otpApp = createApp({ otpProvider: otpSpy });

    const preResetLogin = await request(otpApp).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'NewPassword456',
    });
    assert.equal(preResetLogin.status, 200);
    const preResetToken = preResetLogin.body.data.accessToken as string;

    const forgotRes = await request(otpApp)
      .post('/api/v1/auth/forgot-password')
      .send({ identifier: emailUser });
    assert.equal(forgotRes.status, 200);
    assert.equal(otpSpy.deliveries.length, 1);

    const resetCode = otpSpy.deliveries[0]!.code;
    const resetRes = await request(otpApp).post('/api/v1/auth/reset-password').send({
      identifier: emailUser,
      code: resetCode,
      newPassword: 'ResetPassword789',
    });
    assert.equal(resetRes.status, 200);

    const meAfterReset = await request(otpApp)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${preResetToken}`);
    assert.equal(meAfterReset.status, 401);
    assert.equal(meAfterReset.body.error.code, 'TOKEN_REVOKED');

    // 3. Logout-all across two sessions immediately invalidates BOTH access JWTs & refresh tokens
    const session1 = await request(otpApp).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'ResetPassword789',
    });
    const session2 = await request(otpApp).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'ResetPassword789',
    });
    assert.equal(session1.status, 200);
    assert.equal(session2.status, 200);

    const token1 = session1.body.data.accessToken as string;
    const token2 = session2.body.data.accessToken as string;
    const c2 = extractCookies(session2.headers['set-cookie']);

    const logoutAllRes = await request(otpApp)
      .post('/api/v1/auth/logout-all')
      .set('Authorization', `Bearer ${token1}`);
    assert.equal(logoutAllRes.status, 200);

    const checkToken1 = await request(otpApp)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token1}`);
    const checkToken2 = await request(otpApp)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${token2}`);
    assert.equal(checkToken1.status, 401);
    assert.equal(checkToken1.body.error.code, 'TOKEN_REVOKED');
    assert.equal(checkToken2.status, 401);
    assert.equal(checkToken2.body.error.code, 'TOKEN_REVOKED');

    const refresh2AfterLogoutAll = await request(otpApp)
      .post('/api/v1/auth/refresh')
      .set('Cookie', `gm_refresh_token=${c2.gm_refresh_token}; gm_csrf_token=${c2.gm_csrf_token}`)
      .set('X-CSRF-Token', c2.gm_csrf_token!);
    assert.equal(refresh2AfterLogoutAll.status, 401);

    // AuditLog recorded LOGOUT_ALL cleanly
    const logoutAllAudit = await prisma.auditLog.findFirst({
      where: { actorUserId: session1.body.data.user.id, action: 'LOGOUT_ALL' },
    });
    assert.ok(logoutAllAudit);
  });

  it('enforces login rate limiting (429) when threshold exceeded', async () => {
    const app = createApp({ authRateLimitMax: 2 });

    await request(app).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'WrongPassword1',
    });
    await request(app).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'WrongPassword1',
    });
    const blocked = await request(app).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'WrongPassword1',
    });
    assert.equal(blocked.status, 429);
  });
});
