import crypto from 'node:crypto';
import {
  BatchStatus,
  PaymentMethod,
  PaymentStatus,
  PosRefundStatus,
  PosReturnDisposition,
  PosReturnStatus,
  PosSaleStatus,
  PosShiftStatus,
  Prisma,
} from '@prisma/client';
import {
  calculateExpectedShiftCash,
  calculatePosReturnSummary,
  computeSaleItemNetShares,
  roundMoney,
  toDecimal,
  toMoneyString,
  toQtyString,
  type PaginatedResultDto,
  type PosBillEligibilityDto,
  type PosCreateReturnRequestDto,
  type PosPaymentMethod,
  type PosRefundDto,
  type PosReturnDto,
  type PosReturnPreviewDto,
  type PosReturnPreviewRequestDto,
  type PosReturnSummaryDto,
  type PosVoidBillRequestDto,
  type PosVoidBillResponseDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { InventoryService } from '../inventory/inventory.service';
import { POS_SALE_DETAIL_INCLUDE, getPosStoreSummary, toPosSaleDto } from './pos.mappers';
import { hasPosPermission } from './pos.permissions';
import type { PosActor } from './pos.shift.service';

function generateReturnNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GM-RET-${datePart}-${randPart}`;
}

function generateRefundNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  const randPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GM-RFN-${datePart}-${randPart}`;
}

function buildReturnRequestHash(saleId: string, input: PosCreateReturnRequestDto): string {
  const canonical = {
    saleId,
    reason: input.reason.trim(),
    refundMethod: input.refundMethod ?? null,
    adminOverride: Boolean(input.adminOverride),
    items: [...input.items]
      .sort((a, b) => a.posSaleItemId.localeCompare(b.posSaleItemId))
      .map((item) => ({
        posSaleItemId: item.posSaleItemId,
        quantity: toDecimal(item.quantity).toFixed(3),
        disposition: item.disposition,
        dispositionNote: item.dispositionNote?.trim() || null,
      })),
  };

  return crypto.createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}

const SALE_RETURN_ELIGIBILITY_INCLUDE = {
  ...POS_SALE_DETAIL_INCLUDE,
  shift: {
    select: {
      id: true,
      counterName: true,
      status: true,
      cashSalesTotal: true,
      nonCashSalesTotal: true,
    },
  },
  items: {
    orderBy: { id: 'asc' },
    select: {
      id: true,
      productId: true,
      barcodeSnapshot: true,
      nameSnapshot: true,
      unitSnapshot: true,
      quantity: true,
      unitPrice: true,
      costPriceAtSale: true,
      discountAmount: true,
      isTaxInclusive: true,
      gstRatePercent: true,
      baseAmount: true,
      cgstAmount: true,
      sgstAmount: true,
      taxAmount: true,
      lineTotal: true,
      product: {
        select: {
          allowDecimalQty: true,
          trackBatches: true,
        },
      },
      batchAllocations: {
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          batchId: true,
          allocatedQty: true,
          batch: {
            select: {
              id: true,
              batchNumber: true,
              expiryDate: true,
              status: true,
            },
          },
        },
      },
      returnItems: {
        select: {
          id: true,
          quantity: true,
          discountAmount: true,
          taxAmount: true,
          lineRefundTotal: true,
          batchAllocations: {
            select: {
              originalBatchId: true,
              quantity: true,
            },
          },
        },
      },
    },
  },
  returns: {
    orderBy: { createdAt: 'desc' },
    include: {
      processedBy: { select: { fullName: true } },
      items: { select: { id: true } },
      refund: {
        include: {
          processedBy: { select: { fullName: true } },
        },
      },
    },
  },
  refunds: {
    orderBy: { createdAt: 'desc' },
    include: {
      processedBy: { select: { fullName: true } },
      posReturn: { select: { returnNumber: true } },
    },
  },
} satisfies Prisma.PosSaleInclude;

const POS_RETURN_DETAIL_INCLUDE = {
  posSale: {
    select: {
      invoiceNumber: true,
      cashierId: true,
      paymentMethod: true,
      paymentStatus: true,
    },
  },
  processedBy: { select: { fullName: true } },
  refund: {
    include: {
      processedBy: { select: { fullName: true } },
    },
  },
  items: {
    orderBy: { id: 'asc' },
    include: {
      batchAllocations: {
        orderBy: { createdAt: 'asc' },
        include: {
          originalBatch: { select: { batchNumber: true } },
          quarantineBatch: { select: { batchNumber: true } },
        },
      },
    },
  },
} satisfies Prisma.PosReturnInclude;

type LoadedSaleForReturn = Prisma.PosSaleGetPayload<{
  include: typeof SALE_RETURN_ELIGIBILITY_INCLUDE;
}>;

type LoadedPosReturnDetail = Prisma.PosReturnGetPayload<{
  include: typeof POS_RETURN_DETAIL_INCLUDE;
}>;

