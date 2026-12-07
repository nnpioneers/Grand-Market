import type {
  DiscountType,
  PaymentStatus,
  PosCashMovementType,
  PosHeldBillStatus,
  PosPaymentMethod,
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
  | 'pos:receipt:reprint';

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
  itemCount: number;
  createdAt: string;
}

export interface PosSaleDto extends PosSaleSummaryDto {
  items: PosSaleItemDto[];
  statusHistory?: PosSaleStatusHistoryDto[];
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
