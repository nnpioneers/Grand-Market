import crypto from 'node:crypto';
import {
  PaymentGateway,
  PosHeldBillStatus,
  PosSaleStatus,
  PosShiftStatus,
  Prisma,
  ProductStatus,
  UserRole,
} from '@prisma/client';
import {
  computeEffectivePosDiscountPercent,
  roundMoney,
  toDecimal,
  type PaginatedResultDto,
  type PosBillPreviewDto,
  type PosBillPreviewRequestDto,
  type PosCreateBillRequestDto,
  type PosPaymentMethod,
  type PosProductLookupDto,
  type PosReceiptDto,
  type PosSaleDto,
  type PosSaleSummaryDto,
  type PosStaffSessionDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { InventoryService } from '../inventory/inventory.service';
import {
  POS_PRODUCT_SELECT,
  POS_SALE_DETAIL_INCLUDE,
  UUID_REGEX,
  getPosStoreSummary,
  toPosProductLookupDto,
  toPosSaleDto,
  toPosSaleSummaryDto,
  toPosShiftSummaryDto,
} from './pos.mappers';
import { getPosPermissionsForRole, hasPosPermission } from './pos.permissions';
import type { PosActor } from './pos.shift.service';
import { computePosBillPreview } from './pos.validation';

function generatePosInvoiceNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GM-POS-${datePart}-${randPart}`;
}

function buildBillRequestHash(input: PosCreateBillRequestDto): string {
  const canonical = {
    shiftId: input.shiftId ?? null,
    heldBillId: input.heldBillId ?? null,
    customerId: input.customerId ?? null,
    paymentMethod: input.paymentMethod,
    cashReceived:
      input.paymentMethod === 'CASH' && input.cashReceived !== undefined
        ? roundMoney(input.cashReceived).toFixed(2)
        : null,
    discount: {
      type: input.discount?.type ?? 'NONE',
      value: roundMoney(input.discount?.value ?? '0.00').toFixed(2),
    },
    items: input.items.map((item) => ({
      productId: item.productId,
      quantity: toDecimal(item.quantity).toFixed(3),
      unitType: item.unitType ?? null,
      discountAmount: roundMoney(item.discountAmount ?? '0.00').toFixed(2),
    })),
  };

  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

export class PosService {
  constructor(private readonly inventoryService = new InventoryService()) {}

  public async getStaffSessionContext(userId: string): Promise<PosStaffSessionDto> {
    const [staff, activeShiftRow, store] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          employeeProfile: {
            select: {
              employeeCode: true,
              designation: true,
              assignedCounter: true,
            },
          },
        },
      }),
      prisma.posShift.findFirst({
        where: {
          cashierId: userId,
          status: PosShiftStatus.OPEN,
        },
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
      }),
      getPosStoreSummary(),
    ]);

    if (!staff) {
      throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff record not found');
    }

    if (staff.role !== UserRole.BILLING_STAFF && staff.role !== UserRole.ADMIN) {
      throw new AppError(403, 'FORBIDDEN', 'Staff role required for POS access');
    }

    return {
      id: staff.id,
      fullName: staff.fullName,
      email: staff.email,
      phone: staff.phone,
      role: staff.role,
      isActive: staff.isActive,
      employeeProfile: staff.employeeProfile,
      activeShift: activeShiftRow
        ? toPosShiftSummaryDto({
            ...activeShiftRow,
            heldBillsCount: activeShiftRow._count.heldBills,
            salesCount: activeShiftRow._count.sales,
          })
        : null,
      store,
      permissions: getPosPermissionsForRole(staff.role),
    };
  }

  public async lookupProduct(query: {
    barcode?: string;
    productId?: string;
  }): Promise<PosProductLookupDto> {
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.PUBLISHED,
      category: { isActive: true },
    };

    if (query.productId) {
      where.id = query.productId;
    } else if (query.barcode) {
      where.barcode = query.barcode.trim();
    }

    const row = await prisma.product.findFirst({
      where,
      select: POS_PRODUCT_SELECT,
    });

    if (!row) {
      throw new AppError(
        404,
        'PRODUCT_NOT_FOUND',
        'No active published catalog product matched this lookup',
      );
    }

    return toPosProductLookupDto(row);
  }

  public async searchProducts(query: {
    page: number;
    limit: number;
    q?: string;
    category?: string;
    inStock?: boolean;
  }): Promise<PaginatedResultDto<PosProductLookupDto>> {
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.PUBLISHED,
      category: { isActive: true },
    };

    if (query.category) {
      const cat = await prisma.category.findFirst({
        where: UUID_REGEX.test(query.category)
          ? { id: query.category, isActive: true }
          : { slug: query.category, isActive: true },
        select: {
          id: true,
          children: { where: { isActive: true }, select: { id: true } },
        },
      });
      if (!cat) {
        return {
          items: [],
          meta: {
            page: query.page,
            limit: query.limit,
            totalItems: 0,
            totalPages: 1,
          },
        };
      }
      where.categoryId = { in: [cat.id, ...cat.children.map((c) => c.id)] };
    }

    if (query.inStock !== undefined) {
      where.stockQty = query.inStock ? { gt: 0 } : { lte: 0 };
    }

    if (query.q && query.q.trim().length > 0) {
      const term = query.q.trim();
      where.OR = [
        { nameEn: { contains: term, mode: 'insensitive' } },
        { nameTa: { contains: term, mode: 'insensitive' } },
        { sku: { contains: term, mode: 'insensitive' } },
        { barcode: { contains: term, mode: 'insensitive' } },
        { brand: { contains: term, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: [{ nameEn: 'asc' }],
        skip,
        take: query.limit,
        select: POS_PRODUCT_SELECT,
      }),
    ]);

    return {
      items: rows.map(toPosProductLookupDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  /**
   * Computes a strictly server-authoritative POS bill preview using live DB prices, GST slabs,
   * quantity rules, and available stock without mutating inventory or creating fake sales.
   */
  public async previewBill(input: PosBillPreviewRequestDto): Promise<PosBillPreviewDto> {
    const { preview } = await computePosBillPreview(prisma, {
      items: input.items,
      discount: input.discount,
      paymentMethod: input.paymentMethod,
      cashReceived: input.cashReceived,
    });
    return preview;
  }

  private async resolveIdempotentReplay(
    cashierId: string,
    idempotencyKey: string,
    requestHash: string,
    db: Prisma.TransactionClient | typeof prisma = prisma,
  ): Promise<PosSaleDto | null> {
    const existing = await db.posSale.findUnique({
      where: {
        cashierId_idempotencyKey: {
          cashierId,
          idempotencyKey,
        },
      },
      include: POS_SALE_DETAIL_INCLUDE,
    });

    if (!existing) {
      return null;
    }

    if (existing.requestHash && existing.requestHash !== requestHash) {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Idempotency key was already used for a different POS bill payload',
        { existingInvoiceNumber: existing.invoiceNumber },
      );
    }

    return toPosSaleDto(existing);
  }

  public async createPosBill(
    actor: PosActor,
    input: PosCreateBillRequestDto,
    ipAddress?: string,
  ): Promise<{ bill: PosSaleDto; isIdempotentReplay: boolean }> {
    if (input.paymentMethod === 'SPLIT') {
      throw new AppError(
        400,
        'UNSUPPORTED_PAYMENT_METHOD',
        'Split multi-tender billing is not supported yet. Use CASH, CARD, or UPI.',
      );
    }

    const requestHash = buildBillRequestHash(input);

    const fastReplay = await this.resolveIdempotentReplay(
      actor.id,
      input.idempotencyKey,
      requestHash,
    );
    if (fastReplay) {
      return { bill: fastReplay, isIdempotentReplay: true };
    }

    try {
      return await prisma.$transaction(
        async (tx) => {
          const replayInTx = await this.resolveIdempotentReplay(
            actor.id,
            input.idempotencyKey,
            requestHash,
            tx,
          );
          if (replayInTx) {
            return { bill: replayInTx, isIdempotentReplay: true };
          }

          let activeShiftId: string;
          if (input.shiftId) {
            await tx.$queryRaw`
              SELECT id FROM pos_shifts WHERE id = ${input.shiftId}::uuid FOR UPDATE
            `;
            const targetShift = await tx.posShift.findUnique({
              where: { id: input.shiftId },
              select: { id: true, cashierId: true, status: true },
            });
            if (!targetShift) {
              throw new AppError(404, 'SHIFT_NOT_FOUND', 'Requested POS shift not found');
            }
            if (targetShift.cashierId !== actor.id) {
              throw new AppError(
                403,
                'FORBIDDEN',
                'Cannot create POS bills under another cashier shift',
              );
            }
            if (targetShift.status !== PosShiftStatus.OPEN) {
              throw new AppError(400, 'SHIFT_CLOSED', 'Cannot create POS bills on a closed shift');
            }
            activeShiftId = targetShift.id;
          } else {
            const lockedOpenShifts = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM pos_shifts
              WHERE cashier_id = ${actor.id}::uuid AND status = 'OPEN'
              ORDER BY opened_at DESC
              LIMIT 1
              FOR UPDATE
            `;
            if (lockedOpenShifts.length === 0) {
              throw new AppError(
                400,
                'NO_ACTIVE_SHIFT',
                'An active OPEN shift is required before billing. Open a shift first.',
              );
            }
            activeShiftId = lockedOpenShifts[0]!.id;
          }

          const store = await getPosStoreSummary(tx);

          if (input.customerId) {
            const customer = await tx.user.findFirst({
              where: { id: input.customerId, role: UserRole.CUSTOMER, isActive: true },
              select: { id: true },
            });
            if (!customer) {
              throw new AppError(404, 'CUSTOMER_NOT_FOUND', 'Customer account not found');
            }
          }

          if (input.heldBillId) {
            const held = await tx.posHeldBill.findUnique({
              where: { id: input.heldBillId },
              select: { id: true, cashierId: true, status: true, shiftId: true },
            });
            if (!held) {
              throw new AppError(404, 'HELD_BILL_NOT_FOUND', 'Referenced held bill not found');
            }
            if (actor.role !== UserRole.ADMIN && held.cashierId !== actor.id) {
              throw new AppError(403, 'FORBIDDEN', 'Not authorized to settle this held bill');
            }
            if (held.status === PosHeldBillStatus.CANCELLED) {
              throw new AppError(
                409,
                'HELD_BILL_CANCELLED',
                'Cancelled held bills cannot be settled',
              );
            }
            if (held.status === PosHeldBillStatus.HELD) {
              await tx.posHeldBill.update({
                where: { id: held.id },
                data: {
                  status: PosHeldBillStatus.RESUMED,
                  resumedAt: new Date(),
                  version: { increment: 1 },
                },
              });
            }
          }

          const { preview, validatedRows } = await computePosBillPreview(tx, {
            items: input.items,
            discount: input.discount,
            paymentMethod: input.paymentMethod,
            cashReceived: input.cashReceived,
          });

          const { summary, lines } = preview;

          // Enforce role discount permission & configured caps cleanly
          const totalDiscountDec = toDecimal(summary.totalDiscountAmount);
          if (totalDiscountDec.gt(0)) {
            if (!hasPosPermission(actor.role, 'pos:billing:discount')) {
              throw new AppError(403, 'FORBIDDEN', 'Not authorized to apply POS discounts');
            }
            const effectivePct = computeEffectivePosDiscountPercent(
              summary.totalDiscountAmount,
              summary.totalAmount,
            );
            const capPct =
              actor.role === UserRole.ADMIN
                ? store.maxPosDiscountPercent
                : store.maxPosStaffDiscountPercent;
            if (toDecimal(effectivePct).gt(capPct)) {
              throw new AppError(
                403,
                'DISCOUNT_LIMIT_EXCEEDED',
                `Discount (${effectivePct}%) exceeds your authorized maximum of ${capPct}%`,
                { effectiveDiscountPercent: effectivePct, maxAllowedPercent: capPct },
              );
            }
          }

          if (input.paymentMethod === 'CASH') {
            if (input.cashReceived === undefined) {
              throw new AppError(
                400,
                'CASH_RECEIVED_REQUIRED',
                'cashReceived amount is required for CASH payments',
              );
            }
            if (!summary.isCashSufficient) {
              throw new AppError(
                400,
                'INSUFFICIENT_CASH_RECEIVED',
                `Cash received (${summary.cashReceived ?? input.cashReceived}) is less than bill total (${summary.totalAmount})`,
              );
            }
          }

          const saleId = crypto.randomUUID();
          const invoiceNumber = generatePosInvoiceNumber();

          const deductionResults = await this.inventoryService.deductStockInTx(tx, {
            channel: 'POS_SALE',
            referenceId: saleId,
            actorUserId: actor.id,
            items: validatedRows.map((row) => ({
              productId: row.product.id,
              quantity: row.quantity,
            })),
            incrementTotalSold: true,
            note: `POS Bill ${invoiceNumber}`,
          });

          const deductionByProductId = new Map(deductionResults.map((d) => [d.productId, d]));

          await tx.posSale.create({
            data: {
              id: saleId,
              invoiceNumber,
              idempotencyKey: input.idempotencyKey,
              requestHash,
              shiftId: activeShiftId,
              cashierId: actor.id,
              customerId: input.customerId ?? null,
              subtotal: new Prisma.Decimal(summary.subtotal),
              discountType: summary.billDiscountType,
              discountValue: new Prisma.Decimal(summary.billDiscountValue),
              discountAmount: new Prisma.Decimal(summary.totalDiscountAmount),
              cgstAmount: new Prisma.Decimal(summary.cgstAmount),
              sgstAmount: new Prisma.Decimal(summary.sgstAmount),
              taxAmount: new Prisma.Decimal(summary.taxAmount),
              roundOff: new Prisma.Decimal(summary.roundOff),
              totalAmount: new Prisma.Decimal(summary.totalAmount),
              paymentMethod: input.paymentMethod,
              paymentStatus: summary.paymentStatus,
              cashReceived:
                input.paymentMethod === 'CASH' && summary.cashReceived
                  ? new Prisma.Decimal(summary.cashReceived)
                  : null,
              changeGiven:
                input.paymentMethod === 'CASH' && summary.changeDue
                  ? new Prisma.Decimal(summary.changeDue)
                  : null,
              status: PosSaleStatus.COMPLETED,
            },
          });

          for (let i = 0; i < validatedRows.length; i++) {
            const row = validatedRows[i]!;
            const line = lines[i]!;
            const deducted = deductionByProductId.get(row.product.id);
            if (!deducted) {
              throw new AppError(
                500,
                'ALLOCATION_MISSING',
                `Missing batch allocation result for product "${row.product.id}"`,
              );
            }

            const saleItem = await tx.posSaleItem.create({
              data: {
                posSaleId: saleId,
                productId: row.product.id,
                barcodeSnapshot: row.product.barcode,
                nameSnapshot: `${row.product.nameEn} / ${row.product.nameTa}`,
                unitSnapshot: row.product.unitLabel,
                quantity: new Prisma.Decimal(row.quantity),
                unitPrice: new Prisma.Decimal(line.unitPrice),
                costPriceAtSale: new Prisma.Decimal(deducted.weightedUnitCost),
                discountAmount: new Prisma.Decimal(line.pricing.discountAmount),
                isTaxInclusive: row.product.isTaxInclusive,
                gstRatePercent: new Prisma.Decimal(line.gstRatePercent),
                baseAmount: new Prisma.Decimal(line.pricing.baseAmount),
                cgstAmount: new Prisma.Decimal(line.pricing.cgstAmount),
                sgstAmount: new Prisma.Decimal(line.pricing.sgstAmount),
                taxAmount: new Prisma.Decimal(line.pricing.taxAmount),
                lineTotal: new Prisma.Decimal(line.pricing.lineTotal),
              },
            });

            if (deducted.allocations.length > 0) {
              await tx.batchAllocation.createMany({
                data: deducted.allocations.map((alloc) => ({
                  batchId: alloc.batchId,
                  posSaleItemId: saleItem.id,
                  allocatedQty: new Prisma.Decimal(alloc.allocatedQty),
                  unitCostAtSale: new Prisma.Decimal(alloc.unitCostAtSale),
                })),
              });
            }
          }

          const paymentGateway =
            input.paymentMethod === 'CASH'
              ? PaymentGateway.POS_CASH
              : input.paymentMethod === 'CARD'
                ? PaymentGateway.POS_CARD
                : PaymentGateway.POS_UPI;

          await Promise.all([
            tx.paymentTransaction.create({
              data: {
                posSaleId: saleId,
                gateway: paymentGateway,
                status: summary.paymentStatus,
                amount: new Prisma.Decimal(summary.totalAmount),
                currency: store.currencyCode,
                rawPayload: {
                  paymentMethod: input.paymentMethod,
                  cashReceived: summary.cashReceived,
                  changeGiven: summary.changeDue,
                  recordedAt: new Date().toISOString(),
                },
              },
            }),
            tx.posSaleStatusHistory.create({
              data: {
                posSaleId: saleId,
                fromStatus: null,
                toStatus: PosSaleStatus.COMPLETED,
                changedByUserId: actor.id,
                note: `POS sale completed (${input.paymentMethod})`,
              },
            }),
            tx.posShift.update({
              where: { id: activeShiftId },
              data:
                input.paymentMethod === 'CASH'
                  ? { cashSalesTotal: { increment: new Prisma.Decimal(summary.totalAmount) } }
                  : { nonCashSalesTotal: { increment: new Prisma.Decimal(summary.totalAmount) } },
            }),
            tx.auditLog.create({
              data: {
                actorUserId: actor.id,
                action: 'CREATE_POS_SALE',
                entityType: 'PosSale',
                entityId: saleId,
                metadata: {
                  invoiceNumber,
                  shiftId: activeShiftId,
                  paymentMethod: input.paymentMethod,
                  paymentStatus: summary.paymentStatus,
                  totalAmount: summary.totalAmount,
                  discountAmount: summary.totalDiscountAmount,
                  heldBillId: input.heldBillId ?? null,
                },
                ipAddress: ipAddress ?? null,
              },
            }),
          ]);

          const fullSale = await tx.posSale.findUniqueOrThrow({
            where: { id: saleId },
            include: POS_SALE_DETAIL_INCLUDE,
          });

          return {
            bill: toPosSaleDto(fullSale),
            isIdempotentReplay: false,
          };
        },
        { timeout: 15000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raceReplay = await this.resolveIdempotentReplay(
          actor.id,
          input.idempotencyKey,
          requestHash,
        );
        if (raceReplay) {
          return { bill: raceReplay, isIdempotentReplay: true };
        }
      }
      throw error;
    }
  }

  public async listBillingHistory(
    actor: PosActor,
    query: {
      page: number;
      limit: number;
      invoiceNumber?: string;
      status?: PosSaleStatus;
      paymentMethod?: PosPaymentMethod;
      cashierId?: string;
      shiftId?: string;
      fromDate?: string;
      toDate?: string;
    },
  ): Promise<PaginatedResultDto<PosSaleSummaryDto>> {
    const canViewAll = hasPosPermission(actor.role, 'pos:billing:history:all');
    if (!canViewAll && query.cashierId && query.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Staff members can only view their own POS bills');
    }

    const where: Prisma.PosSaleWhereInput = {
      cashierId: canViewAll ? query.cashierId : actor.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(query.shiftId ? { shiftId: query.shiftId } : {}),
      ...(query.invoiceNumber
        ? { invoiceNumber: { contains: query.invoiceNumber, mode: 'insensitive' } }
        : {}),
    };

    if (query.fromDate || query.toDate) {
      where.createdAt = {
        ...(query.fromDate ? { gte: new Date(`${query.fromDate}T00:00:00.000Z`) } : {}),
        ...(query.toDate ? { lte: new Date(`${query.toDate}T23:59:59.999Z`) } : {}),
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.posSale.count({ where }),
      prisma.posSale.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          shift: { select: { counterName: true } },
          cashier: { select: { fullName: true } },
          _count: { select: { items: true } },
        },
      }),
    ]);

    return {
      items: rows.map(toPosSaleSummaryDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getSaleById(actor: PosActor, saleId: string): Promise<PosSaleDto> {
    const canViewAll = hasPosPermission(actor.role, 'pos:billing:history:all');

    const row = await prisma.posSale.findUnique({
      where: { id: saleId },
      include: POS_SALE_DETAIL_INCLUDE,
    });

    if (!row) {
      throw new AppError(404, 'POS_BILL_NOT_FOUND', 'POS bill not found');
    }

    if (!canViewAll && row.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Staff members can only view their own POS bills');
    }

    return toPosSaleDto(row);
  }

  public async getBillReceipt(actor: PosActor, saleId: string): Promise<PosReceiptDto> {
    const [sale, store] = await Promise.all([
      this.getSaleById(actor, saleId),
      getPosStoreSummary(),
    ]);
    return {
      sale,
      store,
      printedAt: new Date().toISOString(),
    };
  }

  public async reprintBillReceipt(
    actor: PosActor,
    saleId: string,
    ipAddress?: string,
  ): Promise<PosReceiptDto> {
    const receipt = await this.getBillReceipt(actor, saleId);

    await prisma.auditLog.create({
      data: {
        actorUserId: actor.id,
        action: 'REPRINT_POS_RECEIPT',
        entityType: 'PosSale',
        entityId: receipt.sale.id,
        metadata: {
          invoiceNumber: receipt.sale.invoiceNumber,
        },
        ipAddress: ipAddress ?? null,
      },
    });

    return receipt;
  }
}