function toPosRefundDto(row: {
  id: string;
  refundNumber: string;
  posSaleId: string;
  posReturnId: string | null;
  shiftId: string | null;
  processedByUserId: string;
  method: PaymentMethod;
  amount: Prisma.Decimal;
  status: PosRefundStatus;
  reason: string;
  gatewayReference: string | null;
  adminOverrideUsed: boolean;
  processedAt: Date | null;
  createdAt: Date;
  processedBy?: { fullName: string } | null;
  posSale?: { invoiceNumber: string } | null;
  posReturn?: { returnNumber: string } | null;
}): PosRefundDto {
  return {
    id: row.id,
    refundNumber: row.refundNumber,
    posSaleId: row.posSaleId,
    invoiceNumber: row.posSale?.invoiceNumber ?? null,
    posReturnId: row.posReturnId,
    returnNumber: row.posReturn?.returnNumber ?? null,
    shiftId: row.shiftId,
    processedByUserId: row.processedByUserId,
    processedByName: row.processedBy?.fullName ?? null,
    method: row.method,
    amount: toMoneyString(row.amount.toString()),
    status: row.status,
    reason: row.reason,
    gatewayReference: row.gatewayReference,
    adminOverrideUsed: row.adminOverrideUsed,
    processedAt: row.processedAt ? row.processedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toPosReturnSummaryDto(row: {
  id: string;
  returnNumber: string;
  posSaleId: string;
  shiftId: string | null;
  processedByUserId: string;
  reason: string;
  subtotal: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  cgstAmount: Prisma.Decimal;
  sgstAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  totalRefundAmount: Prisma.Decimal;
  status: PosReturnStatus;
  createdAt: Date;
  posSale: { invoiceNumber: string };
  processedBy?: { fullName: string } | null;
  items?: Array<unknown>;
  _count?: { items: number };
  refund?: {
    id: string;
    refundNumber: string;
    posSaleId: string;
    posReturnId: string | null;
    shiftId: string | null;
    processedByUserId: string;
    method: PaymentMethod;
    amount: Prisma.Decimal;
    status: PosRefundStatus;
    reason: string;
    gatewayReference: string | null;
    adminOverrideUsed: boolean;
    processedAt: Date | null;
    createdAt: Date;
    processedBy?: { fullName: string } | null;
  } | null;
}): PosReturnSummaryDto {
  return {
    id: row.id,
    returnNumber: row.returnNumber,
    posSaleId: row.posSaleId,
    invoiceNumber: row.posSale.invoiceNumber,
    shiftId: row.shiftId,
    processedByUserId: row.processedByUserId,
    processedByName: row.processedBy?.fullName ?? null,
    reason: row.reason,
    subtotal: toMoneyString(row.subtotal.toString()),
    discountAmount: toMoneyString(row.discountAmount.toString()),
    cgstAmount: toMoneyString(row.cgstAmount.toString()),
    sgstAmount: toMoneyString(row.sgstAmount.toString()),
    taxAmount: toMoneyString(row.taxAmount.toString()),
    totalRefundAmount: toMoneyString(row.totalRefundAmount.toString()),
    status: row.status,
    itemCount: row._count?.items ?? row.items?.length ?? 0,
    refund: row.refund
      ? toPosRefundDto({
          ...row.refund,
          posSale: row.posSale,
          posReturn: { returnNumber: row.returnNumber },
        })
      : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function toPosReturnDetailDto(row: LoadedPosReturnDetail): PosReturnDto {
  return {
    ...toPosReturnSummaryDto(row),
    originalPaymentMethod: row.posSale.paymentMethod as PosPaymentMethod,
    originalPaymentStatus: row.posSale.paymentStatus,
    items: row.items.map((item) => ({
      id: item.id,
      posSaleItemId: item.posSaleItemId,
      productId: item.productId,
      nameSnapshot: item.nameSnapshot,
      unitSnapshot: item.unitSnapshot,
      quantity: toQtyString(item.quantity.toString()),
      unitPrice: toMoneyString(item.unitPrice.toString()),
      discountAmount: toMoneyString(item.discountAmount.toString()),
      baseAmount: toMoneyString(item.baseAmount.toString()),
      cgstAmount: toMoneyString(item.cgstAmount.toString()),
      sgstAmount: toMoneyString(item.sgstAmount.toString()),
      taxAmount: toMoneyString(item.taxAmount.toString()),
      lineRefundTotal: toMoneyString(item.lineRefundTotal.toString()),
      disposition: item.disposition,
      dispositionNote: item.dispositionNote,
      restoredQty: toQtyString(item.restoredQty.toString()),
      nonSellableQty: toQtyString(item.nonSellableQty.toString()),
      batchAllocations: item.batchAllocations.map((alloc) => ({
        id: alloc.id,
        originalBatchId: alloc.originalBatchId,
        originalBatchNumber: alloc.originalBatch?.batchNumber ?? null,
        quarantineBatchId: alloc.quarantineBatchId,
        quarantineBatchNumber: alloc.quarantineBatch?.batchNumber ?? null,
        quantity: toQtyString(alloc.quantity.toString()),
        disposition: alloc.disposition,
      })),
    })),
  };
}

export class PosReturnService {
  constructor(private readonly inventoryService = new InventoryService()) {}

  private buildEligibilityFromLoadedSale(
    actor: PosActor,
    saleRow: LoadedSaleForReturn,
  ): PosBillEligibilityDto {
    const financialInputs = saleRow.items.map((item) => {
      let prevQty = toDecimal(0);
      let prevRefund = toDecimal(0);
      let prevTax = toDecimal(0);
      let prevDisc = toDecimal(0);

      for (const retItem of item.returnItems) {
        prevQty = prevQty.plus(toDecimal(retItem.quantity.toString()));
        prevRefund = prevRefund.plus(roundMoney(retItem.lineRefundTotal.toString()));
        prevTax = prevTax.plus(roundMoney(retItem.taxAmount.toString()));
        prevDisc = prevDisc.plus(roundMoney(retItem.discountAmount.toString()));
      }

      return {
        posSaleItemId: item.id,
        productId: item.productId,
        nameSnapshot: item.nameSnapshot,
        unitSnapshot: item.unitSnapshot,
        allowDecimalQty: item.product.allowDecimalQty,
        purchasedQty: item.quantity.toString(),
        unitPrice: item.unitPrice.toString(),
        lineDiscountAmount: item.discountAmount.toString(),
        baseAmount: item.baseAmount.toString(),
        taxAmount: item.taxAmount.toString(),
        lineTotal: item.lineTotal.toString(),
        previouslyReturnedQty: toQtyString(prevQty),
        previouslyRefundedAmount: toMoneyString(prevRefund),
        previouslyTaxRefundedAmount: toMoneyString(prevTax),
        previouslyDiscountRefundedAmount: toMoneyString(prevDisc),
      };
    });

    const shares = computeSaleItemNetShares({
      saleTotalAmount: saleRow.totalAmount.toString(),
      saleDiscountAmount: saleRow.discountAmount.toString(),
      saleTaxAmount: saleRow.taxAmount.toString(),
      items: financialInputs,
    });
    const shareById = new Map(shares.map((s) => [s.posSaleItemId, s]));

    let totalRefundedCompleted = toDecimal(0);
    let totalRefundPending = toDecimal(0);
    for (const r of saleRow.refunds) {
      if (r.status === PosRefundStatus.COMPLETED) {
        totalRefundedCompleted = totalRefundedCompleted.plus(roundMoney(r.amount.toString()));
      } else if (r.status === PosRefundStatus.PENDING) {
        totalRefundPending = totalRefundPending.plus(roundMoney(r.amount.toString()));
      }
    }

    const activeRefundedTotal = totalRefundedCompleted.plus(totalRefundPending);
    const remainingRefundable = totalRefundedCompleted
      .plus(totalRefundPending)
      .gte(roundMoney(saleRow.totalAmount.toString()))
      ? toDecimal(0)
      : roundMoney(saleRow.totalAmount.toString()).minus(activeRefundedTotal);

    const items = saleRow.items.map((item, idx) => {
      const fin = financialInputs[idx]!;
      const share = shareById.get(item.id)!;

      const returnedByBatchId = new Map<string, ReturnType<typeof toDecimal>>();
      for (const retItem of item.returnItems) {
        for (const alloc of retItem.batchAllocations) {
          if (!alloc.originalBatchId) continue;
          const prev = returnedByBatchId.get(alloc.originalBatchId) ?? toDecimal(0);
          returnedByBatchId.set(
            alloc.originalBatchId,
            prev.plus(toDecimal(alloc.quantity.toString())),
          );
        }
      }

      const batchTraces = item.batchAllocations.map((alloc) => {
        const retForBatch = returnedByBatchId.get(alloc.batchId) ?? toDecimal(0);
        const remAlloc = toDecimal(alloc.allocatedQty.toString()).minus(retForBatch);
        return {
          batchId: alloc.batchId,
          batchNumber: alloc.batch.batchNumber,
          expiryDate: alloc.batch.expiryDate ? alloc.batch.expiryDate.toISOString() : null,
          batchStatus: alloc.batch.status,
          allocatedQty: toQtyString(alloc.allocatedQty.toString()),
          returnedQty: toQtyString(retForBatch),
          remainingAllocatedQty: toQtyString(remAlloc.gt(0) ? remAlloc : 0),
        };
      });

      return {
        posSaleItemId: item.id,
        productId: item.productId,
        barcodeSnapshot: item.barcodeSnapshot,
        nameSnapshot: item.nameSnapshot,
        unitSnapshot: item.unitSnapshot,
        allowDecimalQty: item.product.allowDecimalQty,
        trackBatches: item.product.trackBatches,
        unitPrice: toMoneyString(item.unitPrice.toString()),
        purchasedQty: toQtyString(item.quantity.toString()),
        returnedQty: fin.previouslyReturnedQty,
        remainingQty: share.remainingQty,
        netPaidTotal: share.netPaidTotal,
        previouslyRefundedAmount: toMoneyString(fin.previouslyRefundedAmount),
        remainingRefundableAmount: share.remainingRefundableAmount,
        gstRatePercent: toMoneyString(item.gstRatePercent.toString()),
        isTaxInclusive: item.isTaxInclusive,
        batchTraces,
      };
    });

    const hasRemainingItems = items.some((i) => toDecimal(i.remainingQty).gt(0));

    let returnIneligibilityReason: string | null = null;
    if (saleRow.status === PosSaleStatus.VOIDED) {
      returnIneligibilityReason = 'Voided bills cannot be returned.';
    } else if (saleRow.status === PosSaleStatus.REFUNDED) {
      returnIneligibilityReason = 'Bill is already marked fully refunded.';
    } else if (!hasRemainingItems || remainingRefundable.lte(0)) {
      returnIneligibilityReason =
        'All items and refundable amounts on this bill have been returned.';
    }

    const canVoidPerm = hasPosPermission(actor.role, 'pos:bill:void');
    let voidIneligibilityReason: string | null = null;
    if (!canVoidPerm) {
      voidIneligibilityReason = 'Admin authorization is required to void completed POS bills.';
    } else if (saleRow.status === PosSaleStatus.VOIDED) {
      voidIneligibilityReason = 'This POS bill is already voided.';
    } else if (saleRow.status === PosSaleStatus.REFUNDED) {
      voidIneligibilityReason = 'Refunded POS bills cannot be voided.';
    } else if (saleRow.returns.length > 0 || saleRow.refunds.length > 0) {
      voidIneligibilityReason =
        'Bills with existing returns or refunds cannot be voided; process remaining items via POS Returns.';
    } else if (saleRow.shift.status !== PosShiftStatus.OPEN) {
      voidIneligibilityReason =
        'Original shift is closed. Use POS Return instead of voiding closed-shift bills.';
    }

    const saleDto = toPosSaleDto(saleRow as unknown as Parameters<typeof toPosSaleDto>[0]);

    return {
      sale: saleDto,
      isEligibleForReturn: returnIneligibilityReason === null,
      isEligibleForVoid: voidIneligibilityReason === null,
      returnIneligibilityReason,
      voidIneligibilityReason,
      totalRefundedAmount: toMoneyString(totalRefundedCompleted),
      totalPendingRefundAmount: toMoneyString(totalRefundPending),
      remainingRefundableAmount: toMoneyString(remainingRefundable),
      items,
      previousReturns: saleRow.returns.map((r) =>
        toPosReturnSummaryDto({
          ...r,
          posSale: { invoiceNumber: saleRow.invoiceNumber },
        }),
      ),
      refunds: saleRow.refunds.map((rf) =>
        toPosRefundDto({
          ...rf,
          posSale: { invoiceNumber: saleRow.invoiceNumber },
        }),
      ),
    };
  }

  private assertCanReadSale(actor: PosActor, cashierId: string): void {
    const canViewAll =
      hasPosPermission(actor.role, 'pos:return:read:all') ||
      hasPosPermission(actor.role, 'pos:billing:history:all');
    if (!canViewAll && cashierId !== actor.id) {
      throw new AppError(
        403,
        'FORBIDDEN',
        'Cashiers can only view and return bills created under their own staff account',
      );
    }
  }

  public async lookupSaleForReturn(
    actor: PosActor,
    invoiceNumber: string,
  ): Promise<PosBillEligibilityDto> {
    const trimmed = invoiceNumber.trim();
    if (!trimmed) {
      throw new AppError(400, 'INVALID_INVOICE_NUMBER', 'Invoice number is required');
    }

    const row = await prisma.posSale.findFirst({
      where: { invoiceNumber: { equals: trimmed, mode: 'insensitive' } },
      include: SALE_RETURN_ELIGIBILITY_INCLUDE,
    });

    if (!row) {
      throw new AppError(404, 'POS_BILL_NOT_FOUND', `No POS bill matched invoice "${trimmed}"`);
    }

    this.assertCanReadSale(actor, row.cashierId);
    return this.buildEligibilityFromLoadedSale(actor, row);
  }

  public async getBillReturnEligibility(
    actor: PosActor,
    saleId: string,
  ): Promise<PosBillEligibilityDto> {
    const row = await prisma.posSale.findUnique({
      where: { id: saleId },
      include: SALE_RETURN_ELIGIBILITY_INCLUDE,
    });

    if (!row) {
      throw new AppError(404, 'POS_BILL_NOT_FOUND', 'POS bill not found');
    }

    this.assertCanReadSale(actor, row.cashierId);
    return this.buildEligibilityFromLoadedSale(actor, row);
  }

  private resolveRefundMethodAndOverride(
    actor: PosActor,
    originalPaymentMethod: PaymentMethod,
    requestedMethod?: 'CASH' | 'CARD' | 'UPI',
    requestedOverride = false,
  ): {
    refundMethod: 'CASH' | 'CARD' | 'UPI';
    canOverride: boolean;
    usesMethodOverride: boolean;
  } {
    const origMethod: 'CASH' | 'CARD' | 'UPI' =
      originalPaymentMethod === PaymentMethod.CARD
        ? 'CARD'
        : originalPaymentMethod === PaymentMethod.UPI
          ? 'UPI'
          : 'CASH';

    const refundMethod = requestedMethod ?? origMethod;
    const canOverride = hasPosPermission(actor.role, 'pos:refund:override');
    const usesMethodOverride = refundMethod !== origMethod;

    if (usesMethodOverride) {
      if (!canOverride || !requestedOverride) {
        throw new AppError(
          403,
          'REFUND_METHOD_OVERRIDE_REQUIRED',
          `Refunding a ${origMethod} sale via ${refundMethod} requires Admin refund override authorization`,
        );
      }
    }

    return {
      refundMethod,
      canOverride,
      usesMethodOverride,
    };
  }

  public async previewReturn(
    actor: PosActor,
    saleId: string,
    input: PosReturnPreviewRequestDto,
  ): Promise<PosReturnPreviewDto> {
    const row = await prisma.posSale.findUnique({
      where: { id: saleId },
      include: SALE_RETURN_ELIGIBILITY_INCLUDE,
    });

    if (!row) {
      throw new AppError(404, 'POS_BILL_NOT_FOUND', 'POS bill not found');
    }

    this.assertCanReadSale(actor, row.cashierId);
    const eligibility = this.buildEligibilityFromLoadedSale(actor, row);

    if (!eligibility.isEligibleForReturn) {
      throw new AppError(
        409,
        'SALE_NOT_ELIGIBLE_FOR_RETURN',
        eligibility.returnIneligibilityReason ?? 'Bill is not eligible for return',
      );
    }

    const { refundMethod, usesMethodOverride } = this.resolveRefundMethodAndOverride(
      actor,
      row.paymentMethod,
      input.refundMethod,
      Boolean(input.adminOverride),
    );

    const financialInputs = row.items.map((item, idx) => ({
      posSaleItemId: item.id,
      productId: item.productId,
      nameSnapshot: item.nameSnapshot,
      unitSnapshot: item.unitSnapshot,
      allowDecimalQty: item.product.allowDecimalQty,
      purchasedQty: item.quantity.toString(),
      unitPrice: item.unitPrice.toString(),
      lineDiscountAmount: item.discountAmount.toString(),
      baseAmount: item.baseAmount.toString(),
      taxAmount: item.taxAmount.toString(),
      lineTotal: item.lineTotal.toString(),
      previouslyReturnedQty: eligibility.items[idx]!.returnedQty,
      previouslyRefundedAmount: eligibility.items[idx]!.previouslyRefundedAmount,
      previouslyTaxRefundedAmount: item.returnItems
        .reduce((acc, r) => acc.plus(roundMoney(r.taxAmount.toString())), toDecimal(0))
        .toFixed(2),
      previouslyDiscountRefundedAmount: item.returnItems
        .reduce((acc, r) => acc.plus(roundMoney(r.discountAmount.toString())), toDecimal(0))
        .toFixed(2),
    }));

    const alreadyRefundedSum = toDecimal(eligibility.totalRefundedAmount).plus(
      toDecimal(eligibility.totalPendingRefundAmount),
    );

    let calc;
    try {
      calc = calculatePosReturnSummary({
        saleTotalAmount: row.totalAmount.toString(),
        saleDiscountAmount: row.discountAmount.toString(),
        saleTaxAmount: row.taxAmount.toString(),
        saleAlreadyRefundedAmount: toMoneyString(alreadyRefundedSum),
        originalItems: financialInputs,
        returnItems: input.items.map((item) => ({
          posSaleItemId: item.posSaleItemId,
          quantity: item.quantity,
          disposition: item.disposition,
        })),
      });
    } catch (err) {
      throw new AppError(
        400,
        'INVALID_RETURN_REQUEST',
        err instanceof Error ? err.message : 'Invalid POS return payload',
      );
    }

    const todayStr = new Date().toISOString().slice(0, 10);
    const eligItemMap = new Map(eligibility.items.map((i) => [i.posSaleItemId, i]));
    const lines = calc.lines.map((line) => {
      const eligItem = eligItemMap.get(line.posSaleItemId);
      const hasExpiryWarning = Boolean(
        eligItem?.batchTraces.some(
          (b) =>
            toDecimal(b.remainingAllocatedQty).gt(0) &&
            (b.batchStatus === BatchStatus.EXPIRED ||
              (b.expiryDate !== null && b.expiryDate.slice(0, 10) < todayStr)),
        ),
      );
      return {
        ...line,
        hasExpiryWarning,
      };
    });

    const remainingBefore = roundMoney(eligibility.remainingRefundableAmount);
    const remainingAfter = toDecimal(remainingBefore).minus(roundMoney(calc.totalRefundAmount));

    return {
      posSaleId: row.id,
      invoiceNumber: row.invoiceNumber,
      lines,
      subtotal: calc.subtotal,
      discountAmount: calc.discountAmount,
      cgstAmount: calc.cgstAmount,
      sgstAmount: calc.sgstAmount,
      taxAmount: calc.taxAmount,
      totalRefundAmount: calc.totalRefundAmount,
      remainingRefundableBefore: toMoneyString(remainingBefore),
      remainingRefundableAfter: toMoneyString(remainingAfter.gt(0) ? remainingAfter : 0),
      refundMethod,
      expectedRefundStatus:
        refundMethod === 'CASH' ? PosRefundStatus.COMPLETED : PosRefundStatus.PENDING,
      requiresAdminOverride: usesMethodOverride,
      nonSellableCount: lines.filter((l) => l.disposition !== PosReturnDisposition.SELLABLE).length,
    };
  }

  private async resolveIdempotentReturnReplay(
    processedByUserId: string,
    idempotencyKey: string,
    requestHash: string,
    db: Prisma.TransactionClient | typeof prisma = prisma,
  ): Promise<PosReturnDto | null> {
    const existing = await db.posReturn.findUnique({
      where: {
        processedByUserId_idempotencyKey: {
          processedByUserId,
          idempotencyKey,
        },
      },
      include: POS_RETURN_DETAIL_INCLUDE,
    });

    if (!existing) {
      return null;
    }

    if (existing.requestHash !== requestHash) {
      throw new AppError(
        409,
        'IDEMPOTENCY_CONFLICT',
        'Return idempotency key was already used for a different return payload',
        { existingReturnNumber: existing.returnNumber },
      );
    }

    return toPosReturnDetailDto(existing);
  }

  public async createReturn(
    actor: PosActor,
    saleId: string,
    input: PosCreateReturnRequestDto,
    ipAddress?: string,
  ): Promise<{ posReturn: PosReturnDto; isIdempotentReplay: boolean }> {
    const requestHash = buildReturnRequestHash(saleId, input);
    const fastReplay = await this.resolveIdempotentReturnReplay(
      actor.id,
      input.idempotencyKey,
      requestHash,
    );
    if (fastReplay) {
      return { posReturn: fastReplay, isIdempotentReplay: true };
    }

    try {
      return await prisma.$transaction(
        async (tx) => {
          const replayInTx = await this.resolveIdempotentReturnReplay(
            actor.id,
            input.idempotencyKey,
            requestHash,
            tx,
          );
          if (replayInTx) {
            return { posReturn: replayInTx, isIdempotentReplay: true };
          }

          // Serialize concurrent return / void requests against this PosSale row
          await tx.$queryRaw`
            SELECT id FROM pos_sales WHERE id = ${saleId}::uuid FOR UPDATE
          `;

          const saleRow = await tx.posSale.findUnique({
            where: { id: saleId },
            include: SALE_RETURN_ELIGIBILITY_INCLUDE,
          });

          if (!saleRow) {
            throw new AppError(404, 'POS_BILL_NOT_FOUND', 'POS bill not found');
          }

          const canReturnAnyCashier = hasPosPermission(actor.role, 'pos:return:create:any_cashier');
          if (!canReturnAnyCashier && saleRow.cashierId !== actor.id) {
            throw new AppError(
              403,
              'FORBIDDEN',
              'Cashiers can only process returns for their own bills',
            );
          }

          if (saleRow.status === PosSaleStatus.VOIDED) {
            throw new AppError(409, 'SALE_VOIDED', 'Voided POS bills cannot be returned');
          }
          if (saleRow.status === PosSaleStatus.REFUNDED) {
            throw new AppError(
              409,
              'SALE_ALREADY_REFUNDED',
              'This POS bill has already been fully refunded',
            );
          }

          const eligibility = this.buildEligibilityFromLoadedSale(actor, saleRow);
          if (!eligibility.isEligibleForReturn) {
            throw new AppError(
              409,
              'SALE_NOT_ELIGIBLE_FOR_RETURN',
              eligibility.returnIneligibilityReason ?? 'Bill is not eligible for return',
            );
          }

          const { refundMethod, canOverride, usesMethodOverride } =
            this.resolveRefundMethodAndOverride(
              actor,
              saleRow.paymentMethod,
              input.refundMethod,
              Boolean(input.adminOverride),
            );

          const financialInputs = saleRow.items.map((item, idx) => ({
            posSaleItemId: item.id,
            productId: item.productId,
            nameSnapshot: item.nameSnapshot,
            unitSnapshot: item.unitSnapshot,
            allowDecimalQty: item.product.allowDecimalQty,
            purchasedQty: item.quantity.toString(),
            unitPrice: item.unitPrice.toString(),
            lineDiscountAmount: item.discountAmount.toString(),
            baseAmount: item.baseAmount.toString(),
            taxAmount: item.taxAmount.toString(),
            lineTotal: item.lineTotal.toString(),
            previouslyReturnedQty: eligibility.items[idx]!.returnedQty,
            previouslyRefundedAmount: eligibility.items[idx]!.previouslyRefundedAmount,
            previouslyTaxRefundedAmount: item.returnItems
              .reduce((acc, r) => acc.plus(roundMoney(r.taxAmount.toString())), toDecimal(0))
              .toFixed(2),
            previouslyDiscountRefundedAmount: item.returnItems
              .reduce((acc, r) => acc.plus(roundMoney(r.discountAmount.toString())), toDecimal(0))
              .toFixed(2),
          }));

          const alreadyRefundedSum = toDecimal(eligibility.totalRefundedAmount).plus(
            toDecimal(eligibility.totalPendingRefundAmount),
          );

          let calc;
          try {
            calc = calculatePosReturnSummary({
              saleTotalAmount: saleRow.totalAmount.toString(),
              saleDiscountAmount: saleRow.discountAmount.toString(),
              saleTaxAmount: saleRow.taxAmount.toString(),
              saleAlreadyRefundedAmount: toMoneyString(alreadyRefundedSum),
              originalItems: financialInputs,
              returnItems: input.items.map((item) => ({
                posSaleItemId: item.posSaleItemId,
                quantity: item.quantity,
                disposition: item.disposition,
              })),
            });
          } catch (err) {
            throw new AppError(
              409,
              'RETURN_QUANTITY_OR_AMOUNT_INVALID',
              err instanceof Error ? err.message : 'Return exceeds eligible bill items or amounts',
            );
          }

          // Resolve active OPEN shift for return tracking & CASH drawer payouts
          let activeShiftId: string | null = null;
          let adminOverrideUsed = usesMethodOverride;

          const lockedOpenShifts = await tx.$queryRaw<
            Array<{
              id: string;
              opening_cash: string;
              cash_sales_total: string;
              cash_in_total: string;
              cash_out_total: string;
              refunds_total: string;
            }>
          >`
            SELECT
              id,
              opening_cash::text,
              cash_sales_total::text,
              cash_in_total::text,
              cash_out_total::text,
              refunds_total::text
            FROM pos_shifts
            WHERE cashier_id = ${actor.id}::uuid AND status = 'OPEN'
            ORDER BY opened_at DESC
            LIMIT 1
            FOR UPDATE
          `;

          if (lockedOpenShifts.length > 0) {
            activeShiftId = lockedOpenShifts[0]!.id;
          }

          if (refundMethod === 'CASH') {
            if (!activeShiftId) {
              if (canOverride && input.adminOverride) {
                adminOverrideUsed = true;
              } else {
                throw new AppError(
                  400,
                  'NO_ACTIVE_SHIFT',
                  'An active OPEN shift is required to process a cash refund',
                );
              }
            } else {
              const drawer = lockedOpenShifts[0]!;
              const expectedCash = calculateExpectedShiftCash({
                openingCash: drawer.opening_cash,
                cashSalesTotal: drawer.cash_sales_total,
                cashInTotal: drawer.cash_in_total,
                cashOutTotal: drawer.cash_out_total,
                refundsTotal: drawer.refunds_total,
              });
              if (toDecimal(calc.totalRefundAmount).gt(expectedCash)) {
                if (canOverride && input.adminOverride) {
                  adminOverrideUsed = true;
                } else {
                  throw new AppError(
                    400,
                    'INSUFFICIENT_DRAWER_CASH',
                    `Cash refund of ${calc.totalRefundAmount} exceeds expected drawer balance (${expectedCash})`,
                  );
                }
              }
            }
          }

          const posReturnId = crypto.randomUUID();
          const returnNumber = generateReturnNumber();

          await tx.posReturn.create({
            data: {
              id: posReturnId,
              returnNumber,
              idempotencyKey: input.idempotencyKey,
              requestHash,
              posSaleId: saleRow.id,
              shiftId: activeShiftId,
              processedByUserId: actor.id,
              reason: input.reason.trim(),
              subtotal: new Prisma.Decimal(calc.subtotal),
              discountAmount: new Prisma.Decimal(calc.discountAmount),
              cgstAmount: new Prisma.Decimal(calc.cgstAmount),
              sgstAmount: new Prisma.Decimal(calc.sgstAmount),
              taxAmount: new Prisma.Decimal(calc.taxAmount),
              totalRefundAmount: new Prisma.Decimal(calc.totalRefundAmount),
              status: PosReturnStatus.COMPLETED,
            },
          });

          const saleItemById = new Map(saleRow.items.map((i) => [i.id, i]));
          const eligItemById = new Map(eligibility.items.map((i) => [i.posSaleItemId, i]));
          const reqNoteBySaleItemId = new Map(
            input.items.map((i) => [i.posSaleItemId, i.dispositionNote?.trim() || null]),
          );

          const inventoryReturnItems: Array<{
            posReturnItemId: string;
            productId: string;
            quantity: string;
            disposition: PosReturnDisposition;
            costPriceAtSale: string;
            note?: string;
            batchSlices: Array<{ originalBatchId: string | null; quantity: string }>;
          }> = [];

          for (const line of calc.lines) {
            const origItem = saleItemById.get(line.posSaleItemId)!;
            const eligItem = eligItemById.get(line.posSaleItemId)!;
            const dispNote = reqNoteBySaleItemId.get(line.posSaleItemId) ?? null;

            const createdReturnItem = await tx.posReturnItem.create({
              data: {
                posReturnId,
                posSaleItemId: line.posSaleItemId,
                productId: line.productId,
                nameSnapshot: line.nameSnapshot,
                unitSnapshot: line.unitSnapshot,
                quantity: new Prisma.Decimal(line.quantity),
                unitPrice: new Prisma.Decimal(line.unitPrice),
                discountAmount: new Prisma.Decimal(line.discountAmount),
                baseAmount: new Prisma.Decimal(line.baseAmount),
                cgstAmount: new Prisma.Decimal(line.cgstAmount),
                sgstAmount: new Prisma.Decimal(line.sgstAmount),
                taxAmount: new Prisma.Decimal(line.taxAmount),
                lineRefundTotal: new Prisma.Decimal(line.lineRefundTotal),
                disposition: line.disposition,
                dispositionNote: dispNote,
                restoredQty: new Prisma.Decimal(line.restoredQty),
                nonSellableQty: new Prisma.Decimal(line.nonSellableQty),
              },
            });

            // Allocate returned qty across unreturned original batch allocations for batch traceability
            const batchSlices: Array<{ originalBatchId: string | null; quantity: string }> = [];
            if (origItem.product.trackBatches && eligItem.batchTraces.length > 0) {
              let remainingToAssign = toDecimal(line.quantity);
              for (const trace of eligItem.batchTraces) {
                if (remainingToAssign.lte(0)) break;
                const availInBatch = toDecimal(trace.remainingAllocatedQty);
                if (availInBatch.lte(0)) continue;
                const sliceQty = availInBatch.lt(remainingToAssign)
                  ? availInBatch
                  : remainingToAssign;
                batchSlices.push({
                  originalBatchId: trace.batchId,
                  quantity: toQtyString(sliceQty),
                });
                remainingToAssign = remainingToAssign.minus(sliceQty);
              }
              if (remainingToAssign.gt(0)) {
                throw new AppError(
                  409,
                  'BATCH_ALLOCATION_EXHAUSTED',
                  `Could not trace ${toQtyString(remainingToAssign)} unreturned batch quantity for "${line.nameSnapshot}"`,
                );
              }
            } else {
              batchSlices.push({
                originalBatchId: null,
                quantity: line.quantity,
              });
            }

            inventoryReturnItems.push({
              posReturnItemId: createdReturnItem.id,
              productId: line.productId,
              quantity: line.quantity,
              disposition: line.disposition,
              costPriceAtSale: origItem.costPriceAtSale.toString(),
              note: dispNote ?? `POS Return ${returnNumber}: ${input.reason.trim()}`,
              batchSlices,
            });
          }

          const sliceResults = await this.inventoryService.processPosReturnInTx(tx, {
            posReturnId,
            returnNumber,
            actorUserId: actor.id,
            items: inventoryReturnItems,
          });

          if (sliceResults.length > 0) {
            await tx.posReturnBatchAllocation.createMany({
              data: sliceResults.map((sr) => ({
                posReturnItemId: sr.posReturnItemId,
                originalBatchId: sr.originalBatchId,
                quarantineBatchId: sr.quarantineBatchId,
                quantity: new Prisma.Decimal(sr.quantity),
                disposition: sr.disposition,
              })),
            });
          }

          const refundStatus =
            refundMethod === 'CASH' ? PosRefundStatus.COMPLETED : PosRefundStatus.PENDING;

          await tx.posRefund.create({
            data: {
              refundNumber: generateRefundNumber(),
              posSaleId: saleRow.id,
              posReturnId,
              shiftId: activeShiftId,
              processedByUserId: actor.id,
              method: refundMethod,
              amount: new Prisma.Decimal(calc.totalRefundAmount),
              status: refundStatus,
              reason: input.reason.trim(),
              adminOverrideUsed,
              processedAt: refundStatus === PosRefundStatus.COMPLETED ? new Date() : null,
            },
          });

          if (refundMethod === 'CASH' && activeShiftId && toDecimal(calc.totalRefundAmount).gt(0)) {
            await tx.posShift.update({
              where: { id: activeShiftId },
              data: {
                refundsTotal: { increment: new Prisma.Decimal(calc.totalRefundAmount) },
              },
            });
          }

          // Check whether ALL items are now returned AND all refunds are COMPLETED covering original paid total
          const returnedQtyByItemId = new Map(
            calc.lines.map((l) => [l.posSaleItemId, toDecimal(l.quantity)]),
          );
          const allItemsFullyReturned = eligibility.items.every((ei) => {
            const retNow = returnedQtyByItemId.get(ei.posSaleItemId) ?? toDecimal(0);
            return toDecimal(ei.remainingQty).minus(retNow).lte(0);
          });

          const totalCompletedRefundsAfter =
            refundStatus === PosRefundStatus.COMPLETED
              ? toDecimal(eligibility.totalRefundedAmount).plus(roundMoney(calc.totalRefundAmount))
              : toDecimal(eligibility.totalRefundedAmount);

          const hasAnyPendingAfter =
            refundStatus === PosRefundStatus.PENDING ||
            toDecimal(eligibility.totalPendingRefundAmount).gt(0);

          if (
            allItemsFullyReturned &&
            !hasAnyPendingAfter &&
            totalCompletedRefundsAfter.gte(roundMoney(saleRow.totalAmount.toString()))
          ) {
            await Promise.all([
              tx.posSale.update({
                where: { id: saleRow.id },
                data: {
                  status: PosSaleStatus.REFUNDED,
                  paymentStatus: PaymentStatus.REFUNDED,
                },
              }),
              tx.posSaleStatusHistory.create({
                data: {
                  posSaleId: saleRow.id,
                  fromStatus: saleRow.status,
                  toStatus: PosSaleStatus.REFUNDED,
                  changedByUserId: actor.id,
                  note: `Fully returned & refunded via ${returnNumber}`,
                },
              }),
            ]);
          }

          await tx.auditLog.create({
            data: {
              actorUserId: actor.id,
              actorRole: actor.role,
              action: 'CREATE_POS_RETURN',
              entityType: 'PosReturn',
              entityId: posReturnId,
              metadata: {
                returnNumber,
                posSaleId: saleRow.id,
                invoiceNumber: saleRow.invoiceNumber,
                totalRefundAmount: calc.totalRefundAmount,
                refundMethod,
                refundStatus,
                adminOverrideUsed,
                dispositions: calc.lines.map((l) => ({
                  posSaleItemId: l.posSaleItemId,
                  quantity: l.quantity,
                  disposition: l.disposition,
                })),
              },
              ipAddress: ipAddress ?? null,
            },
          });

          const createdReturn = await tx.posReturn.findUniqueOrThrow({
            where: { id: posReturnId },
            include: POS_RETURN_DETAIL_INCLUDE,
          });

          return {
            posReturn: toPosReturnDetailDto(createdReturn),
            isIdempotentReplay: false,
          };
        },
        { timeout: 15000 },
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        const raceReplay = await this.resolveIdempotentReturnReplay(
          actor.id,
          input.idempotencyKey,
          requestHash,
        );
        if (raceReplay) {
          return { posReturn: raceReplay, isIdempotentReplay: true };
        }
      }
      throw error;
    }
  }

  public async listReturns(
    actor: PosActor,
    query: {
      page: number;
      limit: number;
      returnNumber?: string;
      invoiceNumber?: string;
      cashierId?: string;
      disposition?: PosReturnDisposition;
      fromDate?: string;
      toDate?: string;
    },
  ): Promise<PaginatedResultDto<PosReturnSummaryDto>> {
    const canViewAll = hasPosPermission(actor.role, 'pos:return:read:all');
    if (!canViewAll && query.cashierId && query.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Cashiers can only view their own POS return history');
    }

    const where: Prisma.PosReturnWhereInput = {
      ...(!canViewAll
        ? {
            OR: [{ processedByUserId: actor.id }, { posSale: { cashierId: actor.id } }],
          }
        : query.cashierId
          ? { processedByUserId: query.cashierId }
          : {}),
      ...(query.returnNumber
        ? { returnNumber: { contains: query.returnNumber, mode: 'insensitive' } }
        : {}),
      ...(query.invoiceNumber
        ? { posSale: { invoiceNumber: { contains: query.invoiceNumber, mode: 'insensitive' } } }
        : {}),
      ...(query.disposition ? { items: { some: { disposition: query.disposition } } } : {}),
    };

    if (query.fromDate || query.toDate) {
      where.createdAt = {
        ...(query.fromDate ? { gte: new Date(`${query.fromDate}T00:00:00.000Z`) } : {}),
        ...(query.toDate ? { lte: new Date(`${query.toDate}T23:59:59.999Z`) } : {}),
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.posReturn.count({ where }),
      prisma.posReturn.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          posSale: { select: { invoiceNumber: true } },
          processedBy: { select: { fullName: true } },
          refund: { include: { processedBy: { select: { fullName: true } } } },
          _count: { select: { items: true } },
        },
      }),
    ]);

    return {
      items: rows.map((row) => toPosReturnSummaryDto(row)),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getReturnById(actor: PosActor, returnId: string): Promise<PosReturnDto> {
    const canViewAll = hasPosPermission(actor.role, 'pos:return:read:all');

    const [row, store] = await Promise.all([
      prisma.posReturn.findUnique({
        where: { id: returnId },
        include: POS_RETURN_DETAIL_INCLUDE,
      }),
      getPosStoreSummary(),
    ]);

    if (!row) {
      throw new AppError(404, 'POS_RETURN_NOT_FOUND', 'POS return record not found');
    }

    if (!canViewAll && row.processedByUserId !== actor.id && row.posSale.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Not authorized to view this POS return record');
    }

    return {
      ...toPosReturnDetailDto(row),
      store,
    };
  }

  public async getRefundById(actor: PosActor, refundId: string): Promise<PosRefundDto> {
    const canViewAll = hasPosPermission(actor.role, 'pos:return:read:all');

    const row = await prisma.posRefund.findUnique({
      where: { id: refundId },
      include: {
        processedBy: { select: { fullName: true } },
        posSale: { select: { invoiceNumber: true, cashierId: true } },
        posReturn: { select: { returnNumber: true } },
      },
    });

    if (!row) {
      throw new AppError(404, 'POS_REFUND_NOT_FOUND', 'POS refund record not found');
    }

    if (!canViewAll && row.processedByUserId !== actor.id && row.posSale.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Not authorized to view this POS refund record');
    }

    return toPosRefundDto(row);
  }

  /**
   * Controlled transactional void for eligible completed POS bills:
   * - Requires elevated `pos:bill:void` permission (ADMIN only).
   * - Rejects already-voided (`409`), already-returned/refunded (`409`), and closed-shift sales (`409`).
   * - Restores stock cleanly via `InventoryService.restoreStockInTx`, reverses shift sales, updates payment/refund records,
   *   preserves the immutable original sale row, and writes `PosSaleStatusHistory` + `AuditLog`.
   */
  public async voidBill(
    actor: PosActor,
    saleId: string,
    input: PosVoidBillRequestDto,
    ipAddress?: string,
  ): Promise<PosVoidBillResponseDto> {
    if (!hasPosPermission(actor.role, 'pos:bill:void')) {
      throw new AppError(403, 'FORBIDDEN', 'Elevated permission required to void completed bills');
    }

    return prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM pos_sales WHERE id = ${saleId}::uuid FOR UPDATE
        `;

        const sale = await tx.posSale.findUnique({
          where: { id: saleId },
          include: {
            items: {
              include: {
                batchAllocations: {
                  select: { batchId: true, allocatedQty: true },
                },
              },
            },
            returns: { select: { id: true } },
            refunds: { select: { id: true } },
          },
        });

        if (!sale) {
          throw new AppError(404, 'POS_BILL_NOT_FOUND', 'POS bill not found');
        }

        if (sale.status === PosSaleStatus.VOIDED) {
          throw new AppError(
            409,
            'SALE_ALREADY_VOIDED',
            'This POS bill has already been voided and cannot be voided again',
          );
        }

        if (
          sale.status === PosSaleStatus.REFUNDED ||
          sale.returns.length > 0 ||
          sale.refunds.length > 0
        ) {
          throw new AppError(
            409,
            'VOID_BLOCKED_BY_RETURNS',
            'POS bills with existing returns or refunds cannot be voided. Process remaining items via POS Returns instead.',
          );
        }

        await tx.$queryRaw`
          SELECT id FROM pos_shifts WHERE id = ${sale.shiftId}::uuid FOR UPDATE
        `;
        const shift = await tx.posShift.findUniqueOrThrow({
          where: { id: sale.shiftId },
          select: { id: true, status: true },
        });

        if (shift.status !== PosShiftStatus.OPEN) {
          throw new AppError(
            409,
            'SHIFT_CLOSED_USE_RETURN',
            'Cannot void a bill after its register shift has closed. Process a POS Return in an active shift instead.',
          );
        }

        await this.inventoryService.restoreStockInTx(tx, {
          channel: 'POS_VOID',
          referenceId: sale.id,
          actorUserId: actor.id,
          decrementTotalSold: true,
          note: `Void POS Bill ${sale.invoiceNumber}: ${input.reason.trim()}`,
          items: sale.items.map((item) => ({
            productId: item.productId,
            quantity: item.quantity.toString(),
            batchAllocations: item.batchAllocations.map((alloc) => ({
              batchId: alloc.batchId,
              allocatedQty: alloc.allocatedQty.toString(),
            })),
          })),
        });

        const totalAmtDec = new Prisma.Decimal(sale.totalAmount.toString());
        await tx.posShift.update({
          where: { id: shift.id },
          data:
            sale.paymentMethod === PaymentMethod.CASH
              ? { cashSalesTotal: { decrement: totalAmtDec } }
              : { nonCashSalesTotal: { decrement: totalAmtDec } },
        });

        let createdRefundDto: PosRefundDto | null = null;
        let nextPaymentStatus: PaymentStatus;

        if (sale.paymentMethod === PaymentMethod.CASH) {
          nextPaymentStatus = PaymentStatus.REFUNDED;
          await tx.paymentTransaction.updateMany({
            where: { posSaleId: sale.id },
            data: { status: PaymentStatus.REFUNDED },
          });
          const refundRow = await tx.posRefund.create({
            data: {
              refundNumber: generateRefundNumber(),
              posSaleId: sale.id,
              shiftId: shift.id,
              processedByUserId: actor.id,
              method: PaymentMethod.CASH,
              amount: totalAmtDec,
              status: PosRefundStatus.COMPLETED,
              reason: `Void ${sale.invoiceNumber}: ${input.reason.trim()}`.slice(0, 300),
              processedAt: new Date(),
            },
            include: {
              processedBy: { select: { fullName: true } },
            },
          });
          createdRefundDto = toPosRefundDto({
            ...refundRow,
            posSale: { invoiceNumber: sale.invoiceNumber },
          });
        } else if (sale.paymentStatus === PaymentStatus.PENDING) {
          nextPaymentStatus = PaymentStatus.FAILED;
          await tx.paymentTransaction.updateMany({
            where: { posSaleId: sale.id },
            data: { status: PaymentStatus.FAILED },
          });
        } else {
          nextPaymentStatus = PaymentStatus.REFUNDED;
          await tx.paymentTransaction.updateMany({
            where: { posSaleId: sale.id },
            data: { status: PaymentStatus.REFUNDED },
          });
          const refundRow = await tx.posRefund.create({
            data: {
              refundNumber: generateRefundNumber(),
              posSaleId: sale.id,
              shiftId: shift.id,
              processedByUserId: actor.id,
              method: sale.paymentMethod,
              amount: totalAmtDec,
              status: PosRefundStatus.PENDING,
              reason: `Void ${sale.invoiceNumber}: ${input.reason.trim()}`.slice(0, 300),
            },
            include: {
              processedBy: { select: { fullName: true } },
            },
          });
          createdRefundDto = toPosRefundDto({
            ...refundRow,
            posSale: { invoiceNumber: sale.invoiceNumber },
          });
        }

        const updatedSale = await tx.posSale.update({
          where: { id: sale.id },
          data: {
            status: PosSaleStatus.VOIDED,
            paymentStatus: nextPaymentStatus,
            voidReason: input.reason.trim(),
            voidedAt: new Date(),
            voidedByUserId: actor.id,
            statusHistory: {
              create: {
                fromStatus: sale.status,
                toStatus: PosSaleStatus.VOIDED,
                changedByUserId: actor.id,
                note: input.reason.trim(),
              },
            },
          },
          include: POS_SALE_DETAIL_INCLUDE,
        });

        await tx.auditLog.create({
          data: {
            actorUserId: actor.id,
            actorRole: actor.role,
            action: 'VOID_POS_SALE',
            entityType: 'PosSale',
            entityId: sale.id,
            metadata: {
              invoiceNumber: sale.invoiceNumber,
              reason: input.reason.trim(),
              paymentMethod: sale.paymentMethod,
              nextPaymentStatus,
              reversedAmount: sale.totalAmount.toString(),
            },
            ipAddress: ipAddress ?? null,
          },
        });

        return {
          bill: toPosSaleDto(updatedSale as unknown as Parameters<typeof toPosSaleDto>[0]),
          refund: createdRefundDto,
        };
      },
      { timeout: 15000 },
    );
  }
}
