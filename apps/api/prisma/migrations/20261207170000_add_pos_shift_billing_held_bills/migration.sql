-- CreateEnum
CREATE TYPE "PosCashMovementType" AS ENUM ('CASH_IN', 'CASH_OUT');

-- CreateEnum
CREATE TYPE "PosHeldBillStatus" AS ENUM ('HELD', 'RESUMED', 'CANCELLED');

-- DropIndex
DROP INDEX IF EXISTS "pos_sales_idempotency_key_key";

-- AlterTable
ALTER TABLE "pos_sales" ADD COLUMN     "payment_status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
ADD COLUMN     "request_hash" VARCHAR(64);

-- AlterTable
ALTER TABLE "pos_shifts" ADD COLUMN     "cash_in_total" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
ADD COLUMN     "cash_out_total" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
ADD COLUMN     "cash_sales_total" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
ADD COLUMN     "closing_note" TEXT,
ADD COLUMN     "non_cash_sales_total" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
ADD COLUMN     "refunds_total" DECIMAL(12,2) NOT NULL DEFAULT 0.00;

-- AlterTable
ALTER TABLE "store_settings" ADD COLUMN     "max_pos_discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 25.00,
ADD COLUMN     "max_pos_staff_discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 10.00;

-- CreateTable
CREATE TABLE "pos_cash_movements" (
    "id" UUID NOT NULL,
    "shift_id" UUID NOT NULL,
    "type" "PosCashMovementType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "actor_user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_held_bills" (
    "id" UUID NOT NULL,
    "hold_number" VARCHAR(40) NOT NULL,
    "shift_id" UUID NOT NULL,
    "cashier_id" UUID NOT NULL,
    "customer_id" UUID,
    "label" VARCHAR(120),
    "items" JSONB NOT NULL,
    "discount_type" "DiscountType" NOT NULL DEFAULT 'NONE',
    "discount_value" DECIMAL(12,2) NOT NULL DEFAULT 0.00,
    "status" "PosHeldBillStatus" NOT NULL DEFAULT 'HELD',
    "version" INTEGER NOT NULL DEFAULT 1,
    "cancel_reason" VARCHAR(300),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "resumed_at" TIMESTAMP(3),
    "cancelled_at" TIMESTAMP(3),

    CONSTRAINT "pos_held_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pos_sale_status_history" (
    "id" UUID NOT NULL,
    "pos_sale_id" UUID NOT NULL,
    "from_status" "PosSaleStatus",
    "to_status" "PosSaleStatus" NOT NULL,
    "changed_by_user_id" UUID,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_sale_status_history_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "pos_cash_movements_shift_id_created_at_idx" ON "pos_cash_movements"("shift_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pos_held_bills_hold_number_key" ON "pos_held_bills"("hold_number");

-- CreateIndex
CREATE INDEX "pos_held_bills_shift_id_status_idx" ON "pos_held_bills"("shift_id", "status");

-- CreateIndex
CREATE INDEX "pos_held_bills_cashier_id_status_updated_at_idx" ON "pos_held_bills"("cashier_id", "status", "updated_at");

-- CreateIndex
CREATE INDEX "pos_sale_status_history_pos_sale_id_created_at_idx" ON "pos_sale_status_history"("pos_sale_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "pos_sales_cashier_id_idempotency_key_key" ON "pos_sales"("cashier_id", "idempotency_key");

-- Enforce at most one active OPEN shift per cashier atomically in PostgreSQL
CREATE UNIQUE INDEX "pos_shifts_one_open_per_cashier_idx" ON "pos_shifts"("cashier_id") WHERE status = 'OPEN';

-- Safe monetary and percentage bounds
ALTER TABLE "pos_shifts" ADD CONSTRAINT "pos_shifts_opening_cash_non_negative" CHECK ("opening_cash" >= 0);
ALTER TABLE "pos_cash_movements" ADD CONSTRAINT "pos_cash_movements_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "store_settings" ADD CONSTRAINT "store_settings_pos_discount_bounds" CHECK ("max_pos_staff_discount_percent" >= 0 AND "max_pos_staff_discount_percent" <= 100 AND "max_pos_discount_percent" >= 0 AND "max_pos_discount_percent" <= 100);

-- AddForeignKey
ALTER TABLE "pos_cash_movements" ADD CONSTRAINT "pos_cash_movements_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "pos_shifts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_cash_movements" ADD CONSTRAINT "pos_cash_movements_actor_user_id_fkey" FOREIGN KEY ("actor_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_held_bills" ADD CONSTRAINT "pos_held_bills_shift_id_fkey" FOREIGN KEY ("shift_id") REFERENCES "pos_shifts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_held_bills" ADD CONSTRAINT "pos_held_bills_cashier_id_fkey" FOREIGN KEY ("cashier_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale_status_history" ADD CONSTRAINT "pos_sale_status_history_pos_sale_id_fkey" FOREIGN KEY ("pos_sale_id") REFERENCES "pos_sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pos_sale_status_history" ADD CONSTRAINT "pos_sale_status_history_changed_by_user_id_fkey" FOREIGN KEY ("changed_by_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
