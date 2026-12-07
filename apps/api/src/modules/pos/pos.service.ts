import { PosShiftStatus, Prisma, ProductStatus, UserRole } from '@prisma/client';
import {
  calculatePosBillSummary,
  toDecimal,
  toMoneyString,
  toQtyString,
  validateProductQuantity,
  type PaginatedResultDto,
  type PosBillPreviewDto,
  type PosBillPreviewLineDto,
  type PosBillPreviewRequestDto,
  type PosPaymentMethod,
  type PosProductLookupDto,
  type PosSaleDto,
  type PosSaleStatus,
  type PosSaleSummaryDto,
  type PosShiftSummaryDto,
  type PosStaffSessionDto,
  type PosStoreSummaryDto,
} from '@grand-market/shared';
import { prisma } from '../../config/prisma';
import { AppError } from '../../utils/app-error';
import { getPosPermissionsForRole, hasPosPermission } from './pos.permissions';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const POS_PRODUCT_SELECT = {
  id: true,
  sku: true,
  barcode: true,
  slug: true,
  nameEn: true,
  nameTa: true,
  brand: true,
  productType: true,
  unitType: true,
  unitLabel: true,
  allowDecimalQty: true,
  minOrderQty: true,
  qtyStep: true,
  mrp: true,
  sellingPrice: true,
  gstRatePercent: true,
  isTaxInclusive: true,
  stockQty: true,
  category: {
    select: {
      id: true,
      slug: true,
      nameEn: true,
      nameTa: true,
    },
  },
} satisfies Prisma.ProductSelect;

type SelectedPosProduct = Prisma.ProductGetPayload<{ select: typeof POS_PRODUCT_SELECT }>;

function toPosProductLookupDto(row: SelectedPosProduct): PosProductLookupDto {
  const stockNum = Number(row.stockQty.toString());
  return {
    id: row.id,
    sku: row.sku,
    barcode: row.barcode,
    slug: row.slug,
    nameEn: row.nameEn,
    nameTa: row.nameTa,
    brand: row.brand,
    productType: row.productType,
    unitType: row.unitType,
    unitLabel: row.unitLabel,
    allowDecimalQty: row.allowDecimalQty,
    minOrderQty: toQtyString(row.minOrderQty.toString()),
    qtyStep: toQtyString(row.qtyStep.toString()),
    mrp: toMoneyString(row.mrp.toString()),
    sellingPrice: toMoneyString(row.sellingPrice.toString()),
    gstRatePercent: toMoneyString(row.gstRatePercent.toString()),
    isTaxInclusive: row.isTaxInclusive,
    stockQty: toQtyString(row.stockQty.toString()),
    inStock: stockNum > 0,
    category: row.category,
  };
}

function toPosShiftSummaryDto(row: {
  id: string;
  cashierId: string;
  counterName: string;
  openingCash: Prisma.Decimal;
  expectedCash: Prisma.Decimal | null;
  countedCash: Prisma.Decimal | null;
  variance: Prisma.Decimal | null;
  status: PosShiftStatus;
  openedAt: Date;
  closedAt: Date | null;
}): PosShiftSummaryDto {
  return {
    id: row.id,
    cashierId: row.cashierId,
    counterName: row.counterName,
    openingCash: toMoneyString(row.openingCash.toString()),
    expectedCash: row.expectedCash ? toMoneyString(row.expectedCash.toString()) : null,
    countedCash: row.countedCash ? toMoneyString(row.countedCash.toString()) : null,
    variance: row.variance ? toMoneyString(row.variance.toString()) : null,
    status: row.status,
    openedAt: row.openedAt.toISOString(),
    closedAt: row.closedAt ? row.closedAt.toISOString() : null,
  };
}

export class PosService {
  private async getPosStoreSummary(): Promise<PosStoreSummaryDto> {
    const row = await prisma.storeSetting.upsert({
      where: { id: 1 },
      update: {},
      create: { id: 1 },
      select: {
        storeNameEn: true,
        storeNameTa: true,
        gstin: true,
        currencyCode: true,
        currencySymbol: true,
        isStoreOpen: true,
        receiptHeader: true,
        receiptFooter: true,
      },
    });

    return {
      storeNameEn: row.storeNameEn,
      storeNameTa: row.storeNameTa,
      gstin: row.gstin,
      currencyCode: row.currencyCode,
      currencySymbol: row.currencySymbol,
      isStoreOpen: row.isStoreOpen,
      receiptHeader: row.receiptHeader,
      receiptFooter: row.receiptFooter,
    };
  }

