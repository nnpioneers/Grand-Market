import type {
  BatchStatus,
  DiscountType,
  PaymentMethod,
  PaymentStatus,
  PosCashMovementType,
  PosHeldBillStatus,
  PosPaymentMethod,
  PosRefundStatus,
  PosReturnDisposition,
  PosReturnStatus,
  PosSaleStatus,
  PosShiftStatus,
  ProductType,
  UnitType,
  UserRole,
} from './enums';
import type { LineTaxBreakdown } from '../utils/money';

export type PosPermission =
  | 'pos:session:read'
  | 'pos:catalog:read'
  | 'pos:billing:preview'
  | 'pos:billing:create'
  | 'pos:billing:discount'
  | 'pos:billing:discount:override'
  | 'pos:billing:history:own'
  | 'pos:billing:history:all'
  | 'pos:shift:manage'
  | 'pos:shift:read:all'
  | 'pos:cash_movement:manage'
  | 'pos:held:manage'
  | 'pos:receipt:reprint'
  | 'pos:return:read'
  | 'pos:return:create'
  | 'pos:return:read:all'
  | 'pos:return:create:any_cashier'
  | 'pos:refund:override'
  | 'pos:bill:void';

export interface PosCashMovementDto {
  id: string;
  shiftId: string;
  type: PosCashMovementType;
  amount: string;
  reason: string;
  actorUserId: string;
  actorName: string | null;
  createdAt: string;
}

export interface PosShiftSummaryDto {
  id: string;
  cashierId: string;
  cashierName: string | null;
  counterName: string;
  openingCash: string;
  cashSalesTotal: string;
  nonCashSalesTotal: string;
  cashInTotal: string;
  cashOutTotal: string;
  refundsTotal: string;
  currentExpectedCash: string;
  expectedCash: string | null;
  countedCash: string | null;
  variance: string | null;
  closingNote: string | null;
  status: PosShiftStatus;
  heldBillsCount: number;
  salesCount: number;
  openedAt: string;
  closedAt: string | null;
}

export interface PosShiftDetailDto extends PosShiftSummaryDto {
  movements: PosCashMovementDto[];
}

export interface PosOpenShiftRequestDto {
  counterName?: string;
  openingCash: string;
}

export interface PosCashMovementRequestDto {
  type: PosCashMovementType;
  amount: string;
  reason: string;
}

export interface PosCloseShiftRequestDto {
  countedCash: string;
  closingNote?: string;
}

export interface PosStoreSummaryDto {
  storeNameEn: string;
  storeNameTa: string;
  address: string;
  phone: string;
  gstin: string | null;
  currencyCode: string;
  currencySymbol: string;
  isStoreOpen: boolean;
  receiptHeader: string | null;
  receiptFooter: string | null;
  maxPosStaffDiscountPercent: string;
  maxPosDiscountPercent: string;
}

export interface PosStaffSessionDto {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  role: Extract<UserRole, 'BILLING_STAFF' | 'ADMIN'>;
  isActive: boolean;
  employeeProfile: {
    employeeCode: string;
    designation: string;
    assignedCounter: string | null;
  } | null;
  activeShift: PosShiftSummaryDto | null;
  store: PosStoreSummaryDto;
  permissions: PosPermission[];
}

export interface PosProductLookupDto {
  id: string;
  sku: string;
  barcode: string | null;
  slug: string;
  nameEn: string;
  nameTa: string;
  brand: string | null;
  productType: ProductType;
  unitType: UnitType;
  unitLabel: string;
  allowDecimalQty: boolean;
  minOrderQty: string;
  qtyStep: string;
  mrp: string;
  sellingPrice: string;
  gstRatePercent: string;
  isTaxInclusive: boolean;
  stockQty: string;
  inStock: boolean;
  category: {
    id: string;
    slug: string;
    nameEn: string;
    nameTa: string;
  };
}

export interface PosBillDiscountInputDto {
  type: DiscountType;
  value: string;
}

export interface PosBillItemInputDto {
  productId: string;
  quantity: string;
  unitType?: UnitType;
  discountAmount?: string;
}

export interface PosBillPreviewRequestDto {
  items: PosBillItemInputDto[];
  discount?: PosBillDiscountInputDto;
  paymentMethod?: PosPaymentMethod;
  cashReceived?: string;
}

