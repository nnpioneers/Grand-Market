import crypto from 'node:crypto';
import { Prisma, UserRole } from '@prisma/client';
import {
  looksLikeEmail,
  normalizeIndianPhone,
  type AppLocale,
  type PublicUserDto,
} from '@grand-market/shared';
import { env } from '../../config/env';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { hashPassword, verifyDummyPassword, verifyPassword } from '../../utils/password';
import { generateOpaqueToken, hashOpaqueToken, signAccessToken } from '../../utils/tokens';
import type { OtpProvider } from './otp.provider';

const USER_PUBLIC_SELECT = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  role: true,
  isActive: true,
  createdAt: true,
  customerProfile: {
    select: {
      preferredLocale: true,
    },
  },
  employeeProfile: {
    select: {
      employeeCode: true,
      designation: true,
      assignedCounter: true,
    },
  },
} satisfies Prisma.UserSelect;

type SelectedPublicUser = Prisma.UserGetPayload<{ select: typeof USER_PUBLIC_SELECT }>;

const USER_SESSION_SELECT = {
  ...USER_PUBLIC_SELECT,
  tokenVersion: true,
} satisfies Prisma.UserSelect;

type SelectedSessionUser = Prisma.UserGetPayload<{ select: typeof USER_SESSION_SELECT }>;

function toPublicUserDto(user: SelectedPublicUser): PublicUserDto {
  return {
    id: user.id,
    email: user.email,
    phone: user.phone,
    fullName: user.fullName,
    role: user.role,
    isActive: user.isActive,
    ...(user.customerProfile ? { preferredLocale: user.customerProfile.preferredLocale } : {}),
    ...(user.employeeProfile ? { employeeProfile: user.employeeProfile } : {}),
    createdAt: user.createdAt.toISOString(),
  };
}

function getRefreshExpiryDate(): Date {
  return new Date(Date.now() + env.JWT_REFRESH_EXPIRES_DAYS * 24 * 60 * 60 * 1000);
}

function parseLoginIdentifier(raw: string): { email?: string; phone?: string } | null {
  const trimmed = raw.trim();
  if (looksLikeEmail(trimmed)) {
    return { email: trimmed.toLowerCase() };
  }
  const normalizedPhone = normalizeIndianPhone(trimmed);
  if (!normalizedPhone) {
    return null;
  }
  return { phone: normalizedPhone };
}

export interface SessionMetadata {
  userAgent?: string;
  ipAddress?: string;
}

export interface IssuedAuthSession {
  accessToken: string;
  refreshToken: string;
  csrfToken: string;
  user: PublicUserDto;
}

async function createSessionInTx(
  tx: Prisma.TransactionClient,
  user: SelectedSessionUser,
  meta: SessionMetadata,
): Promise<IssuedAuthSession> {
  const rawRefreshToken = generateOpaqueToken(48);
  const csrfToken = generateOpaqueToken(24);
  const tokenHash = hashOpaqueToken(rawRefreshToken);

  await tx.refreshToken.create({
    data: {
      userId: user.id,
      tokenHash,
      userAgent: meta.userAgent?.slice(0, 512),
      ipAddress: meta.ipAddress?.slice(0, 64),
      expiresAt: getRefreshExpiryDate(),
    },
  });

  const accessToken = signAccessToken({
    userId: user.id,
    role: user.role,
    tokenVersion: user.tokenVersion,
  });
  return {
    accessToken,
    refreshToken: rawRefreshToken,
    csrfToken,
    user: toPublicUserDto(user),
  };
}

export class AuthService {
  constructor(private readonly otpProvider: OtpProvider) {}

  public async registerCustomer(
    input: {
      fullName: string;
      email?: string;
      phone?: string;
      password: string;
      preferredLocale: AppLocale;
    },
    meta: SessionMetadata,
  ): Promise<IssuedAuthSession> {
    const orConditions: Prisma.UserWhereInput[] = [];
    if (input.email) orConditions.push({ email: input.email });
    if (input.phone) orConditions.push({ phone: input.phone });

    const existing = await prisma.user.findFirst({
      where: { OR: orConditions },
      select: { id: true },
    });

    if (existing) {
      throw new AppError(
        409,
        'ACCOUNT_EXISTS',
        'An account with this email or mobile number already exists',
      );
    }

    const passwordHash = await hashPassword(input.password);

    return prisma.$transaction(async (tx) => {
      const created = await tx.user.create({
        data: {
          fullName: input.fullName,
          email: input.email ?? null,
          phone: input.phone ?? null,
          passwordHash,
          role: UserRole.CUSTOMER,
          isActive: true,
          lastLoginAt: new Date(),
          customerProfile: {
            create: {
              preferredLocale: input.preferredLocale,
            },
          },
          cart: {
            create: {},
          },
        },
        select: USER_SESSION_SELECT,
      });

      return createSessionInTx(tx, created, meta);
    });
  }

