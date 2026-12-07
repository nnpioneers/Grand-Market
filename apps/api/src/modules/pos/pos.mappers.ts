import {
  PosShiftStatus,
  Prisma,
  type DiscountType,
  type PaymentStatus,
  type PosCashMovementType,
  type PosHeldBillStatus,
  type PosSaleStatus,
} from '@prisma/client';
import {
  calculateExpectedShiftCash,
  toMoneyString,
  toQtyString,
  type PosBillDiscountInputDto,
  type PosBillItemInputDto,
  type PosCashMovementDto,
  type PosHeldBillDto,
  type PosPaymentMethod,
  type PosProductLookupDto,
  type PosSaleDto,
  type PosSaleSummaryDto,
  type PosShiftDetailDto,
  type PosShiftSummaryDto,
  type PosStoreSummaryDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';

export const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const POS_PRODUCT_SELECT = {
  id: true,
  sku: true,
  barcode: true,
  slug: true,
  nameEn: true,
  nameTa: true,
  brand: true,
  productType: true,
  unitType: true,
  unitLabel: true,
  allowDecimalQty: true,
  minOrderQty: true,
  qtyStep: true,
  mrp: true,
  sellingPrice: true,
  gstRatePercent: true,
  isTaxInclusive: true,
  stockQty: true,
  category: {
    select: {
      id: true,
      slug: true,
      nameEn: true,
      nameTa: true,
    },
  },
} satisfies Prisma.ProductSelect;

export type SelectedPosProduct = Prisma.ProductGetPayload<{ select: typeof POS_PRODUCT_SELECT }>;

export function toPosProductLookupDto(row: SelectedPosProduct): PosProductLookupDto {
  const stockNum = Number(row.stockQty.toString());
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode,
    slug: row.slug,
    nameEn: row.nameEn,
    nameTa: row.nameTa,
    brand: row.brand,
    productType: row.productType,
    unitType: row.unitType,
    unitLabel: row.unitLabel,
    allowDecimalQty: row.allowDecimalQty,
    minOrderQty: toQtyString(row.minOrderQty.toString()),
    qtyStep: toQtyString(row.qtyStep.toString()),
    mrp: toMoneyString(row.mrp.toString()),
    sellingPrice: toMoneyString(row.sellingPrice.toString()),
    gstRatePercent: toMoneyString(row.gstRatePercent.toString()),
    isTaxInclusive: row.isTaxInclusive,
    stockQty: toQtyString(row.stockQty.toString()),
    inStock: stockNum > 0,
    category: row.category,
  };
}

export async function getPosStoreSummary(
  db: Prisma.TransactionClient | typeof prisma = prisma,
): Promise<PosStoreSummaryDto> {
  const row = await db.storeSetting.upsert({
    where: { id: 1 },
    update: {},
    create: { id: 1 },
    select: {
      storeNameEn: true,
      storeNameTa: true,
      address: true,
      phone: true,
      gstin: true,
      currencyCode: true,
      currencySymbol: true,
      isStoreOpen: true,
      receiptHeader: true,
      receiptFooter: true,
      maxPosStaffDiscountPercent: true,
      maxPosDiscountPercent: true,
    },
  });

  return {
    storeNameEn: row.storeNameEn,
    storeNameTa: row.storeNameTa,
    address: row.address,
    phone: row.phone,
    gstin: row.gstin,
    currencyCode: row.currencyCode,
    currencySymbol: row.currencySymbol,
    isStoreOpen: row.isStoreOpen,
    receiptHeader: row.receiptHeader,
    receiptFooter: row.receiptFooter,
    maxPosStaffDiscountPercent: toMoneyString(row.maxPosStaffDiscountPercent.toString()),
    maxPosDiscountPercent: toMoneyString(row.maxPosDiscountPercent.toString()),
  };
}

export interface PosShiftRowForDto {
  id: string;
  cashierId: string;
  counterName: string;
  openingCash: Prisma.Decimal;
  cashSalesTotal: Prisma.Decimal;
  nonCashSalesTotal: Prisma.Decimal;
  cashInTotal: Prisma.Decimal;
  cashOutTotal: Prisma.Decimal;
  refundsTotal: Prisma.Decimal;
  expectedCash: Prisma.Decimal | null;
  countedCash: Prisma.Decimal | null;
  variance: Prisma.Decimal | null;
  closingNote: string | null;
  status: PosShiftStatus;
  openedAt: Date;
  closedAt: Date | null;
  cashier?: { fullName: string } | null;
  heldBillsCount?: number;
  salesCount?: number;
}

