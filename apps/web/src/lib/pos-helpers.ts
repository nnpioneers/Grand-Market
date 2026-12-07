import {
  formatProductQuantity,
  POS_SETTLEMENT_PAYMENT_METHODS,
  toDecimal,
  toQtyString,
  validateProductQuantity,
  type AppLocale,
  type PaymentStatus,
  type PosHeldBillStatus,
  type PosPaymentMethod,
  type PosPermission,
  type PosProductLookupDto,
  type PosRefundStatus,
  type PosReturnDisposition,
  type PosSaleStatus,
  type PosShiftStatus,
  type PosStaffSessionDto,
} from '@grand-market/shared';
import type enMessages from '../../messages/en.json';
import { formatStorefrontTemplate } from './storefront-helpers';

export type PosMessages = typeof enMessages.pos;

export interface PosDraftLine {
  product: PosProductLookupDto;
  quantity: string;
  discountAmount: string;
}

export function canAccessPosRole(role: string | undefined): boolean {
  return role === 'BILLING_STAFF' || role === 'ADMIN';
}

export function canViewAllPosBills(permissions: PosPermission[]): boolean {
  return permissions.includes('pos:billing:history:all');
}

export function formatPosProductName(
  product: Pick<PosProductLookupDto, 'nameEn' | 'nameTa'>,
  locale: AppLocale,
): string {
  return locale === 'ta' ? product.nameTa : product.nameEn;
}

export function addProductToPosDraft(
  draft: PosDraftLine[],
  product: PosProductLookupDto,
  posMsg: PosMessages,
): { ok: true; nextDraft: PosDraftLine[] } | { ok: false; error: string } {
  const avail = toDecimal(product.stockQty);
  if (!product.inStock || avail.lte(0)) {
    return { ok: false, error: posMsg.outOfStock };
  }

  const existing = draft.find((line) => line.product.id === product.id);
  const targetDec = existing
    ? toDecimal(existing.quantity).plus(toDecimal(product.qtyStep))
    : toDecimal(product.minOrderQty);

  const check = validateProductQuantity({
    quantity: targetDec,
    allowDecimalQty: product.allowDecimalQty,
    minOrderQty: product.minOrderQty,
    qtyStep: product.qtyStep,
    enforceStep: true,
  });

  if (!check.valid || !check.normalizedQty) {
    return { ok: false, error: check.errorMessage ?? posMsg.invalidQty };
  }

  if (toDecimal(check.normalizedQty).gt(avail)) {
    return {
      ok: false,
      error: formatStorefrontTemplate(posMsg.qtyExceedsStock, {
        stock: formatProductQuantity(avail, product.allowDecimalQty),
        unit: product.unitLabel,
      }),
    };
  }

  const nextDraft = existing
    ? draft.map((line) =>
        line.product.id === product.id
          ? { product, quantity: check.normalizedQty!, discountAmount: line.discountAmount }
          : line,
      )
    : [...draft, { product, quantity: check.normalizedQty, discountAmount: '0.00' }];

  return { ok: true, nextDraft };
}

export function updatePosDraftLineQuantity(
  draft: PosDraftLine[],
  productId: string,
  rawQty: string,
  posMsg: PosMessages,
): { ok: true; nextDraft: PosDraftLine[] } | { ok: false; error: string } {
  const targetLine = draft.find((line) => line.product.id === productId);
  if (!targetLine) {
    return { ok: false, error: posMsg.invalidQty };
  }

  const { product } = targetLine;
  const check = validateProductQuantity({
    quantity: rawQty.trim(),
    allowDecimalQty: product.allowDecimalQty,
    minOrderQty: product.minOrderQty,
    qtyStep: product.qtyStep,
    enforceStep: true,
  });

  if (!check.valid || !check.normalizedQty) {
    return { ok: false, error: check.errorMessage ?? posMsg.invalidQty };
  }

  const avail = toDecimal(product.stockQty);
  if (toDecimal(check.normalizedQty).gt(avail)) {
    return {
      ok: false,
      error: formatStorefrontTemplate(posMsg.qtyExceedsStock, {
        stock: formatProductQuantity(avail, product.allowDecimalQty),
        unit: product.unitLabel,
      }),
    };
  }

  return {
    ok: true,
    nextDraft: draft.map((line) =>
      line.product.id === productId ? { ...line, quantity: check.normalizedQty! } : line,
    ),
  };
}

export function stepPosDraftLineQuantity(line: PosDraftLine, direction: 1 | -1): string {
  const { product } = line;
  const current = toDecimal(line.quantity);
  const step = toDecimal(product.qtyStep);
  const minQty = toDecimal(product.minOrderQty);
  const stock = toDecimal(product.stockQty);

  let next = direction > 0 ? current.plus(step) : current.minus(step);
  if (next.lt(minQty)) {
    next = minQty;
  }
  if (stock.gt(0) && next.gt(stock) && current.lte(stock)) {
    next = current;
  }
  return toQtyString(next);
}

