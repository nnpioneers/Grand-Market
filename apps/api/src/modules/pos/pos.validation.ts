import { Prisma, ProductStatus } from '@prisma/client';
import {
  calculatePosBillSummary,
  roundMoney,
  toDecimal,
  toMoneyString,
  toQtyString,
  validateProductQuantity,
  type PosBillDiscountInputDto,
  type PosBillItemInputDto,
  type PosBillPreviewDto,
  type PosBillPreviewLineDto,
  type PosPaymentMethod,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { POS_PRODUCT_SELECT, type SelectedPosProduct } from './pos.mappers';

export interface ValidatedPosBillItem {
  product: SelectedPosProduct;
  quantity: string;
  discountAmount: string;
  hasStockConflict: boolean;
}

/**
 * Merges duplicate product lines cleanly (combining quantities and line discounts)
 * and validates live catalog publication status, active category, unit type, and Decimal quantity rules.
 */
export async function mergeAndValidatePosItems(
  db: Prisma.TransactionClient | typeof prisma,
  items: PosBillItemInputDto[],
): Promise<ValidatedPosBillItem[]> {
  if (items.length === 0) {
    return [];
  }

  const productIds = [...new Set(items.map((item) => item.productId))];
  const products = await db.product.findMany({
    where: {
      id: { in: productIds },
      status: ProductStatus.PUBLISHED,
      category: { isActive: true },
    },
    select: POS_PRODUCT_SELECT,
  });
  const productMap = new Map(products.map((p) => [p.id, p]));

  const mergedByProduct = new Map<
    string,
    {
      product: SelectedPosProduct;
      quantityDec: ReturnType<typeof toDecimal>;
      discountDec: ReturnType<typeof roundMoney>;
    }
  >();

  for (const item of items) {
    const product = productMap.get(item.productId);
    if (!product) {
      throw new AppError(
        404,
        'PRODUCT_NOT_FOUND',
        `Catalog product "${item.productId}" was not found or is not published`,
      );
    }

    if (item.unitType && item.unitType !== product.unitType) {
      throw new AppError(
        400,
        'UNIT_MISMATCH',
        `Product "${product.nameEn}" uses unit "${product.unitType}", not "${item.unitType}"`,
      );
    }

    const lineCheck = validateProductQuantity({
      quantity: item.quantity,
      allowDecimalQty: product.allowDecimalQty,
      minOrderQty: product.minOrderQty.toString(),
      qtyStep: product.qtyStep.toString(),
      enforceStep: true,
    });

    if (!lineCheck.valid || !lineCheck.normalizedQty) {
      throw new AppError(
        400,
        'INVALID_QUANTITY',
        lineCheck.errorMessage ?? `Invalid billing quantity for "${product.nameEn}"`,
        { productId: product.id, sku: product.sku },
      );
    }

    const existing = mergedByProduct.get(product.id);
    const qtyDec = toDecimal(lineCheck.normalizedQty);
    const discountDec = roundMoney(item.discountAmount ?? '0.00');
    if (discountDec.isNegative()) {
      throw new AppError(400, 'INVALID_DISCOUNT', 'Line discount amount cannot be negative');
    }

    if (existing) {
      existing.quantityDec = existing.quantityDec.plus(qtyDec);
      existing.discountDec = roundMoney(existing.discountDec.plus(discountDec));
    } else {
      mergedByProduct.set(product.id, {
        product,
        quantityDec: qtyDec,
        discountDec,
      });
    }
  }

  const validatedRows: ValidatedPosBillItem[] = [];
  for (const entry of mergedByProduct.values()) {
    const combinedQtyCheck = validateProductQuantity({
      quantity: entry.quantityDec.toString(),
      allowDecimalQty: entry.product.allowDecimalQty,
      minOrderQty: entry.product.minOrderQty.toString(),
      qtyStep: entry.product.qtyStep.toString(),
      enforceStep: true,
    });

    if (!combinedQtyCheck.valid || !combinedQtyCheck.normalizedQty) {
      throw new AppError(
        400,
        'INVALID_QUANTITY',
        combinedQtyCheck.errorMessage ??
          `Invalid combined billing quantity for "${entry.product.nameEn}"`,
        { productId: entry.product.id, sku: entry.product.sku },
      );
    }

    const availDec = toDecimal(entry.product.stockQty.toString());
    validatedRows.push({
      product: entry.product,
      quantity: combinedQtyCheck.normalizedQty,
      discountAmount: toMoneyString(entry.discountDec),
      hasStockConflict: availDec.lt(toDecimal(combinedQtyCheck.normalizedQty)),
    });
  }

  return validatedRows;
}

export async function computePosBillPreview(
  db: Prisma.TransactionClient | typeof prisma,
  input: {
    items: PosBillItemInputDto[];
    discount?: PosBillDiscountInputDto;
    paymentMethod?: PosPaymentMethod;
    cashReceived?: string;
  },
): Promise<{ preview: PosBillPreviewDto; validatedRows: ValidatedPosBillItem[] }> {
  if (input.items.length === 0) {
    const { summary } = calculatePosBillSummary({
      lines: [],
      discountType: input.discount?.type ?? 'NONE',
      discountValue: input.discount?.value ?? '0.00',
      paymentMethod: input.paymentMethod ?? 'CASH',
      cashReceived: input.cashReceived,
    });
    return { preview: { lines: [], summary }, validatedRows: [] };
  }

  const validatedRows = await mergeAndValidatePosItems(db, input.items);
  const hasBlockingStockIssues = validatedRows.some((r) => r.hasStockConflict);

  const { lineBreakdowns, summary } = calculatePosBillSummary({
    lines: validatedRows.map((row) => ({
      unitPrice: row.product.sellingPrice.toString(),
      quantity: row.quantity,
      gstRatePercent: row.product.gstRatePercent.toString(),
      isTaxInclusive: row.product.isTaxInclusive,
      discountAmount: row.discountAmount,
    })),
    discountType: input.discount?.type ?? 'NONE',
    discountValue: input.discount?.value ?? '0.00',
    paymentMethod: input.paymentMethod ?? 'CASH',
    cashReceived: input.cashReceived,
    hasBlockingStockIssues,
  });

  const lines: PosBillPreviewLineDto[] = validatedRows.map((row, idx) => ({
    productId: row.product.id,
    sku: row.product.sku,
    barcode: row.product.barcode,
    nameEn: row.product.nameEn,
    nameTa: row.product.nameTa,
    unitType: row.product.unitType,
    unitLabel: row.product.unitLabel,
    allowDecimalQty: row.product.allowDecimalQty,
    quantity: row.quantity,
    unitPrice: toMoneyString(row.product.sellingPrice.toString()),
    availableStockQty: toQtyString(row.product.stockQty.toString()),
    hasStockConflict: row.hasStockConflict,
    isTaxInclusive: row.product.isTaxInclusive,
    gstRatePercent: toMoneyString(row.product.gstRatePercent.toString()),
    pricing: lineBreakdowns[idx]!,
  }));

  return {
    preview: { lines, summary },
    validatedRows,
  };
}
