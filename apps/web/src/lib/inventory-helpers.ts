import {
  formatProductQuantity,
  formatSignedQuantityDelta,
  toDecimal,
  type AdminProductDto,
  type AppLocale,
  type BatchStatus,
  type InventoryMovementDto,
  type InventoryMovementType,
  type ProductBatchDto,
} from '@grand-market/shared';
import type { ApiEnvelope, ApiFetchOptions } from './api-client';
import type enMessages from '../../messages/en.json';

export type AuthFetchFn = <T>(
  path: string,
  options?: Omit<ApiFetchOptions, 'accessToken'>,
) => Promise<{ status: number; body: ApiEnvelope<T> }>;

export type InventoryMessages = typeof enMessages.inventory;

const BATCH_NUMBER_REGEX = /^[A-Za-z0-9._-]+$/;
const MONEY_REGEX = /^\d+(\.\d{1,2})?$/;
const DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalizedProductName(
  product: { nameEn: string; nameTa: string },
  locale: AppLocale,
): { primary: string; secondary: string } {
  return locale === 'ta'
    ? { primary: product.nameTa, secondary: product.nameEn }
    : { primary: product.nameEn, secondary: product.nameTa };
}

export function formatInventoryDisplayQty(
  value: string | number,
  allowDecimalQty = true,
  unitLabel?: string,
): string {
  const formatted = formatProductQuantity(value, allowDecimalQty);
  return unitLabel ? `${formatted} ${unitLabel}` : formatted;
}

export function formatInventoryDeltaDisplay(
  value: string | number,
  allowDecimalQty = true,
): string {
  return formatSignedQuantityDelta(value, allowDecimalQty);
}

export function interpolateTemplate(
  template: string,
  vars: Record<string, string | number>,
): string {
  let out = template;
  for (const [key, val] of Object.entries(vars)) {
    out = out.replace(`{${key}}`, String(val));
  }
  return out;
}

export interface BatchIntakeDraft {
  productId: string;
  batchNumber: string;
  movementType: 'PURCHASE_RESTOCK' | 'OPENING_STOCK';
  initialQty: string;
  receivedDate: string;
  mfgDate: string;
  expiryDate: string;
  costPrice: string;
  supplierName: string;
  note: string;
}

export function validateBatchIntakeDraft(
  draft: BatchIntakeDraft,
  product: AdminProductDto | null,
  msg: InventoryMessages,
  todayStr = getTodayIsoDate(),
): string | null {
  if (!draft.productId || !product) {
    return msg.errProductRequired;
  }
  if (!product.trackBatches) {
    return msg.batchTrackingDisabledWarning;
  }

  const trimmedBatch = draft.batchNumber.trim();
  if (
    trimmedBatch.length < 2 ||
    trimmedBatch.length > 80 ||
    !BATCH_NUMBER_REGEX.test(trimmedBatch)
  ) {
    return msg.errBatchNumber;
  }

  const qtyText = draft.initialQty.trim();
  let qtyDecimal;
  try {
    qtyDecimal = toDecimal(qtyText);
  } catch {
    return msg.errInvalidQty;
  }

  if (!qtyDecimal.isFinite() || qtyDecimal.lte(0)) {
    return msg.errInvalidQty;
  }
  if (qtyDecimal.decimalPlaces() > 3) {
    return msg.errMaxDecimals;
  }
  if (!product.allowDecimalQty && !qtyDecimal.isInteger()) {
    return msg.errPackagedInteger;
  }

  const costText = draft.costPrice.trim();
  if (!MONEY_REGEX.test(costText)) {
    return msg.errInvalidCost;
  }

  if (draft.receivedDate) {
    if (!DATE_REGEX.test(draft.receivedDate) || draft.receivedDate > todayStr) {
      return msg.errFutureReceivedDate;
    }
    if (draft.mfgDate && draft.receivedDate < draft.mfgDate) {
      return msg.errReceivedBeforeMfg;
    }
  }

  if (draft.expiryDate) {
    if (!DATE_REGEX.test(draft.expiryDate) || draft.expiryDate < todayStr) {
      return msg.errPastExpiry;
    }
    if (draft.mfgDate && draft.expiryDate < draft.mfgDate) {
      return msg.errExpiryBeforeMfg;
    }
  }

  return null;
}

export interface StockAdjustmentDraft {
  productId: string;
  batchId: string;
  movementType: 'MANUAL_ADJUSTMENT' | 'DAMAGE_WRITE_OFF' | 'EXPIRED_WRITE_OFF';
  quantityDelta: string;
  note: string;
}

