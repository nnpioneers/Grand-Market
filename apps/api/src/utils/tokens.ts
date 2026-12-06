import crypto from 'node:crypto';
import jwt, { type SignOptions } from 'jsonwebtoken';
import { USER_ROLES, type UserRole } from '@grand-market/shared';
import { env } from '../config/env';
import { AppError } from './app-error';

export const JWT_ISSUER = 'grand-market-api';
export const JWT_AUDIENCE = 'grand-market-clients';

export interface AccessTokenClaims {
  sub: string;
  role: UserRole;
  tokenVersion: number;
  iss: string;
  aud: string;
  iat?: number;
  exp?: number;
}

export function signAccessToken(payload: {
  userId: string;
  role: UserRole;
  tokenVersion: number;
}): string {
  if (!Number.isInteger(payload.tokenVersion) || payload.tokenVersion < 0) {
    throw new Error('tokenVersion must be a non-negative integer');
  }

  const options: SignOptions = {
    algorithm: 'HS256',
    issuer: JWT_ISSUER,
    audience: JWT_AUDIENCE,
    subject: payload.userId,
    expiresIn: env.JWT_ACCESS_EXPIRES_IN as SignOptions['expiresIn'],
  };

  return jwt.sign(
    { role: payload.role, tokenVersion: payload.tokenVersion },
    env.JWT_ACCESS_SECRET,
    options,
  );
}

export function verifyAccessToken(token: string): AccessTokenClaims {
  try {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET, {
      algorithms: ['HS256'],
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });

    if (
      typeof decoded !== 'object' ||
      decoded === null ||
      typeof decoded.sub !== 'string' ||
      decoded.sub.length === 0 ||
      typeof decoded.role !== 'string' ||
      !(USER_ROLES as readonly string[]).includes(decoded.role) ||
      typeof decoded.tokenVersion !== 'number' ||
      !Number.isInteger(decoded.tokenVersion) ||
      decoded.tokenVersion < 0
    ) {
      throw new AppError(401, 'INVALID_TOKEN', 'Invalid access token claims');
    }

    return decoded as AccessTokenClaims;
  } catch (err) {
    if (err instanceof AppError) {
      throw err;
    }
    if (err instanceof jwt.TokenExpiredError) {
      throw new AppError(401, 'TOKEN_EXPIRED', 'Access token has expired');
    }
    throw new AppError(401, 'INVALID_TOKEN', 'Invalid access token');
  }
}

export function generateOpaqueToken(byteLength = 48): string {
  return crypto.randomBytes(byteLength).toString('base64url');
}

export function hashOpaqueToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}
