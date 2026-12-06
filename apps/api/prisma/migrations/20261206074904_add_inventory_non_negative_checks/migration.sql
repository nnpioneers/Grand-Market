-- Enforce database-level non-negative stock invariants across centralized products and batches
ALTER TABLE "products"
  ADD CONSTRAINT "products_stock_qty_non_negative" CHECK ("stock_qty" >= 0);

ALTER TABLE "product_batches"
  ADD CONSTRAINT "product_batches_remaining_qty_non_negative" CHECK ("remaining_qty" >= 0),
  ADD CONSTRAINT "product_batches_initial_qty_positive" CHECK ("initial_qty" > 0);
