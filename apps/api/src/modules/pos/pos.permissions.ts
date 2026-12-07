import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { UserRole } from '@prisma/client';
import type { PosPermission } from '@grand-market/shared';
import { AppError } from '../../utils/app-error';

const BILLING_STAFF_PERMISSIONS: readonly PosPermission[] = [
  'pos:session:read',
  'pos:catalog:read',
  'pos:billing:preview',
  'pos:billing:create',
  'pos:billing:discount',
  'pos:billing:history:own',
  'pos:shift:manage',
  'pos:cash_movement:manage',
  'pos:held:manage',
  'pos:receipt:reprint',
  'pos:return:read',
  'pos:return:create',
];

const ADMIN_POS_PERMISSIONS: readonly PosPermission[] = [
  ...BILLING_STAFF_PERMISSIONS,
  'pos:billing:discount:override',
  'pos:billing:history:all',
  'pos:shift:read:all',
  'pos:return:read:all',
  'pos:return:create:any_cashier',
  'pos:refund:override',
  'pos:bill:void',
];

const ROLE_PERMISSION_MAP: Record<UserRole, readonly PosPermission[]> = {
  [UserRole.CUSTOMER]: [],
  [UserRole.BILLING_STAFF]: BILLING_STAFF_PERMISSIONS,
  [UserRole.ADMIN]: ADMIN_POS_PERMISSIONS,
};

export function getPosPermissionsForRole(role: UserRole): PosPermission[] {
  return [...(ROLE_PERMISSION_MAP[role] ?? [])];
}

export function hasPosPermission(role: UserRole, permission: PosPermission): boolean {
  return (ROLE_PERMISSION_MAP[role] ?? []).includes(permission);
}

/**
 * Enforces fine-grained POS RBAC permissions while keeping BILLING_STAFF isolated from ADMIN-only endpoints.
 */
export function requirePosPermission(permission: PosPermission): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication required'));
      return;
    }

    if (!hasPosPermission(req.user.role as UserRole, permission)) {
      next(new AppError(403, 'FORBIDDEN', `Missing required POS permission "${permission}"`));
      return;
    }

    next();
  };
}
