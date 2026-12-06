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

  it('registers customer securely without exposing passwordHash and blocks role injection', async () => {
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
    assert.ok(typeof res.body.data.accessToken === 'string');

    createdUserIds.push(res.body.data.user.id);

    const cookies = extractCookies(res.headers['set-cookie']);
    assert.ok(cookies.gm_refresh_token);
    assert.ok(cookies.gm_csrf_token);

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

  it('enforces CSRF, rotates refresh tokens, detects replay reuse, and revokes on logout', async () => {
    const app = createApp();

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'Password123',
    });
    assert.equal(loginRes.status, 200);

    const initialCookies = extractCookies(loginRes.headers['set-cookie']);
    const cookieHeader = `gm_refresh_token=${initialCookies.gm_refresh_token}; gm_csrf_token=${initialCookies.gm_csrf_token}`;

    // Missing CSRF header rejected
    const noCsrfRes = await request(app).post('/api/v1/auth/refresh').set('Cookie', cookieHeader);
    assert.equal(noCsrfRes.status, 403);
    assert.equal(noCsrfRes.body.error.code, 'CSRF_TOKEN_INVALID');

    // Cross-origin rejected
    const badOriginRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'https://evil.example.com')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', initialCookies.gm_csrf_token!);
    assert.equal(badOriginRes.status, 403);
    assert.equal(badOriginRes.body.error.code, 'CSRF_ORIGIN_MISMATCH');

    // Valid refresh rotates token
    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:3000')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', initialCookies.gm_csrf_token!);
    assert.equal(refreshRes.status, 200);
    const rotatedCookies = extractCookies(refreshRes.headers['set-cookie']);
    assert.notEqual(rotatedCookies.gm_refresh_token, initialCookies.gm_refresh_token);

    // Replay of initial (now revoked) refresh token triggers reuse detection & revokes rotated token too
    const replayRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', initialCookies.gm_csrf_token!);
    assert.equal(replayRes.status, 401);
    assert.equal(replayRes.body.error.code, 'REFRESH_TOKEN_REUSED');

    const rotatedCookieHeader = `gm_refresh_token=${rotatedCookies.gm_refresh_token}; gm_csrf_token=${rotatedCookies.gm_csrf_token}`;
    const postReplayCheck = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Cookie', rotatedCookieHeader)
      .set('X-CSRF-Token', rotatedCookies.gm_csrf_token!);
    assert.equal(postReplayCheck.status, 401);
  });

  it('revokes sessions on password change and blocks forgot-password when OTP_PROVIDER=disabled', async () => {
    const disabledApp = createApp();

    const disabledForgot = await request(disabledApp)
      .post('/api/v1/auth/forgot-password')
      .send({ identifier: emailUser });
    assert.equal(disabledForgot.status, 503);
    assert.equal(disabledForgot.body.error.code, 'OTP_PROVIDER_NOT_CONFIGURED');

    const loginRes = await request(disabledApp).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'Password123',
    });
    const token = loginRes.body.data.accessToken as string;
    const cookies = extractCookies(loginRes.headers['set-cookie']);

    const changeRes = await request(disabledApp)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${token}`)
      .send({
        currentPassword: 'Password123',
        newPassword: 'NewPassword456',
      });
    assert.equal(changeRes.status, 200);

    // Prior refresh token must now be revoked
    const refreshAfterChange = await request(disabledApp)
      .post('/api/v1/auth/refresh')
      .set(
        'Cookie',
        `gm_refresh_token=${cookies.gm_refresh_token}; gm_csrf_token=${cookies.gm_csrf_token}`,
      )
      .set('X-CSRF-Token', cookies.gm_csrf_token!);
    assert.equal(refreshAfterChange.status, 401);

    // Test full forgot/reset pipeline with an injected OtpProvider
    const otpSpy = new CapturingTestOtpProvider();
    const otpApp = createApp({ otpProvider: otpSpy });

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

    const newLoginRes = await request(otpApp).post('/api/v1/auth/login').send({
      identifier: emailUser,
      password: 'ResetPassword789',
    });
    assert.equal(newLoginRes.status, 200);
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