  public async loginForPortal(
    input: { identifier: string; password: string },
    allowedRoles: readonly UserRole[],
    portalLabel: 'CUSTOMER' | 'POS' | 'ADMIN',
    meta: SessionMetadata,
  ): Promise<IssuedAuthSession> {
    const whereClause = parseLoginIdentifier(input.identifier);
    if (!whereClause) {
      await verifyDummyPassword(input.password);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    const userRecord = await prisma.user.findUnique({
      where: whereClause.email ? { email: whereClause.email } : { phone: whereClause.phone },
      select: {
        ...USER_SESSION_SELECT,
        passwordHash: true,
      },
    });

    if (!userRecord) {
      await verifyDummyPassword(input.password);
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    const passwordMatches = await verifyPassword(userRecord.passwordHash, input.password);
    if (!passwordMatches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid credentials');
    }

    if (!userRecord.isActive) {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'This account has been deactivated');
    }

    if (!allowedRoles.includes(userRecord.role)) {
      throw new AppError(
        403,
        'FORBIDDEN_PORTAL',
        `Your account does not have permission to access the ${portalLabel} portal`,
      );
    }

    return prisma.$transaction(async (tx) => {
      const updatedUser = await tx.user.update({
        where: { id: userRecord.id },
        data: { lastLoginAt: new Date() },
        select: USER_SESSION_SELECT,
      });

      if (portalLabel !== 'CUSTOMER') {
        await tx.auditLog.create({
          data: {
            actorUserId: updatedUser.id,
            actorRole: updatedUser.role,
            action: `${portalLabel}_LOGIN`,
            entityType: 'User',
            entityId: updatedUser.id,
            ipAddress: meta.ipAddress?.slice(0, 64),
          },
        });
      }

      return createSessionInTx(tx, updatedUser, meta);
    });
  }

  public async refreshSession(
    rawRefreshToken: string,
    meta: SessionMetadata,
  ): Promise<IssuedAuthSession> {
    const tokenHash = hashOpaqueToken(rawRefreshToken);

    const existingToken = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: {
        user: {
          select: USER_SESSION_SELECT,
        },
      },
    });

    if (!existingToken) {
      throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Invalid refresh session');
    }