export function formatPosPaymentMethodLabel(method: PosPaymentMethod, posMsg: PosMessages): string {
  switch (method) {
    case 'CARD':
      return posMsg.paymentCard;
    case 'UPI':
      return posMsg.paymentUpi;
    case 'SPLIT':
      return posMsg.paymentSplit;
    case 'CASH':
    default:
      return posMsg.paymentCash;
  }
}

export function formatPosSaleStatusLabel(status: PosSaleStatus, posMsg: PosMessages): string {
  switch (status) {
    case 'VOIDED':
      return posMsg.statusVoided;
    case 'REFUNDED':
      return posMsg.statusRefunded;
    case 'COMPLETED':
    default:
      return posMsg.statusCompleted;
  }
}

export function buildPosHistoryQueryString(filters: {
  page: number;
  limit: number;
  invoiceNumber?: string;
  status?: PosSaleStatus;
  paymentMethod?: PosPaymentMethod;
}): string {
  const params = new URLSearchParams();
  params.set('page', String(filters.page));
  params.set('limit', String(filters.limit));
  if (filters.invoiceNumber?.trim()) params.set('invoiceNumber', filters.invoiceNumber.trim());
  if (filters.status) params.set('status', filters.status);
  if (filters.paymentMethod) params.set('paymentMethod', filters.paymentMethod);
  return params.toString();
}

export const POS_BILLING_PAYMENT_METHODS = POS_SETTLEMENT_PAYMENT_METHODS;

export function getAuthorizedPosDiscountCap(staff: PosStaffSessionDto): string {
  return staff.role === 'ADMIN'
    ? staff.store.maxPosDiscountPercent
    : staff.store.maxPosStaffDiscountPercent;
}

export function formatPosPaymentStatusLabel(status: PaymentStatus, posMsg: PosMessages): string {
  switch (status) {
    case 'PAID':
      return posMsg.paymentStatusPaid;
    case 'FAILED':
      return posMsg.paymentStatusFailed;
    case 'REFUNDED':
      return posMsg.paymentStatusRefunded;
    case 'PENDING':
    default:
      return posMsg.paymentStatusPending;
  }
}

export function formatPosHeldBillStatusLabel(
  status: PosHeldBillStatus,
  posMsg: PosMessages,
): string {
  switch (status) {
    case 'RESUMED':
      return posMsg.heldStatusResumed;
    case 'CANCELLED':
      return posMsg.heldStatusCancelled;
    case 'HELD':
    default:
      return posMsg.heldStatusHeld;
  }
}

export function formatPosShiftStatusLabel(status: PosShiftStatus, posMsg: PosMessages): string {
  return status === 'CLOSED' ? posMsg.shiftStatusClosed : posMsg.shiftStatusOpen;
}

export function buildPosShiftListQueryString(filters: {
  page: number;
  limit: number;
  status?: PosShiftStatus;
  cashierId?: string;
}): string {
  const params = new URLSearchParams();
  params.set('page', String(filters.page));
  params.set('limit', String(filters.limit));
  if (filters.status) params.set('status', filters.status);
  if (filters.cashierId) params.set('cashierId', filters.cashierId);
  return params.toString();
}

export function generatePosIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `pos-${crypto.randomUUID()}`;
  }
  return `pos-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export function canVoidPosBills(permissions: PosPermission[]): boolean {
  return permissions.includes('pos:bill:void');
}

export function canOverridePosRefund(permissions: PosPermission[]): boolean {
  return permissions.includes('pos:refund:override');
}

export function formatPosReturnDispositionLabel(
  disposition: PosReturnDisposition,
  posMsg: PosMessages,
): string {
  switch (disposition) {
    case 'DAMAGED':
      return posMsg.dispositionDamaged;
    case 'EXPIRED':
      return posMsg.dispositionExpired;
    case 'QUARANTINED':
      return posMsg.dispositionQuarantined;
    case 'SELLABLE':
    default:
      return posMsg.dispositionSellable;
  }
}

export function formatPosRefundStatusLabel(status: PosRefundStatus, posMsg: PosMessages): string {
  switch (status) {
    case 'COMPLETED':
      return posMsg.refundStatusCompleted;
    case 'FAILED':
      return posMsg.refundStatusFailed;
    case 'PENDING':
    default:
      return posMsg.refundStatusPending;
  }
}

export function buildPosReturnHistoryQueryString(filters: {
  page: number;
  limit: number;
  returnNumber?: string;
  invoiceNumber?: string;
  disposition?: PosReturnDisposition;
  fromDate?: string;
  toDate?: string;
}): string {
  const params = new URLSearchParams();
  params.set('page', String(filters.page));
  params.set('limit', String(filters.limit));
  if (filters.returnNumber?.trim()) params.set('returnNumber', filters.returnNumber.trim());
  if (filters.invoiceNumber?.trim()) params.set('invoiceNumber', filters.invoiceNumber.trim());
  if (filters.disposition) params.set('disposition', filters.disposition);
  if (filters.fromDate) params.set('fromDate', filters.fromDate);
  if (filters.toDate) params.set('toDate', filters.toDate);
  return params.toString();
}

export function generatePosReturnIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `ret-${crypto.randomUUID()}`;
  }
  return `ret-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}