  public async getStaffSessionContext(userId: string): Promise<PosStaffSessionDto> {
    const [staff, activeShiftRow, store] = await Promise.all([
      prisma.user.findUnique({
        where: { id: userId },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          role: true,
          isActive: true,
          employeeProfile: {
            select: {
              employeeCode: true,
              designation: true,
              assignedCounter: true,
            },
          },
        },
      }),
      prisma.posShift.findFirst({
        where: {
          cashierId: userId,
          status: PosShiftStatus.OPEN,
        },
        orderBy: { openedAt: 'desc' },
      }),
      this.getPosStoreSummary(),
    ]);

    if (!staff) {
      throw new AppError(404, 'STAFF_NOT_FOUND', 'Staff record not found');
    }

    if (staff.role !== UserRole.BILLING_STAFF && staff.role !== UserRole.ADMIN) {
      throw new AppError(403, 'FORBIDDEN', 'Staff role required for POS access');
    }

    return {
      id: staff.id,
      fullName: staff.fullName,
      email: staff.email,
      phone: staff.phone,
      role: staff.role,
      isActive: staff.isActive,
      employeeProfile: staff.employeeProfile,
      activeShift: activeShiftRow ? toPosShiftSummaryDto(activeShiftRow) : null,
      store,
      permissions: getPosPermissionsForRole(staff.role),
    };
  }

  public async lookupProduct(query: {
    barcode?: string;
    productId?: string;
  }): Promise<PosProductLookupDto> {
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.PUBLISHED,
      category: { isActive: true },
    };

    if (query.productId) {
      where.id = query.productId;
    } else if (query.barcode) {
      where.barcode = query.barcode.trim();
    }

    const row = await prisma.product.findFirst({
      where,
      select: POS_PRODUCT_SELECT,
    });

    if (!row) {
      throw new AppError(
        404,
        'PRODUCT_NOT_FOUND',
        'No active published catalog product matched this lookup',
      );
    }

    return toPosProductLookupDto(row);
  }

  public async searchProducts(query: {
    page: number;
    limit: number;
    q?: string;
    category?: string;
    inStock?: boolean;
  }): Promise<PaginatedResultDto<PosProductLookupDto>> {
    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.PUBLISHED,
      category: { isActive: true },
    };

    if (query.category) {
      const cat = await prisma.category.findFirst({
        where: UUID_REGEX.test(query.category)
          ? { id: query.category, isActive: true }
          : { slug: query.category, isActive: true },
        select: {
          id: true,
          children: { where: { isActive: true }, select: { id: true } },
        },
      });
      if (!cat) {
        return {
          items: [],
          meta: {
            page: query.page,
            limit: query.limit,
            totalItems: 0,
            totalPages: 1,
          },
        };
      }
      where.categoryId = { in: [cat.id, ...cat.children.map((c) => c.id)] };
    }

    if (query.inStock !== undefined) {
      where.stockQty = query.inStock ? { gt: 0 } : { lte: 0 };
    }

    if (query.q && query.q.trim().length > 0) {
      const term = query.q.trim();
      where.OR = [
        { nameEn: { contains: term, mode: 'insensitive' } },
        { nameTa: { contains: term, mode: 'insensitive' } },
        { sku: { contains: term, mode: 'insensitive' } },
        { barcode: { contains: term, mode: 'insensitive' } },
        { brand: { contains: term, mode: 'insensitive' } },
      ];
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.product.count({ where }),
      prisma.product.findMany({
        where,
        orderBy: [{ nameEn: 'asc' }],
        skip,
        take: query.limit,
        select: POS_PRODUCT_SELECT,
      }),
    ]);

    return {
      items: rows.map(toPosProductLookupDto),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  /**
   * Computes a strictly server-authoritative POS bill preview using live DB prices, GST slabs,
   * quantity rules, and available stock without mutating inventory or creating fake sales.
   */
  public async previewBill(input: PosBillPreviewRequestDto): Promise<PosBillPreviewDto> {
    if (input.items.length === 0) {
      const { summary } = calculatePosBillSummary({
        lines: [],
        discountType: input.discount?.type ?? 'NONE',
        discountValue: input.discount?.value ?? '0.00',
        paymentMethod: input.paymentMethod ?? 'CASH',
        cashReceived: input.cashReceived,
      });
      return { lines: [], summary };
    }

    const productIds = [...new Set(input.items.map((item) => item.productId))];
    const products = await prisma.product.findMany({
      where: {
        id: { in: productIds },
        status: ProductStatus.PUBLISHED,
        category: { isActive: true },
      },
      select: POS_PRODUCT_SELECT,
    });
    const productMap = new Map(products.map((p) => [p.id, p]));

    const validatedRows: Array<{
      product: SelectedPosProduct;
      quantity: string;
      discountAmount: string;
      hasStockConflict: boolean;
    }> = [];

    for (const item of input.items) {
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

      const qtyCheck = validateProductQuantity({
        quantity: item.quantity,
        allowDecimalQty: product.allowDecimalQty,
        minOrderQty: product.minOrderQty.toString(),
        qtyStep: product.qtyStep.toString(),
        enforceStep: true,
      });

      if (!qtyCheck.valid || !qtyCheck.normalizedQty) {
        throw new AppError(
          400,
          'INVALID_QUANTITY',
          qtyCheck.errorMessage ?? `Invalid billing quantity for "${product.nameEn}"`,
          { productId: product.id, sku: product.sku },
        );
      }

      const reqQtyDec = toDecimal(qtyCheck.normalizedQty);
      const availDec = toDecimal(product.stockQty.toString());
      validatedRows.push({
        product,
        quantity: qtyCheck.normalizedQty,
        discountAmount: item.discountAmount ?? '0.00',
        hasStockConflict: availDec.lt(reqQtyDec),
      });
    }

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

    return { lines, summary };
  }

  public async listBillingHistory(
    actor: { id: string; role: UserRole },
    query: {
      page: number;
      limit: number;
      invoiceNumber?: string;
      status?: PosSaleStatus;
      paymentMethod?: PosPaymentMethod;
      cashierId?: string;
      fromDate?: string;
      toDate?: string;
    },
  ): Promise<PaginatedResultDto<PosSaleSummaryDto>> {
    const canViewAll = hasPosPermission(actor.role, 'pos:billing:history:all');
    if (!canViewAll && query.cashierId && query.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Staff members can only view their own POS bills');
    }

    const where: Prisma.PosSaleWhereInput = {
      cashierId: canViewAll ? query.cashierId : actor.id,
      ...(query.status ? { status: query.status } : {}),
      ...(query.paymentMethod ? { paymentMethod: query.paymentMethod } : {}),
      ...(query.invoiceNumber
        ? { invoiceNumber: { contains: query.invoiceNumber, mode: 'insensitive' } }
        : {}),
    };

    if (query.fromDate || query.toDate) {
      where.createdAt = {
        ...(query.fromDate ? { gte: new Date(`${query.fromDate}T00:00:00.000Z`) } : {}),
        ...(query.toDate ? { lte: new Date(`${query.toDate}T23:59:59.999Z`) } : {}),
      };
    }

    const skip = (query.page - 1) * query.limit;
    const [totalItems, rows] = await Promise.all([
      prisma.posSale.count({ where }),
      prisma.posSale.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: query.limit,
        include: {
          shift: { select: { counterName: true } },
          cashier: { select: { fullName: true } },
          _count: { select: { items: true } },
        },
      }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        invoiceNumber: row.invoiceNumber,
        shiftId: row.shiftId,
        counterName: row.shift.counterName,
        cashierId: row.cashierId,
        cashierName: row.cashier.fullName,
        customerId: row.customerId,
        subtotal: toMoneyString(row.subtotal.toString()),
        discountType: row.discountType,
        discountValue: toMoneyString(row.discountValue.toString()),
        discountAmount: toMoneyString(row.discountAmount.toString()),
        cgstAmount: toMoneyString(row.cgstAmount.toString()),
        sgstAmount: toMoneyString(row.sgstAmount.toString()),
        taxAmount: toMoneyString(row.taxAmount.toString()),
        roundOff: toMoneyString(row.roundOff.toString()),
        totalAmount: toMoneyString(row.totalAmount.toString()),
        paymentMethod: row.paymentMethod as PosPaymentMethod,
        cashReceived: row.cashReceived ? toMoneyString(row.cashReceived.toString()) : null,
        changeGiven: row.changeGiven ? toMoneyString(row.changeGiven.toString()) : null,
        status: row.status,
        itemCount: row._count.items,
        createdAt: row.createdAt.toISOString(),
      })),
      meta: {
        page: query.page,
        limit: query.limit,
        totalItems,
        totalPages: Math.max(1, Math.ceil(totalItems / query.limit)),
      },
    };
  }

  public async getSaleById(
    actor: { id: string; role: UserRole },
    saleId: string,
  ): Promise<PosSaleDto> {
    const canViewAll = hasPosPermission(actor.role, 'pos:billing:history:all');

    const row = await prisma.posSale.findUnique({
      where: { id: saleId },
      include: {
        shift: { select: { counterName: true } },
        cashier: { select: { fullName: true } },
        items: {
          orderBy: { id: 'asc' },
          select: {
            id: true,
            productId: true,
            barcodeSnapshot: true,
            nameSnapshot: true,
            unitSnapshot: true,
            quantity: true,
            unitPrice: true,
            discountAmount: true,
            isTaxInclusive: true,
            gstRatePercent: true,
            baseAmount: true,
            cgstAmount: true,
            sgstAmount: true,
            taxAmount: true,
            lineTotal: true,
          },
        },
      },
    });

    if (!row) {
      throw new AppError(404, 'POS_BILL_NOT_FOUND', 'POS bill not found');
    }

    if (!canViewAll && row.cashierId !== actor.id) {
      throw new AppError(403, 'FORBIDDEN', 'Staff members can only view their own POS bills');
    }

    return {
      id: row.id,
      invoiceNumber: row.invoiceNumber,
      shiftId: row.shiftId,
      counterName: row.shift.counterName,
      cashierId: row.cashierId,
      cashierName: row.cashier.fullName,
      customerId: row.customerId,
      subtotal: toMoneyString(row.subtotal.toString()),
      discountType: row.discountType,
      discountValue: toMoneyString(row.discountValue.toString()),
      discountAmount: toMoneyString(row.discountAmount.toString()),
      cgstAmount: toMoneyString(row.cgstAmount.toString()),
      sgstAmount: toMoneyString(row.sgstAmount.toString()),
      taxAmount: toMoneyString(row.taxAmount.toString()),
      roundOff: toMoneyString(row.roundOff.toString()),
      totalAmount: toMoneyString(row.totalAmount.toString()),
      paymentMethod: row.paymentMethod as PosPaymentMethod,
      cashReceived: row.cashReceived ? toMoneyString(row.cashReceived.toString()) : null,
      changeGiven: row.changeGiven ? toMoneyString(row.changeGiven.toString()) : null,
      status: row.status,
      itemCount: row.items.length,
      createdAt: row.createdAt.toISOString(),
      items: row.items.map((item) => ({
        id: item.id,
        productId: item.productId,
        barcodeSnapshot: item.barcodeSnapshot,
        nameSnapshot: item.nameSnapshot,
        unitSnapshot: item.unitSnapshot,
        quantity: toQtyString(item.quantity.toString()),
        unitPrice: toMoneyString(item.unitPrice.toString()),
        discountAmount: toMoneyString(item.discountAmount.toString()),
        isTaxInclusive: item.isTaxInclusive,
        gstRatePercent: toMoneyString(item.gstRatePercent.toString()),
        baseAmount: toMoneyString(item.baseAmount.toString()),
        cgstAmount: toMoneyString(item.cgstAmount.toString()),
        sgstAmount: toMoneyString(item.sgstAmount.toString()),
        taxAmount: toMoneyString(item.taxAmount.toString()),
        lineTotal: toMoneyString(item.lineTotal.toString()),
      })),
    };
  }
}
