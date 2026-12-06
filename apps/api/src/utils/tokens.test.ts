import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { AppError } from './app-error';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  JWT_AUDIENCE,
  JWT_ISSUER,
  signAccessToken,
  verifyAccessToken,
} from './tokens';

describe('JWT HS256 & Opaque Token utilities', () => {
  it('signs and verifies valid HS256 access tokens with iss, aud, sub, and tokenVersion', () => {
    const token = signAccessToken({ userId: 'user-uuid-123', role: 'CUSTOMER', tokenVersion: 2 });
    const claims = verifyAccessToken(token);

    assert.equal(claims.sub, 'user-uuid-123');
    assert.equal(claims.role, 'CUSTOMER');
    assert.equal(claims.tokenVersion, 2);
    assert.equal(claims.iss, JWT_ISSUER);
    assert.equal(claims.aud, JWT_AUDIENCE);
  });

  it('rejects non-HS256 tokens (HS512) and mismatched issuer/audience', () => {
    const hs512Token = jwt.sign({ role: 'ADMIN', tokenVersion: 0 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS512',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      subject: 'user-1',
      expiresIn: '5m',
    });

    assert.throws(
      () => verifyAccessToken(hs512Token),
      (err) => err instanceof AppError && err.code === 'INVALID_TOKEN',
    );

    const wrongAudience = jwt.sign({ role: 'ADMIN', tokenVersion: 0 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: 'other-audience',
      subject: 'user-1',
      expiresIn: '5m',
    });

    assert.throws(
      () => verifyAccessToken(wrongAudience),
      (err) => err instanceof AppError && err.code === 'INVALID_TOKEN',
    );
  });

  it('rejects missing, negative, non-integer, or string tokenVersion claims', () => {
    const invalidPayloads: Array<Record<string, unknown>> = [
      { role: 'CUSTOMER' },
      { role: 'CUSTOMER', tokenVersion: -1 },
      { role: 'CUSTOMER', tokenVersion: 1.5 },
      { role: 'CUSTOMER', tokenVersion: '0' },
    ];

    for (const payload of invalidPayloads) {
      const crafted = jwt.sign(payload, env.JWT_ACCESS_SECRET, {
        algorithm: 'HS256',
        issuer: JWT_ISSUER,
        audience: JWT_AUDIENCE,
        subject: 'user-1',
        expiresIn: '5m',
      });

      assert.throws(
        () => verifyAccessToken(crafted),
        (err) => err instanceof AppError && err.code === 'INVALID_TOKEN',
      );
    }

    assert.throws(() => signAccessToken({ userId: 'u1', role: 'CUSTOMER', tokenVersion: -1 }));
    assert.throws(() => signAccessToken({ userId: 'u1', role: 'CUSTOMER', tokenVersion: 1.2 }));
  });

  it('rejects expired tokens with TOKEN_EXPIRED', () => {
    const expiredToken = jwt.sign({ role: 'CUSTOMER', tokenVersion: 0 }, env.JWT_ACCESS_SECRET, {
      algorithm: 'HS256',
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
      subject: 'user-1',
      expiresIn: -10,
    });

    assert.throws(
      () => verifyAccessToken(expiredToken),
      (err) => err instanceof AppError && err.code === 'TOKEN_EXPIRED',
    );
  });

  it('hashes opaque refresh tokens deterministically without storing plaintext', () => {
    const raw = generateOpaqueToken();
    assert.ok(raw.length >= 60);
    const hashA = hashOpaqueToken(raw);
    const hashB = hashOpaqueToken(raw);
    assert.equal(hashA, hashB);
    assert.notEqual(hashA, raw);
    assert.equal(hashA.length, 64);
  });
});
