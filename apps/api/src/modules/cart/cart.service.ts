import Decimal from 'decimal.js';
import { Prisma, ProductStatus } from '@prisma/client';
import {
  calculateOrderSummary,
  toDecimal,
  toQtyString,
  validateProductQuantity,
  type CartDto,
  type CartItemAvailabilityStatus,
  type CartItemDto,
  type FulfillmentType,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { PUBLIC_PRODUCT_SELECT, toPublicProductDto } from '../catalog/catalog.service';
import { StoreService } from '../store/store.service';

export interface GuestCartMergeAdjustment {
  productId: string;
  action: 'SKIPPED' | 'CLAMPED';
  reason: 'NOT_FOUND' | 'UNAVAILABLE' | 'OUT_OF_STOCK' | 'INVALID_QUANTITY' | 'INSUFFICIENT_STOCK';
  requestedQty: string;
  appliedQty: string;
}

export interface CartMergeResult {
  cart: CartDto;
  mergedCount: number;
  adjustments: GuestCartMergeAdjustment[];
}

const CART_PRODUCT_SELECT = {
  ...PUBLIC_PRODUCT_SELECT,
  status: true,
  category: {
    select: {
      id: true,
      slug: true,
      nameEn: true,
      nameTa: true,
      isActive: true,
    },
  },
} satisfies Prisma.ProductSelect;

type CartSelectedProduct = Prisma.ProductGetPayload<{ select: typeof CART_PRODUCT_SELECT }>;

function evaluateCartItemAvailability(
  quantity: Decimal,
  product: CartSelectedProduct,
): CartItemAvailabilityStatus {
  if (product.status !== ProductStatus.PUBLISHED || !product.category.isActive) {
    return 'UNAVAILABLE';
  }
  const availableStock = toDecimal(product.stockQty.toString());
  if (availableStock.lte(0)) {
    return 'OUT_OF_STOCK';
  }
  if (quantity.gt(availableStock)) {
    return 'EXCEEDS_STOCK';
  }
  return 'AVAILABLE';
}

/**
 * Finds the highest valid quantity <= maxAvailable matching minOrderQty and qtyStep,
 * or null if even minOrderQty exceeds available stock.
 */
function clampQuantityToStep(
  requested: Decimal,
  maxAvailable: Decimal,
  allowDecimalQty: boolean,
  minOrderQty: Decimal,
  qtyStep: Decimal,
): string | null {
  const cap = Decimal.min(requested, maxAvailable);
  if (cap.lt(minOrderQty)) {
    return null;
  }

  let candidate: Decimal;
  if (!allowDecimalQty) {
    const floored = cap.floor();
    if (qtyStep.gt(0)) {
      const steps = floored.minus(minOrderQty).dividedBy(qtyStep).floor();
      candidate = minOrderQty.plus(steps.times(qtyStep));
    } else {
      candidate = floored;
    }
  } else if (qtyStep.gt(0)) {
    const steps = cap.minus(minOrderQty).dividedBy(qtyStep).floor();
    candidate = minOrderQty.plus(steps.times(qtyStep));
  } else {
    candidate = cap;
  }

  if (candidate.lt(minOrderQty) || candidate.gt(maxAvailable)) {
    return null;
  }

  const check = validateProductQuantity({
    quantity: candidate,
    allowDecimalQty,
    minOrderQty,
    qtyStep,
    enforceStep: true,
  });

  return check.valid && check.normalizedQty ? check.normalizedQty : null;
}

export class CartService {
  constructor(private readonly storeService = new StoreService()) {}

  private async ensureAndLockCustomerCart(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<{ id: string }> {
    const cart = await tx.cart.upsert({
      where: { userId },
      update: {},
      create: { userId },
      select: { id: true },
    });

    await tx.$queryRaw`
      SELECT id
      FROM carts
      WHERE id = ${cart.id}::uuid
      FOR UPDATE
    `;

    return cart;
  }

  private async buildCartDto(
    tx: Prisma.TransactionClient | typeof prisma,
    userId: string,
    fulfillmentType: FulfillmentType = 'HOME_DELIVERY',
  ): Promise<CartDto> {
    const [cartRow, storeConfig] = await Promise.all([
      tx.cart.findUnique({
        where: { userId },
        include: {
          items: {
            orderBy: { createdAt: 'asc' },
            include: {
              product: {
                select: CART_PRODUCT_SELECT,
              },
            },
          },
        },
      }),
      this.storeService.getPublicConfig(),
    ]);

    if (!cartRow || cartRow.items.length === 0) {
      const { summary } = calculateOrderSummary({
        lines: [],
        fulfillmentType,
        defaultDeliveryFee: storeConfig.defaultDeliveryFee,
        freeDeliveryThreshold: storeConfig.freeDeliveryThreshold,
      });

      return {
        id: cartRow?.id ?? null,
        items: [],
        hasBlockingIssues: false,
        pricing: summary,
      };
    }

    const { lineBreakdowns, summary } = calculateOrderSummary({
      lines: cartRow.items.map((item) => ({
        unitPrice: item.product.sellingPrice.toString(),
        quantity: item.quantity.toString(),
        gstRatePercent: item.product.gstRatePercent.toString(),
        isTaxInclusive: item.product.isTaxInclusive,
      })),
      fulfillmentType,
      defaultDeliveryFee: storeConfig.defaultDeliveryFee,
      freeDeliveryThreshold: storeConfig.freeDeliveryThreshold,
    });

    const items: CartItemDto[] = cartRow.items.map((item, idx) => {
      const qty = toDecimal(item.quantity.toString());
      const availabilityStatus = evaluateCartItemAvailability(qty, item.product);
      const { category } = item.product;
      const publicProduct = toPublicProductDto({
        ...item.product,
        category: {
          id: category.id,
          slug: category.slug,
          nameEn: category.nameEn,
          nameTa: category.nameTa,
        },
      });

      return {
        id: item.id,
        productId: item.productId,
        quantity: toQtyString(qty),
        product: publicProduct,
        linePricing: lineBreakdowns[idx]!,
        availabilityStatus,
        availableStockQty: toQtyString(item.product.stockQty.toString()),
      };
    });

    const hasBlockingIssues = items.some((i) => i.availabilityStatus !== 'AVAILABLE');

    return {
      id: cartRow.id,
      items,
      hasBlockingIssues,
      pricing: summary,
    };
  }

  public async getCart(
    userId: string,
    fulfillmentType: FulfillmentType = 'HOME_DELIVERY',
  ): Promise<CartDto> {
    return this.buildCartDto(prisma, userId, fulfillmentType);
  }

  public async upsertCartItem(
    userId: string,
    input: { productId: string; quantity: string },
    mode: 'ADD' | 'SET',
  ): Promise<CartDto> {
    return prisma.$transaction(async (tx) => {
      const cart = await this.ensureAndLockCustomerCart(tx, userId);

      const product = await tx.product.findUnique({
        where: { id: input.productId },
        select: {
          id: true,
          sku: true,
          nameEn: true,
          status: true,
          allowDecimalQty: true,
          minOrderQty: true,
          qtyStep: true,
          stockQty: true,
          category: { select: { isActive: true } },
        },
      });

      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      }

      if (product.status !== ProductStatus.PUBLISHED || !product.category.isActive) {
        throw new AppError(
          409,
          'PRODUCT_UNAVAILABLE',
          `Product "${product.nameEn}" is not currently available for purchase`,
        );
      }

      const existingItem = await tx.cartItem.findUnique({
        where: {
          cartId_productId: {
            cartId: cart.id,
            productId: input.productId,
          },
        },
        select: { id: true, quantity: true },
      });

      const targetQty =
        mode === 'ADD' && existingItem
          ? toDecimal(existingItem.quantity.toString()).plus(toDecimal(input.quantity))
          : toDecimal(input.quantity);

      const qtyCheck = validateProductQuantity({
        quantity: targetQty,
        allowDecimalQty: product.allowDecimalQty,
        minOrderQty: product.minOrderQty.toString(),
        qtyStep: product.qtyStep.toString(),
        enforceStep: true,
      });

      if (!qtyCheck.valid || !qtyCheck.normalizedQty) {
        throw new AppError(
          400,
          'INVALID_QUANTITY',
          qtyCheck.errorMessage ?? 'Invalid cart quantity for this product',
          { productId: product.id, sku: product.sku },
        );
      }

      const requestedDec = toDecimal(qtyCheck.normalizedQty);
      const availableDec = toDecimal(product.stockQty.toString());

      if (availableDec.lt(requestedDec)) {
        throw new AppError(
          409,
          'INSUFFICIENT_STOCK',
          `Insufficient stock available for "${product.nameEn}"`,
          {
            productId: product.id,
            sku: product.sku,
            requestedQty: qtyCheck.normalizedQty,
            availableQty: toQtyString(availableDec),
          },
        );
      }

      await tx.cartItem.upsert({
        where: {
          cartId_productId: {
            cartId: cart.id,
            productId: input.productId,
          },
        },
        update: { quantity: qtyCheck.normalizedQty },
        create: {
          cartId: cart.id,
          productId: input.productId,
          quantity: qtyCheck.normalizedQty,
        },
      });

      return this.buildCartDto(tx, userId);
    });
  }

  public async removeCartItem(userId: string, productId: string): Promise<CartDto> {
    return prisma.$transaction(async (tx) => {
      const cart = await this.ensureAndLockCustomerCart(tx, userId);
      await tx.cartItem.deleteMany({
        where: {
          cartId: cart.id,
          productId,
        },
      });
      return this.buildCartDto(tx, userId);
    });
  }

  public async clearCart(userId: string): Promise<CartDto> {
    return prisma.$transaction(async (tx) => {
      const cart = await this.ensureAndLockCustomerCart(tx, userId);
      await tx.cartItem.deleteMany({
        where: { cartId: cart.id },
      });
      return this.buildCartDto(tx, userId);
    });
  }

  /**
   * Idempotently merges anonymous guest-cart entries ({ productId, quantity })
   * into the customer's persistent DB cart using Decimal.max(existingQty, guestQty):
   * - E.g. existing 2 + guest 3 -> 3; existing 3 + guest 2 -> 3.
   * - Repeated or concurrent identical calls never duplicate quantities, while
   *   higher valid guest quantities are never silently ignored, clamping safely
   *   to stock and qtyStep without reserving inventory.
   */
  public async mergeGuestCart(
    userId: string,
    items: Array<{ productId: string; quantity: string }>,
  ): Promise<CartMergeResult> {
    return prisma.$transaction(async (tx) => {
      const cart = await this.ensureAndLockCustomerCart(tx, userId);

      // Deduplicate productIds in guest payload using the maximum requested qty per product
      const guestMap = new Map<string, Decimal>();
      for (const entry of items) {
        const qty = toDecimal(entry.quantity);
        const existing = guestMap.get(entry.productId);
        if (!existing || qty.gt(existing)) {
          guestMap.set(entry.productId, qty);
        }
      }

      if (guestMap.size === 0) {
        return {
          cart: await this.buildCartDto(tx, userId),
          mergedCount: 0,
          adjustments: [],
        };
      }

      const productIds = [...guestMap.keys()];
      const [dbProducts, existingCartItems] = await Promise.all([
        tx.product.findMany({
          where: { id: { in: productIds } },
          select: {
            id: true,
            status: true,
            allowDecimalQty: true,
            minOrderQty: true,
            qtyStep: true,
            stockQty: true,
            category: { select: { isActive: true } },
          },
        }),
        tx.cartItem.findMany({
          where: { cartId: cart.id, productId: { in: productIds } },
          select: { productId: true, quantity: true },
        }),
      ]);

      const productMap = new Map(dbProducts.map((p) => [p.id, p]));
      const existingQtyMap = new Map(
        existingCartItems.map((i) => [i.productId, toDecimal(i.quantity.toString())]),
      );

      let mergedCount = 0;
      const adjustments: GuestCartMergeAdjustment[] = [];

      for (const [productId, guestQty] of guestMap.entries()) {
        const product = productMap.get(productId);
        if (!product) {
          adjustments.push({
            productId,
            action: 'SKIPPED',
            reason: 'NOT_FOUND',
            requestedQty: toQtyString(guestQty),
            appliedQty: '0.000',
          });
          continue;
        }

        if (product.status !== ProductStatus.PUBLISHED || !product.category.isActive) {
          adjustments.push({
            productId,
            action: 'SKIPPED',
            reason: 'UNAVAILABLE',
            requestedQty: toQtyString(guestQty),
            appliedQty: '0.000',
          });
          continue;
        }

        const availableStock = toDecimal(product.stockQty.toString());
        if (availableStock.lte(0)) {
          adjustments.push({
            productId,
            action: 'SKIPPED',
            reason: 'OUT_OF_STOCK',
            requestedQty: toQtyString(guestQty),
            appliedQty: '0.000',
          });
          continue;
        }

        const existingQty = existingQtyMap.get(productId);
        const desiredQty = existingQty ? Decimal.max(existingQty, guestQty) : guestQty;

        const minOrderQty = toDecimal(product.minOrderQty.toString());
        const qtyStep = toDecimal(product.qtyStep.toString());

        const exactCheck = validateProductQuantity({
          quantity: desiredQty,
          allowDecimalQty: product.allowDecimalQty,
          minOrderQty,
          qtyStep,
          enforceStep: true,
        });

        let appliedQty: string | null = null;
        if (exactCheck.valid && exactCheck.normalizedQty) {
          const normDec = toDecimal(exactCheck.normalizedQty);
          if (normDec.lte(availableStock)) {
            appliedQty = exactCheck.normalizedQty;
          } else {
            appliedQty = clampQuantityToStep(
              desiredQty,
              availableStock,
              product.allowDecimalQty,
              minOrderQty,
              qtyStep,
            );
            adjustments.push({
              productId,
              action: appliedQty ? 'CLAMPED' : 'SKIPPED',
              reason: 'INSUFFICIENT_STOCK',
              requestedQty: toQtyString(desiredQty),
              appliedQty: appliedQty ?? '0.000',
            });
          }
        } else {
          adjustments.push({
            productId,
            action: 'SKIPPED',
            reason: 'INVALID_QUANTITY',
            requestedQty: toQtyString(desiredQty),
            appliedQty: '0.000',
          });
        }

        if (!appliedQty) {
          continue;
        }

        await tx.cartItem.upsert({
          where: {
            cartId_productId: {
              cartId: cart.id,
              productId,
            },
          },
          update: { quantity: appliedQty },
          create: {
            cartId: cart.id,
            productId,
            quantity: appliedQty,
          },
        });
        mergedCount += 1;
      }

      return {
        cart: await this.buildCartDto(tx, userId),
        mergedCount,
        adjustments,
      };
    });
  }
}