export interface AdjustmentPreview {
  valid: boolean;
  isNonSellableTarget: boolean;
  deltaFormatted: string;
  productBefore: string;
  productAfter: string;
  batchBefore: string | null;
  batchAfter: string | null;
}

export function computeAdjustmentPreview(
  product: AdminProductDto | null,
  targetBatch: ProductBatchDto | null,
  rawDelta: string,
): AdjustmentPreview {
  if (!product) {
    return {
      valid: false,
      isNonSellableTarget: false,
      deltaFormatted: '0',
      productBefore: '0',
      productAfter: '0',
      batchBefore: null,
      batchAfter: null,
    };
  }

  const allowDec = product.allowDecimalQty;
  const currentProductStock = toDecimal(product.stockQty);
  const batchCurrent = targetBatch ? toDecimal(targetBatch.remainingQty) : null;
  const nonSellableTarget =
    targetBatch !== null &&
    (targetBatch.status === 'QUARANTINED' ||
      targetBatch.status === 'EXPIRED' ||
      targetBatch.isExpired);

  try {
    const trimmed = rawDelta.trim();
    if (!trimmed) {
      throw new Error('empty');
    }
    const delta = toDecimal(trimmed);
    if (!delta.isFinite() || delta.isZero()) {
      throw new Error('zero');
    }

    const projectedBatch = batchCurrent ? batchCurrent.plus(delta) : null;
    const projectedProduct = nonSellableTarget
      ? currentProductStock
      : currentProductStock.plus(delta);

    return {
      valid: true,
      isNonSellableTarget: nonSellableTarget,
      deltaFormatted: formatSignedQuantityDelta(delta, allowDec),
      productBefore: formatProductQuantity(currentProductStock, allowDec),
      productAfter: formatProductQuantity(projectedProduct, allowDec),
      batchBefore: batchCurrent ? formatProductQuantity(batchCurrent, allowDec) : null,
      batchAfter: projectedBatch ? formatProductQuantity(projectedBatch, allowDec) : null,
    };
  } catch {
    return {
      valid: false,
      isNonSellableTarget: nonSellableTarget,
      deltaFormatted: formatProductQuantity(0, allowDec),
      productBefore: formatProductQuantity(currentProductStock, allowDec),
      productAfter: formatProductQuantity(currentProductStock, allowDec),
      batchBefore: batchCurrent ? formatProductQuantity(batchCurrent, allowDec) : null,
      batchAfter: batchCurrent ? formatProductQuantity(batchCurrent, allowDec) : null,
    };
  }
}

export function validateStockAdjustmentDraft(
  draft: StockAdjustmentDraft,
  product: AdminProductDto | null,
  targetBatch: ProductBatchDto | null,
  msg: InventoryMessages,
): string | null {
  if (!draft.productId || !product) {
    return msg.errProductRequired;
  }

  if (product.trackBatches) {
    if (!draft.batchId || !targetBatch) {
      return msg.errBatchRequired;
    }
  }

  let deltaDecimal;
  try {
    deltaDecimal = toDecimal(draft.quantityDelta.trim());
  } catch {
    return msg.errInvalidDelta;
  }

  if (!deltaDecimal.isFinite() || deltaDecimal.isZero()) {
    return msg.errInvalidDelta;
  }
  if (deltaDecimal.decimalPlaces() > 3) {
    return msg.errMaxDecimals;
  }
  if (!product.allowDecimalQty && !deltaDecimal.isInteger()) {
    return msg.errPackagedInteger;
  }

  if (
    (draft.movementType === 'DAMAGE_WRITE_OFF' || draft.movementType === 'EXPIRED_WRITE_OFF') &&
    deltaDecimal.gt(0)
  ) {
    return msg.errWriteOffNegative;
  }

  if (targetBatch) {
    if (deltaDecimal.gt(0) && (targetBatch.status === 'EXPIRED' || targetBatch.isExpired)) {
      return msg.errExpiredPositiveBlocked;
    }
    if (toDecimal(targetBatch.remainingQty).plus(deltaDecimal).lt(0)) {
      return msg.errInsufficientPreview;
    }
  } else if (toDecimal(product.stockQty).plus(deltaDecimal).lt(0)) {
    return msg.errInsufficientPreview;
  }

  if (draft.note.trim().length < 3) {
    return msg.errReasonLength;
  }

  return null;
}

