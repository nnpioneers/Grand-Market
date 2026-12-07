import type { PublicProductDto } from './catalog';
import type { FulfillmentType, OrderStatus, PaymentMethod, PaymentStatus } from './enums';
import type { LineTaxBreakdown } from '../utils/money';

export interface StorePublicConfigDto {
  storeNameEn: string;
  storeNameTa: string;
  address: string;
  phone: string;
  currencyCode: string;
  currencySymbol: string;
  deliveryEnabled: boolean;
  storePickupEnabled: boolean;
  defaultDeliveryFee: string;
  freeDeliveryThreshold: string;
  isStoreOpen: boolean;
}

export type CartItemAvailabilityStatus =
  'AVAILABLE' | 'OUT_OF_STOCK' | 'EXCEEDS_STOCK' | 'UNAVAILABLE';

export interface CartPricingSummaryDto {
  itemCount: number;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  itemsTotal: string;
  deliveryFee: string;
  freeDeliveryThreshold: string;
  amountToFreeDelivery: string;
  isFreeDeliveryUnlocked: boolean;
  totalAmount: string;
}

export interface CartItemDto {
  id: string;
  productId: string;
  quantity: string;
  product: PublicProductDto;
  linePricing: LineTaxBreakdown;
  availabilityStatus: CartItemAvailabilityStatus;
  availableStockQty: string;
}

export interface CartDto {
  id: string | null;
  items: CartItemDto[];
  hasBlockingIssues: boolean;
  pricing: CartPricingSummaryDto;
}

export interface ShippingAddressSnapshotDto {
  addressId?: string | null;
  label: string;
  recipientName: string;
  phone: string;
  line1: string;
  line2: string | null;
  landmark: string | null;
  city: string;
  state: string;
  postalCode: string;
}

export interface OnlineOrderItemDto {
  id: string;
  productId: string;
  productNameEnSnapshot: string;
  productNameTaSnapshot: string;
  skuSnapshot: string;
  unitLabelSnapshot: string;
  allowDecimalQty?: boolean;
  quantity: string;
  unitPrice: string;
  isTaxInclusive: boolean;
  gstRatePercent: string;
  baseAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  lineTotal: string;
}

export interface OrderStatusHistoryDto {
  id: string;
  fromStatus: OrderStatus | null;
  toStatus: OrderStatus;
  note: string | null;
  createdAt: string;
}

export interface OnlineOrderDto {
  id: string;
  orderNumber: string;
  customerId: string;
  fulfillmentType: FulfillmentType;
  shippingAddressSnapshot: ShippingAddressSnapshotDto | null;
  status: OrderStatus;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentStatus;
  subtotal: string;
  discountAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  taxAmount: string;
  deliveryFee: string;
  totalAmount: string;
  customerNote: string | null;
  placedAt: string;
  updatedAt: string;
  items?: OnlineOrderItemDto[];
  statusHistory?: OrderStatusHistoryDto[];
}
