-- AlterTable
ALTER TABLE "online_orders" ADD COLUMN "idempotency_key" VARCHAR(100);

-- CreateIndex
CREATE UNIQUE INDEX "online_orders_customer_id_idempotency_key_key" ON "online_orders"("customer_id", "idempotency_key");
