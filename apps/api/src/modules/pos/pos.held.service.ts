import crypto from 'node:crypto';
import { PosHeldBillStatus, PosShiftStatus, Prisma, UserRole } from '@prisma/client';
import type {
  PaginatedResultDto,
  PosBillItemInputDto,
  PosCancelHeldBillRequestDto,
  PosCreateHeldBillRequestDto,
  PosHeldBillDto,
  PosResumeHeldBillRequestDto,
  PosResumeHeldBillResponseDto,
  PosUpdateHeldBillRequestDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { toPosHeldBillDto } from './pos.mappers';
import type { PosActor } from './pos.shift.service';
import { computePosBillPreview, mergeAndValidatePosItems } from './pos.validation';

function generateHoldNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GM-HOLD-${datePart}-${randPart}`;
}

export class PosHeldService {
  private async validateOptionalCustomer(
    tx: Prisma.TransactionClient,
    customerId?: string | null,
  ): Promise<string | null> {
    if (!customerId) {
      return null;
    }
    const customer = await tx.user.findFirst({
      where: { id: customerId, role: UserRole.CUSTOMER, isActive: true },
      select: { id: true },
    });
    if (!customer) {
      throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Selected customer account was not found');
    }
    return customer.id;
  }

  private normalizeHeldItems(
    validatedRows: Awaited<ReturnType<typeof mergeAndValidatePosItems>>,
  ): PosBillItemInputDto[] {
    return validatedRows.map((row) => ({
      productId: row.product.id,
      quantity: row.quantity,
      unitType: row.product.unitType,
      discountAmount: row.discountAmount,
    }));
  }

  public async saveHeldBill(
    actor: PosActor,
    input: PosCreateHeldBillRequestDto,
    ipAddress?: string,
  ): Promise<PosHeldBillDto> {
    return prisma.$transaction(async (tx) => {
      const activeShift = await tx.posShift.findFirst({
        where: { cashierId: actor.id, status: PosShiftStatus.OPEN },
        select: { id: true },
      });

      if (!activeShift) {
        throw new AppError(400, 'NO_ACTIVE_SHIFT', 'Open a POS shift before holding a bill');
      }

      const [validatedRows, customerId] = await Promise.all([
        mergeAndValidatePosItems(tx, input.items),
        this.validateOptionalCustomer(tx, input.customerId),
      ]);

      const normalizedItems = this.normalizeHeldItems(validatedRows);
      const discountType = input.discount?.type ?? 'NONE';
      const discountValue = input.discount?.value ?? '0.00';

      const created = await tx.posHeldBill.create({
        data: {
          holdNumber: generateHoldNumber(),
          shiftId: activeShift.id,
          cashierId: actor.id,
          customerId,
          label: input.label?.trim() || null,
          items: normalizedItems as unknown as Prisma.InputJsonValue,
          discountType,
          discountValue: new Prisma.Decimal(discountValue),
          status: PosHeldBillStatus.HELD,
          version: 1,
        },
        include: {
          shift: { select: { counterName: true } },
          cashier: { select: { fullName: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'HOLD_POS_BILL',
          entityType: 'PosHeldBill',
          entityId: created.id,
          metadata: {
            holdNumber: created.holdNumber,
            shiftId: activeShift.id,
            itemCount: normalizedItems.length,
          },
          ipAddress: ipAddress ?? null,
        },
      });

      return toPosHeldBillDto(created);
    });
  }

  public async listHeldBills(
    actor: PosActor,
    query: {
      page: number;
      limit: number;
      status?: PosHeldBillStatus;
      shiftId?: string;
    },
  ): Promise<PaginatedResultDto<PosHeldBillDto>> {
    const isAdmin = actor.role === UserRole.ADMIN;
    const where: Prisma.PosHeldBillWhereInput = {
      ...(isAdmin ? {} : { cashierId: actor.id }),
      ...(query.status ? { status: query.status } : {}),
      ...(query.shiftId ? { shiftId: query.shiftId } : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.posHeldBill.count({ where }),
      prisma.posHeldBill.findMany({
        where,
        orderBy: [{ updatedAt: 'desc' }],
        skip,
        take: query.limit,
        include: {
          shift: { select: { counterName: true } },
          cashier: { select: { fullName: true } },
        },
      }),
    ]);

    return {
      items: rows.map(toPosHeldBillDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getHeldBill(actor: PosActor, heldBillId: string): Promise<PosHeldBillDto> {
    const row = await prisma.posHeldBill.findUnique({
      where: { id: heldBillId },
      include: {
        shift: { select: { counterName: true } },
        cashier: { select: { fullName: true } },
      },
    });

    if (!row) {
      throw new AppError(404, 'HELD_BILL_NOT_FOUND', 'Held bill not found');
    }

    if (actor.role !== UserRole.ADMIN && row.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Not authorized to access this held bill');
    }

    return toPosHeldBillDto(row);
  }

  private async diagnoseHeldBillConflict(
    tx: Prisma.TransactionClient,
    actor: PosActor,
    heldBillId: string,
    requiredStatus: PosHeldBillStatus = PosHeldBillStatus.HELD,
  ): Promise<never> {
    const existing = await tx.posHeldBill.findUnique({
      where: { id: heldBillId },
      select: { id: true, cashierId: true, status: true, version: true },
    });

    if (!existing) {
      throw new AppError(404, 'HELD_BILL_NOT_FOUND', 'Held bill not found');
    }

    if (actor.role !== UserRole.ADMIN && existing.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Not authorized to modify this held bill');
    }

    if (existing.status !== requiredStatus) {
      throw new AppError(
        409,
        'HELD_BILL_NOT_ACTIVE',
        `Held bill has already been marked as ${existing.status}`,
        { currentStatus: existing.status, version: existing.version },
      );
    }

    throw new AppError(
      409,
      'HELD_BILL_CONFLICT',
      'Held bill was updated concurrently. Reload the held bills list and try again.',
      { version: existing.version },
    );
  }

  public async updateHeldBill(
    actor: PosActor,
    heldBillId: string,
    input: PosUpdateHeldBillRequestDto,
    ipAddress?: string,
  ): Promise<PosHeldBillDto> {
    return prisma.$transaction(async (tx) => {
      const [validatedRows, customerId] = await Promise.all([
        mergeAndValidatePosItems(tx, input.items),
        this.validateOptionalCustomer(tx, input.customerId),
      ]);

      const normalizedItems = this.normalizeHeldItems(validatedRows);
      const discountType = input.discount?.type ?? 'NONE';
      const discountValue = input.discount?.value ?? '0.00';

      const updatedCount = await tx.posHeldBill.updateMany({
        where: {
          id: heldBillId,
          status: PosHeldBillStatus.HELD,
          version: input.expectedVersion,
          ...(actor.role === UserRole.ADMIN ? {} : { cashierId: actor.id }),
        },
        data: {
          customerId,
          label: input.label?.trim() || null,
          items: normalizedItems as unknown as Prisma.InputJsonValue,
          discountType,
          discountValue: new Prisma.Decimal(discountValue),
          version: { increment: 1 },
        },
      });

      if (updatedCount.count === 0) {
        await this.diagnoseHeldBillConflict(tx, actor, heldBillId);
      }

      const updated = await tx.posHeldBill.findUniqueOrThrow({
        where: { id: heldBillId },
        include: {
          shift: { select: { counterName: true } },
          cashier: { select: { fullName: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'UPDATE_POS_HELD_BILL',
          entityType: 'PosHeldBill',
          entityId: heldBillId,
          metadata: {
            holdNumber: updated.holdNumber,
            version: updated.version,
            itemCount: normalizedItems.length,
          },
          ipAddress: ipAddress ?? null,
        },
      });

      return toPosHeldBillDto(updated);
    });
  }

  public async resumeHeldBill(
    actor: PosActor,
    heldBillId: string,
    input: PosResumeHeldBillRequestDto,
    ipAddress?: string,
  ): Promise<PosResumeHeldBillResponseDto> {
    return prisma.$transaction(async (tx) => {
      const updatedCount = await tx.posHeldBill.updateMany({
        where: {
          id: heldBillId,
          status: PosHeldBillStatus.HELD,
          version: input.expectedVersion,
          ...(actor.role === UserRole.ADMIN ? {} : { cashierId: actor.id }),
        },
        data: {
          status: PosHeldBillStatus.RESUMED,
          resumedAt: new Date(),
          version: { increment: 1 },
        },
      });

      if (updatedCount.count === 0) {
        await this.diagnoseHeldBillConflict(tx, actor, heldBillId);
      }

      const row = await tx.posHeldBill.findUniqueOrThrow({
        where: { id: heldBillId },
        include: {
          shift: { select: { counterName: true } },
          cashier: { select: { fullName: true } },
        },
      });

      const heldBill = toPosHeldBillDto(row);
      const { preview } = await computePosBillPreview(tx, {
        items: heldBill.items,
        discount: heldBill.discount,
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'RESUME_POS_HELD_BILL',
          entityType: 'PosHeldBill',
          entityId: heldBill.id,
          metadata: {
            holdNumber: heldBill.holdNumber,
            version: heldBill.version,
            hasBlockingStockIssues: preview.summary.hasBlockingStockIssues,
          },
          ipAddress: ipAddress ?? null,
        },
      });

      return { heldBill, preview };
    });
  }

  public async cancelHeldBill(
    actor: PosActor,
    heldBillId: string,
    input: PosCancelHeldBillRequestDto,
    ipAddress?: string,
  ): Promise<PosHeldBillDto> {
    return prisma.$transaction(async (tx) => {
      const updatedCount = await tx.posHeldBill.updateMany({
        where: {
          id: heldBillId,
          status: PosHeldBillStatus.HELD,
          ...(input.expectedVersion !== undefined ? { version: input.expectedVersion } : {}),
          ...(actor.role === UserRole.ADMIN ? {} : { cashierId: actor.id }),
        },
        data: {
          status: PosHeldBillStatus.CANCELLED,
          cancelReason: input.reason.trim(),
          cancelledAt: new Date(),
          version: { increment: 1 },
        },
      });

      if (updatedCount.count === 0) {
        await this.diagnoseHeldBillConflict(tx, actor, heldBillId);
      }

      const row = await tx.posHeldBill.findUniqueOrThrow({
        where: { id: heldBillId },
        include: {
          shift: { select: { counterName: true } },
          cashier: { select: { fullName: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId: actor.id,
          action: 'CANCEL_POS_HELD_BILL',
          entityType: 'PosHeldBill',
          entityId: heldBillId,
          metadata: {
            holdNumber: row.holdNumber,
            reason: input.reason.trim(),
          },
          ipAddress: ipAddress ?? null,
        },
      });

      return toPosHeldBillDto(row);
    });
  }
}