export function toPosShiftSummaryDto(row: PosShiftRowForDto): PosShiftSummaryDto {
  const openingCash = toMoneyString(row.openingCash.toString());
  const cashSalesTotal = toMoneyString(row.cashSalesTotal.toString());
  const nonCashSalesTotal = toMoneyString(row.nonCashSalesTotal.toString());
  const cashInTotal = toMoneyString(row.cashInTotal.toString());
  const cashOutTotal = toMoneyString(row.cashOutTotal.toString());
  const refundsTotal = toMoneyString(row.refundsTotal.toString());

  const currentExpectedCash = calculateExpectedShiftCash({
    openingCash,
    cashSalesTotal,
    cashInTotal,
    cashOutTotal,
    refundsTotal,
  });

  return {
    id: row.id,
    cashierId: row.cashierId,
    cashierName: row.cashier?.fullName ?? null,
    counterName: row.counterName,
    openingCash,
    cashSalesTotal,
    nonCashSalesTotal,
    cashInTotal,
    cashOutTotal,
    refundsTotal,
    currentExpectedCash,
    expectedCash: row.expectedCash ? toMoneyString(row.expectedCash.toString()) : null,
    countedCash: row.countedCash ? toMoneyString(row.countedCash.toString()) : null,
    variance: row.variance ? toMoneyString(row.variance.toString()) : null,
    closingNote: row.closingNote ?? null,
    status: row.status,
    heldBillsCount: row.heldBillsCount ?? 0,
    salesCount: row.salesCount ?? 0,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  };
}

export function toPosCashMovementDto(row: {
  id: string;
  shiftId: string;
  type: PosCashMovementType;
  amount: Prisma.Decimal;
  reason: string;
  actorUserId: string;
  createdAt: Date;
  actor?: { fullName: string } | null;
}): PosCashMovementDto {
  return {
    id: row.id,
    shiftId: row.shiftId,
    type: row.type,
    amount: toMoneyString(row.amount.toString()),
    reason: row.reason,
    actorUserId: row.actorUserId,
    actorName: row.actor?.fullName ?? null,
    createdAt: row.createdAt.toISOString(),
  };
}

export function toPosShiftDetailDto(
  row: PosShiftRowForDto,
  movements: Array<{
    id: string;
    shiftId: string;
    type: PosCashMovementType;
    amount: Prisma.Decimal;
    reason: string;
    actorUserId: string;
    createdAt: Date;
    actor?: { fullName: string } | null;
  }>,
): PosShiftDetailDto {
  return {
    ...toPosShiftSummaryDto(row),
    movements: movements.map(toPosCashMovementDto),
  };
}

export function toPosHeldBillDto(row: {
  id: string;
  holdNumber: string;
  shiftId: string;
  cashierId: string;
  customerId: string | null;
  label: string | null;
  items: Prisma.JsonValue;
  discountType: DiscountType;
  discountValue: Prisma.Decimal;
  status: PosHeldBillStatus;
  version: number;
  cancelReason: string | null;
  createdAt: Date;
  updatedAt: Date;
  resumedAt: Date | null;
  cancelledAt: Date | null;
  shift?: { counterName: string } | null;
  cashier?: { fullName: string } | null;
}): PosHeldBillDto {
  const items = Array.isArray(row.items) ? (row.items as unknown as PosBillItemInputDto[]) : [];
  const discount: PosBillDiscountInputDto = {
    type: row.discountType,
    value: toMoneyString(row.discountValue.toString()),
  };
  return {
    id: row.id,
    holdNumber: row.holdNumber,
    shiftId: row.shiftId,
    counterName: row.shift?.counterName ?? null,
    cashierId: row.cashierId,
    cashierName: row.cashier?.fullName ?? null,
    customerId: row.customerId,
    label: row.label,
    items,
    discount,
    status: row.status,
    version: row.version,
    cancelReason: row.cancelReason,
    itemCount: items.length,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    resumedAt: row.resumedAt ? row.resumedAt.toISOString() : null,
    cancelledAt: row.cancelledAt ? row.cancelledAt.toISOString() : null,
  };
}