export interface PosCreateBillRequestDto {
  idempotencyKey: string;
  shiftId?: string;
  heldBillId?: string;
  customerId?: string | null;
  items: PosBillItemInputDto[];
  discount?: PosBillDiscountInputDto;
  paymentMethod: PosPaymentMethod;
  cashReceived?: string;
}

export interface PosBillPreviewLineDto {
  productId: string;
  sku: string;
  barcode: string | null;
  nameEn: string;
  nameTa: string;
  unitType: UnitType;
  unitLabel: string;
  allowDecimalQty: boolean;
  quantity: string;
  unitPrice: string;
  availableStockQty: string;
  hasStockConflict: boolean;
  isTaxInclusive: boolean;
  gstRatePercent: string;
  pricing: LineTaxBreakdown;
}

export interface PosBillSummaryDto {
  itemCount: number;
  subtotal: string;
  lineDiscountAmount: string;
  billDiscountType: DiscountType;
  billDiscountValue: string;
  billDiscountAmount: string;
  totalDiscountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  roundOff: string;
  totalAmount: string;
  paymentMethod: PosPaymentMethod;
  paymentStatus: PaymentStatus;
  cashReceived: string | null;
  changeDue: string | null;
  isCashSufficient: boolean;
  hasBlockingStockIssues: boolean;
}

export interface PosBillPreviewDto {
  lines: PosBillPreviewLineDto[];
  summary: PosBillSummaryDto;
}

export interface PosSaleItemDto {
  id: string;
  productId: string;
  barcodeSnapshot: string | null;
  nameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  isTaxInclusive: boolean;
  gstRatePercent: string;
  baseAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  lineTotal: string;
}

export interface PosSaleStatusHistoryDto {
  id: string;
  fromStatus: PosSaleStatus | null;
  toStatus: PosSaleStatus;
  changedByUserId: string | null;
  changedByName: string | null;
  note: string | null;
  createdAt: string;
}

export interface PosSaleSummaryDto {
  id: string;
  invoiceNumber: string;
  shiftId: string;
  counterName: string | null;
  cashierId: string;
  cashierName: string | null;
  customerId: string | null;
  subtotal: string;
  discountType: DiscountType;
  discountValue: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  roundOff: string;
  totalAmount: string;
  paymentMethod: PosPaymentMethod;
  paymentStatus: PaymentStatus;
  cashReceived: string | null;
  changeGiven: string | null;
  status: PosSaleStatus;
  voidReason?: string | null;
  voidedAt?: string | null;
  voidedByUserId?: string | null;
  itemCount: number;
  createdAt: string;
}

export interface PosSaleDto extends PosSaleSummaryDto {
  items: PosSaleItemDto[];
  statusHistory?: PosSaleStatusHistoryDto[];
}

export interface PosReturnBatchTraceDto {
  batchId: string;
  batchNumber: string;
  expiryDate: string | null;
  batchStatus: BatchStatus;
  allocatedQty: string;
  returnedQty: string;
  remainingAllocatedQty: string;
}

export interface PosSaleReturnItemEligibilityDto {
  posSaleItemId: string;
  productId: string;
  barcodeSnapshot: string | null;
  nameSnapshot: string;
  unitSnapshot: string;
  allowDecimalQty: boolean;
  trackBatches: boolean;
  unitPrice: string;
  purchasedQty: string;
  returnedQty: string;
  remainingQty: string;
  netPaidTotal: string;
  previouslyRefundedAmount: string;
  remainingRefundableAmount: string;
  gstRatePercent: string;
  isTaxInclusive: boolean;
  batchTraces: PosReturnBatchTraceDto[];
}

export interface PosRefundDto {
  id: string;
  refundNumber: string;
  posSaleId: string;
  invoiceNumber?: string | null;
  posReturnId: string | null;
  returnNumber?: string | null;
  shiftId: string | null;
  processedByUserId: string;
  processedByName: string | null;
  method: PaymentMethod;
  amount: string;
  status: PosRefundStatus;
  reason: string;
  gatewayReference: string | null;
  adminOverrideUsed: boolean;
  processedAt: string | null;
  createdAt: string;
}

export interface PosReturnBatchAllocationDto {
  id: string;
  originalBatchId: string | null;
  originalBatchNumber: string | null;
  quarantineBatchId: string | null;
  quarantineBatchNumber: string | null;
  quantity: string;
  disposition: PosReturnDisposition;
}

export interface PosReturnItemDto {
  id: string;
  posSaleItemId: string;
  productId: string;
  nameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  baseAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  lineRefundTotal: string;
  disposition: PosReturnDisposition;
  dispositionNote: string | null;
  restoredQty: string;
  nonSellableQty: string;
  batchAllocations?: PosReturnBatchAllocationDto[];
}