    // Reuse detection: if an already-revoked token is replayed, revoke all user sessions immediately
    if (existingToken.revokedAt !== null) {
      await prisma.$transaction(async (tx) => {
        await tx.refreshToken.updateMany({
          where: { userId: existingToken.userId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
        await tx.auditLog.create({
          data: {
            actorUserId: existingToken.userId,
            actorRole: existingToken.user.role,
            action: 'REFRESH_TOKEN_REUSE_DETECTED',
            entityType: 'User',
            entityId: existingToken.userId,
            ipAddress: meta.ipAddress?.slice(0, 64),
          },
        });
      });
      throw new AppError(
        401,
        'REFRESH_TOKEN_REUSED',
        'Refresh token reuse detected. All active sessions have been revoked.',
      );
    }

    if (existingToken.expiresAt <= new Date()) {
      await prisma.refreshToken.update({
        where: { id: existingToken.id },
        data: { revokedAt: new Date() },
      });
      throw new AppError(401, 'REFRESH_TOKEN_EXPIRED', 'Refresh session has expired');
    }

    if (!existingToken.user.isActive) {
      await prisma.refreshToken.updateMany({
        where: { userId: existingToken.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account has been deactivated');
    }

    return prisma.$transaction(async (tx) => {
      const revoked = await tx.refreshToken.updateMany({
        where: { id: existingToken.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      if (revoked.count === 0) {
        throw new AppError(401, 'INVALID_REFRESH_TOKEN', 'Refresh token is no longer active');
      }

      return createSessionInTx(tx, existingToken.user, meta);
    });
  }

  public async logout(rawRefreshToken?: string): Promise<void> {
    if (!rawRefreshToken) {
      return;
    }

    const tokenHash = hashOpaqueToken(rawRefreshToken);
    await prisma.refreshToken.updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  public async logoutAll(userId: string, meta: SessionMetadata = {}): Promise<void> {
    await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true },
      });

      if (!user) {
        throw new AppError(401, 'UNAUTHORIZED', 'User not found');
      }

      await tx.user.update({
        where: { id: userId },
        data: { tokenVersion: { increment: 1 } },
      });

      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          actorRole: user.role,
          action: 'LOGOUT_ALL',
          entityType: 'User',
          entityId: userId,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });
    });
  }

  public async getCurrentUser(userId: string): Promise<PublicUserDto> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: USER_PUBLIC_SELECT,
    });

    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'User not found');
    }

    if (!user.isActive) {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account has been deactivated');
    }

    return toPublicUserDto(user);
  }

  public async changePassword(
    userId: string,
    input: { currentPassword: string; newPassword: string },
    meta: SessionMetadata,
  ): Promise<void> {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, isActive: true, passwordHash: true },
    });

    if (!user) {
      throw new AppError(401, 'UNAUTHORIZED', 'User not found');
    }

    if (!user.isActive) {
      throw new AppError(403, 'ACCOUNT_INACTIVE', 'Account has been deactivated');
    }

    const matches = await verifyPassword(user.passwordHash, input.currentPassword);
    if (!matches) {
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Current password is incorrect');
    }

    const nextHash = await hashPassword(input.newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: nextHash,
          tokenVersion: { increment: 1 },
        },
      });

      // Revoke all active refresh-token sessions upon password change
      await tx.refreshToken.updateMany({
        where: { userId, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: userId,
          actorRole: user.role,
          action: 'PASSWORD_CHANGED',
          entityType: 'User',
          entityId: userId,
          ipAddress: meta.ipAddress?.slice(0, 64),
        },
      });
    });
  }

  public async requestPasswordReset(identifier: string): Promise<{ message: string }> {
    if (!this.otpProvider.isEnabled()) {
      await this.otpProvider.sendOtp({
        target: identifier,
        channel: looksLikeEmail(identifier) ? 'email' : 'phone',
        purpose: 'PASSWORD_RESET',
        code: '',
      });
    }

    const parsed = parseLoginIdentifier(identifier);
    if (parsed) {
      const canonicalIdentifier = parsed.email ?? parsed.phone!;
      const user = await prisma.user.findUnique({
        where: parsed.email ? { email: parsed.email } : { phone: parsed.phone },
        select: { id: true, isActive: true },
      });

      if (user && user.isActive) {
        const code = String(crypto.randomInt(100000, 1000000));
        const codeHash = hashOpaqueToken(`${canonicalIdentifier}:${code}`);
        const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

        await prisma.otpVerification.create({
          data: {
            identifier: canonicalIdentifier,
            purpose: 'PASSWORD_RESET',
            codeHash,
            expiresAt,
          },
        });

        await this.otpProvider.sendOtp({
          target: canonicalIdentifier,
          channel: parsed.email ? 'email' : 'phone',
          purpose: 'PASSWORD_RESET',
          code,
        });
      }
    }

    // Uniform message to prevent account enumeration
    return {
      message:
        'If an active account matches that contact, password reset instructions have been sent.',
    };
  }

  public async resetPassword(input: {
    identifier: string;
    code: string;
    newPassword: string;
  }): Promise<{ message: string }> {
    if (!this.otpProvider.isEnabled()) {
      await this.otpProvider.sendOtp({
        target: input.identifier,
        channel: looksLikeEmail(input.identifier) ? 'email' : 'phone',
        purpose: 'PASSWORD_RESET',
        code: '',
      });
    }

    const parsed = parseLoginIdentifier(input.identifier);
    if (!parsed) {
      throw new AppError(400, 'INVALID_RESET_CODE', 'Invalid or expired reset code');
    }

    const canonicalIdentifier = parsed.email ?? parsed.phone!;
    const otpRecord = await prisma.otpVerification.findFirst({
      where: {
        identifier: canonicalIdentifier,
        purpose: 'PASSWORD_RESET',
        consumedAt: null,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otpRecord || otpRecord.attempts >= 5) {
      throw new AppError(400, 'INVALID_RESET_CODE', 'Invalid or expired reset code');
    }

    const expectedHash = hashOpaqueToken(`${canonicalIdentifier}:${input.code.trim()}`);
    const matches = crypto.timingSafeEqual(
      Buffer.from(otpRecord.codeHash, 'utf8'),
      Buffer.from(expectedHash, 'utf8'),
    );

    if (!matches) {
      await prisma.otpVerification.update({
        where: { id: otpRecord.id },
        data: { attempts: { increment: 1 } },
      });
      throw new AppError(400, 'INVALID_RESET_CODE', 'Invalid or expired reset code');
    }

    const user = await prisma.user.findUnique({
      where: parsed.email ? { email: parsed.email } : { phone: parsed.phone },
      select: { id: true, role: true, isActive: true },
    });

    if (!user || !user.isActive) {
      throw new AppError(400, 'INVALID_RESET_CODE', 'Invalid or expired reset code');
    }

    const nextHash = await hashPassword(input.newPassword);

    await prisma.$transaction(async (tx) => {
      await tx.otpVerification.update({
        where: { id: otpRecord.id },
        data: { consumedAt: new Date() },
      });

      await tx.user.update({
        where: { id: user.id },
        data: {
          passwordHash: nextHash,
          tokenVersion: { increment: 1 },
        },
      });

      await tx.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: user.id,
          actorRole: user.role,
          action: 'PASSWORD_RESET',
          entityType: 'User',
          entityId: user.id,
        },
      });
    });

    return { message: 'Password has been reset. Please sign in with your new password.' };
  }
}
