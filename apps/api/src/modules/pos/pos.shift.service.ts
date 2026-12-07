import { PosHeldBillStatus, PosShiftStatus, Prisma, UserRole } from '@prisma/client';
import {
  calculateExpectedShiftCash,
  calculateShiftVariance,
  toDecimal,
  type PaginatedResultDto,
  type PosCashMovementDto,
  type PosCashMovementRequestDto,
  type PosCloseShiftRequestDto,
  type PosOpenShiftRequestDto,
  type PosShiftDetailDto,
  type PosShiftSummaryDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { hasPosPermission } from './pos.permissions';
import { toPosCashMovementDto, toPosShiftDetailDto, toPosShiftSummaryDto } from './pos.mappers';

export interface PosActor {
  id: string;
  role: UserRole;
}

export class PosShiftService {
  public async openShift(
    actor: PosActor,
    input: PosOpenShiftRequestDto,
    ipAddress?: string,
  ): Promise<PosShiftSummaryDto> {
    try {
      return await prisma.$transaction(async (tx) => {
        const [staff, existingOpen] = await Promise.all([
          tx.user.findUnique({
            where: { id: actor.id },
            select: {
              id: true,
              fullName: true,
              employeeProfile: { select: { assignedCounter: true } },
            },
          }),
          tx.posShift.findFirst({
            where: { cashierId: actor.id, status: PosShiftStatus.OPEN },
            select: { id: true, counterName: true },
          }),
        ]);

        if (!staff) {
          throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff record not found');
        }

        if (existingOpen) {
          throw new AppError(
            409,
            'SHIFT_ALREADY_OPEN',
            `You already have an open shift on "${existingOpen.counterName}". Close it before opening another.`,
          );
        }

        const counterName =
          input.counterName?.trim() ||
          staff.employeeProfile?.assignedCounter?.trim() ||
          'Main Counter';

        const created = await tx.posShift.create({
          data: {
            cashierId: actor.id,
            counterName,
            openingCash: new Prisma.Decimal(input.openingCash),
            status: PosShiftStatus.OPEN,
          },
          include: {
            cashier: { select: { fullName: true } },
          },
        });

        await tx.auditLog.create({
          data: {
            actorUserId: actor.id,
            action: 'OPEN_POS_SHIFT',
            entityType: 'PosShift',
            entityId: created.id,
            metadata: {
              counterName,
              openingCash: input.openingCash,
            },
            ipAddress: ipAddress ?? null,
          },
        });

        return toPosShiftSummaryDto({
          ...created,
          heldBillsCount: 0,
          salesCount: 0,
        });
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AppError(
          409,
          'SHIFT_ALREADY_OPEN',
          'You already have an active OPEN shift. Close it before opening a new shift.',
        );
      }
      throw error;
    }
  }

  public async getActiveShift(cashierId: string): Promise<PosShiftSummaryDto | null> {
    const row = await prisma.posShift.findFirst({
      where: { cashierId, status: PosShiftStatus.OPEN },
      orderBy: { openedAt: 'desc' },
      include: {
        cashier: { select: { fullName: true } },
        _count: {
          select: {
            sales: true,
            heldBills: { where: { status: PosHeldBillStatus.HELD } },
          },
        },
      },
    });

    if (!row) {
      return null;
    }

    return toPosShiftSummaryDto({
      ...row,
      heldBillsCount: row._count.heldBills,
      salesCount: row._count.sales,
    });
  }

  public async listShifts(
    actor: PosActor,
    query: {
      page: number;
      limit: number;
      status?: PosShiftStatus;
      cashierId?: string;
      fromDate?: string;
      toDate?: string;
    },
  ): Promise<PaginatedResultDto<PosShiftSummaryDto>> {
    const canViewAll = hasPosPermission(actor.role, 'pos:shift:read:all');
    if (!canViewAll && query.cashierId && query.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Staff members can only view their own POS shifts');
    }

    const where: Prisma.PosShiftWhereInput = {
      cashierId: canViewAll ? query.cashierId : actor.id,
      ...(query.status ? { status: query.status } : {}),
    };

    if (query.fromDate || query.toDate) {
      where.openedAt = {
        ...(query.fromDate ? { gte: new Date(`${query.fromDate}T00:00:00.000Z`) } : {}),
        ...(query.toDate ? { lte: new Date(`${query.toDate}T23:59:59.999Z`) } : {}),
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.posShift.count({ where }),
      prisma.posShift.findMany({
        where,
        orderBy: { openedAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          cashier: { select: { fullName: true } },
          _count: {
            select: {
              sales: true,
              heldBills: { where: { status: PosHeldBillStatus.HELD } },
            },
          },
        },
      }),
    ]);

    return {
      items: rows.map((row) =>
        toPosShiftSummaryDto({
          ...row,
          heldBillsCount: row._count.heldBills,
          salesCount: row._count.sales,
        }),
      ),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getShiftById(actor: PosActor, shiftId: string): Promise<PosShiftDetailDto> {
    const canViewAll = hasPosPermission(actor.role, 'pos:shift:read:all');

    const row = await prisma.posShift.findUnique({
      where: { id: shiftId },
      include: {
        cashier: { select: { fullName: true } },
        cashMovements: {
          orderBy: { createdAt: 'desc' },
          include: { actor: { select: { fullName: true } } },
        },
        _count: {
          select: {
            sales: true,
            heldBills: { where: { status: PosHeldBillStatus.HELD } },
          },
        },
      },
    });

    if (!row) {
      throw new AppError(404, 'SHIFT_NOT_FOUND', 'POS shift not found');
    }

    if (!canViewAll && row.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Staff members can only view their own POS shifts');
    }

    return toPosShiftDetailDto(
      {
        ...row,
        heldBillsCount: row._count.heldBills,
        salesCount: row._count.sales,
      },
      row.cashMovements,
    );
  }

  public async recordCashMovement(
    actor: PosActor,
    shiftId: string,
    input: PosCashMovementRequestDto,
    ipAddress?: string,
  ): Promise<{ shift: PosShiftSummaryDto; movement: PosCashMovementDto }> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM pos_shifts WHERE id = ${shiftId}::uuid FOR UPDATE
      `;

      const shift = await tx.posShift.findUnique({
        where: { id: shiftId },
        include: {
          cashier: { select: { fullName: true } },
          _count: {
            select: {
              sales: true,
              heldBills: { where: { status: PosHeldBillStatus.HELD } },
            },
          },
        },
      });

      if (!shift) {
        throw new AppError(404, 'SHIFT_NOT_FOUND', 'POS shift not found');
      }

      if (shift.cashierId !== actor.id && actor.role !== UserRole.ADMIN) {
        throw new AppError(403, 'FORBIDDEN', 'Not authorized to manage cash for this shift');
      }

      if (shift.status !== PosShiftStatus.OPEN) {
        throw new AppError(
          400,
          'SHIFT_CLOSED',
          'Cannot record cash movement on a closed POS shift',
        );
      }

      const currentExpectedCash = calculateExpectedShiftCash({
        openingCash: shift.openingCash.toString(),
        cashSalesTotal: shift.cashSalesTotal.toString(),
        cashInTotal: shift.cashInTotal.toString(),
        cashOutTotal: shift.cashOutTotal.toString(),
        refundsTotal: shift.refundsTotal.toString(),
      });

      if (input.type === 'CASH_OUT' && toDecimal(input.amount).gt(currentExpectedCash)) {
        throw new AppError(
          400,
          'INSUFFICIENT_DRAWER_CASH',
          `Cash out of ${input.amount} exceeds expected drawer cash (${currentExpectedCash})`,
        );
      }

      const amountDec = new Prisma.Decimal(input.amount);
      const [movement, updatedShift] = await Promise.all([
        tx.posCashMovement.create({
          data: {
            shiftId: shift.id,
            type: input.type,
            amount: amountDec,
            reason: input.reason.trim(),
            actorUserId: actor.id,
          },
          include: {
            actor: { select: { fullName: true } },
          },
        }),
        tx.posShift.update({
          where: { id: shift.id },
          data:
            input.type === 'CASH_IN'
              ? { cashInTotal: { increment: amountDec } }
              : { cashOutTotal: { increment: amountDec } },
          include: {
            cashier: { select: { fullName: true } },
            _count: {
              select: {
                sales: true,
                heldBills: { where: { status: PosHeldBillStatus.HELD } },
              },
            },
          },
        }),
      ]);

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'POS_CASH_MOVEMENT',
          entityType: 'PosShift',
          entityId: shift.id,
          metadata: {
            movementId: movement.id,
            type: input.type,
            amount: input.amount,
            reason: input.reason.trim(),
          },
          ipAddress: ipAddress ?? null,
        },
      });

      return {
        shift: toPosShiftSummaryDto({
          ...updatedShift,
          heldBillsCount: updatedShift._count.heldBills,
          salesCount: updatedShift._count.sales,
        }),
        movement: toPosCashMovementDto(movement),
      };
    });
  }

  public async closeShift(
    actor: PosActor,
    shiftId: string,
    input: PosCloseShiftRequestDto,
    ipAddress?: string,
  ): Promise<PosShiftSummaryDto> {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id FROM pos_shifts WHERE id = ${shiftId}::uuid FOR UPDATE
      `;

      const shift = await tx.posShift.findUnique({
        where: { id: shiftId },
        include: {
          cashier: { select: { fullName: true } },
          _count: {
            select: {
              sales: true,
              heldBills: { where: { status: PosHeldBillStatus.HELD } },
            },
          },
        },
      });

      if (!shift) {
        throw new AppError(404, 'SHIFT_NOT_FOUND', 'POS shift not found');
      }

      if (shift.cashierId !== actor.id && actor.role !== UserRole.ADMIN) {
        throw new AppError(403, 'FORBIDDEN', 'Not authorized to close this POS shift');
      }

      if (shift.status === PosShiftStatus.CLOSED) {
        const existingCounted = shift.countedCash ? shift.countedCash.toFixed(2) : null;
        const incomingCounted = toDecimal(input.countedCash).toFixed(2);
        const existingNote = (shift.closingNote ?? '').trim();
        const incomingNote = (input.closingNote ?? '').trim();

        if (existingCounted === incomingCounted && existingNote === incomingNote) {
          return toPosShiftSummaryDto({
            ...shift,
            heldBillsCount: shift._count.heldBills,
            salesCount: shift._count.sales,
          });
        }

        throw new AppError(409, 'SHIFT_ALREADY_CLOSED', 'This POS shift has already been closed');
      }

      if (shift._count.heldBills > 0) {
        throw new AppError(
          409,
          'UNSETTLED_HELD_BILLS',
          `Cannot close shift while ${shift._count.heldBills} unsettled held bill(s) remain. Resume or cancel them first.`,
          { heldBillsCount: shift._count.heldBills },
        );
      }

      const expectedCashStr = calculateExpectedShiftCash({
        openingCash: shift.openingCash.toString(),
        cashSalesTotal: shift.cashSalesTotal.toString(),
        cashInTotal: shift.cashInTotal.toString(),
        cashOutTotal: shift.cashOutTotal.toString(),
        refundsTotal: shift.refundsTotal.toString(),
      });
      const varianceStr = calculateShiftVariance(expectedCashStr, input.countedCash);

      const updated = await tx.posShift.update({
        where: { id: shift.id },
        data: {
          status: PosShiftStatus.CLOSED,
          expectedCash: new Prisma.Decimal(expectedCashStr),
          countedCash: new Prisma.Decimal(input.countedCash),
          variance: new Prisma.Decimal(varianceStr),
          closingNote: input.closingNote?.trim() || null,
          closedAt: new Date(),
        },
        include: {
          cashier: { select: { fullName: true } },
          _count: {
            select: {
              sales: true,
              heldBills: { where: { status: PosHeldBillStatus.HELD } },
            },
          },
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'CLOSE_POS_SHIFT',
          entityType: 'PosShift',
          entityId: shift.id,
          metadata: {
            expectedCash: expectedCashStr,
            countedCash: input.countedCash,
            variance: varianceStr,
          },
          ipAddress: ipAddress ?? null,
        },
      });

      return toPosShiftSummaryDto({
        ...updated,
        heldBillsCount: updated._count.heldBills,
        salesCount: updated._count.sales,
      });
    });
  }
}