export function toPosSaleSummaryDto(row: {
  id: string;
  invoiceNumber: string;
  shiftId: string;
  cashierId: string;
  customerId: string | null;
  subtotal: Prisma.Decimal;
  discountType: DiscountType;
  discountValue: Prisma.Decimal;
  discountAmount: Prisma.Decimal;
  cgstAmount: Prisma.Decimal;
  sgstAmount: Prisma.Decimal;
  taxAmount: Prisma.Decimal;
  roundOff: Prisma.Decimal;
  totalAmount: Prisma.Decimal;
  paymentMethod: string;
  paymentStatus: PaymentStatus;
  cashReceived: Prisma.Decimal | null;
  changeGiven: Prisma.Decimal | null;
  status: PosSaleStatus;
  voidReason?: string | null;
  voidedAt?: Date | null;
  voidedByUserId?: string | null;
  createdAt: Date;
  shift?: { counterName: string } | null;
  cashier?: { fullName: string } | null;
  _count?: { items: number };
  items?: Array<unknown>;
}): PosSaleSummaryDto {
  return {
    id: row.id,
    invoiceNumber: row.invoiceNumber,
    shiftId: row.shiftId,
    counterName: row.shift?.counterName ?? null,
    cashierId: row.cashierId,
    cashierName: row.cashier?.fullName ?? null,
    customerId: row.customerId,
    subtotal: toMoneyString(row.subtotal.toString()),
    discountType: row.discountType,
    discountValue: toMoneyString(row.discountValue.toString()),
    discountAmount: toMoneyString(row.discountAmount.toString()),
    cgstAmount: toMoneyString(row.cgstAmount.toString()),
    sgstAmount: toMoneyString(row.sgstAmount.toString()),
    taxAmount: toMoneyString(row.taxAmount.toString()),
    roundOff: toMoneyString(row.roundOff.toString()),
    totalAmount: toMoneyString(row.totalAmount.toString()),
    paymentMethod: row.paymentMethod as PosPaymentMethod,
    paymentStatus: row.paymentStatus,
    cashReceived: row.cashReceived ? toMoneyString(row.cashReceived.toString()) : null,
    changeGiven: row.changeGiven ? toMoneyString(row.changeGiven.toString()) : null,
    status: row.status,
    voidReason: row.voidReason ?? null,
    voidedAt: row.voidedAt ? row.voidedAt.toISOString() : null,
    voidedByUserId: row.voidedByUserId ?? null,
    itemCount: row._count?.items ?? row.items?.length ?? 0,
    createdAt: row.createdAt.toISOString(),
  };
}

export const POS_SALE_DETAIL_INCLUDE = {
  shift: { select: { counterName: true } },
  cashier: { select: { fullName: true } },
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
      discountAmount: true,
      isTaxInclusive: true,
      gstRatePercent: true,
      baseAmount: true,
      cgstAmount: true,
      sgstAmount: true,
      taxAmount: true,
      lineTotal: true,
    },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' },
    include: {
      changedBy: { select: { fullName: true } },
    },
  },
} satisfies Prisma.PosSaleInclude;

export type SelectedPosSaleDetail = Prisma.PosSaleGetPayload<{
  include: typeof POS_SALE_DETAIL_INCLUDE;
}>;

export function toPosSaleDto(row: SelectedPosSaleDetail): PosSaleDto {
  return {
    ...toPosSaleSummaryDto(row),
    items: row.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      barcodeSnapshot: item.barcodeSnapshot,
      nameSnapshot: item.nameSnapshot,
      unitSnapshot: item.unitSnapshot,
      quantity: toQtyString(item.quantity.toString()),
      unitPrice: toMoneyString(item.unitPrice.toString()),
      discountAmount: toMoneyString(item.discountAmount.toString()),
      isTaxInclusive: item.isTaxInclusive,
      gstRatePercent: toMoneyString(item.gstRatePercent.toString()),
      baseAmount: toMoneyString(item.baseAmount.toString()),
      cgstAmount: toMoneyString(item.cgstAmount.toString()),
      sgstAmount: toMoneyString(item.sgstAmount.toString()),
      taxAmount: toMoneyString(item.taxAmount.toString()),
      lineTotal: toMoneyString(item.lineTotal.toString()),
    })),
    statusHistory: row.statusHistory.map((h) => ({
      id: h.id,
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      changedByUserId: h.changedByUserId,
      changedByName: h.changedBy?.fullName ?? null,
      note: h.note,
      createdAt: h.createdAt.toISOString(),
    })),
  };
}
