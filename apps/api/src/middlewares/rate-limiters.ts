import rateLimit from 'express-rate-limit';
import { env } from '../config/env';

export function createAuthRateLimiter(maxRequests?: number) {
  return rateLimit({
    windowMs: 15 * 60 * 1000,
    max: maxRequests ?? (env.NODE_ENV === 'test' ? 1000 : 15),
    standardHeaders: true,
    legacyHeaders: false,
    message: {
      success: false,
      error: {
        code: 'TOO_MANY_REQUESTS',
        message: 'Too many authentication attempts. Please try again later.',
      },
    },
  });
}