export function getAllowedBatchStatusActions(batch: ProductBatchDto): {
  canActivate: boolean;
  canQuarantine: boolean;
  canExpire: boolean;
} {
  // Terminal EXPIRED batches or overdue batches cannot be reactivated or quarantined
  if (batch.status === 'EXPIRED') {
    return { canActivate: false, canQuarantine: false, canExpire: false };
  }
  if (batch.isExpired) {
    return { canActivate: false, canQuarantine: false, canExpire: true };
  }
  if (batch.status === 'ACTIVE') {
    return { canActivate: false, canQuarantine: true, canExpire: true };
  }
  if (batch.status === 'QUARANTINED') {
    return { canActivate: true, canQuarantine: false, canExpire: true };
  }
  // DEPLETED: allow quarantine or expire if needed, cannot mark active while remainingQty is 0
  return { canActivate: false, canQuarantine: true, canExpire: true };
}

export interface BatchListFilters {
  page: number;
  limit: number;
  productId?: string;
  status?: BatchStatus | '';
  expiringWithinDays?: string;
}

export function buildBatchesQueryString(filters: BatchListFilters): string {
  const params = new URLSearchParams();
  params.set('page', String(filters.page));
  params.set('limit', String(filters.limit));
  if (filters.productId) params.set('productId', filters.productId);
  if (filters.status) params.set('status', filters.status);
  if (filters.expiringWithinDays !== undefined && filters.expiringWithinDays !== '') {
    params.set('expiringWithinDays', filters.expiringWithinDays);
  }
  return params.toString();
}

export interface MovementListFilters {
  page: number;
  limit: number;
  productId?: string;
  batchId?: string;
  movementType?: InventoryMovementType | '';
  referenceType?: 'ONLINE_ORDER' | 'POS_SALE' | 'BATCH_INTAKE' | 'ADMIN_ADJUSTMENT' | '';
}

export function buildMovementsQueryString(filters: MovementListFilters): string {
  const params = new URLSearchParams();
  params.set('page', String(filters.page));
  params.set('limit', String(filters.limit));
  if (filters.productId) params.set('productId', filters.productId);
  if (filters.batchId) params.set('batchId', filters.batchId);
  if (filters.movementType) params.set('movementType', filters.movementType);
  if (filters.referenceType) params.set('referenceType', filters.referenceType);
  return params.toString();
}

export function getMovementTypeLabel(
  movementType: InventoryMovementType,
  msg: InventoryMessages,
): string {
  switch (movementType) {
    case 'OPENING_STOCK':
      return msg.movementOPENING_STOCK;
    case 'PURCHASE_RESTOCK':
      return msg.movementPURCHASE_RESTOCK;
    case 'ONLINE_ORDER_DEDUCTION':
      return msg.movementONLINE_ORDER_DEDUCTION;
    case 'ONLINE_ORDER_CANCEL_RESTORE':
      return msg.movementONLINE_ORDER_CANCEL_RESTORE;
    case 'POS_SALE_DEDUCTION':
      return msg.movementPOS_SALE_DEDUCTION;
    case 'POS_VOID_RESTORE':
      return msg.movementPOS_VOID_RESTORE;
    case 'POS_RETURN_RESTORE':
      return msg.movementPOS_RETURN_RESTORE;
    case 'POS_RETURN_DAMAGED':
      return msg.movementPOS_RETURN_DAMAGED;
    case 'POS_RETURN_EXPIRED':
      return msg.movementPOS_RETURN_EXPIRED;
    case 'POS_RETURN_QUARANTINE':
      return msg.movementPOS_RETURN_QUARANTINE;
    case 'EXPIRED_WRITE_OFF':
      return msg.movementEXPIRED_WRITE_OFF;
    case 'DAMAGE_WRITE_OFF':
      return msg.movementDAMAGE_WRITE_OFF;
    case 'MANUAL_ADJUSTMENT':
      return msg.movementMANUAL_ADJUSTMENT;
  }
}

export function getBatchStatusLabel(status: BatchStatus, msg: InventoryMessages): string {
  switch (status) {
    case 'ACTIVE':
      return msg.statusACTIVE;
    case 'DEPLETED':
      return msg.statusDEPLETED;
    case 'EXPIRED':
      return msg.statusEXPIRED;
    case 'QUARANTINED':
      return msg.statusQUARANTINED;
  }
}

export function getReferenceTypeLabel(
  referenceType: 'ONLINE_ORDER' | 'POS_SALE' | 'POS_RETURN' | 'BATCH_INTAKE' | 'ADMIN_ADJUSTMENT',
  msg: InventoryMessages,
): string {
  switch (referenceType) {
    case 'ONLINE_ORDER':
      return msg.refONLINE_ORDER;
    case 'POS_SALE':
      return msg.refPOS_SALE;
    case 'POS_RETURN':
      return msg.refPOS_RETURN;
    case 'BATCH_INTAKE':
      return msg.refBATCH_INTAKE;
    case 'ADMIN_ADJUSTMENT':
      return msg.refADMIN_ADJUSTMENT;
  }
}

