import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env';
import { AppError } from '../utils/app-error';

export const REFRESH_COOKIE_NAME = 'gm_refresh_token';
export const CSRF_COOKIE_NAME = 'gm_csrf_token';

function parseAllowedOrigins(): Set<string> {
  return new Set(
    env.CORS_ORIGIN.split(',')
      .map((item) => item.trim())
      .filter(Boolean),
  );
}

function safeEqualStrings(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

/**
 * Enforces CSRF protection for cookie-authenticated state-changing endpoints (/auth/refresh, /auth/logout):
 * 1. Verifies Origin (or Referer origin) against CORS_ORIGIN allowlist when provided.
 * 2. Requires X-CSRF-Token header matching gm_csrf_token cookie whenever gm_refresh_token cookie is present.
 */
export function verifyCookieCsrf(req: Request, _res: Response, next: NextFunction): void {
  const allowedOrigins = parseAllowedOrigins();
  const originHeader = req.get('origin');
  const refererHeader = req.get('referer');

  if (originHeader) {
    if (!allowedOrigins.has(originHeader)) {
      next(new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-origin request rejected'));
      return;
    }
  } else if (refererHeader) {
    try {
      const refOrigin = new URL(refererHeader).origin;
      if (!allowedOrigins.has(refOrigin)) {
        next(new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Cross-origin referer rejected'));
        return;
      }
    } catch {
      next(new AppError(403, 'CSRF_ORIGIN_MISMATCH', 'Invalid referer header'));
      return;
    }
  }

  const refreshCookie = req.cookies?.[REFRESH_COOKIE_NAME];
  if (typeof refreshCookie === 'string' && refreshCookie.length > 0) {
    const csrfCookie = req.cookies?.[CSRF_COOKIE_NAME];
    const csrfHeader = req.get('x-csrf-token');

    if (
      typeof csrfCookie !== 'string' ||
      typeof csrfHeader !== 'string' ||
      csrfCookie.length < 16 ||
      !safeEqualStrings(csrfCookie, csrfHeader)
    ) {
      next(new AppError(403, 'CSRF_TOKEN_INVALID', 'Missing or invalid CSRF token'));
      return;
    }
  }

  next();
}
