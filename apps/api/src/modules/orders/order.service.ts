import crypto from 'node:crypto';
import {
  FulfillmentType,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Prisma,
  ProductStatus,
  UserRole,
} from '@prisma/client';
import {
  calculateOrderSummary,
  toMoneyString,
  toQtyString,
  type OnlineOrderDto,
  type PaginatedResultDto,
  type ShippingAddressSnapshotDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { InventoryService } from '../inventory/inventory.service';
import { StoreService } from '../store/store.service';
import { PaymentGatewayRegistry, resolvePaymentStatusOnCancellation } from './payment-gateway';

const ORDER_LIST_INCLUDE = {
  items: {
    orderBy: { id: 'asc' },
    include: {
      product: { select: { allowDecimalQty: true } },
    },
  },
  statusHistory: {
    orderBy: { createdAt: 'asc' },
  },
} satisfies Prisma.OnlineOrderInclude;

type OrderWithDetails = Prisma.OnlineOrderGetPayload<{
  include: typeof ORDER_LIST_INCLUDE;
}>;

const CANCELLABLE_ORDER_STATUSES = new Set<OrderStatus>([
  OrderStatus.PENDING,
  OrderStatus.CONFIRMED,
]);

function generateOrderNumber(): string {
  const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const randomPart = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `GM-${datePart}-${randomPart}`;
}

function toOnlineOrderDto(row: OrderWithDetails): OnlineOrderDto {
  return {
    id: row.id,
    orderNumber: row.orderNumber,
    customerId: row.customerId,
    fulfillmentType: row.fulfillmentType,
    shippingAddressSnapshot:
      row.shippingAddressSnapshot as unknown as ShippingAddressSnapshotDto | null,
    status: row.status,
    paymentMethod: row.paymentMethod,
    paymentStatus: row.paymentStatus,
    subtotal: toMoneyString(row.subtotal.toString()),
    discountAmount: toMoneyString(row.discountAmount.toString()),
    cgstAmount: toMoneyString(row.cgstAmount.toString()),
    sgstAmount: toMoneyString(row.sgstAmount.toString()),
    taxAmount: toMoneyString(row.taxAmount.toString()),
    deliveryFee: toMoneyString(row.deliveryFee.toString()),
    totalAmount: toMoneyString(row.totalAmount.toString()),
    customerNote: row.customerNote,
    placedAt: row.placedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    items: row.items.map((item) => ({
      id: item.id,
      productId: item.productId,
      productNameEnSnapshot: item.productNameEnSnapshot,
      productNameTaSnapshot: item.productNameTaSnapshot,
      skuSnapshot: item.skuSnapshot,
      unitLabelSnapshot: item.unitLabelSnapshot,
      allowDecimalQty: item.product.allowDecimalQty,
      quantity: toQtyString(item.quantity.toString()),
      unitPrice: toMoneyString(item.unitPrice.toString()),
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
      note: h.note,
      createdAt: h.createdAt.toISOString(),
    })),
  };
}

export class OrderService {
  constructor(
    private readonly inventoryService = new InventoryService(),
    private readonly storeService = new StoreService(),
    private readonly paymentRegistry = new PaymentGatewayRegistry(),
  ) {}

  private async ensureAndLockCustomerCart(
    tx: Prisma.TransactionClient,
    customerId: string,
  ): Promise<{ id: string }> {
    await tx.$executeRaw`
      INSERT INTO carts (id, user_id, updated_at)
      VALUES (gen_random_uuid(), ${customerId}::uuid, NOW())
      ON CONFLICT (user_id) DO NOTHING
    `;

    const locked = await tx.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM carts
      WHERE user_id = ${customerId}::uuid
      FOR UPDATE
    `;

    return { id: locked[0]!.id };
  }

  public async placeOrder(
    customerId: string,
    input: {
      idempotencyKey: string;
      fulfillmentType: 'HOME_DELIVERY' | 'STORE_PICKUP';
      addressId?: string;
      paymentMethod: 'COD' | 'PAY_AT_STORE' | 'RAZORPAY';
      customerNote?: string;
    },
    ipAddress?: string,
  ): Promise<{ order: OnlineOrderDto; idempotentReplay: boolean }> {
    try {
      return await prisma.$transaction(async (tx) => {
        // Serialize concurrent checkout calls per customer before idempotency & stock checks
        const cart = await this.ensureAndLockCustomerCart(tx, customerId);

        const existingOrder = await tx.onlineOrder.findUnique({
          where: {
            customerId_idempotencyKey: {
              customerId,
              idempotencyKey: input.idempotencyKey,
            },
          },
          include: ORDER_LIST_INCLUDE,
        });

        if (existingOrder) {
          return {
            order: toOnlineOrderDto(existingOrder),
            idempotentReplay: true,
          };
        }

        // Validate store status and fulfillment configuration strictly from PostgreSQL
        const storeConfig = await this.storeService.getPublicConfig();
        if (!storeConfig.isStoreOpen) {
          throw new AppError(409, 'STORE_CLOSED', 'Store is currently closed for online orders');
        }
        if (input.fulfillmentType === 'HOME_DELIVERY' && !storeConfig.deliveryEnabled) {
          throw new AppError(409, 'DELIVERY_DISABLED', 'Home delivery is currently disabled');
        }
        if (input.fulfillmentType === 'STORE_PICKUP' && !storeConfig.storePickupEnabled) {
          throw new AppError(409, 'PICKUP_DISABLED', 'Store pickup is currently disabled');
        }

        const paymentMethodEnum = input.paymentMethod as PaymentMethod;
        const paymentAdapter = this.paymentRegistry.getAdapter(paymentMethodEnum);

        // Validate delivery address ownership & capture immutable snapshot
        let shippingAddressSnapshot: ShippingAddressSnapshotDto | null = null;
        if (input.fulfillmentType === 'HOME_DELIVERY') {
          if (!input.addressId) {
            throw new AppError(
              400,
              'ADDRESS_REQUIRED',
              'Delivery address is required for home delivery',
            );
          }

          const addr = await tx.address.findFirst({
            where: {
              id: input.addressId,
              userId: customerId,
            },
          });

          if (!addr) {
            throw new AppError(404, 'ADDRESS_NOT_FOUND', 'Saved delivery address not found');
          }

          shippingAddressSnapshot = {
            addressId: addr.id,
            label: addr.label,
            recipientName: addr.recipientName,
            phone: addr.phone,
            line1: addr.line1,
            line2: addr.line2,
            landmark: addr.landmark,
            city: addr.city,
            state: addr.state,
            postalCode: addr.postalCode,
          };
        }

        const cartItems = await tx.cartItem.findMany({
          where: { cartId: cart.id },
          orderBy: { createdAt: 'asc' },
          include: {
            product: {
              include: {
                category: { select: { isActive: true } },
              },
            },
          },
        });

        if (cartItems.length === 0) {
          throw new AppError(400, 'CART_EMPTY', 'Cannot place an order with an empty cart');
        }

        for (const line of cartItems) {
          if (line.product.status !== ProductStatus.PUBLISHED || !line.product.category.isActive) {
            throw new AppError(
              409,
              'PRODUCT_UNAVAILABLE',
              `Product "${line.product.nameEn}" is not currently available for online purchase`,
            );
          }
        }

        const orderId = crypto.randomUUID();
        const orderNumber = generateOrderNumber();

        // Atomic centralized stock reservation & FEFO batch allocation inside the same transaction
        const deductions = await this.inventoryService.deductStockInTx(tx, {
          channel: 'ONLINE_ORDER',
          referenceId: orderId,
          actorUserId: customerId,
          incrementTotalSold: true,
          note: `Online order ${orderNumber}`,
          items: cartItems.map((item) => ({
            productId: item.productId,
            quantity: item.quantity.toString(),
          })),
        });

        const deductionByProductId = new Map(deductions.map((d) => [d.productId, d]));

        // Recompute all prices, GST splits, and delivery fees strictly from DB values
        const { lineBreakdowns, summary } = calculateOrderSummary({
          lines: cartItems.map((item) => ({
            unitPrice: item.product.sellingPrice.toString(),
            quantity: deductionByProductId.get(item.productId)!.quantity,
            gstRatePercent: item.product.gstRatePercent.toString(),
            isTaxInclusive: item.product.isTaxInclusive,
          })),
          fulfillmentType: input.fulfillmentType,
          defaultDeliveryFee: storeConfig.defaultDeliveryFee,
          freeDeliveryThreshold: storeConfig.freeDeliveryThreshold,
        });

        // Initialize payment gateway adapter (rejects unconfigured online gateways before commit)
        const initializedPayment = await paymentAdapter.initializeOnlineOrderPayment({
          orderId,
          orderNumber,
          amount: summary.totalAmount,
          currency: storeConfig.currencyCode,
          fulfillmentType: input.fulfillmentType,
        });

        const createdOrder = await tx.onlineOrder.create({
          data: {
            id: orderId,
            orderNumber,
            idempotencyKey: input.idempotencyKey,
            customerId,
            fulfillmentType: input.fulfillmentType as FulfillmentType,
            shippingAddressSnapshot: shippingAddressSnapshot
              ? (shippingAddressSnapshot as unknown as Prisma.InputJsonValue)
              : Prisma.JsonNull,
            status: OrderStatus.PENDING,
            paymentMethod: paymentMethodEnum,
            paymentStatus: initializedPayment.status,
            subtotal: summary.subtotal,
            discountAmount: summary.discountAmount,
            cgstAmount: summary.cgstAmount,
            sgstAmount: summary.sgstAmount,
            taxAmount: summary.taxAmount,
            deliveryFee: summary.deliveryFee,
            totalAmount: summary.totalAmount,
            customerNote: input.customerNote ?? null,
            items: {
              create: cartItems.map((item, idx) => {
                const deduction = deductionByProductId.get(item.productId)!;
                const linePrice = lineBreakdowns[idx]!;
                return {
                  productId: item.productId,
                  productNameEnSnapshot: item.product.nameEn,
                  productNameTaSnapshot: item.product.nameTa,
                  skuSnapshot: item.product.sku,
                  unitLabelSnapshot: item.product.unitLabel,
                  quantity: deduction.quantity,
                  unitPrice: toMoneyString(item.product.sellingPrice.toString()),
                  costPriceAtSale: deduction.weightedUnitCost,
                  isTaxInclusive: item.product.isTaxInclusive,
                  gstRatePercent: toMoneyString(item.product.gstRatePercent.toString()),
                  baseAmount: linePrice.baseAmount,
                  cgstAmount: linePrice.cgstAmount,
                  sgstAmount: linePrice.sgstAmount,
                  taxAmount: linePrice.taxAmount,
                  lineTotal: linePrice.lineTotal,
                  ...(deduction.allocations.length > 0
                    ? {
                        batchAllocations: {
                          create: deduction.allocations.map((alloc) => ({
                            batchId: alloc.batchId,
                            allocatedQty: alloc.allocatedQty,
                            unitCostAtSale: alloc.unitCostAtSale,
                          })),
                        },
                      }
                    : {}),
                };
              }),
            },
            statusHistory: {
              create: {
                fromStatus: null,
                toStatus: OrderStatus.PENDING,
                changedByUserId: customerId,
                note: 'Order placed by customer',
              },
            },
            payments: {
              create: {
                gateway: initializedPayment.gateway,
                gatewayOrderId: initializedPayment.gatewayOrderId ?? null,
                amount: summary.totalAmount,
                currency: storeConfig.currencyCode,
                status: initializedPayment.status,
                ...(initializedPayment.rawPayload !== undefined
                  ? { rawPayload: initializedPayment.rawPayload }
                  : {}),
              },
            },
          },
          include: ORDER_LIST_INCLUDE,
        });

        await tx.cartItem.deleteMany({
          where: { cartId: cart.id },
        });

        await tx.auditLog.create({
          data: {
            actorUserId: customerId,
            actorRole: UserRole.CUSTOMER,
            action: 'PLACE_ONLINE_ORDER',
            entityType: 'OnlineOrder',
            entityId: createdOrder.id,
            metadata: {
              orderNumber: createdOrder.orderNumber,
              fulfillmentType: createdOrder.fulfillmentType,
              paymentMethod: createdOrder.paymentMethod,
              totalAmount: summary.totalAmount,
            },
            ipAddress: ipAddress?.slice(0, 64),
          },
        });

        return {
          order: toOnlineOrderDto(createdOrder),
          idempotentReplay: false,
        };
      });
    } catch (err) {
      // Unique constraint safety net for concurrent same-(customerId, idempotencyKey) collisions
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        const existing = await prisma.onlineOrder.findUnique({
          where: {
            customerId_idempotencyKey: {
              customerId,
              idempotencyKey: input.idempotencyKey,
            },
          },
          include: ORDER_LIST_INCLUDE,
        });

        if (existing) {
          return {
            order: toOnlineOrderDto(existing),
            idempotentReplay: true,
          };
        }
      }
      throw err;
    }
  }

  public async listCustomerOrders(
    customerId: string,
    query: { page: number; limit: number; status?: OrderStatus },
  ): Promise<PaginatedResultDto<OnlineOrderDto>> {
    const where: Prisma.OnlineOrderWhereInput = {
      customerId,
      ...(query.status ? { status: query.status } : {}),
    };

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.onlineOrder.count({ where }),
      prisma.onlineOrder.findMany({
        where,
        orderBy: { placedAt: 'desc' },
        skip,
        take: query.limit,
        include: ORDER_LIST_INCLUDE,
      }),
    ]);

    return {
      items: rows.map(toOnlineOrderDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getCustomerOrderById(customerId: string, orderId: string): Promise<OnlineOrderDto> {
    const row = await prisma.onlineOrder.findFirst({
      where: {
        id: orderId,
        customerId,
      },
      include: ORDER_LIST_INCLUDE,
    });

    if (!row) {
      throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
    }

    return toOnlineOrderDto(row);
  }

  public async cancelCustomerOrder(
    customerId: string,
    orderId: string,
    input: { reason?: string },
    ipAddress?: string,
  ): Promise<{ order: OnlineOrderDto; idempotentReplay: boolean }> {
    return prisma.$transaction(async (tx) => {
      const lockedRows = await tx.$queryRaw<
        Array<{
          id: string;
          status: OrderStatus;
          payment_status: string;
        }>
      >`
        SELECT id, status, payment_status
        FROM online_orders
        WHERE id = ${orderId}::uuid
          AND customer_id = ${customerId}::uuid
        FOR UPDATE
      `;

      const target = lockedRows[0];
      if (!target) {
        throw new AppError(404, 'ORDER_NOT_FOUND', 'Order not found');
      }

      if (target.status === OrderStatus.CANCELLED) {
        const alreadyCancelled = await tx.onlineOrder.findUniqueOrThrow({
          where: { id: orderId },
          include: ORDER_LIST_INCLUDE,
        });
        return {
          order: toOnlineOrderDto(alreadyCancelled),
          idempotentReplay: true,
        };
      }

      if (!CANCELLABLE_ORDER_STATUSES.has(target.status)) {
        throw new AppError(
          409,
          'ORDER_CANNOT_BE_CANCELLED',
          `Orders in "${target.status}" status cannot be cancelled by the customer`,
        );
      }

      const orderItems = await tx.onlineOrderItem.findMany({
        where: { orderId },
        include: {
          batchAllocations: {
            select: {
              batchId: true,
              allocatedQty: true,
            },
          },
        },
      });

      await this.inventoryService.restoreStockInTx(tx, {
        channel: 'ONLINE_ORDER_CANCEL',
        referenceId: orderId,
        actorUserId: customerId,
        decrementTotalSold: true,
        note: input.reason ?? 'Customer cancelled order',
        items: orderItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity.toString(),
          batchAllocations: item.batchAllocations.map((alloc) => ({
            batchId: alloc.batchId,
            allocatedQty: alloc.allocatedQty.toString(),
          })),
        })),
      });

      const nextPaymentStatus = resolvePaymentStatusOnCancellation(
        target.payment_status as PaymentStatus,
      );

      await tx.paymentTransaction.updateMany({
        where: { onlineOrderId: orderId },
        data: { status: nextPaymentStatus },
      });

      const updatedOrder = await tx.onlineOrder.update({
        where: { id: orderId },
        data: {
          status: OrderStatus.CANCELLED,
          paymentStatus: nextPaymentStatus,
          statusHistory: {
            create: {
              fromStatus: target.status,
              toStatus: OrderStatus.CANCELLED,
              changedByUserId: customerId,
              note: input.reason ?? 'Order cancelled by customer',
            },
          },
        },
        include: ORDER_LIST_INCLUDE,
      });

      await tx.auditLog.create({
        data: {
          actorUserId: customerId,
          actorRole: UserRole.CUSTOMER,
          action: 'CANCEL_ONLINE_ORDER',
          entityType: 'OnlineOrder',
          entityId: orderId,
          metadata: {
            fromStatus: target.status,
            toStatus: OrderStatus.CANCELLED,
            paymentStatus: nextPaymentStatus,
            reason: input.reason ?? null,
          },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return {
        order: toOnlineOrderDto(updatedOrder),
        idempotentReplay: false,
      };
    });
  }
}
