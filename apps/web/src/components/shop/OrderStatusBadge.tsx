import type { OrderStatus, PaymentMethod, PaymentStatus } from '@grand-market/shared';
import { formatOrderStatusLabel, type OrderMessages } from '@/lib/checkout-helpers';

export function getOrderStatusPillClass(status: OrderStatus): string {
  switch (status) {
    case 'DELIVERED':
      return 'border-emerald-200 bg-emerald-100 text-emerald-900';
    case 'OUT_FOR_DELIVERY':
    case 'PACKING':
    case 'CONFIRMED':
      return 'border-sky-200 bg-sky-50 text-sky-900';
    case 'CANCELLED':
    case 'REFUNDED':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    case 'PENDING':
    default:
      return 'border-amber-200 bg-amber-50 text-amber-900';
  }
}

export function getPaymentStatusLabel(status: PaymentStatus, orderMsg: OrderMessages): string {
  switch (status) {
    case 'PAID':
      return orderMsg.paymentStatusPaid;
    case 'AUTHORIZED':
      return orderMsg.paymentStatusAuthorized;
    case 'FAILED':
      return orderMsg.paymentStatusFailed;
    case 'REFUNDED':
      return orderMsg.paymentStatusRefunded;
    case 'PENDING':
    default:
      return orderMsg.paymentStatusPending;
  }
}

export function getPaymentMethodLabel(method: PaymentMethod, orderMsg: OrderMessages): string {
  switch (method) {
    case 'PAY_AT_STORE':
      return orderMsg.paymentMethodPayAtStore;
    case 'RAZORPAY':
      return orderMsg.paymentMethodRazorpay;
    case 'COD':
    default:
      return orderMsg.paymentMethodCod;
  }
}

export function OrderStatusBadge({
  status,
  orderMsg,
}: {
  status: OrderStatus;
  orderMsg: OrderMessages;
}) {
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-bold ${getOrderStatusPillClass(status)}`}
    >
      {formatOrderStatusLabel(status, orderMsg)}
    </span>
  );
}