export function formatApiErrorMessage(
  error: { code?: string; message?: string; details?: unknown } | undefined,
  fallback: string,
): string {
  if (!error) return fallback;
  if (
    Array.isArray(error.details) &&
    error.details.length > 0 &&
    typeof error.details[0] === 'object' &&
    error.details[0] !== null &&
    'message' in error.details[0]
  ) {
    return String((error.details[0] as { message: unknown }).message);
  }
  return error.message ?? fallback;
}

export async function submitBatchIntake(
  authFetch: AuthFetchFn,
  draft: BatchIntakeDraft,
  product: AdminProductDto | null,
  msg: InventoryMessages,
  todayStr = getTodayIsoDate(),
): Promise<{ ok: true; batch: ProductBatchDto } | { ok: false; error: string }> {
  const validationError = validateBatchIntakeDraft(draft, product, msg, todayStr);
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const payload = {
    productId: draft.productId,
    batchNumber: draft.batchNumber.trim(),
    movementType: draft.movementType,
    initialQty: draft.initialQty.trim(),
    ...(draft.receivedDate ? { receivedDate: draft.receivedDate } : {}),
    ...(draft.mfgDate ? { mfgDate: draft.mfgDate } : {}),
    ...(draft.expiryDate ? { expiryDate: draft.expiryDate } : {}),
    costPrice: draft.costPrice.trim(),
    ...(draft.supplierName.trim() ? { supplierName: draft.supplierName.trim() } : {}),
    ...(draft.note.trim() ? { note: draft.note.trim() } : {}),
  };

  const { body } = await authFetch<{ batch: ProductBatchDto }>('/admin/inventory/batches', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  if (!body.success || !body.data?.batch) {
    return { ok: false, error: formatApiErrorMessage(body.error, msg.errServerGeneric) };
  }

  return { ok: true, batch: body.data.batch };
}

export async function submitStockAdjustment(
  authFetch: AuthFetchFn,
  draft: StockAdjustmentDraft,
  product: AdminProductDto | null,
  targetBatch: ProductBatchDto | null,
  msg: InventoryMessages,
): Promise<{ ok: true; movement: InventoryMovementDto } | { ok: false; error: string }> {
  const validationError = validateStockAdjustmentDraft(draft, product, targetBatch, msg);
  if (validationError) {
    return { ok: false, error: validationError };
  }

  const payload = {
    productId: draft.productId,
    ...(product?.trackBatches && draft.batchId ? { batchId: draft.batchId } : {}),
    movementType: draft.movementType,
    quantityDelta: draft.quantityDelta.trim(),
    note: draft.note.trim(),
  };

  const { body } = await authFetch<{ movement: InventoryMovementDto }>('/admin/inventory/adjust', {
    method: 'POST',
    body: JSON.stringify(payload),
  });

  if (!body.success || !body.data?.movement) {
    return { ok: false, error: formatApiErrorMessage(body.error, msg.errServerGeneric) };
  }

  return { ok: true, movement: body.data.movement };
}

export async function submitBatchStatusUpdate(
  authFetch: AuthFetchFn,
  batch: ProductBatchDto,
  targetStatus: 'ACTIVE' | 'QUARANTINED' | 'EXPIRED',
  note: string,
  msg: InventoryMessages,
): Promise<{ ok: true; batch: ProductBatchDto } | { ok: false; error: string }> {
  const allowed = getAllowedBatchStatusActions(batch);
  const permitted =
    (targetStatus === 'ACTIVE' && allowed.canActivate) ||
    (targetStatus === 'QUARANTINED' && allowed.canQuarantine) ||
    (targetStatus === 'EXPIRED' && allowed.canExpire);

  if (!permitted) {
    return { ok: false, error: msg.expiredReactivateBlockedTitle };
  }

  const { body } = await authFetch<{ batch: ProductBatchDto }>(
    `/admin/inventory/batches/${batch.id}/status`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: targetStatus,
        ...(note.trim() ? { note: note.trim() } : {}),
      }),
    },
  );

  if (!body.success || !body.data?.batch) {
    return { ok: false, error: formatApiErrorMessage(body.error, msg.errServerGeneric) };
  }

  return { ok: true, batch: body.data.batch };
}
