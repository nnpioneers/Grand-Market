import { Prisma, UserRole } from '@prisma/client';
import type { PublicUserDto } from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { hashPassword } from '../../utils/password';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const EMPLOYEE_SELECT = {
  id: true,
  email: true,
  phone: true,
  fullName: true,
  role: true,
  isActive: true,
  createdAt: true,
  employeeProfile: {
    select: {
      employeeCode: true,
      designation: true,
      assignedCounter: true,
    },
  },
} satisfies Prisma.UserSelect;

type SelectedEmployee = Prisma.UserGetPayload<{ select: typeof EMPLOYEE_SELECT }>;

function toEmployeeDto(row: SelectedEmployee): PublicUserDto {
  return {
    id: row.id,
    email: row.email,
    phone: row.phone,
    fullName: row.fullName,
    role: row.role,
    isActive: row.isActive,
    employeeProfile: row.employeeProfile,
    createdAt: row.createdAt.toISOString(),
  };
}

export class AdminService {
  public async getOverview() {
    const [customerCount, staffCount, categoryCount, productCount] = await Promise.all([
      prisma.user.count({ where: { role: UserRole.CUSTOMER } }),
      prisma.user.count({ where: { role: { in: [UserRole.BILLING_STAFF, UserRole.ADMIN] } } }),
      prisma.category.count({ where: { isActive: true } }),
      prisma.product.count(),
    ]);

    return {
      customerCount,
      staffCount,
      categoryCount,
      productCount,
    };
  }

  public async listEmployees(): Promise<PublicUserDto[]> {
    const rows = await prisma.user.findMany({
      where: {
        role: { in: [UserRole.BILLING_STAFF, UserRole.ADMIN] },
      },
      orderBy: { createdAt: 'desc' },
      select: EMPLOYEE_SELECT,
    });

    return rows.map(toEmployeeDto);
  }

  public async createEmployee(
    actorUserId: string,
    input: {
      fullName: string;
      email?: string;
      phone?: string;
      password: string;
      role: 'BILLING_STAFF' | 'ADMIN';
      employeeCode: string;
      designation: string;
      assignedCounter?: string;
    },
    ipAddress?: string,
  ): Promise<PublicUserDto> {
    const orConditions: Prisma.UserWhereInput[] = [];
    if (input.email) orConditions.push({ email: input.email });
    if (input.phone) orConditions.push({ phone: input.phone });

    const [existingUser, existingCode] = await Promise.all([
      prisma.user.findFirst({ where: { OR: orConditions }, select: { id: true } }),
      prisma.employeeProfile.findUnique({
        where: { employeeCode: input.employeeCode },
        select: { userId: true },
      }),
    ]);

    if (existingUser) {
      throw new AppError(409, 'ACCOUNT_EXISTS', 'Email or mobile number is already in use');
    }

    if (existingCode) {
      throw new AppError(409, 'EMPLOYEE_CODE_EXISTS', 'Employee code is already assigned');
    }

    const passwordHash = await hashPassword(input.password);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          fullName: input.fullName,
          email: input.email ?? null,
          phone: input.phone ?? null,
          passwordHash,
          role: input.role,
          isActive: true,
          employeeProfile: {
            create: {
              employeeCode: input.employeeCode,
              designation: input.designation,
              assignedCounter: input.assignedCounter ?? null,
              hiredAt: new Date(),
            },
          },
        },
        select: EMPLOYEE_SELECT,
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'CREATE_EMPLOYEE',
          entityType: 'User',
          entityId: user.id,
          metadata: { role: input.role, employeeCode: input.employeeCode },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return user;
    });

    return toEmployeeDto(created);
  }

  public async updateEmployeeStatus(
    actorUserId: string,
    targetUserId: string,
    isActive: boolean,
    ipAddress?: string,
  ): Promise<PublicUserDto> {
    if (!UUID_REGEX.test(targetUserId)) {
      throw new AppError(400, 'INVALID_ID', 'Employee ID must be a valid UUID');
    }

    if (actorUserId === targetUserId && !isActive) {
      throw new AppError(
        400,
        'SELF_DEACTIVATION_BLOCKED',
        'Administrators cannot deactivate their own active account',
      );
    }

    const updated = await prisma.$transaction(async (tx) => {
      const target = await tx.user.findFirst({
        where: {
          id: targetUserId,
          role: { in: [UserRole.BILLING_STAFF, UserRole.ADMIN] },
        },
        select: { id: true, isActive: true },
      });

      if (!target) {
        throw new AppError(404, 'EMPLOYEE_NOT_FOUND', 'Staff member not found');
      }

      const user = await tx.user.update({
        where: { id: targetUserId },
        data: { isActive },
        select: EMPLOYEE_SELECT,
      });

      if (!isActive) {
        await tx.refreshToken.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: isActive ? 'ACTIVATE_EMPLOYEE' : 'DEACTIVATE_EMPLOYEE',
          entityType: 'User',
          entityId: targetUserId,
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return user;
    });

    return toEmployeeDto(updated);
  }
}
