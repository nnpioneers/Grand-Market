-- CreateEnum
CREATE TYPE "PosReturnDisposition" AS ENUM ('SELLABLE', 'DAMAGED', 'EXPIRED', 'QUARANTINED');

-- CreateEnum
CREATE TYPE "PosReturnStatus" AS ENUM ('COMPLETED');

-- CreateEnum
CREATE TYPE "PosRefundStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');

-- AlterEnum
ALTER TYPE "InventoryMovementType" ADD VALUE 'POS_RETURN_RESTORE';
ALTER TYPE "InventoryMovementType" ADD VALUE 'POS_RETURN_DAMAGED';
ALTER TYPE "InventoryMovementType" ADD VALUE 'POS_RETURN_EXPIRED';
ALTER TYPE "InventoryMovementType" ADD VALUE 'POS_RETURN_QUARANTINE';

-- AlterEnum
ALTER TYPE "InventoryReferenceType" ADD VALUE 'POS_RETURN';

-- AlterTable
ALTER TABLE "pos_sales" ADD COLUMN     "void_reason" VARCHAR(300),
ADD COLUMN     "voided_at" TIMESTAMP(3),
ADD COLUMN     "voided_by_user_id" UUID;

-- CreateTable
CREATE TABLE "pos_returns" (
    "id" UUID NOT NULL,
    "return_number" VARCHAR(40) NOT NULL,
    "idempotency_key" VARCHAR(100) NOT NULL,
    "request_hash" VARCHAR(64) NOT NULL,
    "pos_sale_id" UUID NOT NULL,
    "shift_id" UUID,
    "processed_by_user_id" UUID NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "subtotal" DECIMAL(12,2) NOT NULL,
    "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "cgst_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "sgst_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "tax_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "total_refund_amount" DECIMAL(12,2) NOT NULL,
    "status" "PosReturnStatus" NOT NULL DEFAULT 'COMPLETED',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_returns_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_return_items" (
    "id" UUID NOT NULL,
    "pos_return_id" UUID NOT NULL,
    "pos_sale_item_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "name_snapshot" VARCHAR(200) NOT NULL,
    "unit_snapshot" VARCHAR(40) NOT NULL,
    "quantity" DECIMAL(10,3) NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,
    "discount_amount" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "base_amount" DECIMAL(12,2) NOT NULL,
    "cgst_amount" DECIMAL(12,2) NOT NULL,
    "sgst_amount" DECIMAL(12,2) NOT NULL,
    "tax_amount" DECIMAL(12,2) NOT NULL,
    "line_refund_total" DECIMAL(12,2) NOT NULL,
    "disposition" "PosReturnDisposition" NOT NULL,
    "disposition_note" VARCHAR(300),
    "restored_qty" DECIMAL(10,3) NOT NULL DEFAULT 0.000,
    "non_sellable_qty" DECIMAL(10,3) NOT NULL DEFAULT 0.000,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_return_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_return_batch_allocations" (
    "id" UUID NOT NULL,
    "pos_return_item_id" UUID NOT NULL,
    "original_batch_id" UUID,
    "quarantine_batch_id" UUID,
    "quantity" DECIMAL(10,3) NOT NULL,
    "disposition" "PosReturnDisposition" NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_return_batch_allocations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_refunds" (
    "id" UUID NOT NULL,
    "refund_number" VARCHAR(40) NOT NULL,
    "pos_sale_id" UUID NOT NULL,
    "pos_return_id" UUID,
    "shift_id" UUID,
    "processed_by_user_id" UUID NOT NULL,
    "method" "PaymentMethod" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "status" "PosRefundStatus" NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "gateway_reference" VARCHAR(120),
    "admin_override_used" BOOLEAN NOT NULL DEFAULT false,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pos_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pos_returns_return_number_key" ON "pos_returns"("return_number");

-- CreateIndex
CREATE INDEX "pos_returns_pos_sale_id_created_at_idx" ON "pos_returns"("pos_sale_id", "created_at");

-- CreateIndex
CREATE INDEX "pos_returns_shift_id_created_at_idx" ON "pos_returns"("shift_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pos_returns_processed_by_user_id_idempotency_key_key" ON "pos_returns"("processed_by_user_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "pos_return_items_pos_return_id_idx" ON "pos_return_items"("pos_return_id");

-- CreateIndex
CREATE INDEX "pos_return_items_pos_sale_item_id_idx" ON "pos_return_items"("pos_sale_item_id");

-- CreateIndex
CREATE INDEX "pos_return_batch_allocations_pos_return_item_id_idx" ON "pos_return_batch_allocations"("pos_return_item_id");

-- CreateIndex
CREATE INDEX "pos_return_batch_allocations_original_batch_id_idx" ON "pos_return_batch_allocations"("original_batch_id");

-- CreateIndex
CREATE UNIQUE INDEX "pos_refunds_refund_number_key" ON "pos_refunds"("refund_number");

-- CreateIndex
CREATE UNIQUE INDEX "pos_refunds_pos_return_id_key" ON "pos_refunds"("pos_return_id");

-- CreateIndex
CREATE INDEX "pos_refunds_pos_sale_id_created_at_idx" ON "pos_refunds"("pos_sale_id", "created_at");

-- CreateIndex
CREATE INDEX "pos_refunds_shift_id_status_idx" ON "pos_refunds"("shift_id", "status");

-- Safe quantity and refund bounds
ALTER TABLE "pos_returns" ADD CONSTRAINT "pos_returns_refund_non_negative" CHECK ("total_refund_amount" >= 0 AND "subtotal" >= 0 AND "tax_amount" >= 0);
ALTER TABLE "pos_return_items" ADD CONSTRAINT "pos_return_items_bounds" CHECK ("quantity" > 0 AND "line_refund_total" >= 0 AND "restored_qty" >= 0 AND "non_sellable_qty" >= 0);
ALTER TABLE "pos_return_batch_allocations" ADD CONSTRAINT "pos_return_batch_allocations_qty_positive" CHECK ("quantity" > 0);
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_amount_non_negative" CHECK ("amount" >= 0);

-- AddForeignKey
ALTER TABLE "pos_returns" ADD CONSTRAINT "pos_returns_pos_sale_id_fkey" FOREIGN KEY ("pos_sale_id") REFERENCES "pos_sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_returns" ADD CONSTRAINT "pos_returns_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "pos_shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_returns" ADD CONSTRAINT "pos_returns_processed_by_user_id_fkey" FOREIGN KEY ("processed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_return_items" ADD CONSTRAINT "pos_return_items_pos_return_id_fkey" FOREIGN KEY ("pos_return_id") REFERENCES "pos_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_return_items" ADD CONSTRAINT "pos_return_items_pos_sale_item_id_fkey" FOREIGN KEY ("pos_sale_item_id") REFERENCES "pos_sale_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_return_items" ADD CONSTRAINT "pos_return_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_return_batch_allocations" ADD CONSTRAINT "pos_return_batch_allocations_pos_return_item_id_fkey" FOREIGN KEY ("pos_return_item_id") REFERENCES "pos_return_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_return_batch_allocations" ADD CONSTRAINT "pos_return_batch_allocations_original_batch_id_fkey" FOREIGN KEY ("original_batch_id") REFERENCES "product_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_return_batch_allocations" ADD CONSTRAINT "pos_return_batch_allocations_quarantine_batch_id_fkey" FOREIGN KEY ("quarantine_batch_id") REFERENCES "product_batches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_pos_sale_id_fkey" FOREIGN KEY ("pos_sale_id") REFERENCES "pos_sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_pos_return_id_fkey" FOREIGN KEY ("pos_return_id") REFERENCES "pos_returns"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "pos_shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_refunds" ADD CONSTRAINT "pos_refunds_processed_by_user_id_fkey" FOREIGN KEY ("processed_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
