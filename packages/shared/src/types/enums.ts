export const SUPPORTED_LOCALES = ['en', 'ta'] as const;
export type AppLocale = (typeof SUPPORTED_LOCALES)[number];

export const USER_ROLES = ['CUSTOMER', 'BILLING_STAFF', 'ADMIN'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const PRODUCT_TYPES = ['PACKAGED', 'LOOSE_WEIGHT'] as const;
export type ProductType = (typeof PRODUCT_TYPES)[number];

export const UNIT_TYPES = ['PCS', 'PACK', 'KG', 'GRAM', 'LITRE', 'ML'] as const;
export type UnitType = (typeof UNIT_TYPES)[number];

export const PRODUCT_STATUSES = ['DRAFT', 'PUBLISHED', 'ARCHIVED'] as const;
export type ProductStatus = (typeof PRODUCT_STATUSES)[number];

export const GST_SLABS = [0, 5, 12, 18, 28] as const;
export type GstSlab = (typeof GST_SLABS)[number];

export const BATCH_STATUSES = ['ACTIVE', 'DEPLETED', 'EXPIRED', 'QUARANTINED'] as const;
export type BatchStatus = (typeof BATCH_STATUSES)[number];

export const FULFILLMENT_TYPES = ['HOME_DELIVERY', 'STORE_PICKUP'] as const;
export type FulfillmentType = (typeof FULFILLMENT_TYPES)[number];

export const PAYMENT_METHODS = [
  'COD',
  'PAY_AT_STORE',
  'CASH',
  'CARD',
  'UPI',
  'SPLIT',
  'RAZORPAY',
] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export const PAYMENT_STATUSES = ['PENDING', 'AUTHORIZED', 'PAID', 'FAILED', 'REFUNDED'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const ORDER_STATUSES = [
  'PENDING',
  'CONFIRMED',
  'PACKING',
  'OUT_FOR_DELIVERY',
  'DELIVERED',
  'CANCELLED',
  'REFUNDED',
] as const;
export type OrderStatus = (typeof ORDER_STATUSES)[number];

export const POS_SALE_STATUSES = ['COMPLETED', 'VOIDED', 'REFUNDED'] as const;
export type PosSaleStatus = (typeof POS_SALE_STATUSES)[number];

export const POS_SHIFT_STATUSES = ['OPEN', 'CLOSED'] as const;
export type PosShiftStatus = (typeof POS_SHIFT_STATUSES)[number];

export const DISCOUNT_TYPES = ['NONE', 'FLAT', 'PERCENT'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

export const POS_PAYMENT_METHODS = ['CASH', 'CARD', 'UPI', 'SPLIT'] as const;
export type PosPaymentMethod = (typeof POS_PAYMENT_METHODS)[number];

export const POS_SETTLEMENT_PAYMENT_METHODS = ['CASH', 'CARD', 'UPI'] as const;
export type PosSettlementPaymentMethod = (typeof POS_SETTLEMENT_PAYMENT_METHODS)[number];

export const POS_CASH_MOVEMENT_TYPES = ['CASH_IN', 'CASH_OUT'] as const;
export type PosCashMovementType = (typeof POS_CASH_MOVEMENT_TYPES)[number];

export const POS_HELD_BILL_STATUSES = ['HELD', 'RESUMED', 'CANCELLED'] as const;
export type PosHeldBillStatus = (typeof POS_HELD_BILL_STATUSES)[number];

export const POS_RETURN_DISPOSITIONS = ['SELLABLE', 'DAMAGED', 'EXPIRED', 'QUARANTINED'] as const;
export type PosReturnDisposition = (typeof POS_RETURN_DISPOSITIONS)[number];

export const POS_RETURN_STATUSES = ['COMPLETED'] as const;
export type PosReturnStatus = (typeof POS_RETURN_STATUSES)[number];

export const POS_REFUND_STATUSES = ['PENDING', 'COMPLETED', 'FAILED'] as const;
export type PosRefundStatus = (typeof POS_REFUND_STATUSES)[number];

export const INVENTORY_MOVEMENT_TYPES = [
  'OPENING_STOCK',
  'PURCHASE_RESTOCK',
  'ONLINE_ORDER_DEDUCTION',
  'ONLINE_ORDER_CANCEL_RESTORE',
  'POS_SALE_DEDUCTION',
  'POS_VOID_RESTORE',
  'POS_RETURN_RESTORE',
  'POS_RETURN_DAMAGED',
  'POS_RETURN_EXPIRED',
  'POS_RETURN_QUARANTINE',
  'EXPIRED_WRITE_OFF',
  'DAMAGE_WRITE_OFF',
  'MANUAL_ADJUSTMENT',
] as const;
export type InventoryMovementType = (typeof INVENTORY_MOVEMENT_TYPES)[number];
