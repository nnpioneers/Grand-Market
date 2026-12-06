import type { CookieOptions, Request, Response } from 'express';
import { UserRole } from '@prisma/client';
import { env } from '../../config/env';
import { CSRF_COOKIE_NAME, REFRESH_COOKIE_NAME } from '../../middlewares/csrf.middleware';
import { AppError } from '../../utils/app-error';
import type { AuthService, IssuedAuthSession } from './auth.service';

function getRefreshCookieOptions(): CookieOptions {
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/api/v1/auth',
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  };
}

function getCsrfCookieOptions(): CookieOptions {
  return {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
    maxAge: env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000,
  };
}

function setSessionCookies(res: Response, session: IssuedAuthSession): void {
  res.cookie(REFRESH_COOKIE_NAME, session.refreshToken, getRefreshCookieOptions());
  res.cookie(CSRF_COOKIE_NAME, session.csrfToken, getCsrfCookieOptions());
}

function clearSessionCookies(res: Response): void {
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/api/v1/auth',
  });
  res.clearCookie(CSRF_COOKIE_NAME, {
    httpOnly: false,
    sameSite: 'lax',
    secure: env.NODE_ENV === 'production',
    path: '/',
  });
}

function extractMeta(req: Request) {
  return {
    userAgent: req.get('user-agent'),
    ipAddress: req.ip,
  };
}

export class AuthController {
  constructor(private readonly authService: AuthService) {}

  public register = async (req: Request, res: Response): Promise<void> => {
    const session = await this.authService.registerCustomer(req.body, extractMeta(req));
    setSessionCookies(res, session);
    res.status(201).json({
      success: true,
      data: {
        accessToken: session.accessToken,
        user: session.user,
      },
    });
  };

  public loginCustomer = async (req: Request, res: Response): Promise<void> => {
    const session = await this.authService.loginForPortal(
      req.body,
      [UserRole.CUSTOMER],
      'CUSTOMER',
      extractMeta(req),
    );
    setSessionCookies(res, session);
    res.status(200).json({
      success: true,
      data: {
        accessToken: session.accessToken,
        user: session.user,
      },
    });
  };

  public loginPos = async (req: Request, res: Response): Promise<void> => {
    const session = await this.authService.loginForPortal(
      req.body,
      [UserRole.BILLING_STAFF, UserRole.ADMIN],
      'POS',
      extractMeta(req),
    );
    setSessionCookies(res, session);
    res.status(200).json({
      success: true,
      data: {
        accessToken: session.accessToken,
        user: session.user,
      },
    });
  };

  public loginAdmin = async (req: Request, res: Response): Promise<void> => {
    const session = await this.authService.loginForPortal(
      req.body,
      [UserRole.ADMIN],
      'ADMIN',
      extractMeta(req),
    );
    setSessionCookies(res, session);
    res.status(200).json({
      success: true,
      data: {
        accessToken: session.accessToken,
        user: session.user,
      },
    });
  };

  public refresh = async (req: Request, res: Response): Promise<void> => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    if (typeof rawRefreshToken !== 'string' || rawRefreshToken.length === 0) {
      throw new AppError(401, 'MISSING_REFRESH_TOKEN', 'Refresh cookie is missing');
    }

    try {
      const session = await this.authService.refreshSession(rawRefreshToken, extractMeta(req));
      setSessionCookies(res, session);
      res.status(200).json({
        success: true,
        data: {
          accessToken: session.accessToken,
          user: session.user,
        },
      });
    } catch (err) {
      clearSessionCookies(res);
      throw err;
    }
  };

  public logout = async (req: Request, res: Response): Promise<void> => {
    const rawRefreshToken = req.cookies?.[REFRESH_COOKIE_NAME];
    await this.authService.logout(
      typeof rawRefreshToken === 'string' ? rawRefreshToken : undefined,
    );
    clearSessionCookies(res);
    res.status(200).json({
      success: true,
      data: { loggedOut: true },
    });
  };

  public logoutAll = async (req: Request, res: Response): Promise<void> => {
    await this.authService.logoutAll(req.user!.id, extractMeta(req));
    clearSessionCookies(res);
    res.status(200).json({
      success: true,
      data: { loggedOutAll: true },
    });
  };

  public me = async (req: Request, res: Response): Promise<void> => {
    const user = await this.authService.getCurrentUser(req.user!.id);
    res.status(200).json({
      success: true,
      data: { user },
    });
  };

  public changePassword = async (req: Request, res: Response): Promise<void> => {
    await this.authService.changePassword(req.user!.id, req.body, extractMeta(req));
    clearSessionCookies(res);
    res.status(200).json({
      success: true,
      data: {
        message: 'Password updated successfully. All active sessions have been revoked.',
      },
    });
  };

  public forgotPassword = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.requestPasswordReset(req.body.identifier);
    res.status(200).json({
      success: true,
      data: result,
    });
  };

  public resetPassword = async (req: Request, res: Response): Promise<void> => {
    const result = await this.authService.resetPassword(req.body);
    clearSessionCookies(res);
    res.status(200).json({
      success: true,
      data: result,
    });
  };
}
