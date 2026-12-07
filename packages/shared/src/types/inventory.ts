import type { BatchStatus, InventoryMovementType, UnitType } from './enums';

export interface ProductBatchDto {
  id: string;
  productId: string;
  product?: {
    id: string;
    sku: string;
    nameEn: string;
    nameTa: string;
    unitLabel: string;
    unitType?: UnitType;
    allowDecimalQty?: boolean;
  };
  batchNumber: string;
  mfgDate: string | null;
  expiryDate: string | null;
  costPrice: string;
  initialQty: string;
  remainingQty: string;
  supplierName: string | null;
  status: BatchStatus;
  isExpired: boolean;
  receivedAt: string;
  updatedAt: string;
}

export interface InventoryMovementDto {
  id: string;
  productId: string;
  product?: {
    sku: string;
    nameEn: string;
    nameTa: string;
    unitLabel?: string;
    unitType?: UnitType;
    allowDecimalQty?: boolean;
  };
  batchId: string | null;
  batch?: {
    batchNumber: string;
    expiryDate: string | null;
  } | null;
  movementType: InventoryMovementType;
  quantityDelta: string;
  stockBefore: string;
  stockAfter: string;
  referenceType: 'ONLINE_ORDER' | 'POS_SALE' | 'POS_RETURN' | 'BATCH_INTAKE' | 'ADMIN_ADJUSTMENT';
  referenceId: string;
  actorUserId: string | null;
  note: string | null;
  createdAt: string;
}

export interface LowStockProductAlertDto {
  id: string;
  sku: string;
  nameEn: string;
  nameTa: string;
  unitLabel: string;
  unitType?: UnitType;
  allowDecimalQty?: boolean;
  trackBatches?: boolean;
  stockQty: string;
  lowStockThreshold: string;
}

export interface InventoryAlertsDto {
  nearExpiryAlertDays: number;
  lowStockProducts: LowStockProductAlertDto[];
  nearExpiryBatches: ProductBatchDto[];
  expiredActiveBatches: ProductBatchDto[];
}

export interface ExpirySweepResultDto {
  expiredBatchCount: number;
  totalUnitsWrittenOff: string;
  affectedProductIds: string[];
}
