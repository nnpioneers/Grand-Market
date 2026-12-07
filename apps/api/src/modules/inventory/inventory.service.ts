import crypto from 'node:crypto';
import Decimal from 'decimal.js';
import {
  BatchStatus,
  InventoryMovementType,
  InventoryReferenceType,
  PosReturnDisposition,
  Prisma,
  ProductStatus,
  ProductType,
  UnitType,
  UserRole,
} from '@prisma/client';
import {
  toDecimal,
  toMoneyString,
  toQtyString,
  validateProductQuantity,
  type DecimalInput,
  type ExpirySweepResultDto,
  type InventoryAlertsDto,
  type InventoryMovementDto,
  type PaginatedResultDto,
  type ProductBatchDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';

interface LockedProductRow {
  id: string;
  sku: string;
  name_en: string;
  name_ta: string;
  status: ProductStatus;
  product_type: ProductType;
  allow_decimal_qty: boolean;
  min_order_qty: string;
  qty_step: string;
  cost_price: string;
  track_batches: boolean;
  stock_qty: string;
  total_sold_count: string;
}

interface LockedBatchRow {
  id: string;
  product_id: string;
  batch_number: string;
  expiry_date: Date | null;
  cost_price: string;
  remaining_qty: string;
  status: BatchStatus;
  is_overdue: boolean;
}

export interface DeductStockItemInput {
  productId: string;
  quantity: DecimalInput;
}

export interface DeductStockRequest {
  channel: 'ONLINE_ORDER' | 'POS_SALE';
  referenceId: string;
  actorUserId?: string;
  items: DeductStockItemInput[];
  incrementTotalSold?: boolean;
  note?: string;
}

export interface DeductedBatchAllocation {
  batchId: string;
  allocatedQty: string;
  unitCostAtSale: string;
}

export interface DeductedProductResult {
  productId: string;
  quantity: string;
  stockBefore: string;
  stockAfter: string;
  weightedUnitCost: string;
  allocations: DeductedBatchAllocation[];
}

export interface RestoreStockItemInput {
  productId: string;
  quantity: DecimalInput;
  batchAllocations?: Array<{
    batchId: string;
    allocatedQty: DecimalInput;
  }>;
}

export interface RestoreStockRequest {
  channel: 'ONLINE_ORDER_CANCEL' | 'POS_VOID';
  referenceId: string;
  actorUserId?: string;
  items: RestoreStockItemInput[];
  decrementTotalSold?: boolean;
  note?: string;
}

export interface PosReturnDispositionItemInput {
  posReturnItemId: string;
  productId: string;
  quantity: DecimalInput;
  disposition: PosReturnDisposition;
  costPriceAtSale: DecimalInput;
  note?: string;
  batchSlices: Array<{
    originalBatchId: string | null;
    quantity: DecimalInput;
  }>;
}

export interface ProcessPosReturnInventoryRequest {
  posReturnId: string;
  returnNumber: string;
  actorUserId: string;
  items: PosReturnDispositionItemInput[];
}

export interface PosReturnBatchSliceResult {
  posReturnItemId: string;
  originalBatchId: string | null;
  quarantineBatchId: string | null;
  quantity: string;
  disposition: PosReturnDisposition;
}

function formatIsoDate(date: Date | null): string | null {
  if (!date) return null;
  return date.toISOString().slice(0, 10);
}

function isBatchDateExpired(expiryDate: Date | null, currentDbDateStr: string): boolean {
  if (!expiryDate) return false;
  return formatIsoDate(expiryDate)! < currentDbDateStr;
}

function toBatchDto(
  row: {
    id: string;
    productId: string;
    batchNumber: string;
    mfgDate: Date | null;
    expiryDate: Date | null;
    costPrice: Prisma.Decimal;
    initialQty: Prisma.Decimal;
    remainingQty: Prisma.Decimal;
    supplierName: string | null;
    status: BatchStatus;
    receivedAt: Date;
    updatedAt: Date;
    product?: {
      id: string;
      sku: string;
      nameEn: string;
      nameTa: string;
      unitLabel: string;
      unitType?: UnitType;
      allowDecimalQty?: boolean;
    };
  },
  todayStr: string,
): ProductBatchDto {
  const isExpired =
    row.status === BatchStatus.EXPIRED || isBatchDateExpired(row.expiryDate, todayStr);
  return {
    id: row.id,
    productId: row.productId,
    ...(row.product ? { product: row.product } : {}),
    batchNumber: row.batchNumber,
    mfgDate: formatIsoDate(row.mfgDate),
    expiryDate: formatIsoDate(row.expiryDate),
    costPrice: toMoneyString(row.costPrice.toString()),
    initialQty: toQtyString(row.initialQty.toString()),
    remainingQty: toQtyString(row.remainingQty.toString()),
    supplierName: row.supplierName,
    status: row.status,
    isExpired,
    receivedAt: row.receivedAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function toMovementDto(row: {
  id: string;
  productId: string;
  batchId: string | null;
  movementType: InventoryMovementType;
  quantityDelta: Prisma.Decimal;
  stockBefore: Prisma.Decimal;
  stockAfter: Prisma.Decimal;
  referenceType: InventoryReferenceType;
  referenceId: string;
  actorUserId: string | null;
  note: string | null;
  createdAt: Date;
  product?: {
    sku: string;
    nameEn: string;
    nameTa: string;
    unitLabel?: string;
    unitType?: UnitType;
    allowDecimalQty?: boolean;
  };
  batch?: {
    batchNumber: string;
    expiryDate: Date | null;
  } | null;
}): InventoryMovementDto {
  return {
    id: row.id,
    productId: row.productId,
    ...(row.product ? { product: row.product } : {}),
    batchId: row.batchId,
    ...(row.batch !== undefined
      ? {
          batch: row.batch
            ? {
                batchNumber: row.batch.batchNumber,
                expiryDate: formatIsoDate(row.batch.expiryDate),
              }
            : null,
        }
      : {}),
    movementType: row.movementType,
    quantityDelta: toQtyString(row.quantityDelta.toString()),
    stockBefore: toQtyString(row.stockBefore.toString()),
    stockAfter: toQtyString(row.stockAfter.toString()),
    referenceType: row.referenceType,
    referenceId: row.referenceId,
    actorUserId: row.actorUserId,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
  };
}

export class InventoryService {
  private async getCurrentDbDateString(tx: Prisma.TransactionClient): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ today_str: string }>>`
      SELECT CURRENT_DATE::text AS today_str
    `;
    return rows[0]?.today_str ?? new Date().toISOString().slice(0, 10);
  }

  private async lockProductsSorted(
    tx: Prisma.TransactionClient,
    productIds: string[],
  ): Promise<Map<string, LockedProductRow>> {
    const sortedIds = [...new Set(productIds)].sort();
    if (sortedIds.length === 0) {
      return new Map();
    }

    const rows = await tx.$queryRaw<LockedProductRow[]>`
      SELECT
        id,
        sku,
        name_en,
        name_ta,
        status,
        product_type,
        allow_decimal_qty,
        min_order_qty::text,
        qty_step::text,
        cost_price::text,
        track_batches,
        stock_qty::text,
        total_sold_count::text
      FROM products
      WHERE id IN (${Prisma.join(sortedIds.map((id) => Prisma.sql`${id}::uuid`))})
      ORDER BY id ASC
      FOR UPDATE
    `;

    const map = new Map<string, LockedProductRow>();
    for (const row of rows) {
      map.set(row.id, row);
    }
    return map;
  }

  /**
   * Recomputes Product.stockQty strictly from eligible sellable batches
   * (ACTIVE, remainingQty > 0, and not expired).
   * Must be called while holding a FOR UPDATE lock on the Product row.
   */
  private async syncProductSellableStockInTx(
    tx: Prisma.TransactionClient,
    productId: string,
  ): Promise<string> {
    const rows = await tx.$queryRaw<Array<{ sellable_sum: string }>>`
      SELECT COALESCE(SUM(remaining_qty), 0)::text AS sellable_sum
      FROM product_batches
      WHERE product_id = ${productId}::uuid
        AND status = 'ACTIVE'
        AND remaining_qty > 0
        AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
    `;

    const sellableQty = toQtyString(rows[0]?.sellable_sum ?? '0');
    await tx.product.update({
      where: { id: productId },
      data: { stockQty: sellableQty },
    });

    return sellableQty;
  }

  /**
   * Marks any overdue ACTIVE batches on a locked product as EXPIRED,
   * updates sellable stockQty, and records EXPIRED_WRITE_OFF movements.
   */
  private async expireOverdueBatchesForProductInTx(
    tx: Prisma.TransactionClient,
    product: LockedProductRow,
    actorUserId?: string,
    referenceId = 'AUTO_EXPIRY_SWEEP',
  ): Promise<{ currentStock: string; expiredCount: number; writtenOffQty: Decimal }> {
    const overdueBatches = await tx.$queryRaw<LockedBatchRow[]>`
      SELECT
        id,
        product_id,
        batch_number,
        expiry_date,
        cost_price::text,
        remaining_qty::text,
        status,
        true AS is_overdue
      FROM product_batches
      WHERE product_id = ${product.id}::uuid
        AND status = 'ACTIVE'
        AND expiry_date IS NOT NULL
        AND expiry_date < CURRENT_DATE
      ORDER BY expiry_date ASC, id ASC
      FOR UPDATE
    `;

    let runningStock = toDecimal(product.stock_qty);
    let writtenOffQty = new Decimal(0);

    for (const batch of overdueBatches) {
      const batchRemaining = toDecimal(batch.remaining_qty);
      await tx.productBatch.update({
        where: { id: batch.id },
        data: { status: BatchStatus.EXPIRED },
      });

      if (batchRemaining.gt(0)) {
        const beforeStr = toQtyString(runningStock);
        runningStock = Decimal.max(new Decimal(0), runningStock.minus(batchRemaining));
        const afterStr = toQtyString(runningStock);
        writtenOffQty = writtenOffQty.plus(batchRemaining);

        await tx.inventoryMovement.create({
          data: {
            productId: product.id,
            batchId: batch.id,
            movementType: InventoryMovementType.EXPIRED_WRITE_OFF,
            quantityDelta: toQtyString(batchRemaining.negated()),
            stockBefore: beforeStr,
            stockAfter: afterStr,
            referenceType: InventoryReferenceType.ADMIN_ADJUSTMENT,
            referenceId,
            actorUserId: actorUserId ?? null,
            note: `Batch ${batch.batch_number} expired (${formatIsoDate(batch.expiry_date)})`,
          },
        });
      }
    }

    const syncedQty = await this.syncProductSellableStockInTx(tx, product.id);
    return {
      currentStock: syncedQty,
      expiredCount: overdueBatches.length,
      writtenOffQty,
    };
  }

  // ============================================================================
  // CENTRALIZED TRANSACTIONAL DEDUCTION (SHARED BY SHOP & POS)
  // ============================================================================

  public async deductStockInTx(
    tx: Prisma.TransactionClient,
    request: DeductStockRequest,
  ): Promise<DeductedProductResult[]> {
    if (!request.items || request.items.length === 0) {
      throw new AppError(400, 'EMPTY_INVENTORY_REQUEST', 'At least one item is required');
    }

    // Aggregate duplicate productId entries first
    const aggregatedMap = new Map<string, Decimal>();
    for (const item of request.items) {
      const qtyDec = toDecimal(item.quantity);
      if (!qtyDec.isFinite() || qtyDec.lte(0)) {
        throw new AppError(400, 'INVALID_QUANTITY', 'Requested quantity must be positive');
      }
      const prev = aggregatedMap.get(item.productId) ?? new Decimal(0);
      aggregatedMap.set(item.productId, prev.plus(qtyDec));
    }

    const sortedProductIds = [...aggregatedMap.keys()].sort();
    const lockedProducts = await this.lockProductsSorted(tx, sortedProductIds);
    const enforceStep = request.channel === 'ONLINE_ORDER';
    const requirePublished = request.channel === 'ONLINE_ORDER';
    const movementType =
      request.channel === 'ONLINE_ORDER'
        ? InventoryMovementType.ONLINE_ORDER_DEDUCTION
        : InventoryMovementType.POS_SALE_DEDUCTION;
    const referenceType =
      request.channel === 'ONLINE_ORDER'
        ? InventoryReferenceType.ONLINE_ORDER
        : InventoryReferenceType.POS_SALE;

    const results: DeductedProductResult[] = [];

    for (const productId of sortedProductIds) {
      const product = lockedProducts.get(productId);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', `Product ${productId} not found`);
      }

      if (requirePublished && product.status !== ProductStatus.PUBLISHED) {
        throw new AppError(
          409,
          'PRODUCT_UNAVAILABLE',
          `Product "${product.name_en}" is not currently published for online sale`,
        );
      }

      if (!requirePublished && product.status === ProductStatus.ARCHIVED) {
        throw new AppError(
          409,
          'PRODUCT_UNAVAILABLE',
          `Product "${product.name_en}" is archived and cannot be billed`,
        );
      }

      const rawQty = aggregatedMap.get(productId)!;
      const qtyValidation = validateProductQuantity({
        quantity: rawQty,
        allowDecimalQty: product.allow_decimal_qty,
        minOrderQty: product.min_order_qty,
        qtyStep: product.qty_step,
        enforceStep,
      });

      if (!qtyValidation.valid || !qtyValidation.normalizedQty) {
        throw new AppError(
          400,
          'INVALID_QUANTITY',
          qtyValidation.errorMessage ?? 'Invalid product quantity',
          { productId, sku: product.sku },
        );
      }

      const requestedQty = toDecimal(qtyValidation.normalizedQty);

      if (product.track_batches) {
        // Expire overdue batches first so stockBefore reflects true sellable stock
        const sweepInfo = await this.expireOverdueBatchesForProductInTx(
          tx,
          product,
          request.actorUserId,
          request.referenceId,
        );
        const sellableBefore = toDecimal(sweepInfo.currentStock);

        // Lock eligible non-expired ACTIVE batches in FEFO order
        const eligibleBatches = await tx.$queryRaw<LockedBatchRow[]>`
          SELECT
            id,
            product_id,
            batch_number,
            expiry_date,
            cost_price::text,
            remaining_qty::text,
            status,
            false AS is_overdue
          FROM product_batches
          WHERE product_id = ${productId}::uuid
            AND status = 'ACTIVE'
            AND remaining_qty > 0
            AND (expiry_date IS NULL OR expiry_date >= CURRENT_DATE)
          ORDER BY expiry_date ASC NULLS LAST, received_at ASC, id ASC
          FOR UPDATE
        `;

        const totalAvailable = eligibleBatches.reduce(
          (sum, b) => sum.plus(toDecimal(b.remaining_qty)),
          new Decimal(0),
        );

        if (totalAvailable.lt(requestedQty)) {
          throw new AppError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient sellable stock for "${product.name_en}"`,
            {
              productId,
              sku: product.sku,
              requestedQty: toQtyString(requestedQty),
              availableQty: toQtyString(totalAvailable),
            },
          );
        }

        let remainingToAllocate = requestedQty;
        let runningStock = sellableBefore;
        let totalCost = new Decimal(0);
        const allocations: DeductedBatchAllocation[] = [];

        for (const batch of eligibleBatches) {
          if (remainingToAllocate.lte(0)) break;

          const batchRem = toDecimal(batch.remaining_qty);
          const takeQty = Decimal.min(batchRem, remainingToAllocate);
          const nextBatchRem = batchRem.minus(takeQty);
          const nextBatchStatus = nextBatchRem.isZero() ? BatchStatus.DEPLETED : BatchStatus.ACTIVE;

          await tx.productBatch.update({
            where: { id: batch.id },
            data: {
              remainingQty: toQtyString(nextBatchRem),
              status: nextBatchStatus,
            },
          });

          const stepBefore = toQtyString(runningStock);
          runningStock = runningStock.minus(takeQty);
          const stepAfter = toQtyString(runningStock);

          await tx.inventoryMovement.create({
            data: {
              productId,
              batchId: batch.id,
              movementType,
              quantityDelta: toQtyString(takeQty.negated()),
              stockBefore: stepBefore,
              stockAfter: stepAfter,
              referenceType,
              referenceId: request.referenceId,
              actorUserId: request.actorUserId ?? null,
              note: request.note ?? `FEFO allocation from batch ${batch.batch_number}`,
            },
          });

          totalCost = totalCost.plus(takeQty.times(toDecimal(batch.cost_price)));
          allocations.push({
            batchId: batch.id,
            allocatedQty: toQtyString(takeQty),
            unitCostAtSale: toMoneyString(batch.cost_price),
          });
          remainingToAllocate = remainingToAllocate.minus(takeQty);
        }

        const finalSellable = await this.syncProductSellableStockInTx(tx, productId);
        if (request.incrementTotalSold !== false) {
          await tx.product.update({
            where: { id: productId },
            data: {
              totalSoldCount: toQtyString(toDecimal(product.total_sold_count).plus(requestedQty)),
            },
          });
        }

        results.push({
          productId,
          quantity: toQtyString(requestedQty),
          stockBefore: toQtyString(sellableBefore),
          stockAfter: finalSellable,
          weightedUnitCost: toMoneyString(totalCost.dividedBy(requestedQty)),
          allocations,
        });
      } else {
        // Non-batch product: direct atomic deduction on locked Product.stockQty
        const stockBefore = toDecimal(product.stock_qty);
        if (stockBefore.lt(requestedQty)) {
          throw new AppError(
            409,
            'INSUFFICIENT_STOCK',
            `Insufficient stock for "${product.name_en}"`,
            {
              productId,
              sku: product.sku,
              requestedQty: toQtyString(requestedQty),
              availableQty: toQtyString(stockBefore),
            },
          );
        }

        const stockAfter = stockBefore.minus(requestedQty);
        const beforeStr = toQtyString(stockBefore);
        const afterStr = toQtyString(stockAfter);

        await tx.product.update({
          where: { id: productId },
          data: {
            stockQty: afterStr,
            ...(request.incrementTotalSold !== false
              ? {
                  totalSoldCount: toQtyString(
                    toDecimal(product.total_sold_count).plus(requestedQty),
                  ),
                }
              : {}),
          },
        });

        await tx.inventoryMovement.create({
          data: {
            productId,
            batchId: null,
            movementType,
            quantityDelta: toQtyString(requestedQty.negated()),
            stockBefore: beforeStr,
            stockAfter: afterStr,
            referenceType,
            referenceId: request.referenceId,
            actorUserId: request.actorUserId ?? null,
            note: request.note ?? null,
          },
        });

        results.push({
          productId,
          quantity: toQtyString(requestedQty),
          stockBefore: beforeStr,
          stockAfter: afterStr,
          weightedUnitCost: toMoneyString(product.cost_price),
          allocations: [],
        });
      }
    }

    return results;
  }

  // ============================================================================
  // CENTRALIZED TRANSACTIONAL RESTORATION (ORDER CANCEL / POS VOID)
  // ============================================================================

  public async restoreStockInTx(
    tx: Prisma.TransactionClient,
    request: RestoreStockRequest,
  ): Promise<void> {
    if (!request.items || request.items.length === 0) {
      return;
    }

    const sortedProductIds = [...new Set(request.items.map((i) => i.productId))].sort();
    const lockedProducts = await this.lockProductsSorted(tx, sortedProductIds);

    const movementType =
      request.channel === 'ONLINE_ORDER_CANCEL'
        ? InventoryMovementType.ONLINE_ORDER_CANCEL_RESTORE
        : InventoryMovementType.POS_VOID_RESTORE;
    const referenceType =
      request.channel === 'ONLINE_ORDER_CANCEL'
        ? InventoryReferenceType.ONLINE_ORDER
        : InventoryReferenceType.POS_SALE;

    const itemsByProduct = new Map<string, RestoreStockItemInput[]>();
    for (const item of request.items) {
      const list = itemsByProduct.get(item.productId) ?? [];
      list.push(item);
      itemsByProduct.set(item.productId, list);
    }

    for (const productId of sortedProductIds) {
      const product = lockedProducts.get(productId);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', `Product ${productId} not found`);
      }

      const productItems = itemsByProduct.get(productId) ?? [];
      let totalRestoredQty = new Decimal(0);

      if (product.track_batches) {
        // Sweep any overdue batches first so sellable baseline is exact
        const sweepInfo = await this.expireOverdueBatchesForProductInTx(
          tx,
          product,
          request.actorUserId,
          request.referenceId,
        );
        let runningSellable = toDecimal(sweepInfo.currentStock);

        // Lock all referenced batches in ascending ID order
        const batchIds = [
          ...new Set(productItems.flatMap((i) => (i.batchAllocations ?? []).map((b) => b.batchId))),
        ].sort();

        if (batchIds.length === 0) {
          throw new AppError(
            400,
            'MISSING_BATCH_ALLOCATIONS',
            `Batch allocations are required to restore batch-tracked product ${product.sku}`,
          );
        }

        const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>`
          SELECT
            id,
            product_id,
            batch_number,
            expiry_date,
            cost_price::text,
            remaining_qty::text,
            status,
            (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE) AS is_overdue
          FROM product_batches
          WHERE id IN (${Prisma.join(batchIds.map((id) => Prisma.sql`${id}::uuid`))})
            AND product_id = ${productId}::uuid
          ORDER BY id ASC
          FOR UPDATE
        `;

        const batchMap = new Map(lockedBatches.map((b) => [b.id, b]));

        for (const item of productItems) {
          const itemQty = toDecimal(item.quantity);
          totalRestoredQty = totalRestoredQty.plus(itemQty);

          for (const alloc of item.batchAllocations ?? []) {
            const batch = batchMap.get(alloc.batchId);
            if (!batch) {
              throw new AppError(404, 'BATCH_NOT_FOUND', `Batch ${alloc.batchId} not found`);
            }

            const allocQty = toDecimal(alloc.allocatedQty);
            const nextBatchRem = toDecimal(batch.remaining_qty).plus(allocQty);
            batch.remaining_qty = toQtyString(nextBatchRem);

            // Safeguard: NEVER restore expired or quarantined batches back into sellable stock
            const isQuarantined = batch.status === BatchStatus.QUARANTINED;
            const isExpired = batch.status === BatchStatus.EXPIRED || batch.is_overdue;
            const nextStatus = isQuarantined
              ? BatchStatus.QUARANTINED
              : isExpired
                ? BatchStatus.EXPIRED
                : BatchStatus.ACTIVE;

            await tx.productBatch.update({
              where: { id: batch.id },
              data: {
                remainingQty: toQtyString(nextBatchRem),
                status: nextStatus,
              },
            });

            const stepBefore = toQtyString(runningSellable);
            const isSellableRestore = nextStatus === BatchStatus.ACTIVE;
            if (isSellableRestore) {
              runningSellable = runningSellable.plus(allocQty);
            }
            const stepAfter = toQtyString(runningSellable);

            await tx.inventoryMovement.create({
              data: {
                productId,
                batchId: batch.id,
                movementType,
                quantityDelta: isSellableRestore ? toQtyString(allocQty) : '0.000',
                stockBefore: stepBefore,
                stockAfter: stepAfter,
                referenceType,
                referenceId: request.referenceId,
                actorUserId: request.actorUserId ?? null,
                note: isSellableRestore
                  ? (request.note ??
                    `Restored ${toQtyString(allocQty)} to batch ${batch.batch_number}`)
                  : `Returned ${toQtyString(allocQty)} to non-sellable ${nextStatus} batch ${batch.batch_number}`,
              },
            });
          }
        }

        await this.syncProductSellableStockInTx(tx, productId);
      } else {
        let runningStock = toDecimal(product.stock_qty);
        for (const item of productItems) {
          const qty = toDecimal(item.quantity);
          totalRestoredQty = totalRestoredQty.plus(qty);
          const beforeStr = toQtyString(runningStock);
          runningStock = runningStock.plus(qty);
          const afterStr = toQtyString(runningStock);

          await tx.inventoryMovement.create({
            data: {
              productId,
              batchId: null,
              movementType,
              quantityDelta: toQtyString(qty),
              stockBefore: beforeStr,
              stockAfter: afterStr,
              referenceType,
              referenceId: request.referenceId,
              actorUserId: request.actorUserId ?? null,
              note: request.note ?? null,
            },
          });
        }

        await tx.product.update({
          where: { id: productId },
          data: { stockQty: toQtyString(runningStock) },
        });
      }

      if (request.decrementTotalSold !== false && totalRestoredQty.gt(0)) {
        const nextSold = Decimal.max(
          new Decimal(0),
          toDecimal(product.total_sold_count).minus(totalRestoredQty),
        );
        await tx.product.update({
          where: { id: productId },
          data: { totalSoldCount: toQtyString(nextSold) },
        });
      }
    }
  }

  /**
   * Executes POS return inventory disposition inside an existing DB transaction:
   * - SELLABLE: restores sellable stock & eligible ACTIVE batches (strictly rejecting expired/quarantined batches).
   * - DAMAGED / EXPIRED: records non-sellable audit movement with zero sellable stock increase.
   * - QUARANTINED: isolates returned units in a QUARANTINED batch (when batch-tracked) and records non-sellable movement without touching sellable stock.
   */
  public async processPosReturnInTx(
    tx: Prisma.TransactionClient,
    request: ProcessPosReturnInventoryRequest,
  ): Promise<PosReturnBatchSliceResult[]> {
    if (!request.items || request.items.length === 0) {
      return [];
    }

    const sortedProductIds = [...new Set(request.items.map((i) => i.productId))].sort();
    const lockedProducts = await this.lockProductsSorted(tx, sortedProductIds);

    const itemsByProduct = new Map<string, PosReturnDispositionItemInput[]>();
    for (const item of request.items) {
      const list = itemsByProduct.get(item.productId) ?? [];
      list.push(item);
      itemsByProduct.set(item.productId, list);
    }

    const sliceResults: PosReturnBatchSliceResult[] = [];
    let quarantineSeq = 0;

    for (const productId of sortedProductIds) {
      const product = lockedProducts.get(productId);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', `Product ${productId} not found`);
      }

      const productItems = itemsByProduct.get(productId) ?? [];
      let totalReturnedForProduct = new Decimal(0);
      let runningStock: Decimal;
      const batchMap = new Map<string, LockedBatchRow>();

      if (product.track_batches) {
        const sweepInfo = await this.expireOverdueBatchesForProductInTx(
          tx,
          product,
          request.actorUserId,
          request.posReturnId,
        );
        runningStock = toDecimal(sweepInfo.currentStock);

        const batchIds = [
          ...new Set(
            productItems.flatMap((i) =>
              i.batchSlices.map((s) => s.originalBatchId).filter((id): id is string => id !== null),
            ),
          ),
        ].sort();

        if (batchIds.length > 0) {
          const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>`
            SELECT
              id,
              product_id,
              batch_number,
              expiry_date,
              cost_price::text,
              remaining_qty::text,
              status,
              (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE) AS is_overdue
            FROM product_batches
            WHERE id IN (${Prisma.join(batchIds.map((id) => Prisma.sql`${id}::uuid`))})
              AND product_id = ${productId}::uuid
            ORDER BY id ASC
            FOR UPDATE
          `;
          for (const b of lockedBatches) {
            batchMap.set(b.id, b);
          }
        }
      } else {
        runningStock = toDecimal(product.stock_qty);
      }

      let stockMutatedSellable = false;

      for (const item of productItems) {
        totalReturnedForProduct = totalReturnedForProduct.plus(toDecimal(item.quantity));

        for (const slice of item.batchSlices) {
          const sliceQty = toDecimal(slice.quantity);
          const sliceQtyStr = toQtyString(sliceQty);
          const origBatch = slice.originalBatchId ? batchMap.get(slice.originalBatchId) : null;

          if (slice.originalBatchId && product.track_batches && !origBatch) {
            throw new AppError(
              404,
              'BATCH_NOT_FOUND',
              `Original batch "${slice.originalBatchId}" was not found for product "${product.sku}"`,
            );
          }

          if (item.disposition === PosReturnDisposition.SELLABLE) {
            if (origBatch) {
              if (origBatch.status === BatchStatus.EXPIRED || origBatch.is_overdue) {
                throw new AppError(
                  409,
                  'RETURN_BATCH_EXPIRED',
                  `Batch "${origBatch.batch_number}" is expired and cannot be returned to SELLABLE stock. Select EXPIRED, DAMAGED, or QUARANTINED instead.`,
                  { productId, batchId: origBatch.id, batchNumber: origBatch.batch_number },
                );
              }
              if (origBatch.status === BatchStatus.QUARANTINED) {
                throw new AppError(
                  409,
                  'RETURN_BATCH_QUARANTINED',
                  `Batch "${origBatch.batch_number}" is quarantined and cannot be returned to SELLABLE stock.`,
                  { productId, batchId: origBatch.id, batchNumber: origBatch.batch_number },
                );
              }

              const nextRem = toDecimal(origBatch.remaining_qty).plus(sliceQty);
              origBatch.remaining_qty = toQtyString(nextRem);
              origBatch.status = BatchStatus.ACTIVE;

              await tx.productBatch.update({
                where: { id: origBatch.id },
                data: {
                  remainingQty: origBatch.remaining_qty,
                  status: BatchStatus.ACTIVE,
                },
              });
            }

            const beforeStr = toQtyString(runningStock);
            runningStock = runningStock.plus(sliceQty);
            const afterStr = toQtyString(runningStock);
            stockMutatedSellable = true;

            await tx.inventoryMovement.create({
              data: {
                productId,
                batchId: origBatch?.id ?? null,
                movementType: InventoryMovementType.POS_RETURN_RESTORE,
                quantityDelta: sliceQtyStr,
                stockBefore: beforeStr,
                stockAfter: afterStr,
                referenceType: InventoryReferenceType.POS_RETURN,
                referenceId: request.posReturnId,
                actorUserId: request.actorUserId,
                note:
                  item.note ??
                  (origBatch
                    ? `POS Return ${request.returnNumber}: restored ${sliceQtyStr} SELLABLE to batch ${origBatch.batch_number}`
                    : `POS Return ${request.returnNumber}: restored ${sliceQtyStr} SELLABLE`),
              },
            });

            sliceResults.push({
              posReturnItemId: item.posReturnItemId,
              originalBatchId: origBatch?.id ?? null,
              quarantineBatchId: null,
              quantity: sliceQtyStr,
              disposition: PosReturnDisposition.SELLABLE,
            });
          } else if (item.disposition === PosReturnDisposition.QUARANTINED) {
            let quarantineBatchId: string | null = null;
            if (product.track_batches) {
              quarantineSeq += 1;
              const randSuffix = crypto.randomBytes(2).toString('hex').toUpperCase();
              const qBatchNum = `RETQ-${request.returnNumber.slice(-8)}-${quarantineSeq}-${randSuffix}`;
              const createdQBatch = await tx.productBatch.create({
                data: {
                  productId,
                  batchNumber: qBatchNum,
                  expiryDate: origBatch?.expiry_date ?? null,
                  costPrice: new Prisma.Decimal(
                    origBatch?.cost_price ?? toMoneyString(item.costPriceAtSale),
                  ),
                  initialQty: new Prisma.Decimal(sliceQtyStr),
                  remainingQty: new Prisma.Decimal(sliceQtyStr),
                  supplierName: `POS Return ${request.returnNumber} Quarantine`,
                  status: BatchStatus.QUARANTINED,
                },
              });
              quarantineBatchId = createdQBatch.id;
            }

            const unchangedStr = toQtyString(runningStock);
            await tx.inventoryMovement.create({
              data: {
                productId,
                batchId: quarantineBatchId ?? origBatch?.id ?? null,
                movementType: InventoryMovementType.POS_RETURN_QUARANTINE,
                quantityDelta: '0.000',
                stockBefore: unchangedStr,
                stockAfter: unchangedStr,
                referenceType: InventoryReferenceType.POS_RETURN,
                referenceId: request.posReturnId,
                actorUserId: request.actorUserId,
                note:
                  item.note ??
                  `POS Return ${request.returnNumber}: quarantined ${sliceQtyStr} awaiting inspection`,
              },
            });

            sliceResults.push({
              posReturnItemId: item.posReturnItemId,
              originalBatchId: origBatch?.id ?? null,
              quarantineBatchId,
              quantity: sliceQtyStr,
              disposition: PosReturnDisposition.QUARANTINED,
            });
          } else {
            // DAMAGED or EXPIRED: strictly zero sellable stock restoration
            const movementType =
              item.disposition === PosReturnDisposition.DAMAGED
                ? InventoryMovementType.POS_RETURN_DAMAGED
                : InventoryMovementType.POS_RETURN_EXPIRED;

            const unchangedStr = toQtyString(runningStock);
            await tx.inventoryMovement.create({
              data: {
                productId,
                batchId: origBatch?.id ?? null,
                movementType,
                quantityDelta: '0.000',
                stockBefore: unchangedStr,
                stockAfter: unchangedStr,
                referenceType: InventoryReferenceType.POS_RETURN,
                referenceId: request.posReturnId,
                actorUserId: request.actorUserId,
                note:
                  item.note ??
                  `POS Return ${request.returnNumber}: non-sellable ${item.disposition} qty ${sliceQtyStr}`,
              },
            });

            sliceResults.push({
              posReturnItemId: item.posReturnItemId,
              originalBatchId: origBatch?.id ?? null,
              quarantineBatchId: null,
              quantity: sliceQtyStr,
              disposition: item.disposition,
            });
          }
        }
      }

      if (product.track_batches && stockMutatedSellable) {
        await this.syncProductSellableStockInTx(tx, productId);
      } else if (!product.track_batches && stockMutatedSellable) {
        await tx.product.update({
          where: { id: productId },
          data: { stockQty: toQtyString(runningStock) },
        });
      }

      if (totalReturnedForProduct.gt(0)) {
        const nextSold = Decimal.max(
          new Decimal(0),
          toDecimal(product.total_sold_count).minus(totalReturnedForProduct),
        );
        await tx.product.update({
          where: { id: productId },
          data: { totalSoldCount: toQtyString(nextSold) },
        });
      }
    }

    return sliceResults;
  }

  // ============================================================================
  // ADMIN INVENTORY MANAGEMENT APIS
  // ============================================================================

  public async receiveBatch(
    actorUserId: string,
    input: {
      productId: string;
      batchNumber: string;
      mfgDate?: string;
      receivedDate?: string;
      expiryDate?: string;
      costPrice: string;
      initialQty: string;
      supplierName?: string;
      movementType: 'OPENING_STOCK' | 'PURCHASE_RESTOCK';
      note?: string;
    },
    ipAddress?: string,
  ): Promise<ProductBatchDto> {
    const qtyValidation = toDecimal(input.initialQty);
    if (qtyValidation.lte(0)) {
      throw new AppError(400, 'INVALID_QUANTITY', 'Initial quantity must be greater than zero');
    }

    const result = await prisma.$transaction(async (tx) => {
      const todayStr = await this.getCurrentDbDateString(tx);
      const locked = await this.lockProductsSorted(tx, [input.productId]);
      const product = locked.get(input.productId);

      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      }

      if (!product.track_batches) {
        throw new AppError(
          400,
          'BATCH_TRACKING_DISABLED',
          'Batch tracking is disabled for this product. Use stock adjustment instead.',
        );
      }

      if (!product.allow_decimal_qty && !qtyValidation.isInteger()) {
        throw new AppError(
          400,
          'INVALID_QUANTITY',
          'Packaged products with integer quantities cannot receive fractional batch quantities',
        );
      }

      if (input.receivedDate && input.receivedDate > todayStr) {
        throw new AppError(400, 'FUTURE_RECEIVED_DATE', 'Received date cannot be in the future');
      }

      if (input.receivedDate && input.mfgDate && input.receivedDate < input.mfgDate) {
        throw new AppError(
          400,
          'INVALID_RECEIVED_DATE',
          'Received date cannot be earlier than manufacturing date',
        );
      }

      if (input.expiryDate && input.expiryDate < todayStr) {
        throw new AppError(
          400,
          'EXPIRED_BATCH_INTAKE',
          'Cannot receive a batch whose expiry date is already in the past',
        );
      }

      const receivedAt =
        input.receivedDate && input.receivedDate < todayStr
          ? new Date(`${input.receivedDate}T00:00:00.000Z`)
          : new Date();

      const dupBatch = await tx.productBatch.findUnique({
        where: {
          productId_batchNumber: {
            productId: input.productId,
            batchNumber: input.batchNumber,
          },
        },
        select: { id: true },
      });

      if (dupBatch) {
        throw new AppError(
          409,
          'BATCH_EXISTS',
          `Batch number "${input.batchNumber}" already exists for this product`,
        );
      }

      const sweepInfo = await this.expireOverdueBatchesForProductInTx(
        tx,
        product,
        actorUserId,
        'BATCH_INTAKE_SYNC',
      );
      const stockBefore = sweepInfo.currentStock;

      const createdBatch = await tx.productBatch.create({
        data: {
          productId: input.productId,
          batchNumber: input.batchNumber,
          mfgDate: input.mfgDate ? new Date(`${input.mfgDate}T00:00:00.000Z`) : null,
          expiryDate: input.expiryDate ? new Date(`${input.expiryDate}T00:00:00.000Z`) : null,
          costPrice: input.costPrice,
          initialQty: toQtyString(qtyValidation),
          remainingQty: toQtyString(qtyValidation),
          supplierName: input.supplierName ?? null,
          status: BatchStatus.ACTIVE,
          receivedAt,
        },
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              nameEn: true,
              nameTa: true,
              unitLabel: true,
              unitType: true,
              allowDecimalQty: true,
            },
          },
        },
      });

      const stockAfter = await this.syncProductSellableStockInTx(tx, input.productId);

      await tx.inventoryMovement.create({
        data: {
          productId: input.productId,
          batchId: createdBatch.id,
          movementType: input.movementType,
          quantityDelta: toQtyString(qtyValidation),
          stockBefore,
          stockAfter,
          referenceType: InventoryReferenceType.BATCH_INTAKE,
          referenceId: createdBatch.id,
          actorUserId,
          note: input.note ?? `Received batch ${createdBatch.batchNumber}`,
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'RECEIVE_STOCK_BATCH',
          entityType: 'ProductBatch',
          entityId: createdBatch.id,
          metadata: {
            productId: input.productId,
            batchNumber: createdBatch.batchNumber,
            qty: toQtyString(qtyValidation),
          },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return { batch: createdBatch, todayStr };
    });

    return toBatchDto(result.batch, result.todayStr);
  }

  public async adjustInventory(
    actorUserId: string,
    input: {
      productId: string;
      batchId?: string;
      movementType: 'MANUAL_ADJUSTMENT' | 'DAMAGE_WRITE_OFF' | 'EXPIRED_WRITE_OFF';
      quantityDelta: string;
      note: string;
    },
    ipAddress?: string,
  ): Promise<InventoryMovementDto> {
    const delta = toDecimal(input.quantityDelta);
    if (delta.isZero()) {
      throw new AppError(400, 'INVALID_QUANTITY', 'Quantity delta must be non-zero');
    }

    return prisma.$transaction(async (tx) => {
      const locked = await this.lockProductsSorted(tx, [input.productId]);
      const product = locked.get(input.productId);

      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      }

      if (!product.allow_decimal_qty && !delta.isInteger()) {
        throw new AppError(
          400,
          'INVALID_QUANTITY',
          'Fractional quantity adjustments are not allowed for packaged integer products',
        );
      }

      if (product.track_batches) {
        if (!input.batchId) {
          throw new AppError(
            400,
            'BATCH_ID_REQUIRED',
            'A batchId is required when adjusting stock on a batch-tracked product',
          );
        }

        const sweepInfo = await this.expireOverdueBatchesForProductInTx(
          tx,
          product,
          actorUserId,
          'ADMIN_ADJUST_SYNC',
        );
        const stockBefore = sweepInfo.currentStock;

        const lockedBatchRows = await tx.$queryRaw<LockedBatchRow[]>`
          SELECT
            id,
            product_id,
            batch_number,
            expiry_date,
            cost_price::text,
            remaining_qty::text,
            status,
            (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE) AS is_overdue
          FROM product_batches
          WHERE id = ${input.batchId}::uuid
            AND product_id = ${input.productId}::uuid
          FOR UPDATE
        `;

        const batch = lockedBatchRows[0];
        if (!batch) {
          throw new AppError(404, 'BATCH_NOT_FOUND', 'Target batch not found for this product');
        }

        if (delta.gt(0) && (batch.status === BatchStatus.EXPIRED || batch.is_overdue)) {
          throw new AppError(409, 'BATCH_EXPIRED', 'Cannot add positive stock to an expired batch');
        }

        const nextBatchRem = toDecimal(batch.remaining_qty).plus(delta);
        if (nextBatchRem.lt(0)) {
          throw new AppError(
            409,
            'INSUFFICIENT_STOCK',
            'Adjustment would reduce batch remaining quantity below zero',
            {
              batchId: batch.id,
              availableQty: toQtyString(batch.remaining_qty),
              requestedDelta: toQtyString(delta),
            },
          );
        }

        let nextStatus = batch.status;
        if (batch.status !== BatchStatus.QUARANTINED && batch.status !== BatchStatus.EXPIRED) {
          nextStatus = nextBatchRem.isZero() ? BatchStatus.DEPLETED : BatchStatus.ACTIVE;
        }

        await tx.productBatch.update({
          where: { id: batch.id },
          data: {
            remainingQty: toQtyString(nextBatchRem),
            status: nextStatus,
          },
        });

        const stockAfter = await this.syncProductSellableStockInTx(tx, input.productId);
        const sellableDelta = toDecimal(stockAfter).minus(toDecimal(stockBefore));

        const movement = await tx.inventoryMovement.create({
          data: {
            productId: input.productId,
            batchId: batch.id,
            movementType: input.movementType,
            quantityDelta: toQtyString(sellableDelta),
            stockBefore,
            stockAfter,
            referenceType: InventoryReferenceType.ADMIN_ADJUSTMENT,
            referenceId: batch.id,
            actorUserId,
            note: input.note,
          },
          include: {
            product: {
              select: {
                sku: true,
                nameEn: true,
                nameTa: true,
                unitLabel: true,
                unitType: true,
                allowDecimalQty: true,
              },
            },
            batch: { select: { batchNumber: true, expiryDate: true } },
          },
        });

        await tx.auditLog.create({
          data: {
            actorUserId,
            actorRole: UserRole.ADMIN,
            action: 'ADJUST_INVENTORY',
            entityType: 'ProductBatch',
            entityId: batch.id,
            metadata: {
              productId: input.productId,
              movementType: input.movementType,
              quantityDelta: toQtyString(delta),
            },
            ipAddress: ipAddress?.slice(0, 64),
          },
        });

        return toMovementDto(movement);
      }

      // Non-batch product direct stock adjustment
      const stockBefore = toDecimal(product.stock_qty);
      const stockAfter = stockBefore.plus(delta);
      if (stockAfter.lt(0)) {
        throw new AppError(
          409,
          'INSUFFICIENT_STOCK',
          'Adjustment would reduce product stock below zero',
          {
            productId: input.productId,
            availableQty: toQtyString(stockBefore),
            requestedDelta: toQtyString(delta),
          },
        );
      }

      const beforeStr = toQtyString(stockBefore);
      const afterStr = toQtyString(stockAfter);

      await tx.product.update({
        where: { id: input.productId },
        data: { stockQty: afterStr },
      });

      const movement = await tx.inventoryMovement.create({
        data: {
          productId: input.productId,
          batchId: null,
          movementType: input.movementType,
          quantityDelta: toQtyString(delta),
          stockBefore: beforeStr,
          stockAfter: afterStr,
          referenceType: InventoryReferenceType.ADMIN_ADJUSTMENT,
          referenceId: input.productId,
          actorUserId,
          note: input.note,
        },
        include: {
          product: {
            select: {
              sku: true,
              nameEn: true,
              nameTa: true,
              unitLabel: true,
              unitType: true,
              allowDecimalQty: true,
            },
          },
          batch: { select: { batchNumber: true, expiryDate: true } },
        },
      });

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'ADJUST_INVENTORY',
          entityType: 'Product',
          entityId: input.productId,
          metadata: {
            movementType: input.movementType,
            quantityDelta: toQtyString(delta),
          },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return toMovementDto(movement);
    });
  }

  public async updateBatchStatus(
    actorUserId: string,
    batchId: string,
    input: { status: 'ACTIVE' | 'QUARANTINED' | 'EXPIRED'; note?: string },
    ipAddress?: string,
  ): Promise<ProductBatchDto> {
    const result = await prisma.$transaction(async (tx) => {
      const todayStr = await this.getCurrentDbDateString(tx);
      const batchRow = await tx.productBatch.findUnique({
        where: { id: batchId },
        select: { id: true, productId: true },
      });

      if (!batchRow) {
        throw new AppError(404, 'BATCH_NOT_FOUND', 'Product batch not found');
      }

      const lockedProducts = await this.lockProductsSorted(tx, [batchRow.productId]);
      const product = lockedProducts.get(batchRow.productId);
      if (!product) {
        throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
      }

      const lockedBatches = await tx.$queryRaw<LockedBatchRow[]>`
        SELECT
          id,
          product_id,
          batch_number,
          expiry_date,
          cost_price::text,
          remaining_qty::text,
          status,
          (expiry_date IS NOT NULL AND expiry_date < CURRENT_DATE) AS is_overdue
        FROM product_batches
        WHERE id = ${batchId}::uuid
        FOR UPDATE
      `;

      const target = lockedBatches[0]!;
      if (target.status === BatchStatus.EXPIRED && input.status !== 'EXPIRED') {
        throw new AppError(
          409,
          'BATCH_EXPIRED',
          'Expired batches cannot transition back to active or quarantined status',
        );
      }
      if (input.status === 'ACTIVE' && target.is_overdue) {
        throw new AppError(
          409,
          'BATCH_EXPIRED',
          'Cannot reactivate a batch whose expiry date has already passed',
        );
      }

      const stockBefore = product.stock_qty;
      const nextStatus =
        input.status === 'ACTIVE' && toDecimal(target.remaining_qty).isZero()
          ? BatchStatus.DEPLETED
          : input.status;

      const updatedBatch = await tx.productBatch.update({
        where: { id: batchId },
        data: { status: nextStatus },
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              nameEn: true,
              nameTa: true,
              unitLabel: true,
              unitType: true,
              allowDecimalQty: true,
            },
          },
        },
      });

      const stockAfter = await this.syncProductSellableStockInTx(tx, product.id);
      const sellableDelta = toDecimal(stockAfter).minus(toDecimal(stockBefore));

      if (!sellableDelta.isZero()) {
        const movementType =
          nextStatus === BatchStatus.EXPIRED
            ? InventoryMovementType.EXPIRED_WRITE_OFF
            : InventoryMovementType.MANUAL_ADJUSTMENT;

        await tx.inventoryMovement.create({
          data: {
            productId: product.id,
            batchId,
            movementType,
            quantityDelta: toQtyString(sellableDelta),
            stockBefore: toQtyString(stockBefore),
            stockAfter,
            referenceType: InventoryReferenceType.ADMIN_ADJUSTMENT,
            referenceId: batchId,
            actorUserId,
            note: input.note ?? `Batch status changed from ${target.status} to ${nextStatus}`,
          },
        });
      }

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'UPDATE_BATCH_STATUS',
          entityType: 'ProductBatch',
          entityId: batchId,
          metadata: { fromStatus: target.status, toStatus: nextStatus },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return { batch: updatedBatch, todayStr };
    });

    return toBatchDto(result.batch, result.todayStr);
  }

  public async sweepExpiredBatches(
    actorUserId: string,
    ipAddress?: string,
  ): Promise<ExpirySweepResultDto> {
    return prisma.$transaction(async (tx) => {
      const candidateProducts = await tx.$queryRaw<Array<{ product_id: string }>>`
        SELECT DISTINCT product_id
        FROM product_batches
        WHERE status = 'ACTIVE'
          AND expiry_date IS NOT NULL
          AND expiry_date < CURRENT_DATE
        ORDER BY product_id ASC
      `;

      const productIds = candidateProducts.map((r) => r.product_id);
      if (productIds.length === 0) {
        return {
          expiredBatchCount: 0,
          totalUnitsWrittenOff: '0.000',
          affectedProductIds: [],
        };
      }

      const lockedProducts = await this.lockProductsSorted(tx, productIds);
      let expiredBatchCount = 0;
      let totalWrittenOff = new Decimal(0);

      for (const productId of productIds) {
        const product = lockedProducts.get(productId);
        if (!product) continue;

        const sweep = await this.expireOverdueBatchesForProductInTx(
          tx,
          product,
          actorUserId,
          'ADMIN_EXPIRY_SWEEP',
        );
        expiredBatchCount += sweep.expiredCount;
        totalWrittenOff = totalWrittenOff.plus(sweep.writtenOffQty);
      }

      await tx.auditLog.create({
        data: {
          actorUserId,
          actorRole: UserRole.ADMIN,
          action: 'EXPIRE_BATCHES_SWEEP',
          entityType: 'ProductBatch',
          entityId: 'BULK_SWEEP',
          metadata: {
            expiredBatchCount,
            totalUnitsWrittenOff: toQtyString(totalWrittenOff),
            affectedProductIds: productIds,
          },
          ipAddress: ipAddress?.slice(0, 64),
        },
      });

      return {
        expiredBatchCount,
        totalUnitsWrittenOff: toQtyString(totalWrittenOff),
        affectedProductIds: productIds,
      };
    });
  }

  public async listBatches(query: {
    page: number;
    limit: number;
    productId?: string;
    status?: BatchStatus;
    expiringWithinDays?: number;
  }): Promise<PaginatedResultDto<ProductBatchDto>> {
    const todayStr = new Date().toISOString().slice(0, 10);
    const where: Prisma.ProductBatchWhereInput = {};

    if (query.productId) where.productId = query.productId;
    if (query.status) where.status = query.status;
    if (query.expiringWithinDays !== undefined) {
      const cutoff = new Date();
      cutoff.setUTCHours(0, 0, 0, 0);
      cutoff.setUTCDate(cutoff.getUTCDate() + query.expiringWithinDays);
      where.expiryDate = { lte: cutoff };
      where.remainingQty = { gt: 0 };
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.productBatch.count({ where }),
      prisma.productBatch.findMany({
        where,
        orderBy: [{ expiryDate: 'asc' }, { receivedAt: 'asc' }],
        skip,
        take: query.limit,
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              nameEn: true,
              nameTa: true,
              unitLabel: true,
              unitType: true,
              allowDecimalQty: true,
            },
          },
        },
      }),
    ]);

    return {
      items: rows.map((row) => toBatchDto(row, todayStr)),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getInventoryAlerts(): Promise<InventoryAlertsDto> {
    const setting = await prisma.storeSetting.findUnique({
      where: { id: 1 },
      select: { nearExpiryAlertDays: true },
    });
    const alertDays = setting?.nearExpiryAlertDays ?? 15;

    const todayStr = new Date().toISOString().slice(0, 10);
    const todayStart = new Date(`${todayStr}T00:00:00.000Z`);
    const cutoff = new Date(todayStart);
    cutoff.setUTCDate(cutoff.getUTCDate() + alertDays);

    const [lowStockRows, nearExpiryRows, expiredActiveRows] = await Promise.all([
      prisma.$queryRaw<
        Array<{
          id: string;
          sku: string;
          name_en: string;
          name_ta: string;
          unit_label: string;
          unit_type: UnitType;
          allow_decimal_qty: boolean;
          track_batches: boolean;
          stock_qty: string;
          low_stock_threshold: string;
        }>
      >`
        SELECT
          id,
          sku,
          name_en,
          name_ta,
          unit_label,
          unit_type,
          allow_decimal_qty,
          track_batches,
          stock_qty::text,
          low_stock_threshold::text
        FROM products
        WHERE status != 'ARCHIVED'
          AND stock_qty <= low_stock_threshold
        ORDER BY stock_qty ASC, name_en ASC
        LIMIT 100
      `,
      prisma.productBatch.findMany({
        where: {
          status: BatchStatus.ACTIVE,
          remainingQty: { gt: 0 },
          expiryDate: { gte: todayStart, lte: cutoff },
        },
        orderBy: { expiryDate: 'asc' },
        take: 100,
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              nameEn: true,
              nameTa: true,
              unitLabel: true,
              unitType: true,
              allowDecimalQty: true,
            },
          },
        },
      }),
      prisma.productBatch.findMany({
        where: {
          status: BatchStatus.ACTIVE,
          remainingQty: { gt: 0 },
          expiryDate: { lt: todayStart },
        },
        orderBy: { expiryDate: 'asc' },
        take: 100,
        include: {
          product: {
            select: {
              id: true,
              sku: true,
              nameEn: true,
              nameTa: true,
              unitLabel: true,
              unitType: true,
              allowDecimalQty: true,
            },
          },
        },
      }),
    ]);

    return {
      nearExpiryAlertDays: alertDays,
      lowStockProducts: lowStockRows.map((r) => ({
        id: r.id,
        sku: r.sku,
        nameEn: r.name_en,
        nameTa: r.name_ta,
        unitLabel: r.unit_label,
        unitType: r.unit_type,
        allowDecimalQty: r.allow_decimal_qty,
        trackBatches: r.track_batches,
        stockQty: toQtyString(r.stock_qty),
        lowStockThreshold: toQtyString(r.low_stock_threshold),
      })),
      nearExpiryBatches: nearExpiryRows.map((r) => toBatchDto(r, todayStr)),
      expiredActiveBatches: expiredActiveRows.map((r) => toBatchDto(r, todayStr)),
    };
  }

  public async listMovements(query: {
    page: number;
    limit: number;
    productId?: string;
    batchId?: string;
    movementType?: InventoryMovementType;
    referenceType?: InventoryReferenceType;
  }): Promise<PaginatedResultDto<InventoryMovementDto>> {
    const where: Prisma.InventoryMovementWhereInput = {};
    if (query.productId) where.productId = query.productId;
    if (query.batchId) where.batchId = query.batchId;
    if (query.movementType) where.movementType = query.movementType;
    if (query.referenceType) where.referenceType = query.referenceType;

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.inventoryMovement.count({ where }),
      prisma.inventoryMovement.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          product: {
            select: {
              sku: true,
              nameEn: true,
              nameTa: true,
              unitLabel: true,
              unitType: true,
              allowDecimalQty: true,
            },
          },
          batch: { select: { batchNumber: true, expiryDate: true } },
        },
      }),
    ]);

    return {
      items: rows.map(toMovementDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }
}