export interface PosReturnSummaryDto {
  id: string;
  returnNumber: string;
  posSaleId: string;
  invoiceNumber: string;
  shiftId: string | null;
  processedByUserId: string;
  processedByName: string | null;
  reason: string;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  totalRefundAmount: string;
  status: PosReturnStatus;
  itemCount: number;
  refund: PosRefundDto | null;
  createdAt: string;
}

export interface PosReturnDto extends PosReturnSummaryDto {
  items: PosReturnItemDto[];
  originalPaymentMethod: PosPaymentMethod;
  originalPaymentStatus: PaymentStatus;
  store?: PosStoreSummaryDto;
}

export interface PosBillEligibilityDto {
  sale: PosSaleDto;
  isEligibleForReturn: boolean;
  isEligibleForVoid: boolean;
  returnIneligibilityReason: string | null;
  voidIneligibilityReason: string | null;
  totalRefundedAmount: string;
  totalPendingRefundAmount: string;
  remainingRefundableAmount: string;
  items: PosSaleReturnItemEligibilityDto[];
  previousReturns: PosReturnSummaryDto[];
  refunds: PosRefundDto[];
}

export interface PosReturnItemInputDto {
  posSaleItemId: string;
  quantity: string;
  disposition: PosReturnDisposition;
  dispositionNote?: string;
}

export interface PosReturnPreviewRequestDto {
  items: PosReturnItemInputDto[];
  refundMethod?: Extract<PosPaymentMethod, 'CASH' | 'CARD' | 'UPI'>;
  adminOverride?: boolean;
}

export interface PosCreateReturnRequestDto {
  idempotencyKey: string;
  items: PosReturnItemInputDto[];
  reason: string;
  refundMethod?: Extract<PosPaymentMethod, 'CASH' | 'CARD' | 'UPI'>;
  adminOverride?: boolean;
  confirmed: boolean;
}

export interface PosReturnPreviewLineDto {
  posSaleItemId: string;
  productId: string;
  nameSnapshot: string;
  unitSnapshot: string;
  quantity: string;
  unitPrice: string;
  discountAmount: string;
  baseAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  lineRefundTotal: string;
  disposition: PosReturnDisposition;
  restoredQty: string;
  nonSellableQty: string;
  hasExpiryWarning: boolean;
}

export interface PosReturnPreviewDto {
  posSaleId: string;
  invoiceNumber: string;
  lines: PosReturnPreviewLineDto[];
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  totalRefundAmount: string;
  remainingRefundableBefore: string;
  remainingRefundableAfter: string;
  refundMethod: Extract<PosPaymentMethod, 'CASH' | 'CARD' | 'UPI'>;
  expectedRefundStatus: PosRefundStatus;
  requiresAdminOverride: boolean;
  nonSellableCount: number;
}

export interface PosVoidBillRequestDto {
  reason: string;
}

export interface PosVoidBillResponseDto {
  bill: PosSaleDto;
  refund: PosRefundDto | null;
}

export interface PosHeldBillDto {
  id: string;
  holdNumber: string;
  shiftId: string;
  counterName: string | null;
  cashierId: string;
  cashierName: string | null;
  customerId: string | null;
  label: string | null;
  items: PosBillItemInputDto[];
  discount: PosBillDiscountInputDto;
  status: PosHeldBillStatus;
  version: number;
  cancelReason: string | null;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
  resumedAt: string | null;
  cancelledAt: string | null;
}

export interface PosCreateHeldBillRequestDto {
  label?: string | null;
  customerId?: string | null;
  items: PosBillItemInputDto[];
  discount?: PosBillDiscountInputDto;
}

export interface PosUpdateHeldBillRequestDto {
  expectedVersion: number;
  label?: string | null;
  customerId?: string | null;
  items: PosBillItemInputDto[];
  discount?: PosBillDiscountInputDto;
}

export interface PosResumeHeldBillRequestDto {
  expectedVersion: number;
}

export interface PosCancelHeldBillRequestDto {
  expectedVersion?: number;
  reason: string;
}

export interface PosResumeHeldBillResponseDto {
  heldBill: PosHeldBillDto;
  preview: PosBillPreviewDto;
}

export interface PosReceiptDto {
  sale: PosSaleDto;
  store: PosStoreSummaryDto;
  printedAt: string;
}
