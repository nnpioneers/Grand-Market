import type { NextFunction, Request, RequestHandler, Response } from 'express';
import type { UserRole } from '@grand-market/shared';
import { prisma } from '../config/prisma';
import { AppError } from '../utils/app-error';
import { verifyAccessToken } from '../utils/tokens';

export interface AuthenticatedUser {
  id: string;
  role: UserRole;
  isActive: boolean;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

export function authenticate(): RequestHandler {
  return async (req: Request, _res: Response, next: NextFunction) => {
    try {
      const authHeader = req.get('authorization');
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required');
      }

      const token = authHeader.slice('Bearer '.length).trim();
      if (!token) {
        throw new AppError(401, 'UNAUTHORIZED', 'Authentication token is required');
      }

      const claims = verifyAccessToken(token);

      const user = await prisma.user.findUnique({
        where: { id: claims.sub },
        select: { id: true, role: true, isActive: true, tokenVersion: true },
      });

      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'User account no longer exists');
      }

      if (!user.isActive) {
        throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account has been deactivated');
      }

      if (claims.tokenVersion !== user.tokenVersion) {
        throw new AppError(
          401,
          'TOKEN_REVOKED',
          'Session has been invalidated. Please sign in again.',
        );
      }

      req.user = {
        id: user.id,
        role: user.role,
        isActive: user.isActive,
      };

      next();
    } catch (err) {
      next(err);
    }
  };
}

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'Insufficient permissions for this resource'));
      return;
    }

    next();
  };
}
