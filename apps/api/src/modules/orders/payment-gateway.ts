import { PaymentGateway, PaymentMethod, PaymentStatus, Prisma } from '@prisma/client';
import { AppError } from '../../utils/app-error';

export interface InitializeOrderPaymentInput {
  orderId: string;
  orderNumber: string;
  amount: string;
  currency: string;
  fulfillmentType: 'HOME_DELIVERY' | 'STORE_PICKUP';
}

export interface InitializedPaymentResult {
  gateway: PaymentGateway;
  status: PaymentStatus;
  gatewayOrderId?: string;
  rawPayload?: Prisma.InputJsonValue;
}

export interface PaymentGatewayAdapter {
  readonly method: PaymentMethod;
  readonly gateway: PaymentGateway;
  initializeOnlineOrderPayment(
    input: InitializeOrderPaymentInput,
  ): Promise<InitializedPaymentResult>;
  verifyWebhookSignature?(rawBody: string, signature: string): boolean;
}

class CodPaymentAdapter implements PaymentGatewayAdapter {
  public readonly method = PaymentMethod.COD;
  public readonly gateway = PaymentGateway.MANUAL_COD;

  public async initializeOnlineOrderPayment(
    input: InitializeOrderPaymentInput,
  ): Promise<InitializedPaymentResult> {
    if (input.fulfillmentType !== 'HOME_DELIVERY') {
      throw new AppError(
        400,
        'INVALID_PAYMENT_METHOD',
        'Cash on Delivery is only supported for Home Delivery orders',
      );
    }

    return {
      gateway: this.gateway,
      status: PaymentStatus.PENDING,
      rawPayload: {
        mode: 'COD',
        initializedAtOrderPlacement: true,
      },
    };
  }
}

class StorePickupPaymentAdapter implements PaymentGatewayAdapter {
  public readonly method = PaymentMethod.PAY_AT_STORE;
  public readonly gateway = PaymentGateway.MANUAL_STORE;

  public async initializeOnlineOrderPayment(
    input: InitializeOrderPaymentInput,
  ): Promise<InitializedPaymentResult> {
    if (input.fulfillmentType !== 'STORE_PICKUP') {
      throw new AppError(
        400,
        'INVALID_PAYMENT_METHOD',
        'Pay at Store is only supported for Store Pickup orders',
      );
    }

    return {
      gateway: this.gateway,
      status: PaymentStatus.PENDING,
      rawPayload: {
        mode: 'PAY_AT_STORE',
        initializedAtOrderPlacement: true,
      },
    };
  }
}

class RazorpayFutureAdapter implements PaymentGatewayAdapter {
  public readonly method = PaymentMethod.RAZORPAY;
  public readonly gateway = PaymentGateway.RAZORPAY;

  public async initializeOnlineOrderPayment(): Promise<InitializedPaymentResult> {
    throw new AppError(
      501,
      'PAYMENT_GATEWAY_NOT_CONFIGURED',
      'Online Razorpay payments are not enabled yet. Verified webhook integration is pending; please use COD or Pay at Store.',
    );
  }

  public verifyWebhookSignature(): boolean {
    // Signature verification using RAZORPAY_WEBHOOK_SECRET will be enabled in the payments milestone.
    return false;
  }
}

export class PaymentGatewayRegistry {
  private readonly adapters: Map<PaymentMethod, PaymentGatewayAdapter>;

  constructor() {
    const list: PaymentGatewayAdapter[] = [
      new CodPaymentAdapter(),
      new StorePickupPaymentAdapter(),
      new RazorpayFutureAdapter(),
    ];
    this.adapters = new Map(list.map((adapter) => [adapter.method, adapter]));
  }

  public getAdapter(method: PaymentMethod): PaymentGatewayAdapter {
    const adapter = this.adapters.get(method);
    if (!adapter) {
      throw new AppError(
        400,
        'UNSUPPORTED_PAYMENT_METHOD',
        `Payment method "${method}" is not supported for online checkout`,
      );
    }
    return adapter;
  }
}

/**
 * Ensures consistent payment status transition when cancelling an order:
 * - Already settled PAID orders become REFUNDED.
 * - Unpaid PENDING/AUTHORIZED orders transition to FAILED/voided.
 */
export function resolvePaymentStatusOnCancellation(current: PaymentStatus): PaymentStatus {
  if (current === PaymentStatus.PAID || current === PaymentStatus.REFUNDED) {
    return PaymentStatus.REFUNDED;
  }
  return PaymentStatus.FAILED;
}
